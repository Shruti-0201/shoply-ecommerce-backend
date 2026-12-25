import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateAdminCategoryDto } from './dto/create-admin-category.dto.js';
import { UpdateAdminCategoryDto } from './dto/update-admin-category.dto.js';
import { QueryAdminCategoriesDto } from './dto/query-admin-categories.dto.js';

@Injectable()
export class AdminCategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /admin/categories
   * List all categories with product counts and optional name search.
   */
  async findAll(query?: QueryAdminCategoriesDto) {
    const whereClause: any = {};

    if (query?.search && query.search.trim().length > 0) {
      whereClause.name = {
        contains: query.search.trim(),
        mode: 'insensitive',
      };
    }

    return this.prisma.category.findMany({
      where: whereClause,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
      orderBy: {
        id: 'asc',
      },
    });
  }

  /**
   * GET /admin/categories/:id
   * Get single category details by ID, including assigned products.
   */
  async findOne(id: number) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        products: {
          select: {
            id: true,
            name: true,
            price: true,
            stock: true,
            imageUrl: true,
          },
        },
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    if (!category) {
      throw new NotFoundException(`Category with ID ${id} not found`);
    }

    return category;
  }

  /**
   * POST /admin/categories
   * Create a new category with unique name validation (case-insensitive).
   */
  async create(dto: CreateAdminCategoryDto) {
    const trimmedName = dto.name.trim();

    // Prevent duplicate category names case-insensitively
    const existing = await this.prisma.category.findFirst({
      where: {
        name: {
          equals: trimmedName,
          mode: 'insensitive',
        },
      },
    });

    if (existing) {
      throw new ConflictException(
        `Category with name "${trimmedName}" already exists`,
      );
    }

    return this.prisma.category.create({
      data: {
        name: trimmedName,
        description: dto.description?.trim() || null,
      },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });
  }

  /**
   * PATCH /admin/categories/:id
   * Partially update category properties (name, description) with uniqueness check.
   */
  async update(id: number, dto: UpdateAdminCategoryDto) {
    await this.findOne(id);

    const updateData: any = {};

    if (dto.name !== undefined) {
      const trimmedName = dto.name.trim();

      // Check duplicate name excluding current record
      const duplicate = await this.prisma.category.findFirst({
        where: {
          name: {
            equals: trimmedName,
            mode: 'insensitive',
          },
          NOT: {
            id,
          },
        },
      });

      if (duplicate) {
        throw new ConflictException(
          `Category with name "${trimmedName}" already exists`,
        );
      }

      updateData.name = trimmedName;
    }

    if (dto.description !== undefined) {
      updateData.description = dto.description?.trim() || null;
    }

    return this.prisma.category.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });
  }

  /**
   * DELETE /admin/categories/:id
   * Safe category deletion: blocks deletion if any products are assigned.
   */
  async remove(id: number) {
    const category = await this.findOne(id);

    // Check if products exist in this category
    const productCount = await this.prisma.product.count({
      where: { categoryId: id },
    });

    if (productCount > 0) {
      throw new ConflictException(
        `Cannot delete category "${category.name}" because it contains ${productCount} assigned product(s). Please reassign or delete the products first.`,
      );
    }

    await this.prisma.category.delete({
      where: { id },
    });

    return {
      success: true,
      message: `Category "${category.name}" deleted successfully`,
      id,
    };
  }
}
