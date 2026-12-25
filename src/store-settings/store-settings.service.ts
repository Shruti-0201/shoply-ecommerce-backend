import {
  BadRequestException,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { PaymentMethod, Prisma, StoreSettings } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto.js';

export const STORE_SETTINGS_SINGLETON_ID = 1;
export const STORE_CURRENCY = 'INR' as const;

export const DEFAULT_STORE_SETTINGS_DATA = {
  id: STORE_SETTINGS_SINGLETON_ID,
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
  ] as PaymentMethod[],
};

export interface PublicStoreSettingsResponse {
  storeName: string;
  supportEmail: string | null;
  supportPhone: string | null;
  storeAddress: string | null;
  deliveryFee: number;
  freeDeliveryThreshold: number;
  enabledPaymentMethods: PaymentMethod[];
  currency: typeof STORE_CURRENCY;
}

export interface AdminStoreSettingsResponse extends PublicStoreSettingsResponse {
  id: number;
  createdAt: Date;
  updatedAt: Date;
}

export type StoreSettingsPrismaClient =
  | PrismaService
  | Prisma.TransactionClient;

@Injectable()
export class StoreSettingsService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    if (
      typeof this.prisma?.storeSettings?.findUnique !== 'function' ||
      typeof this.prisma?.storeSettings?.upsert !== 'function'
    ) {
      return;
    }
    await this.getOrCreateSettings();
  }

  /**
   * Fetch the singleton StoreSettings row (id = 1), or safely initialize it
   * idempotently if absent without ever overwriting existing configuration.
   */
  async getOrCreateSettings(
    db: StoreSettingsPrismaClient = this.prisma,
  ): Promise<StoreSettings> {
    const existing = await db.storeSettings.findUnique({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
    });

    if (existing) {
      return existing;
    }

    return db.storeSettings.upsert({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
      update: {},
      create: {
        id: DEFAULT_STORE_SETTINGS_DATA.id,
        storeName: DEFAULT_STORE_SETTINGS_DATA.storeName,
        supportEmail: DEFAULT_STORE_SETTINGS_DATA.supportEmail,
        supportPhone: DEFAULT_STORE_SETTINGS_DATA.supportPhone,
        storeAddress: DEFAULT_STORE_SETTINGS_DATA.storeAddress,
        deliveryFee: DEFAULT_STORE_SETTINGS_DATA.deliveryFee,
        freeDeliveryThreshold: DEFAULT_STORE_SETTINGS_DATA.freeDeliveryThreshold,
        enabledPaymentMethods: [
          ...DEFAULT_STORE_SETTINGS_DATA.enabledPaymentMethods,
        ],
      },
    });
  }

  async getAdminSettings(): Promise<AdminStoreSettingsResponse> {
    const settings = await this.getOrCreateSettings();
    return this.toAdminResponse(settings);
  }

  async getPublicSettings(): Promise<PublicStoreSettingsResponse> {
    const settings = await this.getOrCreateSettings();
    return this.toPublicResponse(settings);
  }

  async updateSettings(
    dto: UpdateStoreSettingsDto,
  ): Promise<AdminStoreSettingsResponse> {
    const updateData: Prisma.StoreSettingsUpdateInput = {};

    if (dto.storeName !== undefined) {
      const trimmedName = dto.storeName.trim();
      if (!trimmedName) {
        throw new BadRequestException('Store name cannot be empty');
      }
      updateData.storeName = trimmedName;
    }

    if (dto.supportEmail !== undefined) {
      updateData.supportEmail =
        dto.supportEmail === null ? null : dto.supportEmail.trim().toLowerCase() || null;
    }

    if (dto.supportPhone !== undefined) {
      updateData.supportPhone =
        dto.supportPhone === null ? null : dto.supportPhone.trim() || null;
    }

    if (dto.storeAddress !== undefined) {
      updateData.storeAddress =
        dto.storeAddress === null ? null : dto.storeAddress.trim() || null;
    }

    if (dto.deliveryFee !== undefined) {
      this.assertNonNegativeInteger(dto.deliveryFee, 'Delivery fee');
      updateData.deliveryFee = dto.deliveryFee;
    }

    if (dto.freeDeliveryThreshold !== undefined) {
      this.assertNonNegativeInteger(
        dto.freeDeliveryThreshold,
        'Free delivery threshold',
      );
      updateData.freeDeliveryThreshold = dto.freeDeliveryThreshold;
    }

    if (dto.enabledPaymentMethods !== undefined) {
      const validatedMethods = this.validatePaymentMethodsList(
        dto.enabledPaymentMethods,
      );
      updateData.enabledPaymentMethods = validatedMethods;
    }

    const updated = await this.prisma.storeSettings.upsert({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
      update: updateData,
      create: {
        id: DEFAULT_STORE_SETTINGS_DATA.id,
        storeName:
          typeof updateData.storeName === 'string'
            ? updateData.storeName
            : DEFAULT_STORE_SETTINGS_DATA.storeName,
        supportEmail:
          updateData.supportEmail !== undefined
            ? (updateData.supportEmail as string | null)
            : DEFAULT_STORE_SETTINGS_DATA.supportEmail,
        supportPhone:
          updateData.supportPhone !== undefined
            ? (updateData.supportPhone as string | null)
            : DEFAULT_STORE_SETTINGS_DATA.supportPhone,
        storeAddress:
          updateData.storeAddress !== undefined
            ? (updateData.storeAddress as string | null)
            : DEFAULT_STORE_SETTINGS_DATA.storeAddress,
        deliveryFee:
          typeof updateData.deliveryFee === 'number'
            ? updateData.deliveryFee
            : DEFAULT_STORE_SETTINGS_DATA.deliveryFee,
        freeDeliveryThreshold:
          typeof updateData.freeDeliveryThreshold === 'number'
            ? updateData.freeDeliveryThreshold
            : DEFAULT_STORE_SETTINGS_DATA.freeDeliveryThreshold,
        enabledPaymentMethods: Array.isArray(updateData.enabledPaymentMethods)
          ? [...updateData.enabledPaymentMethods]
          : [...DEFAULT_STORE_SETTINGS_DATA.enabledPaymentMethods],
      },
    });

    return this.toAdminResponse(updated);
  }

  /**
   * Enforce payment method availability and compute backend-authoritative
   * delivery fee and grand total from StoreSettings.
   */
  calculateCheckoutPricing(
    subtotal: Prisma.Decimal,
    paymentMethod: PaymentMethod,
    settings: Pick<
      StoreSettings,
      'deliveryFee' | 'freeDeliveryThreshold' | 'enabledPaymentMethods'
    >,
  ): { deliveryFee: Prisma.Decimal; total: Prisma.Decimal } {
    const enabledMethods = settings.enabledPaymentMethods || [];
    if (enabledMethods.length === 0) {
      throw new BadRequestException(
        'No payment methods are currently enabled in store settings',
      );
    }

    if (!enabledMethods.includes(paymentMethod)) {
      throw new BadRequestException(
        `Payment method "${paymentMethod}" is currently disabled. Enabled payment methods: ${enabledMethods.join(', ')}`,
      );
    }

    this.assertNonNegativeInteger(settings.deliveryFee, 'Delivery fee');
    this.assertNonNegativeInteger(
      settings.freeDeliveryThreshold,
      'Free delivery threshold',
    );

    const threshold = new Prisma.Decimal(settings.freeDeliveryThreshold);
    const deliveryFee = subtotal.gte(threshold)
      ? new Prisma.Decimal(0)
      : new Prisma.Decimal(settings.deliveryFee);

    const total = subtotal.add(deliveryFee);
    return { deliveryFee, total };
  }

  private assertNonNegativeInteger(value: number, label: string): void {
    if (!Number.isInteger(value) || value < 0) {
      throw new BadRequestException(`${label} must be a non-negative integer`);
    }
  }

  private validatePaymentMethodsList(
    methods: PaymentMethod[],
  ): PaymentMethod[] {
    if (!Array.isArray(methods) || methods.length === 0) {
      throw new BadRequestException(
        'At least one payment method must remain enabled',
      );
    }

    const validValues = new Set<string>(Object.values(PaymentMethod));
    const seen = new Set<PaymentMethod>();

    for (const method of methods) {
      if (!validValues.has(method)) {
        throw new BadRequestException(
          `Unsupported payment method "${String(method)}". Supported values: COD, UPI, CARD`,
        );
      }
      if (seen.has(method)) {
        throw new BadRequestException(
          `Duplicate payment method "${method}" is not allowed`,
        );
      }
      seen.add(method);
    }

    return Array.from(seen);
  }

  private toPublicResponse(
    settings: StoreSettings,
  ): PublicStoreSettingsResponse {
    return {
      storeName: settings.storeName,
      supportEmail: settings.supportEmail ?? null,
      supportPhone: settings.supportPhone ?? null,
      storeAddress: settings.storeAddress ?? null,
      deliveryFee: settings.deliveryFee,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      enabledPaymentMethods: [...settings.enabledPaymentMethods],
      currency: STORE_CURRENCY,
    };
  }

  private toAdminResponse(settings: StoreSettings): AdminStoreSettingsResponse {
    return {
      id: settings.id,
      ...this.toPublicResponse(settings),
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt,
    };
  }
}
