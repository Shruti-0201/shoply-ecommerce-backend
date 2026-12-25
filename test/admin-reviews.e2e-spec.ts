import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Role } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Review Management APIs End-to-End Tests (Isolated Test Data)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const customer1Email = 'admin.reviews.e2e.c1@example.com';
  const customer2Email = 'admin.reviews.e2e.c2@example.com';
  const customerPassword = 'CustomerSecurePassword123!';
  let customer1Token: string;
  let customer2Token: string;
  let customer1Id: number;
  let customer2Id: number;

  const adminEmail = 'admin.reviews.e2e.admin@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminId: number;
  let adminToken: string;

  let isolatedCategoryId: number;
  let isolatedProductId: number;
  let review1Id: number;
  let review2Id: number;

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

    // Cleanup any leftover isolated users from a prior failed run
    await prisma.user.deleteMany({
      where: { email: { in: [customer1Email, customer2Email, adminEmail] } },
    });

    // 1. Register two isolated test customers
    const c1Res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Review Tester Alpha',
        email: customer1Email,
        password: customerPassword,
      });
    customer1Token = c1Res.body.accessToken;
    customer1Id = c1Res.body.user.id;

    const c2Res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Review Tester Beta',
        email: customer2Email,
        password: customerPassword,
      });
    customer2Token = c2Res.body.accessToken;
    customer2Id = c2Res.body.user.id;

    // 2. Create isolated ADMIN account and log in through auth API
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    const createdAdmin = await prisma.user.create({
      data: {
        name: 'Reviews Test Admin',
        email: adminEmail,
        password: adminPasswordHash,
        role: Role.ADMIN,
      },
    });
    adminId = createdAdmin.id;

    const adminRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: adminEmail,
        password: adminPassword,
      });
    adminToken = adminRes.body.accessToken;

    // 3. Create an isolated category & product strictly for Stage 7.8B E2E tests
    const cat = await prisma.category.create({
      data: {
        name: `E2E Reviews Cat ${Date.now()}`,
        description: 'Isolated category for admin review E2E tests',
      },
    });
    isolatedCategoryId = cat.id;

    const prod = await prisma.product.create({
      data: {
        name: `E2E Isolated Review Gadget ${Date.now()}`,
        description: 'Isolated test product',
        price: 1299,
        stock: 25,
        categoryId: isolatedCategoryId,
      },
    });
    isolatedProductId = prod.id;

    // 4. Submit 2 isolated reviews through the real customer review API
    const r1Res = await request(app.getHttpServer())
      .post(`/reviews/products/${isolatedProductId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({
        rating: 5,
        comment: 'Outstanding isolated gadget performance',
      });
    expect(r1Res.status).toBe(201);
    review1Id = r1Res.body.id;

    // Small delay so timestamps are strictly ordered (review2 newer than review1)
    await new Promise((r) => setTimeout(r, 25));

    const r2Res = await request(app.getHttpServer())
      .post(`/reviews/products/${isolatedProductId}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({
        rating: 1,
        comment: 'Defective packaging noticed in test run',
      });
    expect(r2Res.status).toBe(201);
    review2Id = r2Res.body.id;
  });

  afterAll(async () => {
    // Delete ONLY the isolated test data created in beforeAll
    if (isolatedProductId) {
      await prisma.review.deleteMany({
        where: { productId: isolatedProductId },
      });
      await prisma.product.deleteMany({
        where: { id: isolatedProductId },
      });
    }
    if (isolatedCategoryId) {
      await prisma.category.deleteMany({
        where: { id: isolatedCategoryId },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [customer1Id, customer2Id, adminId].filter(Boolean) } },
    });

    await app.close();
  });

  describe('Security & RBAC Protection', () => {
    it('should reject unauthenticated requests with 401', async () => {
      expect((await request(app.getHttpServer()).get('/admin/reviews')).status).toBe(401);
      expect(
        (await request(app.getHttpServer()).get(`/admin/reviews/${review1Id}`)).status,
      ).toBe(401);
      expect(
        (await request(app.getHttpServer()).delete(`/admin/reviews/${review1Id}`)).status,
      ).toBe(401);
    });

    it('should reject CUSTOMER tokens with 403', async () => {
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/reviews')
            .set('Authorization', `Bearer ${customer1Token}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .get(`/admin/reviews/${review1Id}`)
            .set('Authorization', `Bearer ${customer1Token}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .delete(`/admin/reviews/${review1Id}`)
            .set('Authorization', `Bearer ${customer1Token}`)
        ).status,
      ).toBe(403);
    });
  });

  describe('Listing, Filtering, Pagination & Sorting', () => {
    it('GET /admin/reviews should list reviews with pagination and no password exposure', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/reviews?productId=${isolatedProductId}&page=1&limit=1`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      expect(res.body.totalPages).toBe(2);
      expect(res.body.page).toBe(1);
      expect(res.body.limit).toBe(1);
      expect(res.body.reviews).toHaveLength(1);
      // Default sort: newest first -> review2Id
      expect(res.body.reviews[0].id).toBe(review2Id);
      expect(res.body.reviews[0].customer.password).toBeUndefined();
    });

    it('GET /admin/reviews should support oldest-first sorting (sortOrder=asc)', async () => {
      const res = await request(app.getHttpServer())
        .get(
          `/admin/reviews?productId=${isolatedProductId}&sortOrder=asc&limit=10`,
        )
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.reviews.map((r: any) => r.id)).toEqual([
        review1Id,
        review2Id,
      ]);
    });

    it('GET /admin/reviews should filter by rating and search across customer name/email/comment', async () => {
      const byRating = await request(app.getHttpServer())
        .get(`/admin/reviews?productId=${isolatedProductId}&rating=5`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(byRating.status).toBe(200);
      expect(byRating.body.reviews).toHaveLength(1);
      expect(byRating.body.reviews[0].id).toBe(review1Id);

      const byEmail = await request(app.getHttpServer())
        .get(`/admin/reviews?search=${encodeURIComponent(customer2Email)}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(byEmail.status).toBe(200);
      expect(byEmail.body.reviews).toHaveLength(1);
      expect(byEmail.body.reviews[0].id).toBe(review2Id);

      const byComment = await request(app.getHttpServer())
        .get('/admin/reviews?search=Outstanding%20isolated%20gadget')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(byComment.status).toBe(200);
      expect(byComment.body.reviews).toHaveLength(1);
      expect(byComment.body.reviews[0].id).toBe(review1Id);
    });
  });

  describe('Review Details & Nonexistent Handling', () => {
    it('GET /admin/reviews/:id should return detailed review with customer and product rating summary', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/reviews/${review1Id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(review1Id);
      expect(res.body.rating).toBe(5);
      expect(res.body.customer.email).toBe(customer1Email);
      expect(res.body.customer.password).toBeUndefined();
      expect(res.body.product.id).toBe(isolatedProductId);
      // (5 + 1) / 2 = 3.0 averageRating across 2 reviews
      expect(res.body.product.ratingSummary.reviewCount).toBe(2);
      expect(res.body.product.ratingSummary.averageRating).toBe(3);
    });

    it('GET /admin/reviews/:id should return 404 for nonexistent review ID', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/reviews/99999999')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Permanent Review Deletion & Rating Recalculation', () => {
    it('DELETE /admin/reviews/:id should delete isolated review, recalculate product rating, and preserve customer/product', async () => {
      // Delete the 1-star review (review2Id) -> remaining review1Id is 5-star!
      const delRes = await request(app.getHttpServer())
        .delete(`/admin/reviews/${review2Id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.deletedReviewId).toBe(review2Id);
      expect(delRes.body.updatedProductRating.reviewCount).toBe(1);
      expect(delRes.body.updatedProductRating.averageRating).toBe(5);

      // Verify public product & summary APIs dynamically reflect recalculated rating (3.0 -> 5.0, count 2 -> 1)
      const productRes = await request(app.getHttpServer()).get(
        `/products/${isolatedProductId}`,
      );
      expect(productRes.status).toBe(200);
      expect(productRes.body.reviewCount).toBe(1);
      expect(productRes.body.averageRating).toBe(5);

      const summaryRes = await request(app.getHttpServer()).get(
        `/reviews/products/${isolatedProductId}/summary`,
      );
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.reviewCount).toBe(1);
      expect(summaryRes.body.averageRating).toBe(5);

      // Verify customer account still exists intact
      const userStillExists = await prisma.user.findUnique({
        where: { id: customer2Id },
      });
      expect(userStillExists).not.toBeNull();

      // Verify repeated deletion returns 404
      const repeatRes = await request(app.getHttpServer())
        .delete(`/admin/reviews/${review2Id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(repeatRes.status).toBe(404);
    });

    it('Customer review APIs remain functional after admin deletion (customer2 can re-review and delete own review)', async () => {
      const recreateRes = await request(app.getHttpServer())
        .post(`/reviews/products/${isolatedProductId}`)
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ rating: 3, comment: 'Updated customer experience' });

      expect(recreateRes.status).toBe(201);
      const newReviewId = recreateRes.body.id;

      // Owner deletes own review
      const customerDelRes = await request(app.getHttpServer())
        .delete(`/reviews/${newReviewId}`)
        .set('Authorization', `Bearer ${customer2Token}`);
      expect(customerDelRes.status).toBe(200);
    });
  });
});
