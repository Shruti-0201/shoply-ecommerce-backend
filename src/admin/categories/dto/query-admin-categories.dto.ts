import { IsOptional, IsString } from 'class-validator';

export class QueryAdminCategoriesDto {
  @IsOptional()
  @IsString()
  search?: string;
}
