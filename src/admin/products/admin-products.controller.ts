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
import { AdminProductsService } from './admin-products.service.js';
import { CreateAdminProductDto } from './dto/create-admin-product.dto.js';
import { UpdateAdminProductDto } from './dto/update-admin-product.dto.js';
import { QueryAdminProductsDto } from './dto/query-admin-products.dto.js';

@Controller('admin/products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminProductsController {
  constructor(private readonly adminProductsService: AdminProductsService) {}

  /**
   * POST /admin/products
   * Create a new product record. Admin only.
   */
  @Post()
  create(@Body() dto: CreateAdminProductDto) {
    return this.adminProductsService.create(dto);
  }

  /**
   * GET /admin/products
   * Paginated, searchable, and filterable product catalog listing. Admin only.
   */
  @Get()
  findAll(@Query() query: QueryAdminProductsDto) {
    return this.adminProductsService.findAll(query);
  }

  /**
   * GET /admin/products/:id
   * Get single product details by ID. Admin only.
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.adminProductsService.findOne(id);
  }

  /**
   * PATCH /admin/products/:id
   * Partially update product properties. Admin only.
   */
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAdminProductDto,
  ) {
    return this.adminProductsService.update(id, dto);
  }

  /**
   * DELETE /admin/products/:id
   * Safely delete product if no dependent order items or reviews exist. Admin only.
   */
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.adminProductsService.remove(id);
  }
}
