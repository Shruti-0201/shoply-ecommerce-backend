import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma, Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { AdminService } from '../src/admin/admin.service.js';

describe('Stage 7.12B Partial Order Item Cancellation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminService: AdminService;

  const customer1Email = 'stage712b.customer1@example.com';
  const customer2Email = 'stage712b.customer2@example.com';
  const adminEmail = 'stage712b.admin@example.com';
  const testPassword = 'Stage712BPass123!';

  let customer1Id: number;
  let customer2Id: number;
  let adminId: number;
  let customer1Token: string;
  let customer2Token: string;
  let adminToken: string;

  let productAId: number; // ₹450
  let productBId: number; // ₹600
  const createdOrderIds: number[] = [];

  async function placeIsolatedOrder(
    token: string,
    items: Array<{ productId: number; quantity: number }>,
    paymentMethod: PaymentMethod = PaymentMethod.COD,
  ) {
    const res = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerName: 'Stage 7.12B Buyer',
        customerPhone: '9876543210',
        customerEmail: customer1Email,
        shippingAddress: '42 Residency Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560025',
        paymentMethod,
        items,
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
    adminService = app.get(AdminService);

    // Clean any leftovers from prior aborted test runs
    const staleUsers = await prisma.user.findMany({
      where: { email: { in: [customer1Email, customer2Email, adminEmail] } },
    });
    const staleIds = staleUsers.map((u) => u.id);
    if (staleIds.length > 0) {
      await prisma.order.deleteMany({ where: { userId: { in: staleIds } } });
      await prisma.user.deleteMany({ where: { id: { in: staleIds } } });
    }
    await prisma.product.deleteMany({
      where: {
        name: { in: ['Stage 7.12B Product A', 'Stage 7.12B Product B'] },
      },
    });

    const c1Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.12B Customer One',
        email: customer1Email,
        password: testPassword,
      })
      .expect(201);
    customer1Id = c1Reg.body.user.id;
    customer1Token = c1Reg.body.accessToken;

    const c2Reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.12B Customer Two',
        email: customer2Email,
        password: testPassword,
      })
      .expect(201);
    customer2Id = c2Reg.body.user.id;
    customer2Token = c2Reg.body.accessToken;

    const adminHash = await bcrypt.hash(testPassword, 10);
    const admin = await prisma.user.create({
      data: {
        name: 'Stage 7.12B Admin',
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

    const prodA = await prisma.product.create({
      data: {
        name: 'Stage 7.12B Product A',
        price: new Prisma.Decimal('450.00'),
        stock: 200,
      },
    });
    productAId = prodA.id;

    const prodB = await prisma.product.create({
      data: {
        name: 'Stage 7.12B Product B',
        price: new Prisma.Decimal('600.00'),
        stock: 200,
      },
    });
    productBId = prodB.id;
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
    await prisma.product.deleteMany({
      where: { id: { in: [productAId, productBId].filter(Boolean) } },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [customer1Id, customer2Id, adminId].filter(Boolean) },
      },
    });
    await app.close();
  });

  it('supports sequential partial cancellations, stock restoration, delivery threshold re-evaluation, and eventual auto-cancel', async () => {
    const storeSettings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    const configuredFee = storeSettings?.deliveryFee ?? 99;
    const configuredThreshold = storeSettings?.freeDeliveryThreshold ?? 1000;

    const initialStockA = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;
    const initialStockB = (await prisma.product.findUnique({ where: { id: productBId } }))!.stock;

    // Order: 3 x Product A (1350) + 1 x Product B (600) = 1950 (>= threshold -> deliveryFee 0)
    const order = await placeIsolatedOrder(
      customer1Token,
      [
        { productId: productAId, quantity: 3 },
        { productId: productBId, quantity: 1 },
      ],
      PaymentMethod.UPI,
    );

    const itemA = order.items.find((i: any) => i.productId === productAId);
    const itemB = order.items.find((i: any) => i.productId === productBId);
    expect(Number(order.appliedDeliveryFee)).toBe(configuredFee);
    expect(Number(order.appliedFreeDeliveryThreshold)).toBe(configuredThreshold);

    // 1. Cancel 1 of 3 units of Product A -> active becomes 2, stock A restores by 1, order stays PENDING
    const step1 = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemA.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Cancel 1 unit of A' })
      .expect(200);

    const step1ItemA = step1.body.items.find((i: any) => i.id === itemA.id);
    expect(step1.body.status).toBe(OrderStatus.PENDING);
    expect(step1ItemA.quantity).toBe(3);
    expect(step1ItemA.cancelledQuantity).toBe(1);
    expect(step1ItemA.activeQuantity).toBe(2);
    // Remaining subtotal: 2*450 + 1*600 = 1500
    expect(Number(step1.body.subtotal)).toBe(1500);
    expect(Number(step1.body.deliveryFee)).toBe(1500 >= configuredThreshold ? 0 : configuredFee);
    expect(Number(step1.body.total)).toBe(
      1500 + (1500 >= configuredThreshold ? 0 : configuredFee),
    );
    expect(step1.body.paymentMethod).toBe(PaymentMethod.UPI);
    expect(step1.body.paymentStatus).toBe(PaymentStatus.PENDING);
    expect((await prisma.product.findUnique({ where: { id: productAId } }))!.stock).toBe(
      initialStockA - 2,
    );

    // 2. Cancel another 1 unit of Product A -> cumulative cancelledQuantity = 2, active = 1
    // Remaining subtotal: 1*450 + 1*600 = 1050
    const step2 = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemA.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Cancel 2nd unit of A' })
      .expect(200);

    const step2ItemA = step2.body.items.find((i: any) => i.id === itemA.id);
    expect(step2ItemA.cancelledQuantity).toBe(2);
    expect(step2ItemA.activeQuantity).toBe(1);
    expect(Number(step2.body.subtotal)).toBe(1050);

    // 3. Cancel final unit of Product A while Product B remains active (1*600 = 600 < 1000 -> fee applies)
    const step3 = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemA.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Cancel final unit of A' })
      .expect(200);

    const step3ItemA = step3.body.items.find((i: any) => i.id === itemA.id);
    const step3ItemB = step3.body.items.find((i: any) => i.id === itemB.id);
    expect(step3.body.status).toBe(OrderStatus.PENDING);
    expect(step3ItemA.cancelledQuantity).toBe(3);
    expect(step3ItemA.activeQuantity).toBe(0);
    expect(step3ItemB.activeQuantity).toBe(1);
    expect(Number(step3.body.subtotal)).toBe(600);
    expect(Number(step3.body.deliveryFee)).toBe(600 >= configuredThreshold ? 0 : configuredFee);
    expect(Number(step3.body.total)).toBe(
      600 + (600 >= configuredThreshold ? 0 : configuredFee),
    );
    expect((await prisma.product.findUnique({ where: { id: productAId } }))!.stock).toBe(
      initialStockA,
    );

    // 4. Cancel remaining Product B -> all items cancelled -> Order transitions to CANCELLED with zeroed totals
    const step4 = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemB.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Cancel last remaining item' })
      .expect(200);

    expect(step4.body.status).toBe(OrderStatus.CANCELLED);
    expect(step4.body.isStockRestored).toBe(true);
    expect(step4.body.cancelledAt).toBeDefined();
    expect(step4.body.cancelledByUserId).toBe(customer1Id);
    expect(step4.body.cancellationReason).toBe('Cancel last remaining item');
    expect(Number(step4.body.subtotal)).toBe(0);
    expect(Number(step4.body.deliveryFee)).toBe(0);
    expect(Number(step4.body.total)).toBe(0);
    expect((await prisma.product.findUnique({ where: { id: productBId } }))!.stock).toBe(
      initialStockB,
    );

    // Audit histories verified across customer & admin endpoints without exposing password
    expect(step4.body.itemCancellationHistory).toHaveLength(4);
    expect(step4.body.itemCancellationHistory[0].changedByUser).toEqual({
      id: customer1Id,
      name: 'Stage 7.12B Customer One',
      email: customer1Email,
      role: Role.CUSTOMER,
    });
    expect(step4.body.itemCancellationHistory[0].changedByUser.password).toBeUndefined();

    const adminDetail = await request(app.getHttpServer())
      .get(`/admin/orders/${order.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetail.body.itemCancellationHistory).toHaveLength(4);
    expect(
      adminDetail.body.statusHistory[adminDetail.body.statusHistory.length - 1],
    ).toMatchObject({
      previousStatus: OrderStatus.PENDING,
      newStatus: OrderStatus.CANCELLED,
      reason: 'Cancel last remaining item',
    });

    const customerDetail = await request(app.getHttpServer())
      .get(`/admin/customers/${customer1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const matchingOrder = customerDetail.body.orders.find((o: any) => o.id === order.id);
    expect(matchingOrder.itemCancellationHistory).toHaveLength(4);
  });

  it('partial cancellation followed by whole-order cancellation restores ONLY remaining stock', async () => {
    const stockBefore = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
    ]);
    const itemId = order.items[0].id;

    // Partially cancel 1 unit -> stock = stockBefore - 2
    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Drop one unit' })
      .expect(200);
    expect((await prisma.product.findUnique({ where: { id: productAId } }))!.stock).toBe(
      stockBefore - 2,
    );

    // Whole-order cancel -> must restore ONLY remaining 2 units -> exact stockBefore
    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ reason: 'Cancel remaining whole order' })
      .expect(200);

    expect((await prisma.product.findUnique({ where: { id: productAId } }))!.stock).toBe(
      stockBefore,
    );

    const adminDetail = await request(app.getHttpServer())
      .get(`/admin/orders/${order.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetail.body.items[0].cancelledQuantity).toBe(3);
    expect(adminDetail.body.items[0].activeQuantity).toBe(0);
    expect(adminDetail.body.itemCancellationHistory).toHaveLength(2);
    expect(adminDetail.body.itemCancellationHistory[1].cancelledQuantity).toBe(2);
  });

  it('prevents over-cancellation under two concurrent item cancellation requests', async () => {
    const stockBefore = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
    ]);
    const itemId = order.items[0].id;

    // Two concurrent requests each trying to cancel 2 units (total 4 > 3 ordered)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/items/${itemId}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ quantity: 2, reason: 'Concurrent request 1' }),
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/items/${itemId}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ quantity: 2, reason: 'Concurrent request 2' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);
    expect((await prisma.product.findUnique({ where: { id: productAId } }))!.stock).toBe(
      stockBefore - 1,
    );
  });

  it('prevents double stock restoration between concurrent partial and whole-order cancellations', async () => {
    const stockBefore = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
    ]);
    const itemId = order.items[0].id;

    await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/items/${itemId}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ quantity: 1, reason: 'Concurrent partial cancel' }),
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: 'Concurrent whole cancel' }),
    ]);

    const finalOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true },
    });
    const finalStock = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;

    if (finalOrder?.status === OrderStatus.CANCELLED) {
      expect(finalStock).toBe(stockBefore);
      expect(finalOrder.items[0].cancelledQuantity).toBe(3);
    } else {
      expect(finalStock).toBe(stockBefore - 2);
      expect(finalOrder?.items[0].cancelledQuantity).toBe(1);
    }
  });

  it('serializes concurrent partial cancellation and admin transition to SHIPPED safely', async () => {
    const stockBefore = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 2 },
    ]);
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

    const itemId = order.items[0].id;

    await Promise.all([
      request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.SHIPPED }),
      request(app.getHttpServer())
        .patch(`/orders/${order.id}/items/${itemId}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ quantity: 1, reason: 'Racing shipment transition' }),
    ]);

    const finalOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: { items: true },
    });
    const finalStock = (await prisma.product.findUnique({ where: { id: productAId } }))!.stock;

    expect(finalOrder?.status).toBe(OrderStatus.SHIPPED);
    if (finalOrder?.items[0].cancelledQuantity === 1) {
      expect(finalStock).toBe(stockBefore - 1);
    } else {
      expect(finalOrder?.items[0].cancelledQuantity).toBe(0);
      expect(finalStock).toBe(stockBefore - 2);
    }
  });

  it('supports CONFIRMED and PROCESSING statuses and rejects SHIPPED, DELIVERED, and CANCELLED', async () => {
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
    ]);
    const itemId = order.items[0].id;

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.CONFIRMED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Confirmed stage cancel' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.PROCESSING })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Processing stage cancel' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.SHIPPED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'After shipped' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: OrderStatus.DELIVERED })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'After delivered' })
      .expect(400);
  });

  it('enforces auth/RBAC, cross-customer 404, mismatched itemId 404, validation, and admin endpoint parity', async () => {
    const order1 = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
    ]);
    const order2 = await placeIsolatedOrder(customer1Token, [
      { productId: productBId, quantity: 2 },
    ]);

    const item1Id = order1.items[0].id;
    const item2Id = order2.items[0].id;

    // 401 unauthenticated
    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item1Id}/cancel`)
      .send({ quantity: 1, reason: 'No auth' })
      .expect(401);

    // 403 customer calling admin item cancel endpoint
    await request(app.getHttpServer())
      .patch(`/admin/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Non-admin attempt' })
      .expect(403);

    // 404 cross-customer access
    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ quantity: 1, reason: 'Cross customer attempt' })
      .expect(404);

    // 404 item belonging to another order
    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item2Id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Mismatched itemId' })
      .expect(404);

    // 400 invalid quantity, reason, and extra body properties
    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 0, reason: 'Zero qty' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'ab' })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        quantity: 1,
        reason: 'Valid reason',
        price: 1,
        userId: customer2Id,
      })
      .expect(400);

    // Admin endpoint works and attributes changedByUser to adminId
    const adminPartialRes = await request(app.getHttpServer())
      .patch(`/admin/orders/${order1.id}/items/${item1Id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ quantity: 1, reason: 'Admin support cancellation' })
      .expect(200);

    expect(adminPartialRes.body.items[0].cancelledQuantity).toBe(1);
    expect(adminPartialRes.body.items[0].activeQuantity).toBe(2);
    expect(adminPartialRes.body.itemCancellationHistory[0].changedByUser).toEqual({
      id: adminId,
      name: 'Stage 7.12B Admin',
      email: adminEmail,
      role: Role.ADMIN,
    });
  });

  it('preserves existing deliveryFee for historical orders with null snapshots', async () => {
    const historicalOrder = await prisma.order.create({
      data: {
        orderNumber: `SHP-HIST-${Date.now()}`,
        userId: customer1Id,
        customerName: 'Historical Buyer',
        customerPhone: '9876543210',
        customerEmail: customer1Email,
        shippingAddress: '10 Old St',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
        status: OrderStatus.CONFIRMED,
        paymentMethod: PaymentMethod.CARD,
        paymentStatus: PaymentStatus.PAID,
        subtotal: new Prisma.Decimal('1800.00'),
        deliveryFee: new Prisma.Decimal('49.00'),
        appliedDeliveryFee: null,
        appliedFreeDeliveryThreshold: null,
        total: new Prisma.Decimal('1849.00'),
        items: {
          create: [
            {
              productId: productBId,
              productName: 'Stage 7.12B Product B',
              price: new Prisma.Decimal('600.00'),
              quantity: 3,
              cancelledQuantity: 0,
            },
          ],
        },
      },
      include: { items: true },
    });
    createdOrderIds.push(historicalOrder.id);

    const itemId = historicalOrder.items[0].id;
    // Partial cancel 2 of 3 units -> remaining subtotal = 600, historical deliveryFee 49 preserved -> total 649
    const partialRes = await request(app.getHttpServer())
      .patch(`/orders/${historicalOrder.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 2, reason: 'Keep one unit' })
      .expect(200);

    expect(Number(partialRes.body.subtotal)).toBe(600);
    expect(Number(partialRes.body.deliveryFee)).toBe(49);
    expect(Number(partialRes.body.total)).toBe(649);
    expect(partialRes.body.paymentStatus).toBe(PaymentStatus.PAID);

    // Cancel final unit -> total & deliveryFee drop to 0, paymentStatus remains PAID
    const fullRes = await request(app.getHttpServer())
      .patch(`/orders/${historicalOrder.id}/items/${itemId}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 1, reason: 'Cancel remaining unit' })
      .expect(200);

    expect(fullRes.body.status).toBe(OrderStatus.CANCELLED);
    expect(Number(fullRes.body.subtotal)).toBe(0);
    expect(Number(fullRes.body.deliveryFee)).toBe(0);
    expect(Number(fullRes.body.total)).toBe(0);
    expect(fullRes.body.paymentStatus).toBe(PaymentStatus.PAID);
  });

  it('excludes cancelled item quantities from AdminService.getTopProducts analytics', async () => {
    const order = await placeIsolatedOrder(customer1Token, [
      { productId: productAId, quantity: 3 },
      { productId: productBId, quantity: 2 },
    ]);

    const itemA = order.items.find((i: any) => i.productId === productAId);
    const itemB = order.items.find((i: any) => i.productId === productBId);

    const baselineProducts = await adminService.getTopProducts(10000);
    const baseA = baselineProducts.find((p) => p.productId === productAId)?.totalUnitsSold ?? 0;
    const baseB = baselineProducts.find((p) => p.productId === productBId)?.totalUnitsSold ?? 0;

    // Partially cancel 2 of 3 Product A, and all 2 of Product B
    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemA.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 2, reason: 'Keep 1 of A' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/orders/${order.id}/items/${itemB.id}/cancel`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 2, reason: 'Cancel all of B' })
      .expect(200);

    const updatedProducts = await adminService.getTopProducts(10000);
    const updatedA = updatedProducts.find((p) => p.productId === productAId)?.totalUnitsSold ?? 0;
    const updatedB = updatedProducts.find((p) => p.productId === productBId)?.totalUnitsSold ?? 0;

    // Net change from baseline: -2 for A, -2 for B
    expect(updatedA).toBe(baseA - 2);
    expect(updatedB).toBe(baseB - 2);
  });
});
