import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { AdminCategoriesService } from './admin-categories.service.js';
import { CreateAdminCategoryDto } from './dto/create-admin-category.dto.js';
import { UpdateAdminCategoryDto } from './dto/update-admin-category.dto.js';
import { QueryAdminCategoriesDto } from './dto/query-admin-categories.dto.js';

@Controller('admin/categories')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminCategoriesController {
  constructor(
    private readonly adminCategoriesService: AdminCategoriesService,
  ) {}

  /**
   * GET /admin/categories
   * List all categories with product counts and optional search. Admin only.
   */
  @Get()
  findAll(@Query() query: QueryAdminCategoriesDto) {
    return this.adminCategoriesService.findAll(query);
  }

  /**
   * GET /admin/categories/:id
   * Get single category details by ID with assigned products. Admin only.
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.adminCategoriesService.findOne(id);
  }

  /**
   * POST /admin/categories
   * Create a new product category. Admin only.
   */
  @Post()
  create(@Body() dto: CreateAdminCategoryDto) {
    return this.adminCategoriesService.create(dto);
  }

  /**
   * PATCH /admin/categories/:id
   * Update category name or description. Admin only.
   */
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAdminCategoryDto,
  ) {
    return this.adminCategoriesService.update(id, dto);
  }

  /**
   * DELETE /admin/categories/:id
   * Safely delete category if no assigned products exist. Admin only.
   */
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.adminCategoriesService.remove(id);
  }
}
