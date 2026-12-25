import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  ProductRatingSummary,
  ReviewsService,
} from '../../reviews/reviews.service.js';
import {
  AdminReviewSortBy,
  AdminReviewSortOrder,
  QueryAdminReviewsDto,
} from './dto/query-admin-reviews.dto.js';

export const SAFE_ADMIN_REVIEW_USER_SELECT = {
  id: true,
  name: true,
  email: true,
} as const;

export const SAFE_ADMIN_REVIEW_PRODUCT_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
} as const;

export interface AdminReviewListItem {
  id: number;
  rating: number;
  comment: string | null;
  productId: number;
  userId: number;
  createdAt: Date;
  updatedAt: Date;
  customer: {
    id: number;
    name: string;
    email: string;
  };
  product: {
    id: number;
    name: string;
    imageUrl: string | null;
  };
}

export interface AdminReviewsListResponse {
  reviews: AdminReviewListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminReviewDetailResponse {
  id: number;
  rating: number;
  comment: string | null;
  productId: number;
  userId: number;
  createdAt: Date;
  updatedAt: Date;
  customer: {
    id: number;
    name: string;
    email: string;
  };
  product: {
    id: number;
    name: string;
    imageUrl: string | null;
    price: number;
    stock: number;
    category: {
      id: number;
      name: string;
    } | null;
    ratingSummary: ProductRatingSummary;
  };
}

export interface DeleteAdminReviewResult {
  success: boolean;
  message: string;
  deletedReviewId: number;
  productId: number;
  updatedProductRating: ProductRatingSummary;
}

@Injectable()
export class AdminReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reviewsService: ReviewsService,
  ) {}

  /**
   * GET /admin/reviews
   * Retrieve paginated customer reviews with search, rating/product filters, and sorting.
   * Admin only. Never exposes password hashes or sensitive user credentials.
   */
  async findAll(
    query: QueryAdminReviewsDto,
  ): Promise<AdminReviewsListResponse> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit =
      query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 10;
    const skip = (page - 1) * limit;

    const where: Prisma.ReviewWhereInput = {};

    if (query.rating !== undefined) {
      where.rating = query.rating;
    }

    if (query.productId !== undefined) {
      where.productId = query.productId;
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        {
          comment: {
            contains: term,
            mode: 'insensitive',
          },
        },
        {
          user: {
            name: {
              contains: term,
              mode: 'insensitive',
            },
          },
        },
        {
          user: {
            email: {
              contains: term,
              mode: 'insensitive',
            },
          },
        },
        {
          product: {
            name: {
              contains: term,
              mode: 'insensitive',
            },
          },
        },
      ];
    }

    const sortBy = query.sortBy || AdminReviewSortBy.CREATED_AT;
    const sortOrder = query.sortOrder || AdminReviewSortOrder.DESC;

    const orderBy: Prisma.ReviewOrderByWithRelationInput[] = [
      { [sortBy]: sortOrder },
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        select: {
          id: true,
          rating: true,
          comment: true,
          productId: true,
          userId: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: SAFE_ADMIN_REVIEW_USER_SELECT,
          },
          product: {
            select: SAFE_ADMIN_REVIEW_PRODUCT_SELECT,
          },
        },
      }),
    ]);

    const reviews: AdminReviewListItem[] = rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      productId: row.productId,
      userId: row.userId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      customer: row.user,
      product: row.product,
    }));

    return {
      reviews,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * GET /admin/reviews/:id
   * Retrieve complete review details with safe customer summary and product rating context.
   * Admin only.
   */
  async findOne(id: number): Promise<AdminReviewDetailResponse> {
    const review = await this.prisma.review.findUnique({
      where: { id },
      select: {
        id: true,
        rating: true,
        comment: true,
        productId: true,
        userId: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: SAFE_ADMIN_REVIEW_USER_SELECT,
        },
        product: {
          select: {
            id: true,
            name: true,
            imageUrl: true,
            price: true,
            stock: true,
            category: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (!review) {
      throw new NotFoundException(`Review with ID ${id} not found`);
    }

    const ratingSummary = await this.reviewsService.getProductRatingSummary(
      review.productId,
    );

    return {
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      productId: review.productId,
      userId: review.userId,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      customer: review.user,
      product: {
        id: review.product.id,
        name: review.product.name,
        imageUrl: review.product.imageUrl,
        price: Number(review.product.price),
        stock: review.product.stock,
        category: review.product.category,
        ratingSummary,
      },
    };
  }

  /**
   * DELETE /admin/reviews/:id
   * Permanently delete a single review record without modifying customer, product, or orders.
   * Product rating and review count recalculate dynamically through existing Prisma aggregations.
   * Admin only.
   */
  async remove(id: number): Promise<DeleteAdminReviewResult> {
    const existing = await this.prisma.review.findUnique({
      where: { id },
      select: {
        id: true,
        productId: true,
      },
    });

    if (!existing) {
      throw new NotFoundException(`Review with ID ${id} not found`);
    }

    await this.prisma.review.delete({
      where: { id },
    });

    const updatedProductRating =
      await this.reviewsService.getProductRatingSummary(existing.productId);

    return {
      success: true,
      message: `Review with ID ${id} deleted permanently`,
      deletedReviewId: id,
      productId: existing.productId,
      updatedProductRating,
    };
  }
}
