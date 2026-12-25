import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaymentMethod } from '@prisma/client';
import { CreateOrderItemDto } from './create-order-item.dto.js';

export class CreateOrderDto {
  @IsString({ message: 'Customer name must be a string' })
  @IsNotEmpty({ message: 'Customer name cannot be empty' })
  customerName: string;

  @IsString({ message: 'Customer phone must be a string' })
  @IsNotEmpty({ message: 'Customer phone cannot be empty' })
  @Matches(/^(?:\+91|0)?[6-9]\d{9}$/, {
    message: 'Customer phone must be a valid 10-digit Indian mobile number',
  })
  customerPhone: string;

  @IsEmail({}, { message: 'Customer email must be a valid email address' })
  @IsNotEmpty({ message: 'Customer email cannot be empty' })
  customerEmail: string;

  @IsString({ message: 'Shipping address must be a string' })
  @IsNotEmpty({ message: 'Shipping address cannot be empty' })
  shippingAddress: string;

  @IsOptional()
  @IsString({ message: 'Apartment must be a string' })
  apartment?: string;

  @IsString({ message: 'City must be a string' })
  @IsNotEmpty({ message: 'City cannot be empty' })
  city: string;

  @IsString({ message: 'State must be a string' })
  @IsNotEmpty({ message: 'State cannot be empty' })
  state: string;

  @IsString({ message: 'Pincode must be a string' })
  @IsNotEmpty({ message: 'Pincode cannot be empty' })
  @Matches(/^[1-9][0-9]{5}$/, {
    message: 'Pincode must be a valid 6-digit Indian postal code',
  })
  pincode: string;

  @IsEnum(PaymentMethod, {
    message: 'Payment method must be one of: COD, UPI, CARD',
  })
  paymentMethod: PaymentMethod;

  @IsArray({ message: 'Items must be an array' })
  @ArrayMinSize(1, { message: 'Order must contain at least one item' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];
}
