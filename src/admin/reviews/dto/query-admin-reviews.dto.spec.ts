import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { describe, it, expect } from 'vitest';
import {
  AdminReviewSortBy,
  AdminReviewSortOrder,
  QueryAdminReviewsDto,
} from './query-admin-reviews.dto.js';

describe('QueryAdminReviewsDto Validation', () => {
  it('should accept empty query with defaults', async () => {
    const dto = plainToInstance(QueryAdminReviewsDto, {});
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(10);
    expect(dto.sortBy).toBe(AdminReviewSortBy.CREATED_AT);
    expect(dto.sortOrder).toBe(AdminReviewSortOrder.DESC);
  });

  it('should accept valid pagination, search, rating, productId, and sort params', async () => {
    const dto = plainToInstance(QueryAdminReviewsDto, {
      page: '2',
      limit: '20',
      search: 'headphones',
      rating: '5',
      productId: '4',
      sortBy: AdminReviewSortBy.RATING,
      sortOrder: AdminReviewSortOrder.ASC,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(20);
    expect(dto.rating).toBe(5);
    expect(dto.productId).toBe(4);
  });

  it('should reject out-of-range rating, page, limit, or productId', async () => {
    const ratingLow = plainToInstance(QueryAdminReviewsDto, { rating: 0 });
    expect((await validate(ratingLow)).length).toBeGreaterThan(0);

    const ratingHigh = plainToInstance(QueryAdminReviewsDto, { rating: 6 });
    expect((await validate(ratingHigh)).length).toBeGreaterThan(0);

    const invalidLimit = plainToInstance(QueryAdminReviewsDto, { limit: 101 });
    expect((await validate(invalidLimit)).length).toBeGreaterThan(0);

    const invalidPage = plainToInstance(QueryAdminReviewsDto, { page: 0 });
    expect((await validate(invalidPage)).length).toBeGreaterThan(0);

    const invalidProduct = plainToInstance(QueryAdminReviewsDto, {
      productId: 0,
    });
    expect((await validate(invalidProduct)).length).toBeGreaterThan(0);
  });

  it('should reject invalid sortBy and sortOrder values', async () => {
    const invalidSortBy = plainToInstance(QueryAdminReviewsDto, {
      sortBy: 'password',
    });
    expect((await validate(invalidSortBy)).length).toBeGreaterThan(0);

    const invalidSortOrder = plainToInstance(QueryAdminReviewsDto, {
      sortOrder: 'random',
    });
    expect((await validate(invalidSortOrder)).length).toBeGreaterThan(0);
  });
});
