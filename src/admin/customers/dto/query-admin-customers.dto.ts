import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum AdminCustomerHasOrdersFilter {
  ALL = 'ALL',
  WITH_ORDERS = 'WITH_ORDERS',
  NO_ORDERS = 'NO_ORDERS',
}

export enum AdminCustomerSortBy {
  CREATED_AT = 'createdAt',
  NAME = 'name',
  ORDER_COUNT = 'orderCount',
  TOTAL_SPENT = 'totalSpent',
}

export enum AdminCustomerSortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export class QueryAdminCustomersDto {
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
  @IsEnum(AdminCustomerHasOrdersFilter, {
    message: 'hasOrders must be one of: ALL, WITH_ORDERS, NO_ORDERS',
  })
  hasOrders?: AdminCustomerHasOrdersFilter = AdminCustomerHasOrdersFilter.ALL;

  @IsOptional()
  @IsEnum(AdminCustomerSortBy, {
    message: 'sortBy must be one of: createdAt, name, orderCount, totalSpent',
  })
  sortBy?: AdminCustomerSortBy = AdminCustomerSortBy.CREATED_AT;

  @IsOptional()
  @IsEnum(AdminCustomerSortOrder, {
    message: 'sortOrder must be one of: asc, desc',
  })
  sortOrder?: AdminCustomerSortOrder = AdminCustomerSortOrder.DESC;
}
