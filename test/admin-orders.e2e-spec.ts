import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { OrderStatus, PaymentMethod, PaymentStatus, Role } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Order Cancellation, Inventory Restoration & Audit History E2E Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testCustomerEmail = 'stage76a.orders.customer@example.com';
  const testCustomerPassword = 'CustomerSecurePassword123!';
  let customerToken: string;
  let customerId: number;

  const adminEmail = 'stage76a.orders.admin@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminToken: string;
  let adminId: number;

  let testProductId: number;
  let initialStock: number;

  const createdOrderIds: number[] = [];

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

    // 1. Clean up test accounts if exist
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    // 2. Register test customer via API
    const customerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage76A Customer',
        email: testCustomerEmail,
        password: testCustomerPassword,
      });

    customerToken = customerRes.body.accessToken;
    customerId = customerRes.body.user.id;

    // 3. Create isolated test administrator and log in via real auth API
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        name: 'Stage76A Admin',
        email: adminEmail,
        password: adminPasswordHash,
        role: Role.ADMIN,
      },
    });

    const adminRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: adminEmail,
        password: adminPassword,
      });

    adminToken = adminRes.body.accessToken;
    adminId = adminRes.body.user.id;

    // 4. Create dedicated test product for inventory verification
    let cat = await prisma.category.findFirst();
    if (!cat) {
      cat = await prisma.category.create({
        data: { name: 'E2E Cancellation Category' },
      });
    }

    initialStock = 100;
    const product = await prisma.product.create({
      data: {
        name: 'Stage76A Inventory Test Item',
        price: 500,
        stock: initialStock,
        categoryId: cat.id,
      },
    });
    testProductId = product.id;
  });

  afterAll(async () => {
    // Clean up created test orders, items, and status history
    if (createdOrderIds.length > 0) {
      await prisma.orderStatusHistory.deleteMany({
        where: { orderId: { in: createdOrderIds } },
      });
      await prisma.orderItem.deleteMany({
        where: { orderId: { in: createdOrderIds } },
      });
      await prisma.order.deleteMany({
        where: { id: { in: createdOrderIds } },
      });
    }

    // Clean up test product
    if (testProductId) {
      await prisma.product.deleteMany({
        where: { id: testProductId },
      });
    }

    // Clean up isolated test customer and admin
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    await app.close();
  });

  // Helper to create test orders
  async function createOrder(status: OrderStatus = OrderStatus.PENDING, qty: number = 2) {
    const order = await prisma.order.create({
      data: {
        orderNumber: `TEST-ORD-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        userId: customerId,
        customerName: 'Stage76A Customer',
        customerEmail: testCustomerEmail,
        customerPhone: '9876543210',
        shippingAddress: '100 Test Blvd',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
        subtotal: 500 * qty,
        deliveryFee: 0,
        total: 500 * qty,
        status,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.PENDING,
        items: {
          create: [
            {
              productId: testProductId,
              productName: 'Stage76A Inventory Test Item',
              thumbnail: null,
              price: 500,
              quantity: qty,
            },
          ],
        },
      },
      include: {
        items: true,
      },
    });

    createdOrderIds.push(order.id);
    return order;
  }

  // -------------------------------------------------------------
  // Security & RBAC Protection
  // -------------------------------------------------------------
  describe('Security & RBAC Protection', () => {
    it('GET /admin/orders should return 401 when unauthenticated', async () => {
      const res = await request(app.getHttpServer()).get('/admin/orders');
      expect(res.status).toBe(401);
    });

    it('GET /admin/orders should return 403 when accessed by CUSTOMER', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/orders')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
    });

    it('GET /admin/orders/:id/history should return 401 when unauthenticated', async () => {
      const res = await request(app.getHttpServer()).get('/admin/orders/1/history');
      expect(res.status).toBe(401);
    });

    it('GET /admin/orders/:id/history should return 403 when accessed by CUSTOMER', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/orders/1/history')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
    });

    it('PATCH /admin/orders/:id/status should return 401 when unauthenticated', async () => {
      const res = await request(app.getHttpServer())
        .patch('/admin/orders/1/status')
        .send({ status: OrderStatus.CONFIRMED });
      expect(res.status).toBe(401);
    });

    it('PATCH /admin/orders/:id/status should return 403 when accessed by CUSTOMER', async () => {
      const res = await request(app.getHttpServer())
        .patch('/admin/orders/1/status')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: OrderStatus.CONFIRMED });
      expect(res.status).toBe(403);
    });

    it('DELETE /admin/orders/:id should return 405 Method Not Allowed (deletion blocked)', async () => {
      const res = await request(app.getHttpServer())
        .delete('/admin/orders/1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(405);
      expect(res.body.message).toContain('Permanent deletion of orders is strictly prohibited');
    });

    it('DELETE /orders/:id should return 405 Method Not Allowed (deletion blocked)', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/1')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(405);
      expect(res.body.message).toContain('Permanent deletion of orders is strictly prohibited');
    });
  });

  // -------------------------------------------------------------
  // Order Cancellation & Inventory Restoration
  // -------------------------------------------------------------
  describe('Order Cancellation & Inventory Restoration', () => {
    it('should reject cancellation without a reason with 400 Bad Request', async () => {
      const order = await createOrder(OrderStatus.PENDING, 2);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CANCELLED });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('cancellation reason is required');
    });

    it('should cancel PENDING order, restore stock, and write audit history', async () => {
      // Set stock to 50
      await prisma.product.update({
        where: { id: testProductId },
        data: { stock: 50 },
      });

      const order = await createOrder(OrderStatus.PENDING, 3);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Customer changed mind before processing',
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(OrderStatus.CANCELLED);
      expect(res.body.cancellationReason).toBe('Customer changed mind before processing');
      expect(res.body.isStockRestored).toBe(true);
      expect(res.body.cancelledAt).toBeDefined();
      expect(res.body.cancelledByUser.id).toBe(adminId);

      // Verify stock was incremented by 3 (from 50 to 53)
      const updatedProduct = await prisma.product.findUnique({
        where: { id: testProductId },
      });
      expect(updatedProduct?.stock).toBe(53);

      // Verify status history
      const historyRes = await request(app.getHttpServer())
        .get(`/admin/orders/${order.id}/history`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(historyRes.status).toBe(200);
      expect(historyRes.body.length).toBeGreaterThanOrEqual(1);
      const cancelEntry = historyRes.body[historyRes.body.length - 1];
      expect(cancelEntry.previousStatus).toBe(OrderStatus.PENDING);
      expect(cancelEntry.newStatus).toBe(OrderStatus.CANCELLED);
      expect(cancelEntry.reason).toBe('Customer changed mind before processing');
      expect(cancelEntry.changedBy.email).toBe(adminEmail);
      // Ensure no password hashes exposed
      expect(cancelEntry.changedBy.password).toBeUndefined();
    });

    it('should cancel CONFIRMED order, restore stock, and record audit history', async () => {
      await prisma.product.update({
        where: { id: testProductId },
        data: { stock: 50 },
      });

      const order = await createOrder(OrderStatus.CONFIRMED, 4);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Item out of color variant in warehouse',
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(OrderStatus.CANCELLED);
      expect(res.body.isStockRestored).toBe(true);

      const updatedProduct = await prisma.product.findUnique({
        where: { id: testProductId },
      });
      expect(updatedProduct?.stock).toBe(54); // 50 + 4
    });

    it('should cancel PROCESSING order, restore stock, and record audit history', async () => {
      await prisma.product.update({
        where: { id: testProductId },
        data: { stock: 50 },
      });

      const order = await createOrder(OrderStatus.PROCESSING, 5);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Delivery address unreachable',
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(OrderStatus.CANCELLED);
      expect(res.body.isStockRestored).toBe(true);

      const updatedProduct = await prisma.product.findUnique({
        where: { id: testProductId },
      });
      expect(updatedProduct?.stock).toBe(55); // 50 + 5
    });

    it('should NOT restore stock twice if repeated cancellation is requested', async () => {
      await prisma.product.update({
        where: { id: testProductId },
        data: { stock: 50 },
      });

      const order = await createOrder(OrderStatus.PENDING, 2);

      // 1st cancellation -> restores 2 units
      const firstRes = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Initial cancellation',
        });
      expect(firstRes.status).toBe(200);

      const productAfterFirst = await prisma.product.findUnique({
        where: { id: testProductId },
      });
      expect(productAfterFirst?.stock).toBe(52);

      // 2nd cancellation request on already-cancelled order
      const secondRes = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Repeated cancellation request',
        });

      // No-op or returns order with no additional stock increment
      expect(secondRes.status).toBe(200);

      const productAfterSecond = await prisma.product.findUnique({
        where: { id: testProductId },
      });
      expect(productAfterSecond?.stock).toBe(52); // Stock remains unchanged!
    });
  });

  // -------------------------------------------------------------
  // Transition Rules & Prohibited Paths
  // -------------------------------------------------------------
  describe('Lifecycle State Machine & Prohibited Transitions', () => {
    it('should REJECT SHIPPED -> CANCELLED with 400 Bad Request', async () => {
      const order = await createOrder(OrderStatus.SHIPPED, 1);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Too late to cancel',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Shipped orders cannot be cancelled');
    });

    it('should REJECT DELIVERED -> CANCELLED with 400 Bad Request', async () => {
      const order = await createOrder(OrderStatus.DELIVERED, 1);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: OrderStatus.CANCELLED,
          reason: 'Order already at customer door',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('terminal status "DELIVERED"');
    });

    it('should REJECT CANCELLED -> CONFIRMED with 400 Bad Request', async () => {
      const order = await createOrder(OrderStatus.CANCELLED, 1);

      const res = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CONFIRMED });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('terminal status "CANCELLED"');
    });

    it('should allow valid fulfillment chain PENDING -> CONFIRMED -> PROCESSING -> SHIPPED -> DELIVERED', async () => {
      const order = await createOrder(OrderStatus.PENDING, 1);

      // PENDING -> CONFIRMED
      const res1 = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CONFIRMED, reason: 'Approved' });
      expect(res1.status).toBe(200);
      expect(res1.body.status).toBe(OrderStatus.CONFIRMED);

      // CONFIRMED -> PROCESSING
      const res2 = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.PROCESSING, reason: 'In packing' });
      expect(res2.status).toBe(200);
      expect(res2.body.status).toBe(OrderStatus.PROCESSING);

      // PROCESSING -> SHIPPED
      const res3 = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.SHIPPED, reason: 'Dispatched with Delhivery' });
      expect(res3.status).toBe(200);
      expect(res3.body.status).toBe(OrderStatus.SHIPPED);

      // SHIPPED -> DELIVERED
      const res4 = await request(app.getHttpServer())
        .patch(`/admin/orders/${order.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.DELIVERED, reason: 'Delivered to customer' });
      expect(res4.status).toBe(200);
      expect(res4.body.status).toBe(OrderStatus.DELIVERED);

      // Verify all 4 transitions recorded in history
      const historyRes = await request(app.getHttpServer())
        .get(`/admin/orders/${order.id}/history`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(historyRes.status).toBe(200);
      expect(historyRes.body.length).toBe(4);
      expect(historyRes.body.map((h: any) => h.newStatus)).toEqual([
        OrderStatus.CONFIRMED,
        OrderStatus.PROCESSING,
        OrderStatus.SHIPPED,
        OrderStatus.DELIVERED,
      ]);
    });
  });

  // -------------------------------------------------------------
  // Customer View & Non-Disruption
  // -------------------------------------------------------------
  describe('Customer Order APIs Integrity', () => {
    it('customer GET /orders/my-orders still returns orders with cancellation details', async () => {
      const res = await request(app.getHttpServer())
        .get('/orders/my-orders')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(1);

      const cancelledOrder = res.body.find((o: any) => o.status === OrderStatus.CANCELLED);
      expect(cancelledOrder).toBeDefined();
    });
  });
});
