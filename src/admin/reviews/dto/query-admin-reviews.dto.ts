import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum AdminReviewSortBy {
  CREATED_AT = 'createdAt',
  RATING = 'rating',
}

export enum AdminReviewSortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryAdminReviewsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page must be an integer' })
  @Min(1, { message: 'page must be at least 1' })
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer' })
  @Min(1, { message: 'limit must be at least 1' })
  @Max(100, { message: 'limit cannot exceed 100' })
  limit?: number = 10;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'rating must be an integer' })
  @Min(1, { message: 'rating must be between 1 and 5' })
  @Max(5, { message: 'rating must be between 1 and 5' })
  rating?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'productId must be an integer' })
  @Min(1, { message: 'productId must be at least 1' })
  productId?: number;

  @IsOptional()
  @IsEnum(AdminReviewSortBy, {
    message: 'sortBy must be one of: createdAt, rating',
  })
  sortBy?: AdminReviewSortBy = AdminReviewSortBy.CREATED_AT;

  @IsOptional()
  @IsEnum(AdminReviewSortOrder, {
    message: 'sortOrder must be one of: asc, desc',
  })
  sortOrder?: AdminReviewSortOrder = AdminReviewSortOrder.DESC;
}
