import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, PaymentMethod, Prisma, Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Stage 7.11B Customer Order Cancellation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const customer1Email = 'stage711b.customer1@example.com';
  const customer2Email = 'stage711b.customer2@example.com';
  const adminEmail = 'stage711b.admin@example.com';
  const testPassword = 'Stage711BPass123!';

  let customer1Id: number;
  let customer2Id: number;
  let adminId: number;
  let customer1Token: string;
  let customer2Token: string;
  let adminToken: string;

  let testProductId: number;
  const createdOrderIds: number[] = [];

  async function placeIsolatedOrder(token: string, quantity = 2) {
    const res = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerName: 'Stage 7.11B Buyer',
        customerPhone: '9876543210',
        customerEmail: customer1Email,
        shippingAddress: '88 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        paymentMethod: PaymentMethod.COD,
        items: [{ productId: testProductId, quantity }],
      })
      .expect(201);

    createdOrderIds.push(res.body.id);
    return res.body;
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

    // Clean any leftovers from prior aborted test runs
    const staleUsers = await prisma.user.findMany({
      where: { email: { in: [customer1Email, customer2Email, adminEmail] } },
    });
    const staleIds = staleUsers.map((u) => u.id);
    if (staleIds.length > 0) {
      await prisma.order.deleteMany({ where: { userId: { in: staleIds } } });
      await prisma.user.deleteMany({ where: { id: { in: staleIds } } });
    }

    const c1Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.11B Customer One',
        email: customer1Email,
        password: testPassword,
      })
      .expect(201);
    customer1Id = c1Reg.body.user.id;
    customer1Token = c1Reg.body.accessToken;

    const c2Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.11B Customer Two',
        email: customer2Email,
        password: testPassword,
      })
      .expect(201);
    customer2Id = c2Reg.body.user.id;
    customer2Token = c2Reg.body.accessToken;

    const adminHash = await bcrypt.hash(testPassword, 10);
    const admin = await prisma.user.create({
      data: {
        name: 'Stage 7.11B Admin',
        email: adminEmail,
        password: adminHash,
        role: Role.ADMIN,
      },
    });
    adminId = admin.id;
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password: testPassword })
      .expect(200);
    adminToken = adminLogin.body.accessToken;

    const prod = await prisma.product.create({
      data: {
        name: 'Stage 7.11B Isolated Item',
        price: new Prisma.Decimal(450),
        stock: 100,
      },
    });
    testProductId = prod.id;
  });

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await prisma.order.deleteMany({
        where: { id: { in: createdOrderIds } },
      });
    }
    await prisma.order.deleteMany({
      where: { userId: { in: [customer1Id, customer2Id].filter(Boolean) } },
    });
    if (testProductId) {
      await prisma.product.deleteMany({
        where: { id: testProductId },
      });
    }
    await prisma.user.deleteMany({
      where: {
        id: { in: [customer1Id, customer2Id, adminId].filter(Boolean) },
      },
    });
    await app.close();
  });

  it('rejects unauthenticated cancellation, missing orders, and cross-customer access (401/404)', async () => {
    const c1Order = await placeIsolatedOrder(customer1Token, 1);

    await request(app.getHttpServer())
      .patch(`/orders/${c1Order.id}/cancel`)
      .send({ reason: 'Unauthenticated' })
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/orders/${c1Order.id}/cancel`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ reason: 'Cross customer attempt' })
      .expect(404);

    await request(app.getHttpServer())
      .patch('/orders/99999999/cancel')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'Nonexistent order' })
      .expect(404);
  });

  it.each([
    OrderStatus.PENDING,
    OrderStatus.CONFIRMED,
    OrderStatus.PROCESSING,
  ])(
    'allows customer to cancel own %s order, restores stock once, preserves financials, and records customer history',
    async (targetStatus) => {
      const stockBeforeOrder = (
        await prisma.product.findUnique({ where: { id: testProductId } })
      )!.stock;

      const order = await placeIsolatedOrder(customer1Token, 3);
      expect(
        (await prisma.product.findUnique({ where: { id: testProductId } }))
          ?.stock,
      ).toBe(stockBeforeOrder - 3);

      if (
        targetStatus === OrderStatus.CONFIRMED ||
        targetStatus === OrderStatus.PROCESSING
      ) {
        await request(app.getHttpServer())
          .patch(`/admin/orders/${order.id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: OrderStatus.CONFIRMED })
          .expect(200);
      }
      if (targetStatus === OrderStatus.PROCESSING) {
        await request(app.getHttpServer())
          .patch(`/admin/orders/${order.id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: OrderStatus.PROCESSING })
          .expect(200);
      }

      const cancelRes = await request(app.getHttpServer())
        .patch(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: '  Changed   my mind before delivery  ' })
        .expect(200);

      expect(cancelRes.body.status).toBe(OrderStatus.CANCELLED);
      expect(cancelRes.body.cancellationReason).toBe(
        'Changed my mind before delivery',
      );
      expect(cancelRes.body.isStockRestored).toBe(true);
      expect(cancelRes.body.cancelledAt).toBeDefined();
      expect(cancelRes.body.cancelledByUserId).toBe(customer1Id);
      expect(cancelRes.body.userId).toBe(customer1Id);
      expect(Number(cancelRes.body.subtotal)).toBe(Number(order.subtotal));
      expect(Number(cancelRes.body.deliveryFee)).toBe(Number(order.deliveryFee));
      expect(Number(cancelRes.body.total)).toBe(Number(order.total));
      expect(cancelRes.body.paymentMethod).toBe(order.paymentMethod);
      expect(cancelRes.body.paymentStatus).toBe(order.paymentStatus);
      expect(cancelRes.body.items).toHaveLength(1);

      // Stock restored back to stockBeforeOrder
      expect(
        (await prisma.product.findUnique({ where: { id: testProductId } }))
          ?.stock,
      ).toBe(stockBeforeOrder);

      // Repeated cancellation attempt by customer must be rejected and NOT increment stock again
      await request(app.getHttpServer())
        .patch(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: 'Duplicate cancel attempt' })
        .expect(400);

      expect(
        (await prisma.product.findUnique({ where: { id: testProductId } }))
          ?.stock,
      ).toBe(stockBeforeOrder);

      // Admin details & audit history clearly reflect customer-initiated cancellation
      const adminDetail = await request(app.getHttpServer())
        .get(`/admin/orders/${order.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(adminDetail.body.status).toBe(OrderStatus.CANCELLED);
      expect(adminDetail.body.isStockRestored).toBe(true);
      expect(adminDetail.body.cancelledByUser).toMatchObject({
        id: customer1Id,
        email: customer1Email,
        role: Role.CUSTOMER,
      });

      const historyRes = await request(app.getHttpServer())
        .get(`/admin/orders/${order.id}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const lastEntry = historyRes.body[historyRes.body.length - 1];
      expect(lastEntry.previousStatus).toBe(targetStatus);
      expect(lastEntry.newStatus).toBe(OrderStatus.CANCELLED);
      expect(lastEntry.reason).toBe('Changed my mind before delivery');
      expect(lastEntry.changedBy).toMatchObject({
        id: customer1Id,
        email: customer1Email,
        role: Role.CUSTOMER,
      });
    },
  );

  it('rejects cancellation for SHIPPED and DELIVERED orders without modifying stock', async () => {
    const order = await placeIsolatedOrder(customer1Token, 2);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.PROCESSING })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.SHIPPED })
      .expect(200);

    const stockWhenShipped = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )?.stock;

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'Too late after shipping' })
      .expect(400);

    expect(
      (await prisma.product.findUnique({ where: { id: testProductId } }))
        ?.stock,
    ).toBe(stockWhenShipped);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.DELIVERED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'Too late after delivery' })
      .expect(400);

    expect(
      (await prisma.product.findUnique({ where: { id: testProductId } }))
        ?.stock,
    ).toBe(stockWhenShipped);
  });

  it('rejects invalid reasons and unexpected body properties', async () => {
    const order = await placeIsolatedOrder(customer1Token, 1);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: '   ' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'ab' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'x'.repeat(501) })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        reason: 'Valid reason',
        status: 'DELIVERED',
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        reason: 'Valid reason',
        isStockRestored: false,
        cancelledByUserId: adminId,
      })
      .expect(400);
  });

  it('prevents double stock restoration under concurrent customer and admin cancellation', async () => {
    const stockBaseline = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )!.stock;
    const order = await placeIsolatedOrder(customer1Token, 4);

    const [custRes, adminRes] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: 'Customer concurrent cancel' }),
      request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Admin concurrent cancel',
        }),
    ]);

    const okStatuses = [custRes.status, adminRes.status].filter(
      (s) => s === 200,
    );
    expect(okStatuses.length).toBeGreaterThanOrEqual(1);
    expect(
      (await prisma.product.findUnique({ where: { id: testProductId } }))
        ?.stock,
    ).toBe(stockBaseline);
  });

  it('prevents cancellation from overriding a concurrent transition to SHIPPED', async () => {
    const order = await placeIsolatedOrder(customer1Token, 2);
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.PROCESSING })
      .expect(200);

    const stockBeforeRace = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )!.stock;

    await Promise.all([
      request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.SHIPPED }),
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: 'Customer racing shipment' }),
    ]);

    const finalOrder = await prisma.order.findUnique({
      where: { id: order.id },
    });
    const finalStock = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )!.stock;

    if (finalOrder?.status === OrderStatus.SHIPPED) {
      expect(finalOrder.isStockRestored).toBe(false);
      expect(finalStock).toBe(stockBeforeRace);
    } else {
      expect(finalOrder?.status).toBe(OrderStatus.CANCELLED);
      expect(finalOrder?.isStockRestored).toBe(true);
      expect(finalStock).toBe(stockBeforeRace + 2);
    }
  });
});
