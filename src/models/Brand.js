import mongoose from "mongoose";
import { normalizeName } from "../utils/text.js";
import { SLUG_PATTERN } from "../utils/validation-patterns.js";
import { createImageSchema } from "../schemas/image.schema.js";

export const brandSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      set: normalizeName,
    },

    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: [
        SLUG_PATTERN,
        "Đường dẫn chỉ được chứa chữ thường, chữ số và dấu gạch nối đơn giữa các phần.",
      ],
    },

    logo: {
      type: createImageSchema(),
      default: undefined,
    },

    description: {
      type: String,
      trim: true,
    },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
    autoIndex: true,
    autoCreate: false,
  },
);

brandSchema.index(
  { name: 1 },
  {
    unique: true,
    name: "name_unique_ci",
    collation: {
      locale: "en",
      strength: 2,
    },
  },
);


brandSchema.index({ slug: 1 }, { unique: true });

const Brand = mongoose.models.Brand ?? mongoose.model("Brand", brandSchema);

export default Brand;
