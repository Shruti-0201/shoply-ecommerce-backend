import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { OrderStatus } from '@prisma/client';

export class UpdateOrderStatusDto {
  @IsNotEmpty({ message: 'Order status is required' })
  @IsEnum(OrderStatus, {
    message:
      'status must be a valid OrderStatus (PENDING, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED)',
  })
  status: OrderStatus;

  @IsOptional()
  @IsString({ message: 'Reason must be a string' })
  reason?: string;
}
