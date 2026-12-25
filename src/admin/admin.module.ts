import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AdminProductsController } from './products/admin-products.controller.js';
import { AdminProductsService } from './products/admin-products.service.js';
import { AdminCategoriesController } from './categories/admin-categories.controller.js';
import { AdminCategoriesService } from './categories/admin-categories.service.js';
import { AdminOrdersController } from './orders/admin-orders.controller.js';
import { AdminOrdersService } from './orders/admin-orders.service.js';
import { AdminCustomersController } from './customers/admin-customers.controller.js';
import { AdminCustomersService } from './customers/admin-customers.service.js';
import { AdminReviewsController } from './reviews/admin-reviews.controller.js';
import { AdminReviewsService } from './reviews/admin-reviews.service.js';
import { AdminProfileController } from './profile/admin-profile.controller.js';
import { AdminProfileService } from './profile/admin-profile.service.js';
import { AdminStoreSettingsController } from './settings/admin-store-settings.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { StoreSettingsModule } from '../store-settings/store-settings.module.js';

@Module({
  imports: [AuthModule, ReviewsModule, StoreSettingsModule],
  controllers: [
    AdminController,
    AdminProductsController,
    AdminCategoriesController,
    AdminOrdersController,
    AdminCustomersController,
    AdminReviewsController,
    AdminProfileController,
    AdminStoreSettingsController,
  ],
  providers: [
    AdminService,
    AdminProductsService,
    AdminCategoriesService,
    AdminOrdersService,
    AdminCustomersService,
    AdminReviewsService,
    AdminProfileService,
  ],
  exports: [
    AdminService,
    AdminProductsService,
    AdminCategoriesService,
    AdminOrdersService,
    AdminCustomersService,
    AdminReviewsService,
    AdminProfileService,
  ],
})
export class AdminModule {}
