import mongoose from "mongoose";
import { normalizeName } from "../utils/text.js";
import { SLUG_PATTERN } from "../utils/validation-patterns.js";
import { createImageSchema } from "../schemas/image.schema.js";

export const categorySchema = new mongoose.Schema(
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
    description: { type: String, trim: true },
    image: {
      type: createImageSchema(),
      default: undefined,
    },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  {
    timestamps: true,
    autoIndex: true,
    autoCreate: false,
  },
);

categorySchema.index(
  { name: 1 },
  {
    unique: true,
    name: "name_unique_ci",
    collation: { locale: "en", strength: 2 },
  },
);
categorySchema.index({ slug: 1 }, { unique: true });

const Category =
  mongoose.models.Category ?? mongoose.model("Category", categorySchema);
export default Category;
