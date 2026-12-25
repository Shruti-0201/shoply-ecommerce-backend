import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateOrderCustomerNameDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString({ message: 'Customer name must be a string' })
  @IsNotEmpty({ message: 'Customer name cannot be empty' })
  @MinLength(2, {
    message: 'Customer name must be at least 2 characters long',
  })
  @MaxLength(100, {
    message: 'Customer name cannot exceed 100 characters',
  })
  customerName: string;
}
