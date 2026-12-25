import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum AdminProductSortBy {
  CREATED_AT = 'createdAt',
  PRICE = 'price',
  NAME = 'name',
  STOCK = 'stock',
}

export enum AdminProductSortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryAdminProductsDto {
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
  @IsInt({ message: 'categoryId must be an integer' })
  @Min(1, { message: 'categoryId must be at least 1' })
  categoryId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'minPrice must be a number' })
  @Min(0, { message: 'minPrice cannot be negative' })
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'maxPrice must be a number' })
  @Min(0, { message: 'maxPrice cannot be negative' })
  maxPrice?: number;

  @IsOptional()
  @IsEnum(AdminProductSortBy, {
    message: 'sortBy must be one of: createdAt, price, name, stock',
  })
  sortBy?: AdminProductSortBy = AdminProductSortBy.CREATED_AT;

  @IsOptional()
  @IsEnum(AdminProductSortOrder, {
    message: 'sortOrder must be one of: asc, desc',
  })
  sortOrder?: AdminProductSortOrder = AdminProductSortOrder.DESC;
}
