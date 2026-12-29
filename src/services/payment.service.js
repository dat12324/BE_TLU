import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import InventoryReservation from "../models/InventoryReservation.js";
import Payment from "../models/Payment.js";
import Order from "../models/Order.js";
import { HttpError } from "../utils/http-error.js";
import { getVnpayConfig } from "../config/vnpay.js";

const verified = (query, config, method) => {
  if (
    !query ||
    Object.values(query).some((value) => typeof value !== "string") ||
    query.vnp_TmnCode !== config.tmnCode ||
    !/^[a-f0-9]{128}$/i.test(query.vnp_SecureHash ?? "")
  )
    return false;
  try {
    return config.vnpay[method]({
      ...query, vnp_SecureHash: query.vnp_SecureHash.toLowerCase(),
    }).isVerified;
  } catch {
    return false;
  }
};
 
export const PAYMENT_WINDOW_MS = 15 * 60000;

const vnpayDate = (date) =>
  new Date(date.getTime() + 7 * 3600000)
    .toISOString()
    .replace(/[-:T]/g, "")
    .slice(0, 14);

export const createPaymentUrl = async (order, ipAddress = "127.0.0.1", retry = null) => {
  const config = getVnpayConfig();
  if (
    order.paymentMethod !== "VNPAY" ||
    order.status === "cancelled" ||
    order.paymentStatus !== "pending" ||
    !Number.isSafeInteger(order.totalAmount) ||
    order.totalAmount <= 0 ||
    !Number.isSafeInteger(order.totalAmount * 100)
  ) {
    throw new HttpError(400, "Đơn hàng không hợp lệ để thanh toán VNPay.");
  }
  const now = new Date();
  const expiresAt = retry?.deadline ?? new Date(new Date(order.createdAt ?? now).getTime() + PAYMENT_WINDOW_MS);
  if (!(expiresAt > now)) throw new HttpError(409, "Đã hết hạn thanh toán.");
  const transactionRef = randomUUID().replaceAll("-", "");
  const ip = ipAddress.replace(/^::ffff:/, "");
  const paymentUrl = config.vnpay.buildPaymentUrl({
    // Thư viện tự nhân 100; amount lưu trong Payment vẫn là VND.
    vnp_Amount: order.totalAmount,
    vnp_TxnRef: transactionRef,
    vnp_OrderInfo: `Thanh toan ${order.orderCode}`,
    vnp_OrderType: "other",
    vnp_Locale: "vn",
    vnp_ReturnUrl: config.returnUrl,
    vnp_IpAddr: ip === "::1" || !isIP(ip) ? "127.0.0.1" : ip,
    vnp_CreateDate: vnpayDate(now),
    vnp_ExpireDate: vnpayDate(expiresAt),
  });
  const attempt = {
    order: order._id,
    transactionRef,
    amount: order.totalAmount,
    expiresAt,
  };
  if (retry) {
    const { session } = retry;
    const result = await Order.updateOne(
      { _id: order._id, user: order.user, status: "pending", paymentStatus: "failed", paymentMethod: "VNPAY" },
      { $set: { paymentStatus: "pending", retryRef: transactionRef } }, { session });
    if (!result.matchedCount) throw new HttpError(409, "Đơn hàng đã thay đổi.");
    await Payment.create([attempt], { session });
  } else await Payment.create(attempt);
  return paymentUrl;
};

export const retryPayment = (id, user, ip) => Order.db.transaction(async session => {
  const order = await Order.findOne({ _id: id, user, status: "pending", paymentMethod: "VNPAY", paymentStatus: "failed" }).session(session).lean();
  if (!order) throw new HttpError(409, "Không thể thanh toán lại đơn hàng này.");
  const payments = await Payment.find({ order: id }).session(session).lean();
  const holds = await InventoryReservation.find({ order: id, status: "active" }).session(session).lean();
  if (!payments.length || !holds.length || payments.some(p => p.provider !== "VNPAY" ||
      p.amount !== order.totalAmount || p.status !== "failed" || !p.signatureVerified ||
      p.transactionStatus !== "02" || p.paidAt || p.lateSuccessAt || p.expiredLocallyAt))
    throw new HttpError(409, "Chưa thể xác minh giao dịch hoặc hàng đang giữ.");
  const deadline = new Date(Math.min(new Date(order.createdAt).getTime() + PAYMENT_WINDOW_MS,
    ...[...payments, ...holds].map(row => row.expiresAt?.getTime())));
  return createPaymentUrl({ ...order, paymentStatus: "pending" }, ip, { deadline, session });
});

export const handleVnpayIpn = async (query) => {
  const config = getVnpayConfig();
  if (!verified(query, config, "verifyIpnCall"))
    return { RspCode: "97", Message: "Lỗi bảo mật hoặc hệ thống." };
  return Order.db.transaction(session => applyVnpayIpn(query, session));
};

