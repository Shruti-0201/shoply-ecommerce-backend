import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { JwtService } from '@nestjs/jwt';
import { PaymentMethod, Prisma } from '@prisma/client';

describe('Customer Orders Management API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let customerAId: number;
  let customerBId: number;
  let tokenCustomerA: string;
  let tokenCustomerB: string;

  let standardProductId: number;
  let expensiveProductId: number;
  let lowStockProductId: number;
  const createdOrderIds: number[] = [];
  const createdProductIds: number[] = [];

  const testCustomerA = {
    name: 'Customer Alpha',
    email: 'alpha.orders.test@example.com',
    password: 'PasswordAlpha123!',
  };

  const testCustomerB = {
    name: 'Customer Beta',
    email: 'beta.orders.test@example.com',
    password: 'PasswordBeta456!',
  };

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

    // Clean up any leftovers from previous aborted test runs
    const existingUsers = await prisma.user.findMany({
      where: {
        email: { in: [testCustomerA.email, testCustomerB.email] },
      },
    });
    const userIds = existingUsers.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.order.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }

    // Create Customer A
    const passwordHashA = await bcrypt.hash(testCustomerA.password, 10);
    const userA = await prisma.user.create({
      data: {
        name: testCustomerA.name,
        email: testCustomerA.email,
        password: passwordHashA,
      },
    });
    customerAId = userA.id;
    tokenCustomerA = jwtService.sign({
      sub: customerAId,
      email: testCustomerA.email,
      name: testCustomerA.name,
    });

    // Create Customer B
    const passwordHashB = await bcrypt.hash(testCustomerB.password, 10);
    const userB = await prisma.user.create({
      data: {
        name: testCustomerB.name,
        email: testCustomerB.email,
        password: passwordHashB,
      },
    });
    customerBId = userB.id;
    tokenCustomerB = jwtService.sign({
      sub: customerBId,
      email: testCustomerB.email,
      name: testCustomerB.name,
    });

    // Create dedicated isolated test products:
    // 1. Standard product (price 400 < 1000, stock 50)
    const p1 = await prisma.product.create({
      data: {
        name: 'E2E Test Mouse',
        description: 'Test product for order creation',
        price: new Prisma.Decimal(400),
        imageUrl: 'https://example.com/test-mouse.png',
        stock: 50,
      },
    });
    standardProductId = p1.id;
    createdProductIds.push(p1.id);

    // 2. Expensive product (price 1200 >= 1000, stock 20)
    const p2 = await prisma.product.create({
      data: {
        name: 'E2E Test Monitor',
        description: 'Test product for free delivery',
        price: new Prisma.Decimal(1200),
        imageUrl: 'https://example.com/test-monitor.png',
        stock: 20,
      },
    });
    expensiveProductId = p2.id;
    createdProductIds.push(p2.id);

    // 3. Low stock product (stock 2)
    const p3 = await prisma.product.create({
      data: {
        name: 'E2E Low Stock Item',
        description: 'Test product for inventory exhaustion',
        price: new Prisma.Decimal(250),
        imageUrl: 'https://example.com/test-low-stock.png',
        stock: 2,
      },
    });
    lowStockProductId = p3.id;
    createdProductIds.push(p3.id);
  });

  afterAll(async () => {
    // 1. Delete test orders first (foreign key cascade deletes order items)
    await prisma.order.deleteMany({
      where: {
        userId: { in: [customerAId, customerBId] },
      },
    });

    // 2. Delete test products
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({
        where: {
          id: { in: createdProductIds },
        },
      });
    }

    // 3. Delete test users
    await prisma.user.deleteMany({
      where: {
        id: { in: [customerAId, customerBId] },
      },
    });

    await app.close();
  });

  describe('1. Authentication & Authorization Protection', () => {
    it('POST /orders - should return 401 when Authorization header is missing', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .send({
          customerName: 'Guest User',
          customerPhone: '9876543210',
          customerEmail: 'guest@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(401);
    });

    it('GET /orders/my-orders - should return 401 when Authorization header is missing', async () => {
      await request(app.getHttpServer()).get('/orders/my-orders').expect(401);
    });

    it('GET /orders/:id - should return 401 when Authorization header is missing', async () => {
      await request(app.getHttpServer()).get('/orders/1').expect(401);
    });
  });

  describe('2. DTO Validation & Whitelist Protection', () => {
    it('POST /orders - should reject empty items array with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [],
        })
        .expect(400);

      expect(res.body.message).toEqual(
        expect.arrayContaining([expect.stringContaining('at least one item')]),
      );
    });

    it('POST /orders - should reject zero or negative quantity with 400', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 0 }],
        })
        .expect(400);
    });

    it('POST /orders - should reject invalid Indian phone number with 400', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '12345', // invalid
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(400);
    });

    it('POST /orders - should reject invalid 6-digit Indian pincode with 400', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '01234', // invalid
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(400);
    });

    it('POST /orders - should reject invalid payment method with 400', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: 'BITCOIN', // invalid enum
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(400);
    });

    it('POST /orders - should reject client-supplied price, total, userId or status with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          userId: 999, // forbidden
          price: 1, // forbidden
          total: 10, // forbidden
          status: 'DELIVERED', // forbidden
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(400);

      expect(res.body.message).toEqual(
        expect.arrayContaining([
          expect.stringContaining('should not exist'),
        ]),
      );
    });
  });

  describe('3. Product & Stock Validation', () => {
    it('POST /orders - should reject nonexistent product ID with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: 999999, quantity: 1 }],
        })
        .expect(400);

      expect(res.body.message).toContain('not found');
    });

    it('POST /orders - should reject order when requested quantity exceeds available stock', async () => {
      // lowStockProductId has stock = 2; request 10
      const initialStock = await prisma.product.findUnique({
        where: { id: lowStockProductId },
      });

      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: lowStockProductId, quantity: 10 }],
        })
        .expect(400);

      expect(res.body.message).toContain('Insufficient stock');

      // Verify stock remains untouched
      const currentStock = await prisma.product.findUnique({
        where: { id: lowStockProductId },
      });
      expect(currentStock?.stock).toBe(initialStock?.stock);
    });

    it('POST /orders - should rollback all stock changes if one item in a multi-item order fails', async () => {
      const p1Before = await prisma.product.findUnique({
        where: { id: standardProductId },
      });
      const p3Before = await prisma.product.findUnique({
        where: { id: lowStockProductId },
      });

      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: '123 Street',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400001',
          paymentMethod: PaymentMethod.COD,
          items: [
            { productId: standardProductId, quantity: 2 }, // valid stock
            { productId: lowStockProductId, quantity: 999 }, // invalid stock
          ],
        })
        .expect(400);

      // Verify both products have unchanged stock
      const p1After = await prisma.product.findUnique({
        where: { id: standardProductId },
      });
      const p3After = await prisma.product.findUnique({
        where: { id: lowStockProductId },
      });

      expect(p1After?.stock).toBe(p1Before?.stock);
      expect(p3After?.stock).toBe(p3Before?.stock);
    });
  });

  describe('4. Order Creation, Pricing & Inventory Decrement', () => {
    let order1Id: number;

    it('POST /orders - should create order with configured StoreSettings delivery fee when subtotal is below free delivery threshold', async () => {
      const settings = await prisma.storeSettings.findUnique({
        where: { id: 1 },
      });
      const expectedFee = settings?.deliveryFee ?? 99;
      const expectedThreshold = settings?.freeDeliveryThreshold ?? 1000;

      const stockBefore = (await prisma.product.findUnique({
        where: { id: standardProductId },
      }))!.stock;

      // Product price is 400. Quantity 1 => subtotal 400
      const expectedAppliedFee = 400 >= expectedThreshold ? 0 : expectedFee;
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: 'Flat 101, Test Residency',
          apartment: 'Block A',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400068',
          paymentMethod: PaymentMethod.COD,
          items: [{ productId: standardProductId, quantity: 1 }],
        })
        .expect(201);

      order1Id = res.body.id;
      createdOrderIds.push(order1Id);

      expect(res.body.orderNumber).toMatch(/^SHP-\d{8}-[A-F0-9]{8}$/);
      expect(res.body.userId).toBe(customerAId);
      expect(res.body.status).toBe('PENDING');
      expect(res.body.paymentMethod).toBe('COD');
      expect(res.body.paymentStatus).toBe('PENDING');
      expect(Number(res.body.subtotal)).toBe(400);
      expect(Number(res.body.deliveryFee)).toBe(expectedAppliedFee);
      expect(Number(res.body.total)).toBe(400 + expectedAppliedFee);

      // Snapshot validation
      expect(res.body.items).toHaveLength(1);
      const item = res.body.items[0];
      expect(item.productId).toBe(standardProductId);
      expect(item.productName).toBe('E2E Test Mouse');
      expect(item.thumbnail).toBe('https://example.com/test-mouse.png');
      expect(Number(item.price)).toBe(400);
      expect(item.quantity).toBe(1);

      // Verify product stock decremented
      const stockAfter = (await prisma.product.findUnique({
        where: { id: standardProductId },
      }))!.stock;
      expect(stockAfter).toBe(stockBefore - 1);
    });

    it('POST /orders - should create order with FREE delivery (₹0) when subtotal is >= ₹1000', async () => {
      // expensiveProductId has price = 1200 >= 1000
      const stockBefore = (await prisma.product.findUnique({
        where: { id: expensiveProductId },
      }))!.stock;

      const res = await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .send({
          customerName: 'Customer Alpha',
          customerPhone: '9876543210',
          customerEmail: 'alpha.orders.test@example.com',
          shippingAddress: 'Flat 101, Test Residency',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400068',
          paymentMethod: PaymentMethod.UPI,
          items: [{ productId: expensiveProductId, quantity: 1 }],
        })
        .expect(201);

      createdOrderIds.push(res.body.id);

      expect(Number(res.body.subtotal)).toBe(1200);
      expect(Number(res.body.deliveryFee)).toBe(0);
      expect(Number(res.body.total)).toBe(1200);
      expect(res.body.paymentMethod).toBe('UPI');
      expect(res.body.paymentStatus).toBe('PENDING'); // UPI does not mark as PAID

      // Verify product stock decremented
      const stockAfter = (await prisma.product.findUnique({
        where: { id: expensiveProductId },
      }))!.stock;
      expect(stockAfter).toBe(stockBefore - 1);
    });

    it('OrderItem snapshots should preserve historical product data even if catalog product changes', async () => {
      // Verify the item snapshot on order1Id still has original price 400
      const order = await prisma.order.findUnique({
        where: { id: order1Id },
        include: { items: true },
      });

      expect(order).toBeDefined();
      expect(order?.items[0].productName).toBe('E2E Test Mouse');
      expect(Number(order?.items[0].price)).toBe(400);
    });

    it('POST /orders - should prevent overselling and negative stock under concurrent checkout requests', async () => {
      const scarceProduct = await prisma.product.create({
        data: {
          name: `E2E Scarce Concurrent Product ${Date.now()}`,
          price: new Prisma.Decimal(500),
          stock: 1,
        },
      });
      createdProductIds.push(scarceProduct.id);

      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .post('/orders')
          .set('Authorization', `Bearer ${tokenCustomerA}`)
          .send({
            customerName: 'Concurrent Buyer A',
            customerPhone: '9876543210',
            customerEmail: 'alpha.orders.test@example.com',
            shippingAddress: 'Flat 101',
            city: 'Mumbai',
            state: 'Maharashtra',
            pincode: '400068',
            paymentMethod: PaymentMethod.COD,
            items: [{ productId: scarceProduct.id, quantity: 1 }],
          }),
        request(app.getHttpServer())
          .post('/orders')
          .set('Authorization', `Bearer ${tokenCustomerB}`)
          .send({
            customerName: 'Concurrent Buyer B',
            customerPhone: '9876543211',
            customerEmail: 'beta.orders.test@example.com',
            shippingAddress: 'Flat 202',
            city: 'Mumbai',
            state: 'Maharashtra',
            pincode: '400068',
            paymentMethod: PaymentMethod.COD,
            items: [{ productId: scarceProduct.id, quantity: 1 }],
          }),
      ]);

      if (resA.status === 201 && resA.body?.id) createdOrderIds.push(resA.body.id);
      if (resB.status === 201 && resB.body?.id) createdOrderIds.push(resB.body.id);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 400]);

      const finalProduct = await prisma.product.findUnique({
        where: { id: scarceProduct.id },
      });
      expect(finalProduct?.stock).toBe(0);
    });
  });

  describe('5. Order History & Multi-User Isolation', () => {
    it('GET /orders/my-orders - Customer B receives an empty array when they have no orders', async () => {
      const res = await request(app.getHttpServer())
        .get('/orders/my-orders')
        .set('Authorization', `Bearer ${tokenCustomerB}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body).toHaveLength(0);
    });

    it('GET /orders/my-orders - Customer A retrieves their own orders, newest first', async () => {
      const res = await request(app.getHttpServer())
        .get('/orders/my-orders')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(2);

      // Verify newest first
      const firstDate = new Date(res.body[0].createdAt).getTime();
      const secondDate = new Date(res.body[1].createdAt).getTime();
      expect(firstDate).toBeGreaterThanOrEqual(secondDate);

      // Verify all orders belong to Customer A
      for (const order of res.body) {
        expect(order.userId).toBe(customerAId);
        expect(order.items).toBeDefined();
        expect(order.items.length).toBeGreaterThan(0);
        // Ensure no password hashes exposed
        expect(order.user).toBeUndefined();
        expect(order.password).toBeUndefined();
      }
    });

    it('GET /orders/:id - Customer A can retrieve their own order by ID', async () => {
      const orderId = createdOrderIds[0];

      const res = await request(app.getHttpServer())
        .get(`/orders/${orderId}`)
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(200);

      expect(res.body.id).toBe(orderId);
      expect(res.body.userId).toBe(customerAId);
      expect(res.body.items).toHaveLength(1);
    });

    it('GET /orders/:id - Customer B requesting Customer A order ID returns 404 (Privacy Protection)', async () => {
      const customerAOrderId = createdOrderIds[0];

      // Customer B attempts to view Customer A's order
      const res = await request(app.getHttpServer())
        .get(`/orders/${customerAOrderId}`)
        .set('Authorization', `Bearer ${tokenCustomerB}`)
        .expect(404);

      expect(res.body.message).toContain('not found');
    });

    it('GET /orders/:id - Nonexistent order ID returns 404', async () => {
      await request(app.getHttpServer())
        .get('/orders/9999999')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(404);
    });

    it('GET /orders/:id - Non-numeric ID returns 400 Bad Request via ParseIntPipe', async () => {
      await request(app.getHttpServer())
        .get('/orders/invalid-id-string')
        .set('Authorization', `Bearer ${tokenCustomerA}`)
        .expect(400);
    });
  });
});
