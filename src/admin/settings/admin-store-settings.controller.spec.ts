import {
  ForbiddenException,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { PaymentMethod } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { StoreSettingsController } from '../../store-settings/store-settings.controller.js';
import { StoreSettingsService } from '../../store-settings/store-settings.service.js';
import { AdminStoreSettingsController } from './admin-store-settings.controller.js';

describe('Admin & Public StoreSettings Controllers RBAC', () => {
  let app: INestApplication;
  let mockService: {
    getAdminSettings: ReturnType<typeof vi.fn>;
    updateSettings: ReturnType<typeof vi.fn>;
    getPublicSettings: ReturnType<typeof vi.fn>;
  };

  let mockAuthMode: 'admin' | 'customer' | 'none' = 'admin';

  beforeEach(async () => {
    mockService = {
      getAdminSettings: vi.fn().mockResolvedValue({
        id: 1,
        storeName: 'Shoply',
        supportEmail: null,
        supportPhone: null,
        storeAddress: null,
        deliveryFee: 99,
        freeDeliveryThreshold: 1000,
        enabledPaymentMethods: [PaymentMethod.COD, PaymentMethod.UPI, PaymentMethod.CARD],
        currency: 'INR',
        createdAt: new Date('2026-12-15T00:00:00.000Z'),
        updatedAt: new Date('2026-12-15T00:00:00.000Z'),
      }),
      updateSettings: vi.fn().mockResolvedValue({
        id: 1,
        storeName: 'Shoply Express',
        supportEmail: 'help@shoply.com',
        supportPhone: '+91 9876543210',
        storeAddress: 'Bengaluru',
        deliveryFee: 49,
        freeDeliveryThreshold: 1500,
        enabledPaymentMethods: [PaymentMethod.UPI],
        currency: 'INR',
        createdAt: new Date('2026-12-15T00:00:00.000Z'),
        updatedAt: new Date('2026-12-15T01:00:00.000Z'),
      }),
      getPublicSettings: vi.fn().mockResolvedValue({
        storeName: 'Shoply',
        supportEmail: null,
        supportPhone: null,
        storeAddress: null,
        deliveryFee: 99,
        freeDeliveryThreshold: 1000,
        enabledPaymentMethods: [PaymentMethod.COD, PaymentMethod.UPI, PaymentMethod.CARD],
        currency: 'INR',
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AdminStoreSettingsController, StoreSettingsController],
      providers: [
        {
          provide: StoreSettingsService,
          useValue: mockService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: () => {
          if (mockAuthMode === 'none') {
            throw new UnauthorizedException();
          }
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({
        canActivate: () => {
          if (mockAuthMode !== 'admin') {
            throw new ForbiddenException('Admin role required');
          }
          return true;
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('allows public GET /store/settings without authentication', async () => {
    mockAuthMode = 'none';
    const res = await request(app.getHttpServer())
      .get('/store/settings')
      .expect(200);

    expect(res.body.storeName).toBe('Shoply');
    expect(res.body.currency).toBe('INR');
    expect(res.body.id).toBeUndefined();
  });

  it('rejects unauthenticated requests to admin settings endpoints with 401', async () => {
    mockAuthMode = 'none';
    await request(app.getHttpServer()).get('/admin/settings/store').expect(401);
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .send({ storeName: 'Test' })
      .expect(401);
  });

  it('rejects CUSTOMER requests to admin settings endpoints with 403', async () => {
    mockAuthMode = 'customer';
    await request(app.getHttpServer()).get('/admin/settings/store').expect(403);
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .send({ storeName: 'Test' })
      .expect(403);
  });

  it('allows ADMIN GET and PATCH /admin/settings/store and rejects forbidden fields', async () => {
    mockAuthMode = 'admin';
    const getRes = await request(app.getHttpServer())
      .get('/admin/settings/store')
      .expect(200);
    expect(getRes.body.id).toBe(1);

    const patchRes = await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .send({
        storeName: 'Shoply Express',
        deliveryFee: 49,
        freeDeliveryThreshold: 1500,
        enabledPaymentMethods: [PaymentMethod.UPI],
      })
      .expect(200);
    expect(patchRes.body.deliveryFee).toBe(49);

    // Reject id modification attempt
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .send({ id: 99 })
      .expect(400);
  });
});
