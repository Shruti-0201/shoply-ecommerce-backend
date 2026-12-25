import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, PaymentMethod, Prisma, Role, StoreSettings } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { STORE_SETTINGS_SINGLETON_ID } from '../src/store-settings/store-settings.service.js';

describe('Stage 7.9D Store & Delivery Settings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let originalSettings: StoreSettings;
  let testAdminId: number;
  let testCustomerId: number;
  let adminToken: string;
  let customerToken: string;
  let productBelowId: number;
  let productExactId: number;
  const createdProductIds: number[] = [];

  const testAdminEmail = 'stage79d.admin@example.com';
  const testCustomerEmail = 'stage79d.customer@example.com';

  const baseShippingPayload = {
    customerName: 'Stage79D Test Buyer',
    customerPhone: '9876543210',
    customerEmail: 'stage79d.customer@example.com',
    shippingAddress: '100 MG Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560001',
  };

  async function restoreOriginalSettings() {
    if (!originalSettings) return;
    await prisma.storeSettings.upsert({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
      update: {
        storeName: originalSettings.storeName,
        supportEmail: originalSettings.supportEmail,
        supportPhone: originalSettings.supportPhone,
        storeAddress: originalSettings.storeAddress,
        deliveryFee: originalSettings.deliveryFee,
        freeDeliveryThreshold: originalSettings.freeDeliveryThreshold,
        enabledPaymentMethods: [...originalSettings.enabledPaymentMethods],
      },
      create: {
        id: STORE_SETTINGS_SINGLETON_ID,
        storeName: originalSettings.storeName,
        supportEmail: originalSettings.supportEmail,
        supportPhone: originalSettings.supportPhone,
        storeAddress: originalSettings.storeAddress,
        deliveryFee: originalSettings.deliveryFee,
        freeDeliveryThreshold: originalSettings.freeDeliveryThreshold,
        enabledPaymentMethods: [...originalSettings.enabledPaymentMethods],
      },
    });
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    // Snapshot existing singleton settings so tests always leave real settings untouched
    const existing = await prisma.storeSettings.findUnique({
      where: { id: STORE_SETTINGS_SINGLETON_ID },
    });
    if (!existing) {
      throw new Error('Default StoreSettings record (id=1) was not initialized');
    }
    originalSettings = {
      ...existing,
      enabledPaymentMethods: [...existing.enabledPaymentMethods],
    };

    // Clean leftover test accounts from prior aborted runs
    const staleUsers = await prisma.user.findMany({
      where: { email: { in: [testAdminEmail, testCustomerEmail] } },
    });
    const staleIds = staleUsers.map((u) => u.id);
    if (staleIds.length > 0) {
      await prisma.order.deleteMany({ where: { userId: { in: staleIds } } });
      await prisma.user.deleteMany({ where: { id: { in: staleIds } } });
    }

    const hash = await bcrypt.hash('Stage79DPass123!', 10);
    const adminUser = await prisma.user.create({
      data: {
        name: 'Stage 7.9D Test Admin',
        email: testAdminEmail,
        password: hash,
        role: Role.ADMIN,
      },
    });
    testAdminId = adminUser.id;
    adminToken = jwtService.sign({
      sub: testAdminId,
      email: adminUser.email,
      name: adminUser.name,
      role: Role.ADMIN,
    });

    const customerUser = await prisma.user.create({
      data: {
        name: 'Stage 7.9D Test Customer',
        email: testCustomerEmail,
        password: hash,
        role: Role.CUSTOMER,
      },
    });
    testCustomerId = customerUser.id;
    customerToken = jwtService.sign({
      sub: testCustomerId,
      email: customerUser.email,
      name: customerUser.name,
      role: Role.CUSTOMER,
    });

    const pBelow = await prisma.product.create({
      data: {
        name: 'Stage 7.9D Headset',
        price: new Prisma.Decimal(1500),
        stock: 20,
      },
    });
    productBelowId = pBelow.id;
    createdProductIds.push(pBelow.id);

    const pExact = await prisma.product.create({
      data: {
        name: 'Stage 7.9D Monitor',
        price: new Prisma.Decimal(2000),
        stock: 20,
      },
    });
    productExactId = pExact.id;
    createdProductIds.push(pExact.id);
  });

  afterAll(async () => {
    await restoreOriginalSettings();
    await prisma.order.deleteMany({
      where: { userId: { in: [testAdminId, testCustomerId] } },
    });
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [testAdminId, testCustomerId] } },
    });
    await app.close();
  });

  it('verifies singleton initialization and exactly one StoreSettings record in PostgreSQL', async () => {
    const allRows = await prisma.storeSettings.findMany();
    expect(allRows).toHaveLength(1);
    expect(allRows[0].id).toBe(1);
  });

  it('enforces RBAC on /admin/settings/store and allows public GET /store/settings', async () => {
    await request(app.getHttpServer()).get('/admin/settings/store').expect(401);
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .send({ storeName: 'Unauthorized' })
      .expect(401);

    await request(app.getHttpServer())
      .get('/admin/settings/store')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ storeName: 'Forbidden' })
      .expect(403);

    const adminRes = await request(app.getHttpServer())
      .get('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminRes.body.id).toBe(1);
    expect(adminRes.body.currency).toBe('INR');

    const publicRes = await request(app.getHttpServer())
      .get('/store/settings')
      .expect(200);
    expect(publicRes.body.storeName).toBe(originalSettings.storeName);
    expect(publicRes.body.deliveryFee).toBe(originalSettings.deliveryFee);
    expect(publicRes.body.freeDeliveryThreshold).toBe(
      originalSettings.freeDeliveryThreshold,
    );
    expect(publicRes.body.enabledPaymentMethods).toEqual(
      originalSettings.enabledPaymentMethods,
    );
    expect(publicRes.body.currency).toBe('INR');
    expect(publicRes.body.id).toBeUndefined();
    expect(publicRes.body.createdAt).toBeUndefined();
    expect(publicRes.body.updatedAt).toBeUndefined();
  });

  it('validates invalid DTO fields, protected fields, duplicates, and empty payment methods', async () => {
    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ storeName: '   ' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ supportEmail: 'invalid-email' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ supportPhone: 'bad-phone!' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliveryFee: -10 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ freeDeliveryThreshold: 120.5 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabledPaymentMethods: [] })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabledPaymentMethods: [PaymentMethod.COD, PaymentMethod.COD] })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/settings/store')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ id: 2, storeName: 'Cannot Change ID' })
      .expect(400);
  });

  it('applies updated delivery settings, enforces enabled payment methods, blocks total tampering, preserves historical orders, and keeps cancellation stock restoration intact', async () => {
    try {
      // 1. Update StoreSettings to custom rules: fee=149, threshold=2000, payment=[UPI, CARD]
      const patchRes = await request(app.getHttpServer())
        .patch('/admin/settings/store')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          storeName: 'Shoply Stage79D',
          supportEmail: 'support@shoply-test.example.com',
          supportPhone: '+91 9876543210',
          storeAddress: '100 Commerce Ave',
          deliveryFee: 149,
          freeDeliveryThreshold: 2000,
          enabledPaymentMethods: [PaymentMethod.UPI, PaymentMethod.CARD],
        })
        .expect(200);

      expect(patchRes.body.deliveryFee).toBe(149);
      expect(patchRes.body.freeDeliveryThreshold).toBe(2000);
      expect(patchRes.body.enabledPaymentMethods).toEqual([
        PaymentMethod.UPI,
        PaymentMethod.CARD,
      ]);

      // Public endpoint reflects update immediately
      const pubRes = await request(app.getHttpServer())
        .get('/store/settings')
        .expect(200);
      expect(pubRes.body.deliveryFee).toBe(149);
      expect(pubRes.body.freeDeliveryThreshold).toBe(2000);
      expect(pubRes.body.enabledPaymentMethods).toEqual([
        PaymentMethod.UPI,
        PaymentMethod.CARD,
      ]);

      // 2. Disabled payment method (COD) is rejected with 400 and stock is untouched
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          ...baseShippingPayload,
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: productBelowId, quantity: 1 }],
        })
        .expect(400);

      const stockAfterRejectedCod = await prisma.product.findUnique({
        where: { id: productBelowId },
      });
      expect(stockAfterRejectedCod?.stock).toBe(20);

      // 3. Tampered deliveryFee / total in POST /orders is rejected by ValidationPipe
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          ...baseShippingPayload,
          paymentMethod: PaymentMethod.UPI,
          deliveryFee: 0,
          total: 1,
          items: [{ productId: productBelowId, quantity: 1 }],
        })
        .expect(400);

      // 4. Order below threshold (1500 < 2000) receives configured 149 fee (total 1649)
      const orderBelowRes = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          ...baseShippingPayload,
          paymentMethod: PaymentMethod.UPI,
          items: [{ productId: productBelowId, quantity: 1 }],
        })
        .expect(201);

      expect(Number(orderBelowRes.body.subtotal)).toBe(1500);
      expect(Number(orderBelowRes.body.deliveryFee)).toBe(149);
      expect(Number(orderBelowRes.body.total)).toBe(1649);
      expect(orderBelowRes.body.paymentStatus).toBe('PENDING');

      // 5. Order at exact threshold (2000 >= 2000) receives free delivery (0 fee, total 2000)
      const orderExactRes = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          ...baseShippingPayload,
          paymentMethod: PaymentMethod.CARD,
          items: [{ productId: productExactId, quantity: 1 }],
        })
        .expect(201);

      expect(Number(orderExactRes.body.subtotal)).toBe(2000);
      expect(Number(orderExactRes.body.deliveryFee)).toBe(0);
      expect(Number(orderExactRes.body.total)).toBe(2000);

      // 6. Updating StoreSettings again must NOT mutate previously created historical orders
      await request(app.getHttpServer())
        .patch('/admin/settings/store')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          deliveryFee: 299,
          freeDeliveryThreshold: 5000,
        })
        .expect(200);

      const persistedBelowOrder = await prisma.order.findUnique({
        where: { id: orderBelowRes.body.id },
      });
      expect(Number(persistedBelowOrder?.deliveryFee)).toBe(149);
      expect(Number(persistedBelowOrder?.total)).toBe(1649);

      // 7. Existing order cancellation and stock restoration continue working intact
      const stockBeforeCancel = await prisma.product.findUnique({
        where: { id: productBelowId },
      });
      expect(stockBeforeCancel?.stock).toBe(19);

      const cancelRes = await request(app.getHttpServer())
        .patch(`/admin/orders/${orderBelowRes.body.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Stage 7.9D cancellation verification',
        })
        .expect(200);

      expect(cancelRes.body.status).toBe(OrderStatus.CANCELLED);
      expect(cancelRes.body.isStockRestored).toBe(true);

      const stockAfterCancel = await prisma.product.findUnique({
        where: { id: productBelowId },
      });
      expect(stockAfterCancel?.stock).toBe(20);
    } finally {
      await restoreOriginalSettings();
    }
  });
});
