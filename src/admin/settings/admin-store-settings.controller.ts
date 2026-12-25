import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { UpdateStoreSettingsDto } from '../../store-settings/dto/update-store-settings.dto.js';
import { StoreSettingsService } from '../../store-settings/store-settings.service.js';

@Controller('admin/settings/store')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminStoreSettingsController {
  constructor(private readonly storeSettingsService: StoreSettingsService) {}

  /**
   * GET /admin/settings/store
   * Return the singleton store & delivery configuration.
   */
  @Get()
  getStoreSettings() {
    return this.storeSettingsService.getAdminSettings();
  }

  /**
   * PATCH /admin/settings/store
   * Update store, delivery, or payment method settings.
   */
  @Patch()
  updateStoreSettings(@Body() dto: UpdateStoreSettingsDto) {
    return this.storeSettingsService.updateSettings(dto);
  }
}
