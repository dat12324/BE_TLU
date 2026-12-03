import Review from "../models/Review.js";
import Product from "../models/Product.js";
import { HttpError } from "../utils/http-error.js";
import { normalizePagination } from "../utils/pagination.js";

const updateProductRating = async (product) => {
  const reviews = await Review.find({ product }).select("rating").lean();

  const reviewCount = reviews.length;
  const ratingAverage = reviewCount
    ? Math.round(
        (reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10
      ) / 10
    : 0;

  await Product.updateOne(
    { _id: product },
    { $set: { reviewCount, ratingAverage } }
  );
};

export const listReviews = async (product, { page, limit, rating } = {}, user) => {
  if (rating !== undefined && (typeof rating !== "string" || !/^[1-5]$/.test(rating))) {
    throw new HttpError(400, "Bộ lọc đánh giá phải từ 1 đến 5 sao.");
  }
  if (!(await Product.exists({ _id: product, status: "active" }))) {
    throw new HttpError(404, "Không tìm thấy sản phẩm.");
  }
  ({ page, limit } = normalizePagination(page, limit));
  const filter = rating === undefined ? { product } : { product, rating: Number(rating) };
  const [data, counts, ownReview] = await Promise.all([
    Review.find(filter).select("-__v")
      .populate("user", "fullName avatar")
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Promise.all([1, 2, 3, 4, 5].map(stars => Review.countDocuments({ product, rating: stars }))),
    user ? Review.findOne({ product, user }).select("_id user rating content").lean() : null,
  ]);
  const reviewCount = counts.reduce((sum, count) => sum + count, 0);
  const points = counts.reduce((sum, count, index) => sum + count * (index + 1), 0);
  const total = rating === undefined ? reviewCount : counts[Number(rating) - 1];
  return {
    data,
    summary: { average: reviewCount ? Math.round(points / reviewCount * 10) / 10 : 0, total: reviewCount, counts },
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    ...(user ? { ownReview } : {}),
  };
};

export const createReview = async (user, { product, rating, content }) => {
  if (!(await Product.exists({ _id: product, status: "active" }))) {
    throw new HttpError(404, "Không tìm thấy sản phẩm.");
  }

  if (await Review.exists({ user, product })) {
    throw new HttpError(409, "Bạn đã đánh giá sản phẩm này.");
  }

  const review = await Review.create({
    user,
    product,
    rating,
    content,
  });

  await updateProductRating(product);

  return review;
};

export const updateReview = async (id, user, { rating, content }) => {
  const review = await Review.findOne({ _id: id, user });

  if (!review) {
    throw new HttpError(404, "Không tìm thấy đánh giá.");
  }

  const ratingChanged = rating !== undefined && rating !== review.rating;

  if (rating !== undefined) review.rating = rating;
  if (content !== undefined) review.content = content;

  await review.save();

  if (ratingChanged) {
    await updateProductRating(review.product);
  }

  return review;
};

export const deleteReview = async (id, user) => {
  const review = await Review.findOneAndDelete({ _id: id, user });

  if (!review) {
    throw new HttpError(404, "Không tìm thấy đánh giá.");
  }

  await updateProductRating(review.product);

  return { message: "Đã xóa đánh giá." };
};
