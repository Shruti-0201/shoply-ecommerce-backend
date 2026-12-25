import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaymentMethod } from '@prisma/client';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeOptionalString(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeOptionalEmail(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toLowerCase();
  return trimmed === '' ? null : trimmed;
}

export class UpdateStoreSettingsDto {
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString({ message: 'Store name must be a string' })
  @IsNotEmpty({ message: 'Store name cannot be empty' })
  @MaxLength(120, { message: 'Store name cannot exceed 120 characters' })
  storeName?: string;

  @IsOptional()
  @Transform(({ value }) => normalizeOptionalEmail(value))
  @IsEmail({}, { message: 'Support email must be a valid email address' })
  @MaxLength(160, { message: 'Support email cannot exceed 160 characters' })
  supportEmail?: string | null;

  @IsOptional()
  @Transform(({ value }) => normalizeOptionalString(value))
  @IsString({ message: 'Support phone must be a string' })
  @Matches(/^(?=.*\d)[0-9+\-\s()]{7,20}$/, {
    message:
      'Support phone must be 7 to 20 characters and contain valid phone digits',
  })
  supportPhone?: string | null;

  @IsOptional()
  @Transform(({ value }) => normalizeOptionalString(value))
  @IsString({ message: 'Store address must be a string' })
  @MaxLength(300, { message: 'Store address cannot exceed 300 characters' })
  storeAddress?: string | null;

  @IsOptional()
  @IsInt({ message: 'Delivery fee must be a whole integer' })
  @Min(0, { message: 'Delivery fee must be a non-negative integer' })
  @Max(100000, { message: 'Delivery fee cannot exceed 100000' })
  deliveryFee?: number;

  @IsOptional()
  @IsInt({ message: 'Free delivery threshold must be a whole integer' })
  @Min(0, {
    message: 'Free delivery threshold must be a non-negative integer',
  })
  @Max(1000000, {
    message: 'Free delivery threshold cannot exceed 1000000',
  })
  freeDeliveryThreshold?: number;

  @IsOptional()
  @IsArray({ message: 'Enabled payment methods must be an array' })
  @ArrayMinSize(1, {
    message: 'At least one payment method must remain enabled',
  })
  @ArrayUnique({ message: 'Duplicate payment methods are not allowed' })
  @IsEnum(PaymentMethod, {
    each: true,
    message: 'Each payment method must be one of: COD, UPI, CARD',
  })
  enabledPaymentMethods?: PaymentMethod[];
}
