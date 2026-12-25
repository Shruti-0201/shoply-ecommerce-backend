import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateReviewDto } from './create-review.dto.js';
import { UpdateReviewDto } from './update-review.dto.js';

describe('Review DTO Validation', () => {
  describe('CreateReviewDto', () => {
    it('should validate successfully for valid rating (1 to 5) and comment', async () => {
      const dto = plainToInstance(CreateReviewDto, {
        rating: 5,
        comment: 'Excellent product!',
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should validate successfully for valid rating without optional comment', async () => {
      const dto = plainToInstance(CreateReviewDto, { rating: 1 });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should reject rating 0 (below minimum 1)', async () => {
      const dto = plainToInstance(CreateReviewDto, { rating: 0 });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('min');
    });

    it('should reject rating 6 (above maximum 5)', async () => {
      const dto = plainToInstance(CreateReviewDto, { rating: 6 });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('max');
    });

    it('should reject non-integer decimal ratings (e.g., 3.5)', async () => {
      const dto = plainToInstance(CreateReviewDto, { rating: 3.5 });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('isInt');
    });

    it('should reject non-integer string ratings', async () => {
      const dto = plainToInstance(CreateReviewDto, { rating: 'five' as any });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints).toHaveProperty('isInt');
    });
  });

  describe('UpdateReviewDto', () => {
    it('should accept empty payload because all fields are optional', async () => {
      const dto = plainToInstance(UpdateReviewDto, {});
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should accept valid updated rating and comment', async () => {
      const dto = plainToInstance(UpdateReviewDto, {
        rating: 3,
        comment: 'Average product',
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should reject updated rating < 1 or > 5 or non-integer', async () => {
      const tooLow = plainToInstance(UpdateReviewDto, { rating: 0 });
      expect((await validate(tooLow)).length).toBeGreaterThan(0);

      const tooHigh = plainToInstance(UpdateReviewDto, { rating: 7 });
      expect((await validate(tooHigh)).length).toBeGreaterThan(0);

      const notInt = plainToInstance(UpdateReviewDto, { rating: 4.2 });
      expect((await validate(notInt)).length).toBeGreaterThan(0);
    });
  });
});
