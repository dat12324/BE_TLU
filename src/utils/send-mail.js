import nodemailer from "nodemailer";
import "dotenv/config";

const scriptUrl = process.env.GOOGLE_SCRIPT_URL;
const scriptSecret = process.env.GOOGLE_SCRIPT_SECRET;

export const transporter = scriptUrl || scriptSecret
  ? {
      async sendMail({ to, subject, text, html }) {
        if (!scriptUrl || !scriptSecret) {
          throw new Error("Thiếu cấu hình Google Apps Script.");
        }

        const response = await fetch(scriptUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            secret: scriptSecret,
            to,
            subject,
            text,
            html,
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (!response.ok) {
          throw new Error("Không thể kết nối Google Apps Script.");
        }

        const result = await response.json();

        if (!result.success) {
          console.error("Gửi email thất bại:", result.message);
          throw new Error("Không thể gửi email.");
        }

        console.log("Gửi email thành công qua Google Apps Script.");
        return result;
      },
    }
  : nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });