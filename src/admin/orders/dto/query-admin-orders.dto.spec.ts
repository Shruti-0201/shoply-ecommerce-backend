import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { describe, it, expect } from 'vitest';
import { PaymentMethod } from '@prisma/client';
import { QueryAdminOrdersDto } from './query-admin-orders.dto.js';

describe('QueryAdminOrdersDto Validation', () => {
  it.each([PaymentMethod.COD, PaymentMethod.UPI, PaymentMethod.CARD])(
    'should accept valid paymentMethod %s',
    async (method) => {
      const dto = plainToInstance(QueryAdminOrdersDto, { paymentMethod: method });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    },
  );

  it.each(['STRIPE', 'RAZORPAY', 'BITCOIN'])(
    'should reject unsupported paymentMethod %s',
    async (invalidMethod) => {
      const dto = plainToInstance(QueryAdminOrdersDto, {
        paymentMethod: invalidMethod,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('paymentMethod');
    },
  );
});
