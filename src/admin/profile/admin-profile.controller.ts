import {
  Body,
  Controller,
  Get,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { AdminProfileService } from './admin-profile.service.js';
import { UpdateAdminProfileDto } from './dto/update-admin-profile.dto.js';
import { ChangeAdminPasswordDto } from './dto/change-admin-password.dto.js';

@Controller('admin/profile')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminProfileController {
  constructor(private readonly adminProfileService: AdminProfileService) {}

  /**
   * GET /admin/profile
   * Retrieve the authenticated administrator's safe profile fields.
   * Admin only. Identity comes strictly from verified JWT.
   */
  @Get()
  getProfile(@CurrentUser('id') adminId: number) {
    return this.adminProfileService.getProfile(adminId);
  }

  /**
   * PATCH /admin/profile
   * Update authenticated administrator's name and/or email.
   * Admin only. Requires currentPassword when changing email.
   */
  @Patch()
  updateProfile(
    @CurrentUser('id') adminId: number,
    @Body() dto: UpdateAdminProfileDto,
  ) {
    return this.adminProfileService.updateProfile(adminId, dto);
  }

  /**
   * PATCH /admin/profile/password
   * Change authenticated administrator's password after currentPassword validation.
   * Admin only.
   */
  @Patch('password')
  changePassword(
    @CurrentUser('id') adminId: number,
    @Body() dto: ChangeAdminPasswordDto,
  ) {
    return this.adminProfileService.changePassword(adminId, dto);
  }
}
