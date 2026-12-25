import { ValidationPipe } from '@nestjs/common';
import { UpdateOrderCustomerNameDto } from './update-order-customer-name.dto.js';

describe('UpdateOrderCustomerNameDto Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  async function transformAndValidate(payload: Record<string, unknown>) {
    return pipe.transform(payload, {
      type: 'body',
      metatype: UpdateOrderCustomerNameDto,
    });
  }

  it('trims whitespace and collapses internal repeated spaces cleanly', async () => {
    const result = (await transformAndValidate({
      customerName: '   Riya    Marie   Sharma   ',
    })) as UpdateOrderCustomerNameDto;

    expect(result.customerName).toBe('Riya Marie Sharma');
  });

  it('rejects empty, whitespace-only, too short, too long, and non-string names', async () => {
    await expect(transformAndValidate({ customerName: '' })).rejects.toThrow();
    await expect(
      transformAndValidate({ customerName: '    ' }),
    ).rejects.toThrow();
    await expect(transformAndValidate({ customerName: 'A' })).rejects.toThrow();
    await expect(
      transformAndValidate({ customerName: 'A'.repeat(101) }),
    ).rejects.toThrow();
    await expect(transformAndValidate({ customerName: 12345 })).rejects.toThrow();
  });

  it('rejects unexpected fields such as status, userId, deliveryFee, or total', async () => {
    await expect(
      transformAndValidate({
        customerName: 'Riya Sharma',
        status: 'DELIVERED',
      }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({
        customerName: 'Riya Sharma',
        userId: 99,
      }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({
        customerName: 'Riya Sharma',
        total: 0,
      }),
    ).rejects.toThrow();
  });
});
