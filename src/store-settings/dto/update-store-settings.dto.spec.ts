import { ValidationPipe } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { UpdateStoreSettingsDto } from './update-store-settings.dto.js';

describe('UpdateStoreSettingsDto Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  async function transformAndValidate(payload: Record<string, unknown>) {
    return pipe.transform(payload, {
      type: 'body',
      metatype: UpdateStoreSettingsDto,
    });
  }

  it('accepts valid store settings and normalizes strings', async () => {
    const result = (await transformAndValidate({
      storeName: '  Shoply India  ',
      supportEmail: '  Support@Shoply.IN  ',
      supportPhone: ' +91 98765-43210 ',
      storeAddress: ' 221B MG Road, Bengaluru ',
      deliveryFee: 49,
      freeDeliveryThreshold: 1500,
      enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
    })) as UpdateStoreSettingsDto;

    expect(result.storeName).toBe('Shoply India');
    expect(result.supportEmail).toBe('support@shoply.in');
    expect(result.supportPhone).toBe('+91 98765-43210');
    expect(result.storeAddress).toBe('221B MG Road, Bengaluru');
    expect(result.deliveryFee).toBe(49);
    expect(result.freeDeliveryThreshold).toBe(1500);
    expect(result.enabledPaymentMethods).toEqual([
      PaymentMethod.UPI,
      PaymentMethod.CARD,
    ]);
  });

  it('normalizes empty optional contact strings to null', async () => {
    const result = (await transformAndValidate({
      supportEmail: '   ',
      supportPhone: '',
      storeAddress: '  ',
    })) as UpdateStoreSettingsDto;

    expect(result.supportEmail).toBeNull();
    expect(result.supportPhone).toBeNull();
    expect(result.storeAddress).toBeNull();
  });

  it('rejects empty/whitespace storeName', async () => {
    await expect(
      transformAndValidate({ storeName: '   ' }),
    ).rejects.toThrow();
  });

  it('rejects invalid supportEmail and invalid supportPhone', async () => {
    await expect(
      transformAndValidate({ supportEmail: 'not-an-email' }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ supportPhone: 'invalid-phone' }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ supportPhone: '-------' }),
    ).rejects.toThrow();
  });

  it('rejects negative or non-integer deliveryFee and freeDeliveryThreshold', async () => {
    await expect(
      transformAndValidate({ deliveryFee: -1 }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ deliveryFee: 49.5 }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ freeDeliveryThreshold: -100 }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ freeDeliveryThreshold: 999.9 }),
    ).rejects.toThrow();
  });

  it('rejects empty, duplicate, or unsupported enabledPaymentMethods', async () => {
    await expect(
      transformAndValidate({ enabledPaymentMethods: [] }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({
        enabledPaymentMethods: [PaymentMethod.COD, PaymentMethod.COD],
      }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ enabledPaymentMethods: ['STRIPE'] }),
    ).rejects.toThrow();
  });

  it('rejects protected server-controlled fields such as id, createdAt, updatedAt', async () => {
    await expect(
      transformAndValidate({ id: 2, storeName: 'Shoply' }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ createdAt: new Date().toISOString() }),
    ).rejects.toThrow();
    await expect(
      transformAndValidate({ updatedAt: new Date().toISOString() }),
    ).rejects.toThrow();
  });
});
