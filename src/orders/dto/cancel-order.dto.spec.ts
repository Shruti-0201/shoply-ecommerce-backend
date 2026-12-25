import { ValidationPipe } from '@nestjs/common';
import { CancelOrderDto } from './cancel-order.dto.js';

describe('CancelOrderDto Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  async function transformAndValidate(payload: Record<string, unknown>) {
    return pipe.transform(payload, {
      type: 'body',
      metatype: CancelOrderDto,
    });
  }

  it('trims whitespace and collapses repeated internal spaces on reason', async () => {
    const result = (await transformAndValidate({
      reason: '   Ordered    wrong   size   by mistake   ',
    })) as CancelOrderDto;

    expect(result.reason).toBe('Ordered wrong size by mistake');
  });

  it('rejects empty, short (<3 chars), too long (>500 chars), and non-string reasons', async () => {
    await expect(transformAndValidate({ reason: '' })).rejects.toThrow();
    await expect(transformAndValidate({ reason: '   ' })).rejects.toThrow();
    await expect(transformAndValidate({ reason: 'ab' })).rejects.toThrow();
    await expect(
      transformAndValidate({ reason: 'x'.repeat(501) }),
    ).rejects.toThrow();
    await expect(transformAndValidate({ reason: 123 })).rejects.toThrow();
  });

  it('rejects unexpected fields such as status, userId, isStockRestored, cancelledAt, and cancelledByUserId', async () => {
    await expect(
      transformAndValidate({ reason: 'Changed mind', status: 'CANCELLED' }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ reason: 'Changed mind', userId: 1 }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ reason: 'Changed mind', isStockRestored: false }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({
        reason: 'Changed mind',
        cancelledAt: new Date().toISOString(),
      }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ reason: 'Changed mind', cancelledByUserId: 99 }),
    ).rejects.toThrow();
  });
});
