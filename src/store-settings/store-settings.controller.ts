import { Controller, Get } from '@nestjs/common';
import { StoreSettingsService } from './store-settings.service.js';

@Controller('store/settings')
export class StoreSettingsController {
  constructor(private readonly storeSettingsService: StoreSettingsService) {}

  /**
   * GET /store/settings
   * Public endpoint returning storefront display, delivery, and payment settings.
   */
  @Get()
  getPublicSettings() {
    return this.storeSettingsService.getPublicSettings();
  }
}
