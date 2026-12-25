import { IsInt, Min } from 'class-validator';

export class CreateOrderItemDto {
  @IsInt({ message: 'productId must be an integer' })
  @Min(1, { message: 'productId must be a positive integer' })
  productId: number;

  @IsInt({ message: 'quantity must be an integer' })
  @Min(1, { message: 'quantity must be at least 1' })
  quantity: number;
}
