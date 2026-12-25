import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CancelOrderItemDto {
  @IsInt({ message: 'Cancellation quantity must be an integer.' })
  @Min(1, { message: 'Cancellation quantity must be at least 1.' })
  quantity: number;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString({ message: 'Cancellation reason must be a string' })
  @IsNotEmpty({
    message: 'A cancellation reason is required when cancelling an order item.',
  })
  @MinLength(3, {
    message: 'Cancellation reason must be at least 3 characters long.',
  })
  @MaxLength(500, {
    message: 'Cancellation reason cannot exceed 500 characters.',
  })
  reason: string;
}
