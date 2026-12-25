import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ReviewsService } from './reviews.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    email?: string;
    [key: string]: any;
  };
}

@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  // 1. GET ALL REVIEWS FOR A PRODUCT (Public)
  @Get('products/:productId')
  findAllByProduct(@Param('productId', ParseIntPipe) productId: number) {
    return this.reviewsService.findAllByProduct(productId);
  }

  // 2. GET PRODUCT RATING SUMMARY (Public)
  @Get('products/:productId/summary')
  getProductRatingSummary(
    @Param('productId', ParseIntPipe) productId: number,
  ) {
    return this.reviewsService.getProductRatingSummary(productId);
  }

  // 3. GET SINGLE REVIEW BY ID (Public)
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.reviewsService.findOne(id);
  }

  // 4. CREATE REVIEW FOR PRODUCT (Protected: Requires Authenticated Customer Session)
  @Post('products/:productId')
  @UseGuards(JwtAuthGuard)
  create(
    @Param('productId', ParseIntPipe) productId: number,
    @Body() dto: CreateReviewDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    if (!user || !user.id) {
      throw new UnauthorizedException(
        'Authentication required to submit a review. User identity must be verified via an authenticated session.',
      );
    }
    return this.reviewsService.create(productId, user.id, dto);
  }

  // 5. UPDATE REVIEW (Protected: Customer can only update their own review)
  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateReviewDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    if (!user || !user.id) {
      throw new UnauthorizedException(
        'Authentication required to update a review. User identity must be verified via an authenticated session.',
      );
    }
    return this.reviewsService.update(id, user.id, dto);
  }

  // 6. DELETE REVIEW (Protected: Customer can only delete their own review)
  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    if (!user || !user.id) {
      throw new UnauthorizedException(
        'Authentication required to delete a review. User identity must be verified via an authenticated session.',
      );
    }
    return this.reviewsService.remove(id, user.id);
  }
}
