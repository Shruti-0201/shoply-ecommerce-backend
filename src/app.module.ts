import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { PrismaModule } from './prisma/prisma.module.js';
import { ProductsModule } from './products/products.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { AuthModule } from './auth/auth.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { AdminModule } from './admin/admin.module.js';
import { StoreSettingsModule } from './store-settings/store-settings.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

const configuredEnvFile = process.env.SHOPLY_ENV_FILE || '.env';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: configuredEnvFile,
      validate: (config: Record<string, unknown>) => {
        if (configuredEnvFile === '.env.test') {
          const rawDbUrl = String(config.DATABASE_URL || '');
          const dbName = rawDbUrl
            ? new URL(rawDbUrl).pathname.replace(/^\//, '')
            : '';
          if (dbName !== 'shoply_qa') {
            throw new Error(
              `AppModule safety guard: SHOPLY_ENV_FILE=.env.test must connect to shoply_qa, found "${dbName}".`,
            );
          }
        }
        return config;
      },
    }),
    PrismaModule,
    ProductsModule,
    CategoriesModule,
    ReviewsModule,
    AuthModule,
    OrdersModule,
    AdminModule,
    StoreSettingsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
