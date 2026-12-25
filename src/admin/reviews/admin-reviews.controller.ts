import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { AdminReviewsService } from './admin-reviews.service.js';
import { QueryAdminReviewsDto } from './dto/query-admin-reviews.dto.js';

@Controller('admin/reviews')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminReviewsController {
  constructor(private readonly adminReviewsService: AdminReviewsService) {}

  /**
   * GET /admin/reviews
   * Retrieve paginated customer reviews with search, rating/product filters, and sorting.
   * Admin only.
   */
  @Get()
  findAll(@Query() query: QueryAdminReviewsDto) {
    return this.adminReviewsService.findAll(query);
  }

  /**
   * GET /admin/reviews/:id
   * Retrieve detailed information for a single review by ID.
   * Admin only.
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.adminReviewsService.findOne(id);
  }

  /**
   * DELETE /admin/reviews/:id
   * Permanently delete a review and return recalculated product rating summary.
   * Admin only.
   */
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.adminReviewsService.remove(id);
  }
}
