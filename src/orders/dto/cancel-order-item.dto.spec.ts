import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, it, expect } from 'vitest';
import { CancelOrderItemDto } from './cancel-order-item.dto.js';

describe('CancelOrderItemDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validate = (payload: unknown) =>
    pipe.transform(payload, {
      type: 'body',
      metatype: CancelOrderItemDto,
    });

  it('accepts valid integer quantity and normalizes whitespace in reason', async () => {
    const result = await validate({
      quantity: 2,
      reason: '   Ordered   wrong   size   ',
    });

    expect(result).toBeInstanceOf(CancelOrderItemDto);
    expect(result.quantity).toBe(2);
    expect(result.reason).toBe('Ordered wrong size');
  });

  it('rejects non-integer, zero, negative, and non-numeric quantities', async () => {
    await expect(validate({ quantity: 0, reason: 'Valid reason' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(validate({ quantity: -1, reason: 'Valid reason' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(validate({ quantity: 1.5, reason: 'Valid reason' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(validate({ quantity: '2', reason: 'Valid reason' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects empty, too short, and overly long reasons', async () => {
    await expect(validate({ quantity: 1, reason: '   ' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(validate({ quantity: 1, reason: 'ab' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(validate({ quantity: 1, reason: 'x'.repeat(501) })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects unexpected properties through strict ValidationPipe', async () => {
    await expect(
      validate({
        quantity: 1,
        reason: 'Valid reason',
        price: 1,
        userId: 99,
        status: 'CANCELLED',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
