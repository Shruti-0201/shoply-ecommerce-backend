import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';

export enum AdminOrderSortBy {
  CREATED_AT = 'createdAt',
  TOTAL = 'total',
}

export enum AdminOrderSortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryAdminOrdersDto {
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
  @IsEnum(OrderStatus, {
    message:
      'status must be a valid OrderStatus (PENDING, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED)',
  })
  status?: OrderStatus;

  @IsOptional()
  @IsEnum(PaymentStatus, {
    message:
      'paymentStatus must be a valid PaymentStatus (PENDING, PAID, FAILED, REFUNDED)',
  })
  paymentStatus?: PaymentStatus;

  @IsOptional()
  @IsEnum(PaymentMethod, {
    message:
      'paymentMethod must be a valid PaymentMethod (COD, UPI, CARD)',
  })
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsEnum(AdminOrderSortBy, {
    message: 'sortBy must be either createdAt or total',
  })
  sortBy?: AdminOrderSortBy = AdminOrderSortBy.CREATED_AT;

  @IsOptional()
  @IsEnum(AdminOrderSortOrder, {
    message: 'sortOrder must be either asc or desc',
  })
  sortOrder?: AdminOrderSortOrder = AdminOrderSortOrder.DESC;
}
