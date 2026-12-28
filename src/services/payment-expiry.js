import mongoose from "mongoose";
import Order from "../models/Order.js";
import Payment from "../models/Payment.js";
import InventoryReservation from "../models/InventoryReservation.js";
import Notification from "../models/Notifications.js";
import Voucher from "../models/Voucher.js";
import { settleReservations } from "./order.service.js";

const eligible = { paymentMethod: "VNPAY", status: "pending", paymentStatus: { $in: ["pending", "failed"] } };

export async function expireOrder(id, now) {
  const filter = { ...eligible, _id: id };
  const order = await Order.findOne(filter).lean();
  if (!order) return;
  const payments = await Payment.find({ order: id, ...(order.retryRef ? { transactionRef: order.retryRef } : {}) }).limit(2).lean();
  const p = payments[0];
  if (payments.length !== 1 || p.provider !== "VNPAY" || p.amount !== order.totalAmount ||
      !(p.expiresAt instanceof Date) || !(p.expiresAt <= now)) return;
  if (p.status === "pending") {
    if (order.paymentStatus !== "pending" || p.paidAt || p.lateSuccessAt) return;
    // Chỉ cho phép tự hủy khi chưa có kết quả thanh toán trên Sandbox.
    if (process.env.VNPAY_URL && new URL(process.env.VNPAY_URL).hostname !== "sandbox.vnpayment.vn") return;
  } else if (p.status !== "failed" || !p.signatureVerified || p.transactionStatus !== "02") return;

  await mongoose.connection.transaction(async session => {
    const holds = await InventoryReservation.find({ order: id, status: "active" }).session(session).lean();
    if (!holds.length || holds.some(h => !(h.expiresAt instanceof Date && h.expiresAt <= now))) return;
    const current = await Order.findOneAndUpdate(
      { ...filter, retryRef: order.retryRef ?? null, totalAmount: p.amount, paymentStatus: order.paymentStatus },
      { $set: { status: "cancelled", paymentStatus: "failed", cancelledAt: now,
        cancelReason: "Đã hết thời gian chờ thanh toán VNPAY." } },
      { session, returnDocument: "after", runValidators: true });
    if (!current) return;
    const paymentFilter = { _id: p._id, order: id, transactionRef: p.transactionRef,
      status: p.status, amount: p.amount, expiresAt: p.expiresAt };
    if (p.status === "pending") {
      const updated = await Payment.updateOne(paymentFilter, { $set: {
        status: "failed",
        expiredLocallyAt: now,
      } }, { session });
      if (!updated.matchedCount) throw new Error("Payment changed during expiration");
    } else if (!await Payment.exists({ ...paymentFilter, signatureVerified: true, transactionStatus: "02" }).session(session)) {
      throw new Error("Payment no longer failed");
    }
    await settleReservations(current, false, session);
    if (current.voucher) await Voucher.updateOne(
      { _id: current.voucher, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session });
    await Notification.create([{ user: current.user, order: id, title: "Đơn hàng đã hủy",
      message: "Đơn " + current.orderCode + ": " + current.cancelReason }], { session });
  });
}

export function startExpiryWorker() {
  let running;
  let stopped = false;
  async function scan() {
    const now = new Date();
    const ids = await InventoryReservation.distinct("order", { status: "active", expiresAt: { $lte: now } });
    const candidates = await Order.distinct("_id", { ...eligible, _id: { $in: ids } });
    for (const id of candidates) {
      if (stopped) break;
      try {
        await expireOrder(id, now);
      } catch {
        console.warn("Chưa xử lý được đơn VNPAY hết hạn", String(id));
      }
    }
  }
  const timer = setInterval(() => {
    if (!running) running = scan().catch(() => console.error("Không thể kiểm tra hạn giữ hàng."))
      .finally(() => { running = undefined; });
  }, 60000);
  return () => {
    stopped = true;
    clearInterval(timer);
    return running;
  };
}
