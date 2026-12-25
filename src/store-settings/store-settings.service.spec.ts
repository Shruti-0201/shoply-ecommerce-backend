import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentMethod, Prisma, StoreSettings } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DEFAULT_STORE_SETTINGS_DATA,
  STORE_SETTINGS_SINGLETON_ID,
  StoreSettingsService,
} from './store-settings.service.js';

describe('StoreSettingsService', () => {
  let service: StoreSettingsService;
  let mockPrisma: {
    storeSettings: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };

  const baseSettings: StoreSettings = {
    id: 1,
    storeName: 'Shoply',
    supportEmail: null,
    supportPhone: null,
    storeAddress: null,
    deliveryFee: 99,
    freeDeliveryThreshold: 1000,
    enabledPaymentMethods: [
      PaymentMethod.COD,
      PaymentMethod.UPI,
      PaymentMethod.CARD,
    ],
    createdAt: new Date('2026-12-15T00:00:00.000Z'),
    updatedAt: new Date('2026-12-15T00:00:00.000Z'),
  };

  beforeEach(async () => {
    mockPrisma = {
      storeSettings: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoreSettingsService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<StoreSettingsService>(StoreSettingsService);
  });

  it('should initialize default singleton row id=1 via upsert(update: {}) when absent', async () => {
    mockPrisma.storeSettings.findUnique.mockResolvedValue(null);
    mockPrisma.storeSettings.upsert.mockResolvedValue(baseSettings);

    const result = await service.getOrCreateSettings();

    expect(mockPrisma.storeSettings.findUnique).toHaveBeenCalledWith({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
    });
    expect(mockPrisma.storeSettings.upsert).toHaveBeenCalledWith({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
      update: {},
      create: expect.objectContaining({
        id: 1,
        storeName: DEFAULT_STORE_SETTINGS_DATA.storeName,
        deliveryFee: 99,
        freeDeliveryThreshold: 1000,
        enabledPaymentMethods: [
          PaymentMethod.COD,
          PaymentMethod.UPI,
          PaymentMethod.CARD,
        ],
      }),
    });
    expect(result.id).toBe(1);
  });

  it('should never overwrite existing settings on module init or repeated reads', async () => {
    const customRow: StoreSettings = {
      ...baseSettings,
      storeName: 'Shoply Custom',
      deliveryFee: 149,
      freeDeliveryThreshold: 2000,
      enabledPaymentMethods: [PaymentMethod.UPI],
    };
    mockPrisma.storeSettings.findUnique.mockResolvedValue(customRow);

    await service.onModuleInit();
    const adminView = await service.getAdminSettings();
    const publicView = await service.getPublicSettings();

    expect(mockPrisma.storeSettings.upsert).not.toHaveBeenCalled();
    expect(adminView.id).toBe(1);
    expect(adminView.storeName).toBe('Shoply Custom');
    expect(adminView.currency).toBe('INR');

    expect(publicView).toEqual({
      storeName: 'Shoply Custom',
      supportEmail: null,
      supportPhone: null,
      storeAddress: null,
      deliveryFee: 149,
      freeDeliveryThreshold: 2000,
      enabledPaymentMethods: [PaymentMethod.UPI],
      currency: 'INR',
    });
    expect('id' in publicView).toBe(false);
    expect('createdAt' in publicView).toBe(false);
    expect('updatedAt' in publicView).toBe(false);
  });

  it('should enforce singleton upsert(id=1) when updating settings', async () => {
    mockPrisma.storeSettings.upsert.mockResolvedValue({
      ...baseSettings,
      storeName: 'Shoply Plus',
      deliveryFee: 49,
      freeDeliveryThreshold: 1500,
      enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
    });

    const result = await service.updateSettings({
      storeName: '  Shoply Plus  ',
      deliveryFee: 49,
      freeDeliveryThreshold: 1500,
      enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
    });

    expect(mockPrisma.storeSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        update: {
          storeName: 'Shoply Plus',
          deliveryFee: 49,
          freeDeliveryThreshold: 1500,
          enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
        },
      }),
    );
    expect(result.storeName).toBe('Shoply Plus');
    expect(result.deliveryFee).toBe(49);
  });

  it('should prevent disabling all payment methods or passing duplicates/negatives', async () => {
    await expect(
      service.updateSettings({ enabledPaymentMethods: [] }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateSettings({
        enabledPaymentMethods: [PaymentMethod.COD, PaymentMethod.COD],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(service.updateSettings({ deliveryFee: -5 })).rejects.toThrow(
      BadRequestException,
    );

    await expect(
      service.updateSettings({ freeDeliveryThreshold: -1 }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateSettings({ storeName: '   ' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should calculate delivery fee below threshold and free delivery at/above threshold', () => {
    const custom: StoreSettings = {
      ...baseSettings,
      deliveryFee: 149,
      freeDeliveryThreshold: 2000,
      enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
    };

    const below = service.calculateCheckoutPricing(
      new Prisma.Decimal(1999),
      PaymentMethod.UPI,
      custom,
    );
    expect(below.deliveryFee.toString()).toBe('149');
    expect(below.total.toString()).toBe('2148');

    const exact = service.calculateCheckoutPricing(
      new Prisma.Decimal(2000),
      PaymentMethod.CARD,
      custom,
    );
    expect(exact.deliveryFee.toString()).toBe('0');
    expect(exact.total.toString()).toBe('2000');

    const above = service.calculateCheckoutPricing(
      new Prisma.Decimal(3500),
      PaymentMethod.UPI,
      custom,
    );
    expect(above.deliveryFee.toString()).toBe('0');
    expect(above.total.toString()).toBe('3500');
  });

  it('should reject disabled payment methods during pricing enforcement', () => {
    const uPiOnly: StoreSettings = {
      ...baseSettings,
      enabledPaymentMethods: [PaymentMethod.UPI],
    };

    expect(() =>
      service.calculateCheckoutPricing(
        new Prisma.Decimal(500),
        PaymentMethod.COD,
        uPiOnly,
      ),
    ).toThrow(BadRequestException);
  });
});
