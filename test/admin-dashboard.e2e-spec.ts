import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma, Role } from '@prisma/client';

describe('Admin Dashboard Analytics APIs End-to-End Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testCustomerEmail = 'admin.dashboard.test.customer@example.com';
  const testCustomerPassword = 'CustomerSecurePassword123!';
  let customerToken: string;
  let customerId: number;

  const adminEmail = 'admin.dashboard.test.admin@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminToken: string;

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

    // Clean up test accounts if already exist
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    // 1. Register test customer via API
    const customerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Dashboard Test Customer',
        email: testCustomerEmail,
        password: testCustomerPassword,
      });

    customerToken = customerRes.body.accessToken;
    customerId = customerRes.body.user.id;

    // 2. Create isolated test administrator and log in via real auth endpoint
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        name: 'Dashboard Test Admin',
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
  });

  afterAll(async () => {
    // Clean up isolated test accounts
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    await app.close();
  });

  describe('1. GET /admin/dashboard/summary', () => {
    it('should grant access to ADMIN and return store analytics', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('totalProducts');
      expect(res.body).toHaveProperty('totalOrders');
      expect(res.body).toHaveProperty('totalCustomers');
      expect(res.body).toHaveProperty('totalRevenue');

      expect(typeof res.body.totalProducts).toBe('number');
      expect(typeof res.body.totalOrders).toBe('number');
      expect(typeof res.body.totalCustomers).toBe('number');
      expect(typeof res.body.totalRevenue).toBe('number');
    });

    it('should deny access to CUSTOMER with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/summary')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      expect(res.body.message).toContain('Access denied');
    });

    it('should reject unauthenticated request with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get('/admin/dashboard/summary')
        .expect(401);
    });

    it('should reject invalid JWT with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get('/admin/dashboard/summary')
        .set('Authorization', 'Bearer invalid.token.value')
        .expect(401);
    });
  });

  describe('2. GET /admin/dashboard/recent-orders', () => {
    it('should grant access to ADMIN and return recent orders array', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/recent-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);

      if (res.body.length > 0) {
        const order = res.body[0];
        expect(order).toHaveProperty('id');
        expect(order).toHaveProperty('orderNumber');
        expect(order).toHaveProperty('customerName');
        expect(order).toHaveProperty('customerEmail');
        expect(order).toHaveProperty('total');
        expect(order).toHaveProperty('status');
        expect(order).toHaveProperty('paymentStatus');
        expect(order).toHaveProperty('createdAt');

        // Confirm sensitive fields are never exposed
        expect(order.password).toBeUndefined();
        expect(order.passwordHash).toBeUndefined();
        expect(order.token).toBeUndefined();
      }
    });

    it('should deny access to CUSTOMER with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/recent-orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      expect(res.body.message).toContain('Access denied');
    });

    it('should reject unauthenticated request with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get('/admin/dashboard/recent-orders')
        .expect(401);
    });
  });

  describe('3. GET /admin/dashboard/top-products', () => {
    it('should grant access to ADMIN and return bestselling products array', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/top-products')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);

      if (res.body.length > 0) {
        const product = res.body[0];
        expect(product).toHaveProperty('productId');
        expect(product).toHaveProperty('name');
        expect(product).toHaveProperty('totalUnitsSold');
        expect(product).toHaveProperty('totalSalesValue');
        expect(typeof product.totalUnitsSold).toBe('number');
        expect(typeof product.totalSalesValue).toBe('number');
      }
    });

    it('should deny access to CUSTOMER with 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/dashboard/top-products')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      expect(res.body.message).toContain('Access denied');
    });

    it('should reject unauthenticated request with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get('/admin/dashboard/top-products')
        .expect(401);
    });

    it('should strictly exclude units sold and sales value from CANCELLED orders', async () => {
      const targetProduct =
        (await prisma.product.findFirst({
          where: { orderItems: { some: {} } },
          orderBy: { id: 'asc' },
        })) || (await prisma.product.findFirst({ orderBy: { id: 'asc' } }));
      expect(targetProduct).toBeDefined();
      const targetProductId = targetProduct!.id;

      // 1. Fetch baseline top products
      const baselineRes = await request(app.getHttpServer())
        .get('/admin/dashboard/top-products')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const baselineItem = baselineRes.body.find(
        (p: any) => p.productId === targetProductId,
      );
      const baselineUnits = baselineItem ? baselineItem.totalUnitsSold : 0;
      const baselineSales = baselineItem ? baselineItem.totalSalesValue : 0;

      // 2. Create a CANCELLED order containing 10 units of targetProduct at price 1999
      const cancelledOrder = await prisma.order.create({
        data: {
          orderNumber: 'SHP-TEST-CANCELLED-' + Date.now(),
          userId: customerId,
          subtotal: new Prisma.Decimal(19990),
          deliveryFee: new Prisma.Decimal(0),
          total: new Prisma.Decimal(19990),
          status: OrderStatus.CANCELLED,
          paymentMethod: PaymentMethod.COD,
          paymentStatus: PaymentStatus.FAILED,
          customerName: 'Cancelled Test Customer',
          customerPhone: '9999999999',
          customerEmail: testCustomerEmail,
          shippingAddress: 'Test Address',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          items: {
            create: [
              {
                productId: targetProductId,
                productName: targetProduct!.name,
                price: new Prisma.Decimal(1999),
                quantity: 10,
              },
            ],
          },
        },
      });

      try {
        // 3. Query top products again
        const afterRes = await request(app.getHttpServer())
          .get('/admin/dashboard/top-products')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        const afterItem = afterRes.body.find(
          (p: any) => p.productId === targetProductId,
        );

        // Cancelled order items must NOT increase units sold or sales value
        expect(afterItem ? afterItem.totalUnitsSold : 0).toBe(baselineUnits);
        expect(afterItem ? afterItem.totalSalesValue : 0).toBe(baselineSales);
      } finally {
        // Clean up temporary cancelled test order
        await prisma.orderItem.deleteMany({
          where: { orderId: cancelledOrder.id },
        });
        await prisma.order.delete({
          where: { id: cancelledOrder.id },
        });
      }
    });
  });

  describe('4. Preserved Endpoint (GET /admin/access-check)', () => {
    it('should still verify admin access', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.user.role).toBe('ADMIN');
    });

    it('should deny customer access', async () => {
      await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });
  });
});
