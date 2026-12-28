
import { body, param, query } from "express-validator";
import { validateRequest } from "../middleware/validate-request.js";
import { PHONE_PATTERN } from "../utils/validation-patterns.js";

const statuses = ["pending", "confirmed", "shipping", "delivered", "cancelled"];

export const validateOrderId = [
  param("id")
    .isMongoId()
    .withMessage("Không tìm thấy đơn hàng hợp lệ."),
  validateRequest,
];

export const validateCreateOrder = [
  body().custom(input => {
    if (!input || typeof input !== "object") return false;
    if ("totalAmount" in input && !input.voucherCode) return false;
    return !["user", "shippingFee", "paymentStatus", "status"].some(key => key in input);
  }).withMessage("Thông tin đơn hàng không hợp lệ."),
  body("items").custom(items => Array.isArray(items) &&
    items.every(item => item && typeof item.productVariant === "string" &&
      Number.isSafeInteger(item.quantity) && !("unitPrice" in item)) &&
    new Set(items.map(item => item.productVariant.toLowerCase())).size === items.length)
    .withMessage("Danh sách SKU hoặc số lượng không hợp lệ."),
  body("items")
    .isArray({ min: 1 })
    .withMessage("Giỏ hàng không có sản phẩm."),

  body("items.*.productVariant")
    .isMongoId()
    .withMessage("Sản phẩm không hợp lệ."),

  body("items.*.quantity")
    .isInt({ min: 1, max: 2147483647 })
    .withMessage("Số lượng sản phẩm không hợp lệ."),

  body("paymentMethod")
    .isString().withMessage("Vui lòng chọn phương thức thanh toán.").bail()
    .trim().toUpperCase()
    .isIn(["COD", "VNPAY"])
    .withMessage("Vui lòng chọn phương thức thanh toán."),

  body("voucherCode")
    .optional()
    .isString().withMessage("Mã giảm giá không hợp lệ.").bail()
    .trim()
    .matches(/^[A-Za-z0-9_-]{1,50}$/).withMessage("Mã giảm giá không hợp lệ.").bail()
    .toUpperCase(),

  body("shippingAddress.fullName")
    .trim()
    .notEmpty()
    .withMessage("Vui lòng nhập họ tên người nhận."),

  body("shippingAddress.phone")
    .trim()
    .matches(PHONE_PATTERN)
    .withMessage("Số điện thoại không hợp lệ."),

  body("shippingAddress.province")
    .trim()
    .notEmpty()
    .withMessage("Vui lòng chọn tỉnh/thành phố."),

  body("shippingAddress.ward")
    .trim()
    .notEmpty()
    .withMessage("Vui lòng chọn phường/xã."),

  body("shippingAddress.detailAddress")
    .trim()
    .notEmpty()
    .withMessage("Vui lòng nhập địa chỉ cụ thể."),

  validateRequest,
];

export const validateOrderQuery = [
  query("status").optional().custom(value => typeof value === "string"),
  query("status")
    .optional()
    .isIn(statuses)
    .withMessage("Trạng thái đơn hàng không hợp lệ."),

  query("paymentMethod")
    .optional()
    .isIn(["COD", "VNPAY"])
    .withMessage("Phương thức thanh toán không hợp lệ."),

  validateRequest,
];

export const validateOrderStatus = (cancel = false) => [
  body().custom(input => Object.keys(input ?? {}).every(key =>
    key === "cancelReason" || (!cancel && key === "status")))
    .withMessage("Thông tin cập nhật đơn hàng không hợp lệ."),
  body("cancelReason").optional().isString().bail().trim().isLength({ max: 500 }),
  ...(cancel ? [] : [
    body("status")
      .isIn(["confirmed", "shipping", "delivered", "cancelled"])
      .withMessage("Không thể cập nhật trạng thái đơn hàng."),
  ]),
  validateRequest,
];
