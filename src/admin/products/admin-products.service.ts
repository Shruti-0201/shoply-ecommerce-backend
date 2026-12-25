import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateAdminProductDto } from './dto/create-admin-product.dto.js';
import { UpdateAdminProductDto } from './dto/update-admin-product.dto.js';
import {
  AdminProductSortBy,
  AdminProductSortOrder,
  QueryAdminProductsDto,
} from './dto/query-admin-products.dto.js';

@Injectable()
export class AdminProductsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create a new product in the catalog.
   * Validates pricing rules and verifies category existence.
   */
  async create(dto: CreateAdminProductDto) {
    // Pricing rule: originalPrice must not be less than price
    if (
      dto.originalPrice !== undefined &&
      dto.originalPrice !== null &&
      dto.originalPrice < dto.price
    ) {
      throw new BadRequestException('originalPrice cannot be less than price');
    }

    // Category verification if categoryId is provided
    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const category = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new BadRequestException(
          `Category with ID ${dto.categoryId} does not exist`,
        );
      }
    }

    return this.prisma.product.create({
      data: {
        name: dto.name.trim(),
        description: dto.description ? dto.description.trim() : null,
        price: dto.price,
        originalPrice:
          dto.originalPrice !== undefined ? dto.originalPrice : null,
        imageUrl: dto.imageUrl ? dto.imageUrl.trim() : null,
        stock: dto.stock ?? 0,
        categoryId: dto.categoryId ?? null,
      },
      include: {
        category: true,
      },
    });
  }

  /**
   * Paginated, searchable, filterable product retrieval for admin dashboard.
   */
  async findAll(query: QueryAdminProductsDto) {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 10;
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {};

    // Search by product name (case-insensitive substring)
    if (query.search && query.search.trim()) {
      where.name = {
        contains: query.search.trim(),
        mode: 'insensitive',
      };
    }

    // Filter by category
    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }

    // Filter by price range
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.price = {};
      if (query.minPrice !== undefined) {
        where.price.gte = query.minPrice;
      }
      if (query.maxPrice !== undefined) {
        where.price.lte = query.maxPrice;
      }
    }

    // Sorting
    const sortBy = query.sortBy || AdminProductSortBy.CREATED_AT;
    const sortOrder = query.sortOrder || AdminProductSortOrder.DESC;
    const orderBy: Prisma.ProductOrderByWithRelationInput = {
      [sortBy]: sortOrder,
    };

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          category: true,
        },
      }),
    ]);

    return {
      products,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * Get single product details by ID with category information.
   */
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

    return product;
  }

  /**
   * Update existing product information partially.
   * Preserves unmodified fields and re-validates category and pricing rules.
   */
  async update(id: number, dto: UpdateAdminProductDto) {
    const existing = await this.prisma.product.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    // Verify category if changed
    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const category = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new BadRequestException(
          `Category with ID ${dto.categoryId} does not exist`,
        );
      }
    }

    // Pricing rule check combining incoming values with existing values
    const effectivePrice =
      dto.price !== undefined ? dto.price : Number(existing.price);
    const effectiveOriginalPrice =
      dto.originalPrice !== undefined
        ? dto.originalPrice
        : existing.originalPrice !== null
          ? Number(existing.originalPrice)
          : null;

    if (
      effectiveOriginalPrice !== null &&
      effectiveOriginalPrice < effectivePrice
    ) {
      throw new BadRequestException('originalPrice cannot be less than price');
    }

    return this.prisma.product.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.description !== undefined && {
          description: dto.description ? dto.description.trim() : null,
        }),
        ...(dto.price !== undefined && { price: dto.price }),
        ...(dto.originalPrice !== undefined && {
          originalPrice: dto.originalPrice,
        }),
        ...(dto.imageUrl !== undefined && {
          imageUrl: dto.imageUrl ? dto.imageUrl.trim() : null,
        }),
        ...(dto.stock !== undefined && { stock: dto.stock }),
        ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
      },
      include: {
        category: true,
      },
    });
  }

  /**
   * Safe product deletion with database integrity safeguards.
   * Rejects deletion if product is referenced by historical orders or customer reviews.
   */
  async remove(id: number) {
    const existing = await this.prisma.product.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    // 1. Guard against cascade deletion of historical orders
    const orderItemsCount = await this.prisma.orderItem.count({
      where: { productId: id },
    });
    if (orderItemsCount > 0) {
      throw new ConflictException(
        `Cannot delete product because it is referenced in ${orderItemsCount} historical order item(s). Deletion is blocked to preserve order records.`,
      );
    }

    // 2. Guard against cascade deletion of customer reviews
    const reviewsCount = await this.prisma.review.count({
      where: { productId: id },
    });
    if (reviewsCount > 0) {
      throw new ConflictException(
        `Cannot delete product because it has ${reviewsCount} customer review(s). Deletion is blocked to preserve customer review history.`,
      );
    }

    // 3. Safe hard delete when no dependent records exist
    await this.prisma.product.delete({
      where: { id },
    });

    return {
      success: true,
      message: 'Product deleted successfully',
      id,
    };
  }
}
