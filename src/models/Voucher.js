
import mongoose from "mongoose";

const Int = mongoose.Schema.Types.Int32;

const voucherSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },

    description: {
      type: String,
      trim: true,
    },

    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },

    discountValue: {
      type: Number,
      required: true,
      min: 0,
    },

    maxDiscount: {
      type: Number,
      min: 0,
      default: null,
    },

    minOrderValue: {
      type: Number,
      min: 0,
      default: 0,
    },

    usageLimit: {
      type: Int,
      validate: value => value == null || value >= 1,
      default: null,
    },

    usageLimitPerUser: {
      type: Int,
      validate: value => value == null || value >= 1,
      default: null,
    },

    usedCount: {
      type: Int,
      default: 0,
      validate: value => value >= 0,
    },

    startsAt: {
      type: Date,
      required: true,
    },

    endsAt: {
      type: Date,
      required: true,
    },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
  },
  { timestamps: true }
);

export default mongoose.model("Voucher", voucherSchema);
