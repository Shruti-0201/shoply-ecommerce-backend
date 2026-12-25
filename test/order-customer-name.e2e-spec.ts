import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, PaymentMethod, Prisma, Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Stage 7.10B Order Customer Name Editing (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const customer1Email = 'stage710b.customer1@example.com';
  const customer2Email = 'stage710b.customer2@example.com';
  const adminEmail = 'stage710b.admin@example.com';
  const testPassword = 'Stage710BPass123!';

  let customer1Id: number;
  let customer2Id: number;
  let adminId: number;
  let customer1Token: string;
  let customer2Token: string;
  let adminToken: string;

  let testProductId: number;
  const createdOrderIds: number[] = [];

  async function placeIsolatedOrder(
    token: string,
    recipientName = 'Initial Recipient',
  ) {
    const res = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerName: recipientName,
        customerPhone: '9876543210',
        customerEmail: customer1Email,
        shippingAddress: '42 Residency Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        paymentMethod: PaymentMethod.COD,
        items: [{ productId: testProductId, quantity: 1 }],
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

    // Clean any stale leftovers from prior aborted test runs
    const staleUsers = await prisma.user.findMany({
      where: { email: { in: [customer1Email, customer2Email, adminEmail] } },
    });
    const staleIds = staleUsers.map((u) => u.id);
    if (staleIds.length > 0) {
      await prisma.order.deleteMany({ where: { userId: { in: staleIds } } });
      await prisma.user.deleteMany({ where: { id: { in: staleIds } } });
    }

    // Create isolated Customer 1
    const c1Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Account Owner One',
        email: customer1Email,
        password: testPassword,
      })
      .expect(201);
    customer1Id = c1Reg.body.user.id;
    customer1Token = c1Reg.body.accessToken;

    // Create isolated Customer 2
    const c2Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Account Owner Two',
        email: customer2Email,
        password: testPassword,
      })
      .expect(201);
    customer2Id = c2Reg.body.user.id;
    customer2Token = c2Reg.body.accessToken;

    // Create isolated ADMIN
    const adminHash = await bcrypt.hash(testPassword, 10);
    const admin = await prisma.user.create({
      data: {
        name: 'Stage 7.10B Support Admin',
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

    // Create isolated product with ample stock
    const prod = await prisma.product.create({
      data: {
        name: 'Stage 7.10B Test Product',
        price: new Prisma.Decimal(500),
        stock: 50,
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

  it('rejects unauthenticated requests and non-admin access to admin name endpoint', async () => {
    const order = await placeIsolatedOrder(customer1Token);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .send({ customerName: 'No Auth' })
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/customer-name`)
      .send({ customerName: 'No Auth' })
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Customer On Admin Route' })
      .expect(403);
  });

  it('allows customer to edit own PENDING and CONFIRMED order, logs audit history, and leaves User.name/totals/items/stock untouched', async () => {
    const order = await placeIsolatedOrder(customer1Token, 'Original Name');
    const stockBefore = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )?.stock;

    // 1. Edit while PENDING (also verifying whitespace trim + internal space collapse)
    const patchPending = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: '   Priya    Nair   ' })
      .expect(200);

    expect(patchPending.body.customerName).toBe('Priya Nair');
    expect(patchPending.body.userId).toBe(customer1Id);
    expect(Number(patchPending.body.subtotal)).toBe(Number(order.subtotal));
    expect(Number(patchPending.body.deliveryFee)).toBe(Number(order.deliveryFee));
    expect(Number(patchPending.body.total)).toBe(Number(order.total));
    expect(patchPending.body.paymentMethod).toBe(order.paymentMethod);
    expect(patchPending.body.paymentStatus).toBe(order.paymentStatus);
    expect(patchPending.body.items).toHaveLength(1);
    expect(patchPending.body.nameEditHistory).toHaveLength(1);
    expect(patchPending.body.nameEditHistory[0]).toMatchObject({
      previousName: 'Original Name',
      newName: 'Priya Nair',
      changedByUser: {
        id: customer1Id,
        name: 'Account Owner One',
        email: customer1Email,
        role: Role.CUSTOMER,
      },
    });
    expect(patchPending.body.nameEditHistory[0].changedByUser.password).toBeUndefined();

    // Verify User.name and product stock remained unchanged
    const owner = await prisma.user.findUnique({ where: { id: customer1Id } });
    expect(owner?.name).toBe('Account Owner One');
    const stockAfter = (
      await prisma.product.findUnique({ where: { id: testProductId } })
    )?.stock;
    expect(stockAfter).toBe(stockBefore);

    // 2. Advance order to CONFIRMED, then edit again as customer
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);

    const patchConfirmed = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Priya K Nair' })
      .expect(200);

    expect(patchConfirmed.body.customerName).toBe('Priya K Nair');
    expect(patchConfirmed.body.nameEditHistory).toHaveLength(2);

    // 3. Admin edits the CONFIRMED order via /admin/orders/:id/customer-name
    const adminPatch = await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Priya Karthik Nair' })
      .expect(200);

    expect(adminPatch.body.customerName).toBe('Priya Karthik Nair');
    expect(adminPatch.body.nameEditHistory).toHaveLength(3);
    expect(adminPatch.body.nameEditHistory[2].changedByUser).toMatchObject({
      id: adminId,
      email: adminEmail,
      role: Role.ADMIN,
    });
    // Ensure OrderStatusHistory did NOT record name edits (only CREATED + CONFIRMED)
    expect(adminPatch.body.statusHistory).toHaveLength(2);

    // 4. Verify nameEditHistory is exposed cleanly in GET /orders/:id, GET /orders/my-orders, GET /admin/orders/:id
    const custDetail = await request(app.getHttpServer())
      .get(`/orders/${order.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    expect(custDetail.body.nameEditHistory).toHaveLength(3);

    const custList = await request(app.getHttpServer())
      .get('/orders/my-orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    const listed = custList.body.find((o: any) => o.id === order.id);
    expect(listed.nameEditHistory).toHaveLength(3);

    const adminDetail = await request(app.getHttpServer())
      .get(`/admin/orders/${order.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetail.body.nameEditHistory).toHaveLength(3);
  });

  it('prevents customers from editing another customer order (404)', async () => {
    const c1Order = await placeIsolatedOrder(customer1Token, 'Customer One');

    await request(app.getHttpServer())
      .patch(`/orders/${c1Order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ customerName: 'Cross Customer Attempt' })
      .expect(404);

    await request(app.getHttpServer())
      .patch('/orders/99999999/customer-name')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Missing Order' })
      .expect(404);
  });

  it('rejects invalid names, same-name updates, and unexpected properties', async () => {
    const order = await placeIsolatedOrder(customer1Token, 'Rahul Verma');

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: '   ' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'R' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: '  Rahul   Verma  ' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Rahul S Verma', status: 'DELIVERED' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Rahul S Verma', total: 0 })
      .expect(400);
  });

  it('blocks editing for PROCESSING, SHIPPED, DELIVERED, and CANCELLED orders for both customer and admin', async () => {
    // 1. Progress order through PROCESSING -> SHIPPED -> DELIVERED
    const orderFlow = await placeIsolatedOrder(customer1Token, 'Flow Recipient');

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.PROCESSING })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Blocked Processing' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Blocked Processing' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.SHIPPED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Blocked Shipped' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Blocked Shipped' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.DELIVERED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Blocked Delivered' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${orderFlow.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Blocked Delivered' })
      .expect(400);

    // 2. Cancelled order cannot be edited
    const cancelledOrder = await placeIsolatedOrder(
      customer1Token,
      'Cancel Recipient',
    );
    await request(app.getHttpServer())
      .patch(`/admin/orders/${cancelledOrder.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: OrderStatus.CANCELLED,
        reason: 'Stage 7.10B test cancellation',
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${cancelledOrder.id}/customer-name`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ customerName: 'Blocked Cancelled' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${cancelledOrder.id}/customer-name`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ customerName: 'Blocked Cancelled' })
      .expect(400);
  });

  it('handles concurrent name edits safely via optimistic conditional updates', async () => {
    const order = await placeIsolatedOrder(customer1Token, 'Concurrent Start');

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/customer-name`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ customerName: 'Concurrent Winner A' }),
      request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/customer-name`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ customerName: 'Concurrent Contender B' }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    // One succeeds cleanly (200), the second does NOT silently overwrite (409 Conflict) or both fail if serialized cleanly
    expect(statuses[0]).toBe(200);
    expect([200, 409]).toContain(statuses[1]);

    const historyRows = await prisma.orderCustomerNameHistory.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(historyRows.length).toBeGreaterThanOrEqual(1);
    if (statuses[1] === 409) {
      expect(historyRows).toHaveLength(1);
    }
  });

  it('prevents name edits after concurrent status transition to PROCESSING', async () => {
    const order = await placeIsolatedOrder(customer1Token, 'Race Recipient');
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);

    const [statusRes, nameRes] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.PROCESSING }),
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/customer-name`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ customerName: 'Late Name Edit' }),
    ]);

    expect(statusRes.status).toBe(200);
    expect([200, 400]).toContain(nameRes.status);

    const finalOrder = await prisma.order.findUnique({
      where: { id: order.id },
    });
    expect(finalOrder?.status).toBe(OrderStatus.PROCESSING);
  });
});