async function applyVnpayIpn(query, session) {
  let payment = await Payment.findOne({
    transactionRef: query.vnp_TxnRef,
    provider: "VNPAY",
  }).session(session).lean();
  if (!payment) return { RspCode: "01", Message: "Không tìm thấy đơn hàng." };
  if (
    !/^\d+$/.test(query.vnp_Amount ?? "") ||
    !Number.isSafeInteger(Number(query.vnp_Amount)) ||
    Number(query.vnp_Amount) !== payment.amount * 100
  )
    return { RspCode: "04", Message: "Số tiền không hợp lệ." };
  const order = await Order.findById(payment.order).session(session).lean();
  if (!order || order.paymentMethod !== "VNPAY")
    return { RspCode: "01", Message: "Không tìm thấy đơn hàng." };
  if (order.totalAmount !== payment.amount)
    return { RspCode: "04", Message: "Số tiền không hợp lệ." };
  const success =
    query.vnp_ResponseCode === "00" && query.vnp_TransactionStatus === "00";
  // Chưa hoàn tất/đang xử lý/nghi ngờ: không biến thành thất bại và không giải phóng hàng.
  if (!success && !["02"].includes(query.vnp_TransactionStatus))
    return { RspCode: "99", Message: "Lỗi bảo mật hoặc hệ thống." };
  if (
    !/^\d{2}$/.test(query.vnp_ResponseCode ?? "") ||
    (success && !/^[1-9]\d*$/.test(query.vnp_TransactionNo ?? ""))
  ) {
    return { RspCode: "99", Message: "Lỗi bảo mật hoặc hệ thống." };
  }
  if (order.retryRef && order.retryRef !== payment.transactionRef) {
    if (success) console.warn("VNPAY: cần đối soát lần thanh toán cũ", String(payment._id));
    return { RspCode: "02", Message: "Giao dịch trước đã xử lý." };
  }
  const status = success ? "success" : "failed";
  const changes = {
    status,
    responseCode: query.vnp_ResponseCode,
    transactionStatus: query.vnp_TransactionStatus,
    signatureVerified: true,
    verifiedAt: new Date(),
    ...(query.vnp_BankCode ? { bankCode: query.vnp_BankCode } : {}),
    ...(query.vnp_TransactionNo && query.vnp_TransactionNo !== "0"
      ? { providerTransactionId: query.vnp_TransactionNo }
      : {}),
    ...(success ? { paidAt: new Date() } : {}),
  };
  const pending = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "pending" },
    { $set: changes },
    { returnDocument: "after", runValidators: true, session },
  ).lean();
  payment = pending || (await Payment.findById(payment._id).session(session).lean());
  // A delayed signed payment must be reconciled without reopening the cancelled order.
  if (success && payment?.expiredLocallyAt) {
    const recorded = await Payment.updateOne(
      { _id: payment._id, status: "failed", lateSuccessAt: null },
      { $set: { ...changes, lateSuccessAt: new Date() } },
      { runValidators: true, session },
    );
    if (recorded.matchedCount) {
      console.warn("VNPAY: thanh toán sau khi đơn hết hạn, cần đối soát", String(payment.order));
      return { RspCode: "00", Message: "Đã ghi nhận để đối soát." };
    }
    return { RspCode: "02", Message: "Đơn hàng đã được xác nhận." };
  }
  if (
    !payment ||
    payment.status !== status ||
    (success && payment.providerTransactionId !== query.vnp_TransactionNo)
  )
    return { RspCode: "02", Message: "Đơn hàng đã được xác nhận." };
  // IPN lặp vẫn có thể đồng bộ đơn cũ bị ghi thiếu trước khi dùng transaction.
  const paymentStatus = success ? "paid" : "failed";
  const result = await Order.updateOne(
    {
      _id: payment.order,
      paymentMethod: "VNPAY",
      retryRef: order.retryRef ?? null,
      status: { $ne: "cancelled" },
      totalAmount: payment.amount,
      paymentStatus: { $in: ["pending", "unpaid"] },
    },
    { $set: { paymentStatus } },
    { runValidators: true, session },
  );
  if (!result.matchedCount) {
    const current = await Order.findById(payment.order).session(session).lean();
    if (
      !current ||
      current.status === "cancelled" ||
      current.paymentStatus !== paymentStatus
    )
      throw new Error("Chưa hoàn tất cập nhật đơn hàng.");
  }
  return {
    RspCode: pending || result.matchedCount ? "00" : "02",
    Message:
      pending || result.matchedCount
        ? "Xác nhận thành công."
        : "Đơn hàng đã được xác nhận.",
  };
}

export const handleVnpayReturn = async (query) => {
  const config = getVnpayConfig();
  const redirect = new URL("/orders", config.clientOrigin);
  redirect.searchParams.set("paymentStatus", "invalid");
  if (!verified(query, config, "verifyReturnUrl")) return redirect.toString();
  const payment = await Payment.findOne({
    transactionRef: query.vnp_TxnRef,
    provider: "VNPAY",
  }).lean();
  if (
    !payment ||
    !/^\d+$/.test(query.vnp_Amount ?? "") ||
    Number(query.vnp_Amount) !== payment.amount * 100
  )
    return redirect.toString();
  const order = await Order.findById(payment.order).lean();
  if (
    !order ||
    order.paymentMethod !== "VNPAY" ||
    order.totalAmount !== payment.amount
  )
    return redirect.toString();
  redirect.searchParams.set("orderId", String(order._id));
  redirect.searchParams.set("paymentStatus", order.paymentStatus);
  // Return không ghi paid: luôn lấy kết quả đã được IPN xác minh trong database.
  return redirect.toString();
};
