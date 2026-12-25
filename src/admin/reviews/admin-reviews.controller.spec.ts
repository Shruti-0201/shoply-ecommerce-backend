import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { AdminReviewsController } from './admin-reviews.controller.js';
import { AdminReviewsService } from './admin-reviews.service.js';
import { ReviewsService } from '../../reviews/reviews.service.js';
import { AuthModule } from '../../auth/auth.module.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { QueryAdminReviewsDto } from './dto/query-admin-reviews.dto.js';

describe('AdminReviewsController', () => {
  describe('Unit delegation', () => {
    let controller: AdminReviewsController;
    let service: {
      findAll: ReturnType<typeof vi.fn>;
      findOne: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };

    beforeEach(async () => {
      service = {
        findAll: vi.fn(),
        findOne: vi.fn(),
        remove: vi.fn(),
      };
      const module: TestingModule = await Test.createTestingModule({
        controllers: [AdminReviewsController],
        providers: [
          {
            provide: AdminReviewsService,
            useValue: service,
          },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .compile();

      controller = module.get<AdminReviewsController>(AdminReviewsController);
    });

    it('should delegate findAll, findOne, and remove to AdminReviewsService', async () => {
      const query: QueryAdminReviewsDto = { page: 1, limit: 10 };
      const listRes = { reviews: [], total: 0, page: 1, limit: 10, totalPages: 1 };
      const detailRes = { id: 1, rating: 5 };
      const deleteRes = { success: true, deletedReviewId: 1 };

      service.findAll.mockResolvedValue(listRes);
      service.findOne.mockResolvedValue(detailRes);
      service.remove.mockResolvedValue(deleteRes);

      expect(await controller.findAll(query)).toEqual(listRes);
      expect(service.findAll).toHaveBeenCalledWith(query);

      expect(await controller.findOne(1)).toEqual(detailRes);
      expect(service.findOne).toHaveBeenCalledWith(1);

      expect(await controller.remove(1)).toEqual(deleteRes);
      expect(service.remove).toHaveBeenCalledWith(1);
    });
  });

  describe('Auth, RBAC, Validation & HTTP Contracts (in-memory with mocked Prisma)', () => {
    let app: INestApplication | undefined;
    let jwtService: JwtService;

    const mockPrisma = {
      user: {
        findUnique: vi.fn(),
      },
      product: {
        findUnique: vi.fn(),
      },
      review: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        delete: vi.fn(),
        aggregate: vi.fn(),
        groupBy: vi.fn(),
      },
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
        controllers: [AdminReviewsController],
        providers: [AdminReviewsService, ReviewsService],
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

    it('should return 401 when unauthenticated on all admin review routes', async () => {
      expect((await request(app!.getHttpServer()).get('/admin/reviews')).status).toBe(401);
      expect((await request(app!.getHttpServer()).get('/admin/reviews/1')).status).toBe(401);
      expect((await request(app!.getHttpServer()).delete('/admin/reviews/1')).status).toBe(401);
    });

    it('should return 403 when accessed by CUSTOMER on all admin review routes', async () => {
      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });

      expect(
        (
          await request(app!.getHttpServer())
            .get('/admin/reviews')
            .set('Authorization', `Bearer ${customerToken}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app!.getHttpServer())
            .get('/admin/reviews/1')
            .set('Authorization', `Bearer ${customerToken}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app!.getHttpServer())
            .delete('/admin/reviews/1')
            .set('Authorization', `Bearer ${customerToken}`)
        ).status,
      ).toBe(403);
    });

    it('should validate query parameters and numeric route IDs (400)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });

      const invalidRating = await request(app!.getHttpServer())
        .get('/admin/reviews?rating=6')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(invalidRating.status).toBe(400);

      const unknownParam = await request(app!.getHttpServer())
        .get('/admin/reviews?unknownField=1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(unknownParam.status).toBe(400);

      const invalidId = await request(app!.getHttpServer())
        .get('/admin/reviews/abc')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(invalidId.status).toBe(400);
    });

    it('GET /admin/reviews should return paginated reviews without exposing passwords for ADMIN', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockPrisma.review.count.mockResolvedValue(1);
      mockPrisma.review.findMany.mockResolvedValue([
        {
          id: 101,
          rating: 5,
          comment: 'Very sturdy',
          productId: 2,
          userId: 58,
          createdAt: new Date('2026-12-01T10:00:00.000Z'),
          updatedAt: new Date('2026-12-01T10:00:00.000Z'),
          user: { id: 58, name: 'Test Customer', email: 'customer@example.com' },
          product: { id: 2, name: 'Wireless Headphones', imageUrl: '/img.jpg' },
        },
      ]);

      const res = await request(app!.getHttpServer())
        .get('/admin/reviews?page=1&limit=10&rating=5')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.reviews).toHaveLength(1);
      expect(res.body.reviews[0].customer.password).toBeUndefined();
    });

    it('GET /admin/reviews/:id should return 200 with details or 404 when nonexistent', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });
      mockPrisma.review.findUnique.mockResolvedValueOnce(null);

      const missing = await request(app!.getHttpServer())
        .get('/admin/reviews/9999')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missing.status).toBe(404);

      mockPrisma.review.findUnique.mockResolvedValueOnce({
        id: 101,
        rating: 4,
        comment: 'Solid',
        productId: 2,
        userId: 58,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
        user: { id: 58, name: 'Test Customer', email: 'customer@example.com' },
        product: {
          id: 2,
          name: 'Wireless Headphones',
          imageUrl: '/img.jpg',
          price: new Prisma.Decimal('1999'),
          stock: 43,
          category: { id: 4, name: 'Electronics' },
        },
      });
      mockPrisma.product.findUnique.mockResolvedValue({ id: 2 });
      mockPrisma.review.aggregate.mockResolvedValue({
        _avg: { rating: 4 },
        _count: { rating: 1 },
      });
      mockPrisma.review.groupBy.mockResolvedValue([
        { rating: 4, _count: { rating: 1 } },
      ]);

      const ok = await request(app!.getHttpServer())
        .get('/admin/reviews/101')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(ok.status).toBe(200);
      expect(ok.body.id).toBe(101);
      expect(ok.body.product.ratingSummary.averageRating).toBe(4);
    });

    it('DELETE /admin/reviews/:id should delete review, recalculate rating, and return 404 when missing', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });

      mockPrisma.review.findUnique.mockResolvedValueOnce({ id: 101, productId: 2 });
      mockPrisma.review.delete.mockResolvedValueOnce({ id: 101 });
      mockPrisma.product.findUnique.mockResolvedValueOnce({ id: 2 });
      mockPrisma.review.aggregate.mockResolvedValueOnce({
        _avg: { rating: null },
        _count: { rating: 0 },
      });
      mockPrisma.review.groupBy.mockResolvedValueOnce([]);

      const delRes = await request(app!.getHttpServer())
        .delete('/admin/reviews/101')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.deletedReviewId).toBe(101);
      expect(delRes.body.updatedProductRating.reviewCount).toBe(0);
      expect(delRes.body.updatedProductRating.averageRating).toBeNull();

      // Repeated deletion returns 404
      mockPrisma.review.findUnique.mockResolvedValueOnce(null);
      const missingRes = await request(app!.getHttpServer())
        .delete('/admin/reviews/101')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missingRes.status).toBe(404);
    });
  });
});
