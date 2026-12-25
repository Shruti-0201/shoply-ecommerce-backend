import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  // CREATE PRODUCT
  async create(dto: CreateProductDto) {
    return this.prisma.product.create({
      data: {
        name: dto.name,
        description: dto.description,
        price: dto.price,
        imageUrl: dto.imageUrl,
        stock: dto.stock ?? 0,
        categoryId: dto.categoryId,
      },
      include: {
        category: true,
      },
    });
  }

  // GET ALL PRODUCTS (Includes aggregated ratings without N+1 queries)
  async findAll() {
    const [products, ratingStats] = await Promise.all([
      this.prisma.product.findMany({
        include: {
          category: true,
        },
        orderBy: {
          id: 'asc',
        },
      }),
      this.prisma.review.groupBy({
        by: ['productId'],
        _avg: {
          rating: true,
        },
        _count: {
          rating: true,
        },
      }),
    ]);

    const statsMap = new Map<
      number,
      { averageRating: number | null; reviewCount: number }
    >();

    for (const stat of ratingStats) {
      const count = stat._count.rating;
      const avg =
        count > 0 && stat._avg.rating !== null
          ? Math.round(stat._avg.rating * 10) / 10
          : null;
      statsMap.set(stat.productId, { averageRating: avg, reviewCount: count });
    }

    return products.map((product) => {
      const stats = statsMap.get(product.id) || {
        averageRating: null,
        reviewCount: 0,
      };
      return {
        ...product,
        averageRating: stats.averageRating,
        reviewCount: stats.reviewCount,
      };
    });
  }

  // GET SINGLE PRODUCT (Includes rating summary)
  async findOne(id: number) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
      },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    const [aggregation, distributionGroups] = await Promise.all([
      this.prisma.review.aggregate({
        where: { productId: id },
        _avg: {
          rating: true,
        },
        _count: {
          rating: true,
        },
      }),
      this.prisma.review.groupBy({
        by: ['rating'],
        where: { productId: id },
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
      ...product,
      averageRating,
      reviewCount,
      ratingSummary: {
        productId: id,
        averageRating,
        reviewCount,
        ratingDistribution,
      },
    };
  }

  // UPDATE PRODUCT
  async update(id: number, dto: UpdateProductDto) {
    await this.findOne(id);

    return this.prisma.product.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        price: dto.price,
        imageUrl: dto.imageUrl,
        stock: dto.stock,
        categoryId: dto.categoryId,
      },
      include: {
        category: true,
      },
    });
  }

  // DELETE PRODUCT
  async remove(id: number) {
    await this.findOne(id);

    return this.prisma.product.delete({
      where: { id },
    });
  }
}