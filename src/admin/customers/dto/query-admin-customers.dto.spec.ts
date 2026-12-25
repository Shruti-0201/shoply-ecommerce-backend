import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { describe, it, expect } from 'vitest';
import {
  AdminCustomerHasOrdersFilter,
  AdminCustomerSortBy,
  AdminCustomerSortOrder,
  QueryAdminCustomersDto,
} from './query-admin-customers.dto.js';

describe('QueryAdminCustomersDto Validation', () => {
  it('should accept empty query with defaults', async () => {
    const dto = plainToInstance(QueryAdminCustomersDto, {});
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(10);
    expect(dto.hasOrders).toBe(AdminCustomerHasOrdersFilter.ALL);
    expect(dto.sortBy).toBe(AdminCustomerSortBy.CREATED_AT);
    expect(dto.sortOrder).toBe(AdminCustomerSortOrder.DESC);
  });

  it('should accept valid pagination, search, filter, and sort params', async () => {
    const dto = plainToInstance(QueryAdminCustomersDto, {
      page: '2',
      limit: '25',
      search: 'alice',
      hasOrders: AdminCustomerHasOrdersFilter.WITH_ORDERS,
      sortBy: AdminCustomerSortBy.TOTAL_SPENT,
      sortOrder: AdminCustomerSortOrder.ASC,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(25);
  });

  it('should reject limit > 100 or page < 1', async () => {
    const overLimit = plainToInstance(QueryAdminCustomersDto, { limit: 101 });
    expect((await validate(overLimit)).length).toBeGreaterThan(0);

    const zeroPage = plainToInstance(QueryAdminCustomersDto, { page: 0 });
    expect((await validate(zeroPage)).length).toBeGreaterThan(0);
  });

  it('should reject invalid hasOrders, sortBy, and sortOrder values', async () => {
    const invalidFilter = plainToInstance(QueryAdminCustomersDto, {
      hasOrders: 'SOME',
    });
    expect((await validate(invalidFilter)).length).toBeGreaterThan(0);

    const invalidSortBy = plainToInstance(QueryAdminCustomersDto, {
      sortBy: 'password',
    });
    expect((await validate(invalidSortBy)).length).toBeGreaterThan(0);

    const invalidSortOrder = plainToInstance(QueryAdminCustomersDto, {
      sortOrder: 'random',
    });
    expect((await validate(invalidSortOrder)).length).toBeGreaterThan(0);
  });
});
