import mongoose from "mongoose";

const Int = mongoose.Schema.Types.Int32;

export const inventoryReservationSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    productVariant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ProductVariant",
      required: true,
    },
    quantity: {
      type: Int,
      required: true,
      validate: value => value == null || value >= 1,
    },
    status: {
      type: String,
      enum: ["active", "committed", "released"],
      default: "active",
    },
    expiresAt: { type: Date },
    releasedAt: { type: Date },
    committedAt: { type: Date },
  },
  {
    timestamps: true,
  },
);

inventoryReservationSchema.index(
  { order: 1, productVariant: 1 },
  { unique: true },
);
inventoryReservationSchema.index({ status: 1, expiresAt: 1 });

const InventoryReservation =
  mongoose.models.InventoryReservation ??
  mongoose.model("InventoryReservation", inventoryReservationSchema);
export default InventoryReservation;
