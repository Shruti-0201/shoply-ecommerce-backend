import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';

// Safe user select projection that explicitly omits the password field
export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  createdAt: true,
};

// Summary product projection for single review retrieval
export const PRODUCT_SUMMARY_SELECT = {
  id: true,
  name: true,
  imageUrl: true,
};

// Interface for dynamic product rating summary
export interface ProductRatingSummary {
  productId: number;
  averageRating: number | null;
  reviewCount: number;
  ratingDistribution: {
    '1': number;
    '2': number;
    '3': number;
    '4': number;
    '5': number;
  };
}

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  // 1. CREATE REVIEW FOR PRODUCT
  async create(productId: number, userId: number, dto: CreateReviewDto) {
    // Check that product exists
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(`Product with ID ${productId} not found`);
    }

    // Check that user exists
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    // Check compound uniqueness: one review per user per product
    const existingReview = await this.prisma.review.findUnique({
      where: {
        userId_productId: {
          userId,
          productId,
        },
      },
    });
    if (existingReview) {
      throw new ConflictException(
        'You have already submitted a review for this product',
      );
    }

    try {
      return await this.prisma.review.create({
        data: {
          rating: dto.rating,
          comment: dto.comment ? dto.comment.trim() : null,
          productId,
          userId,
        },
        include: {
          user: {
            select: SAFE_USER_SELECT,
          },
        },
      });
    } catch (error: any) {
      // Prisma error code P2002: Unique constraint failed
      if (error?.code === 'P2002') {
        throw new ConflictException(
          'You have already submitted a review for this product',
        );
      }
      throw error;
    }
  }

  // 2. FIND ALL REVIEWS FOR A PRODUCT (Newest first)
  async findAllByProduct(productId: number) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(`Product with ID ${productId} not found`);
    }

    return this.prisma.review.findMany({
      where: { productId },
      include: {
        user: {
          select: SAFE_USER_SELECT,
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  // 3. FIND ONE REVIEW BY ID
  async findOne(id: number) {
    const review = await this.prisma.review.findUnique({
      where: { id },
      include: {
        user: {
          select: SAFE_USER_SELECT,
        },
        product: {
          select: PRODUCT_SUMMARY_SELECT,
        },
      },
    });

    if (!review) {
      throw new NotFoundException(`Review with ID ${id} not found`);
    }

    return review;
  }

  // 4. UPDATE REVIEW (Checks existence and ownership)
  async update(id: number, userId: number | undefined, dto: UpdateReviewDto) {
    const review = await this.prisma.review.findUnique({
      where: { id },
    });

    if (!review) {
      throw new NotFoundException(`Review with ID ${id} not found`);
    }

    // Enforce ownership: customer can only update their own review
    if (userId !== undefined && review.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to update this review',
      );
    }

    return this.prisma.review.update({
      where: { id },
      data: {
        ...(dto.rating !== undefined && { rating: dto.rating }),
        ...(dto.comment !== undefined && { comment: dto.comment.trim() }),
      },
      include: {
        user: {
          select: SAFE_USER_SELECT,
        },
      },
    });
  }

  // 5. REMOVE REVIEW (Checks existence and ownership)
  async remove(id: number, userId: number | undefined) {
    const review = await this.prisma.review.findUnique({
      where: { id },
    });

    if (!review) {
      throw new NotFoundException(`Review with ID ${id} not found`);
    }

    // Enforce ownership: customer can only delete their own review
    if (userId !== undefined && review.userId !== userId) {
      throw new ForbiddenException(
        'You do not have permission to delete this review',
      );
    }

    await this.prisma.review.delete({
      where: { id },
    });

    return {
      message: `Review with ID ${id} deleted successfully`,
    };
  }

  // 6. GET PRODUCT RATING SUMMARY (Prisma aggregation & distribution)
  async getProductRatingSummary(
    productId: number,
  ): Promise<ProductRatingSummary> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID ${productId} not found`);
    }

    const [aggregation, distributionGroups] = await Promise.all([
      this.prisma.review.aggregate({
        where: { productId },
        _avg: {
          rating: true,
        },
        _count: {
          rating: true,
        },
      }),
      this.prisma.review.groupBy({
        by: ['rating'],
        where: { productId },
        _count: {
          rating: true,
        },
      }),
    ]);

    const reviewCount = aggregation._count.rating;
    const averageRating =
      reviewCount > 0 && aggregation._avg.rating !== null
        ? Math.round(aggregation._avg.rating * 10) / 10
        : null;

    const ratingDistribution: Record<'1' | '2' | '3' | '4' | '5', number> = {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
    };

    for (const group of distributionGroups) {
      const star = String(group.rating) as '1' | '2' | '3' | '4' | '5';
      if (ratingDistribution[star] !== undefined) {
        ratingDistribution[star] = group._count.rating;
      }
    }

    return {
      productId,
      averageRating,
      reviewCount,
      ratingDistribution,
    };
  }
}
