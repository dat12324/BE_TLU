import { transporter } from "./send-mail.js";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const date = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh",
});
const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => entities[char]);

export function sendOrderEmail(order, customer) {
  const delivered = order.status === "delivered";
  const title = delivered ? "Đơn hàng đã giao thành công" : "Đơn hàng đã được xác nhận";
  const greeting = `Xin chào ${customer.fullName || "bạn"},`;
  const message = delivered
    ? "Đơn hàng của bạn đã được giao. Cảm ơn bạn đã mua sắm tại TLUPhone!"
    : "TLUPhone đã xác nhận đơn hàng của bạn và đang chuẩn bị hàng để giao.";
  const details = [
    ["Mã đơn hàng", order.orderCode],
    ["Ngày đặt", date.format(order.createdAt)],
    ...(delivered && order.deliveredAt ? [["Ngày giao", date.format(order.deliveredAt)]] : []),
    ["Thanh toán", order.paymentMethod === "COD" ? "Thanh toán khi nhận hàng" : "VNPAY"],
    ["Tạm tính", money.format(order.subtotal)],
    ["Phí vận chuyển", money.format(order.shippingFee)],
    ...(order.discountAmount ? [["Giảm giá", money.format(order.discountAmount)]] : []),
    ["Tổng cộng", money.format(order.totalAmount)],
  ];
  const rows = [];
  const lines = [];
  for (const item of order.items) {
    const variant = [item.color, item.ram && `RAM ${item.ram} GB`, item.storage && `${item.storage} GB`]
      .filter(Boolean).join(" · ");
    const price = `${money.format(item.unitPrice)} × ${item.quantity}`;
    const image = /^https:\/\//i.test(item.imageUrl ?? "")
      ? `<td width="68"><img src="${escape(item.imageUrl)}" width="56" alt=""></td>` : "";
    rows.push(`<tr>${image}<td style="padding:12px 0"><strong>${escape(item.productName)}</strong><br>
      ${escape(variant)}<br>${escape(price)}</td></tr>`);
    lines.push([item.productName, variant, price].filter(Boolean).join(" — "));
  }
  const summary = details.map(([label, value]) =>
    `<tr><td style="padding:5px 0">${label}</td><td align="right">${escape(value)}</td></tr>`).join("");
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><body style="margin:0;background:#f3f5f8;font:15px/1.5 Arial,sans-serif;color:#172338">
    <div style="max-width:560px;margin:20px auto;background:white">
    <div style="padding:18px 24px;background:#14283f;color:white;font-size:22px"><b>TLUPhone</b></div>
    <div style="padding:24px"><h1 style="font-size:24px;margin:0 0 16px">${title}</h1>
    <p>${escape(greeting)}</p><p>${message}</p><h2 style="font-size:17px">Sản phẩm trong đơn</h2>
    <table role="presentation" width="100%">${rows.join("")}</table>
    <hr style="border:0;border-top:1px solid #dae0e7"><table width="100%">${summary}</table>
    </div></div></body></html>`;
  return transporter.sendMail({
    from: process.env.SMTP_FROM, to: customer.email, subject: `TLUPhone | ${title} · ${order.orderCode}`,
    html, text: [title, greeting, message, ...lines, ...details.map(row => row.join(": "))].join("\n"),
  });
}
