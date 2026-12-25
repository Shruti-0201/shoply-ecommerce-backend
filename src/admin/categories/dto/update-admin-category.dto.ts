import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateAdminCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Category name must be at least 2 characters' })
  @MaxLength(100, { message: 'Category name cannot exceed 100 characters' })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Category description cannot exceed 500 characters' })
  description?: string;
}
