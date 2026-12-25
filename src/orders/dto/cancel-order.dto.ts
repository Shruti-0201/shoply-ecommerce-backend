import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class CancelOrderDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString({ message: 'Cancellation reason must be a string' })
  @IsNotEmpty({
    message: 'A cancellation reason is required when cancelling an order.',
  })
  @MinLength(3, {
    message: 'Cancellation reason must be at least 3 characters long.',
  })
  @MaxLength(500, {
    message: 'Cancellation reason cannot exceed 500 characters.',
  })
  reason: string;
}
