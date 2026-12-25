import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OrderStatus, Role } from '@prisma/client';
import { AdminCustomersController } from './admin-customers.controller.js';
import { AdminCustomersService } from './admin-customers.service.js';
import { AuthModule } from '../../auth/auth.module.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { QueryAdminCustomersDto } from './dto/query-admin-customers.dto.js';

describe('AdminCustomersController', () => {
  describe('Unit delegation', () => {
    let controller: AdminCustomersController;
    let service: {
      findAll: ReturnType<typeof vi.fn>;
      findOne: ReturnType<typeof vi.fn>;
      getCustomerOrderHistory: ReturnType<typeof vi.fn>;
      removeTestCustomer: ReturnType<typeof vi.fn>;
    };

    beforeEach(async () => {
      service = {
        findAll: vi.fn(),
        findOne: vi.fn(),
        getCustomerOrderHistory: vi.fn(),
        removeTestCustomer: vi.fn(),
      };
      const module: TestingModule = await Test.createTestingModule({
        controllers: [AdminCustomersController],
        providers: [
          {
            provide: AdminCustomersService,
            useValue: service,
          },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .compile();

      controller = module.get<AdminCustomersController>(
        AdminCustomersController,
      );
    });

    it('should delegate findAll to AdminCustomersService', async () => {
      const query: QueryAdminCustomersDto = { page: 1, limit: 10 };
      const expected = {
        customers: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
      service.findAll.mockResolvedValue(expected);

      const result = await controller.findAll(query);
      expect(service.findAll).toHaveBeenCalledWith(query);
      expect(result).toEqual(expected);
    });

    it('should delegate removeTestCustomer to AdminCustomersService', async () => {
      const expected = {
        success: true,
        message: 'Deleted',
        deletedCustomerId: 182,
        deletedEmail: 'stage76a.manual.customer@example.com',
        deletedOrdersCount: 2,
      };
      service.removeTestCustomer.mockResolvedValue(expected);

      const result = await controller.removeTestCustomer(182);
      expect(service.removeTestCustomer).toHaveBeenCalledWith(182);
      expect(result).toEqual(expected);
    });

    it('should delegate findOne and getCustomerOrderHistory to AdminCustomersService', async () => {
      const detail = { id: 58, name: 'Test Customer', orders: [] };
      const hist: unknown[] = [];
      service.findOne.mockResolvedValue(detail);
      service.getCustomerOrderHistory.mockResolvedValue(hist);

      expect(await controller.findOne(58)).toEqual(detail);
      expect(service.findOne).toHaveBeenCalledWith(58);

      expect(await controller.getCustomerOrderHistory(58, 37)).toEqual(hist);
      expect(service.getCustomerOrderHistory).toHaveBeenCalledWith(58, 37);
    });
  });

  describe('Auth, RBAC & Safe Deletion Protection (in-memory HTTP with mocked Prisma)', () => {
    let app: INestApplication | undefined;
    let jwtService: JwtService;

    const mockTx = {
      user: {
        findUnique: vi.fn(),
        deleteMany: vi.fn(),
      },
      order: {
        findMany: vi.fn(),
        count: vi.fn(),
        deleteMany: vi.fn(),
      },
      review: {
        count: vi.fn(),
      },
      orderStatusHistory: {
        count: vi.fn(),
        deleteMany: vi.fn(),
      },
      orderItem: {
        deleteMany: vi.fn(),
      },
      product: {
        update: vi.fn(),
        updateMany: vi.fn(),
      },
    };

    const mockPrisma = {
      user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        count: vi.fn(),
        findMany: vi.fn(),
      },
      order: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
      review: {
        groupBy: vi.fn(),
      },
      orderStatusHistory: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    };

    async function signAdminToken() {
      return jwtService.signAsync({
        sub: 81,
        email: 'admin@shoply.com',
        name: 'Admin',
        role: Role.ADMIN,
      });
    }

    async function signCustomerToken() {
      return jwtService.signAsync({
        sub: 58,
        email: 'customer@example.com',
        name: 'Customer',
        role: Role.CUSTOMER,
      });
    }

    beforeEach(async () => {
      vi.clearAllMocks();
      mockPrisma.$transaction.mockImplementation(
        async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
      );

      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [() => ({ JWT_SECRET: 'unit-test-jwt-secret' })],
          }),
          PrismaModule,
          AuthModule,
        ],
        controllers: [AdminCustomersController],
        providers: [AdminCustomersService],
      })
        .overrideProvider(PrismaService)
        .useValue(mockPrisma)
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

      jwtService = moduleFixture.get(JwtService);
    });

    afterEach(async () => {
      if (app) {
        await app.close();
        app = undefined;
      }
    });

    it('GET /admin/customers should return 401 when unauthenticated', async () => {
      const res = await request(app!.getHttpServer()).get('/admin/customers');
      expect(res.status).toBe(401);
    });

    it('GET /admin/customers should return 403 when accessed by CUSTOMER', async () => {
      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });

      const res = await request(app!.getHttpServer())
        .get('/admin/customers')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(403);
    });

    it('GET /admin/customers should return 200 for ADMIN with eligibility flags and no passwords', async () => {
      const adminToken = await signAdminToken();

      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockPrisma.user.count.mockResolvedValue(1);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 182,
          name: 'Stage 7.6A Customer',
          email: 'stage76a.manual.customer@example.com',
          createdAt: new Date('2026-11-27T07:17:24.233Z'),
        },
      ]);
      mockPrisma.order.groupBy
        .mockResolvedValueOnce([{ userId: 182, _count: { id: 2 } }]) // total
        .mockResolvedValueOnce([]) // non-cancelled spend
        .mockResolvedValueOnce([{ userId: 182, _count: { id: 2 } }]) // cancelled
        .mockResolvedValueOnce([]) // ineligible orders
        .mockResolvedValueOnce([]); // cancelledBy
      mockPrisma.review.groupBy.mockResolvedValue([]);
      mockPrisma.orderStatusHistory.groupBy.mockResolvedValue([]);

      const res = await request(app!.getHttpServer())
        .get('/admin/customers?page=1&limit=10')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.customers).toHaveLength(1);
      expect(res.body.customers[0].password).toBeUndefined();
      expect(res.body.customers[0].isTestCleanupEligible).toBe(true);
      expect(res.body.customers[0].cancelledOrderCount).toBe(2);
    });

    it('DELETE /admin/customers/:id should return 401 when unauthenticated', async () => {
      const res = await request(app!.getHttpServer()).delete(
        '/admin/customers/182',
      );
      expect(res.status).toBe(401);
    });

    it('DELETE /admin/customers/:id should return 403 when accessed by CUSTOMER', async () => {
      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/182')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(403);
    });

    it('DELETE /admin/customers/:id should validate numeric ID via ParseIntPipe', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/not-a-number')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });

    it('DELETE /admin/customers/:id should delete an eligible test customer and cancelled orders for ADMIN', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });

      mockTx.user.findUnique.mockResolvedValue({
        id: 182,
        name: 'Stage 7.6A Customer',
        email: 'stage76a.manual.customer@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 60,
          orderNumber: 'SHP-60',
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
        {
          id: 61,
          orderNumber: 'SHP-61',
          status: OrderStatus.CANCELLED,
          isStockRestored: true,
        },
      ]);
      mockTx.review.count.mockResolvedValue(0);
      mockTx.order.count.mockResolvedValue(0);
      mockTx.orderStatusHistory.count.mockResolvedValue(0);
      mockTx.orderStatusHistory.deleteMany.mockResolvedValue({ count: 2 });
      mockTx.orderItem.deleteMany.mockResolvedValue({ count: 2 });
      mockTx.order.deleteMany.mockResolvedValue({ count: 2 });
      mockTx.user.deleteMany.mockResolvedValue({ count: 1 });

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/182')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.deletedCustomerId).toBe(182);
      expect(res.body.deletedOrdersCount).toBe(2);

      // Repeated deletion returns 404
      mockTx.user.findUnique.mockResolvedValue(null);
      const repeatRes = await request(app!.getHttpServer())
        .delete('/admin/customers/182')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(repeatRes.status).toBe(404);
    });

    it('DELETE /admin/customers/:id should reject ADMIN target account (400)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Shoply Admin',
        email: 'admin@example.com',
        role: Role.ADMIN,
      });

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/81')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('ADMIN');
    });

    it('DELETE /admin/customers/:id should reject non-example.com customer (400)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue({
        id: 58,
        name: 'Real Customer',
        email: 'customer@example.org',
        role: Role.CUSTOMER,
      });

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/58')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('@example.com');
    });

    it('DELETE /admin/customers/:id should reject non-cancelled orders (409)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue({
        id: 200,
        name: 'Active Test',
        email: 'active@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 70,
          orderNumber: 'SHP-70',
          status: OrderStatus.CONFIRMED,
          isStockRestored: false,
        },
      ]);

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/200')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('CANCELLED');
    });

    it('DELETE /admin/customers/:id should reject cancelled order without stock restored (409)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue({
        id: 201,
        name: 'Unrestored Test',
        email: 'unrestored@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([
        {
          id: 71,
          orderNumber: 'SHP-71',
          status: OrderStatus.CANCELLED,
          isStockRestored: false,
        },
      ]);

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/201')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('isStockRestored');
    });

    it('DELETE /admin/customers/:id should reject customer with reviews (409)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue({
        id: 202,
        name: 'Reviewer Test',
        email: 'reviewer@example.com',
        role: Role.CUSTOMER,
      });
      mockTx.order.findMany.mockResolvedValue([]);
      mockTx.review.count.mockResolvedValue(2);

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/202')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('review');
    });

    it('DELETE /admin/customers/:id should return 404 for nonexistent customer ID', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockTx.user.findUnique.mockResolvedValue(null);

      const res = await request(app!.getHttpServer())
        .delete('/admin/customers/99999')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
    });

    it('GET /admin/customers/:id should enforce 401/403 RBAC, 404 on ADMIN/missing, and return safe customer details for ADMIN', async () => {
      // 401 unauthenticated
      const unauth = await request(app!.getHttpServer()).get('/admin/customers/58');
      expect(unauth.status).toBe(401);

      // 403 customer
      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });
      const forbidden = await request(app!.getHttpServer())
        .get('/admin/customers/58')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(forbidden.status).toBe(403);

      // 404 when ADMIN ID or missing customer requested
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockPrisma.user.findFirst.mockResolvedValue(null);
      const missingRes = await request(app!.getHttpServer())
        .get('/admin/customers/81')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missingRes.status).toBe(404);

      // 200 valid CUSTOMER details
      mockPrisma.user.findFirst.mockResolvedValue({
        id: 58,
        name: 'Test Customer',
        email: 'customer@example.com',
        role: Role.CUSTOMER,
        createdAt: new Date('2026-11-18T09:56:44.453Z'),
      });
      mockPrisma.order.findMany.mockResolvedValue([
        {
          id: 37,
          orderNumber: 'SHP-20261127-B2EBE9B4',
          createdAt: new Date('2026-11-27T06:39:58.706Z'),
          updatedAt: new Date('2026-11-27T06:58:30.298Z'),
          status: OrderStatus.CANCELLED,
          paymentMethod: 'COD',
          paymentStatus: 'PENDING',
          subtotal: 1899,
          deliveryFee: 0,
          total: 1899,
          cancellationReason: null,
          cancelledAt: null,
          isStockRestored: false,
          customerName: 'Test Recipient',
          customerPhone: '9876543221',
          customerEmail: 'recipient@example.com',
          shippingAddress: 'Near Star Pales',
          apartment: 'Sunshine building',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400000',
          items: [],
          statusHistory: [],
        },
      ]);

      const okRes = await request(app!.getHttpServer())
        .get('/admin/customers/58')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.id).toBe(58);
      expect(okRes.body.name).toBe('Test Customer');
      expect(okRes.body.password).toBeUndefined();
      expect(okRes.body.orderCount).toBe(1);
      expect(okRes.body.cancelledOrderCount).toBe(1);
      expect(okRes.body.totalSpent).toBe(0);
      expect(okRes.body.orders[0].shippingRecipient.name).toBe('Test Recipient');
    });

    it('GET /admin/customers/:id/orders/:orderId/history should verify ownership and RBAC', async () => {
      const unauth = await request(app!.getHttpServer()).get(
        '/admin/customers/58/orders/37/history',
      );
      expect(unauth.status).toBe(401);

      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });
      const forbidden = await request(app!.getHttpServer())
        .get('/admin/customers/58/orders/37/history')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(forbidden.status).toBe(403);

      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockPrisma.user.findFirst.mockResolvedValue({ id: 58 });
      // Order owned by another user -> 404
      mockPrisma.order.findFirst.mockResolvedValue(null);
      const wrongOwnerRes = await request(app!.getHttpServer())
        .get('/admin/customers/58/orders/60/history')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(wrongOwnerRes.status).toBe(404);

      // Valid owned order -> 200
      mockPrisma.order.findFirst.mockResolvedValue({ id: 37 });
      mockPrisma.orderStatusHistory.findMany.mockResolvedValue([]);
      const okHistRes = await request(app!.getHttpServer())
        .get('/admin/customers/58/orders/37/history')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(okHistRes.status).toBe(200);
      expect(okHistRes.body).toEqual([]);
    });
  });
});
