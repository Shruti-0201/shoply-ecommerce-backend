import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';

describe('Reviews API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reviewsService: ReviewsService;
  let existingProductId: number;
  let tempUserId: number;
  let anotherUserId: number;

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
    reviewsService = app.get(ReviewsService);

    // Clean up any stale test users/product from previous runs
    await prisma.user.deleteMany({
      where: {
        email: { in: ['aarav.sharma@example.com', 'priya.patel@example.com'] },
      },
    });
    await prisma.product.deleteMany({
      where: { name: 'Reviews E2E Isolated Product' },
    });

    // Create an isolated zero-review product for deterministic review calculations
    const category = await prisma.category.findFirst({ orderBy: { id: 'asc' } });
    const product = await prisma.product.create({
      data: {
        name: 'Reviews E2E Isolated Product',
        description: 'Temporary isolated product for reviews E2E tests',
        price: 999,
        stock: 10,
        categoryId: category?.id ?? null,
      },
    });
    existingProductId = product.id;

    // Create temporary users for testing
    const user1 = await prisma.user.create({
      data: {
        name: 'Aarav Sharma',
        email: 'aarav.sharma@example.com',
        password: 'hashed_secret_password_1',
      },
    });
    tempUserId = user1.id;

    const user2 = await prisma.user.create({
      data: {
        name: 'Priya Patel',
        email: 'priya.patel@example.com',
        password: 'hashed_secret_password_2',
      },
    });
    anotherUserId = user2.id;
  });

  afterAll(async () => {
    // Clean up temporary users & isolated test product
    if (tempUserId) {
      await prisma.user.deleteMany({ where: { id: { in: [tempUserId, anotherUserId] } } });
    }
    if (existingProductId) {
      await prisma.product.deleteMany({ where: { id: existingProductId } });
    }
    await app.close();
  });

  describe('HTTP Public Endpoints', () => {
    it('GET /reviews/products/:productId - should return empty array for product with 0 reviews', () => {
      return request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}`)
        .expect(200)
        .expect((res) => {
          expect(Array.isArray(res.body)).toBe(true);
        });
    });

    it('GET /reviews/products/:productId - should return 404 for nonexistent product', () => {
      return request(app.getHttpServer())
        .get('/reviews/products/999999')
        .expect(404)
        .expect((res) => {
          expect(res.body.message).toContain('Product with ID 999999 not found');
        });
    });

    it('GET /reviews/:id - should return 404 for nonexistent review ID', () => {
      return request(app.getHttpServer())
        .get('/reviews/999999')
        .expect(404)
        .expect((res) => {
          expect(res.body.message).toContain('Review with ID 999999 not found');
        });
    });

    it('GET /reviews/products/:productId/summary - should return empty summary when product has 0 reviews', () => {
      return request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}/summary`)
        .expect(200)
        .expect((res) => {
          expect(res.body).toEqual({
            productId: existingProductId,
            averageRating: null,
            reviewCount: 0,
            ratingDistribution: {
              '1': 0,
              '2': 0,
              '3': 0,
              '4': 0,
              '5': 0,
            },
          });
        });
    });

    it('GET /reviews/products/:productId/summary - should return 404 for nonexistent product', () => {
      return request(app.getHttpServer())
        .get('/reviews/products/999999/summary')
        .expect(404)
        .expect((res) => {
          expect(res.body.message).toContain('Product with ID 999999 not found');
        });
    });
  });

  describe('HTTP Protected Endpoints without Authentication (Security Guardrails)', () => {
    it('POST /reviews/products/:productId - should return 401 when no session exists', () => {
      return request(app.getHttpServer())
        .post(`/reviews/products/${existingProductId}`)
        .send({ rating: 5, comment: 'Nice product' })
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toContain('Authentication required');
        });
    });

    it('PATCH /reviews/:id - should return 401 when no session exists', () => {
      return request(app.getHttpServer())
        .patch('/reviews/1')
        .send({ rating: 4 })
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toContain('Authentication required');
        });
    });

    it('DELETE /reviews/:id - should return 401 when no session exists', () => {
      return request(app.getHttpServer())
        .delete('/reviews/1')
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toContain('Authentication required');
        });
    });
  });

  describe('Service Foundation with Real PostgreSQL Database', () => {
    let createdReviewId: number;

    it('should create a valid review and strictly exclude password field', async () => {
      const review = await reviewsService.create(existingProductId, tempUserId, {
        rating: 5,
        comment: 'Outstanding build quality and fast delivery!',
      });

      expect(review).toBeDefined();
      expect(review.rating).toBe(5);
      expect(review.comment).toBe('Outstanding build quality and fast delivery!');
      expect(review.user.name).toBe('Aarav Sharma');
      expect((review.user as any).password).toBeUndefined();

      createdReviewId = review.id;
    });

    it('GET /reviews/products/:productId - should now include the newly created review', async () => {
      const res = await request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}`)
        .expect(200);

      expect(res.body.length).toBeGreaterThanOrEqual(1);
      const found = res.body.find((r: any) => r.id === createdReviewId);
      expect(found).toBeDefined();
      expect(found.rating).toBe(5);
      expect(found.user.password).toBeUndefined();
    });

    it('GET /reviews/:id - should return the individual review with product & user summaries and no password', async () => {
      const res = await request(app.getHttpServer())
        .get(`/reviews/${createdReviewId}`)
        .expect(200);

      expect(res.body.id).toBe(createdReviewId);
      expect(res.body.rating).toBe(5);
      expect(res.body.product).toBeDefined();
      expect(res.body.user).toBeDefined();
      expect(res.body.user.password).toBeUndefined();
    });

    it('GET /reviews/products/:productId/summary - should calculate correct summary for product with one review', async () => {
      const res = await request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}/summary`)
        .expect(200);

      expect(res.body).toEqual({
        productId: existingProductId,
        averageRating: 5.0,
        reviewCount: 1,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 1,
        },
      });
    });

    let secondReviewId: number;

    it('should create a second review and dynamically recalculate average rating and distribution', async () => {
      const secondReview = await reviewsService.create(existingProductId, anotherUserId, {
        rating: 3,
        comment: 'Good product but average battery life',
      });
      secondReviewId = secondReview.id;

      const res = await request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}/summary`)
        .expect(200);

      // (5 + 3) / 2 = 4.0
      expect(res.body).toEqual({
        productId: existingProductId,
        averageRating: 4.0,
        reviewCount: 2,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 1,
          '4': 0,
          '5': 1,
        },
      });
    });

    it('updating a review should dynamically change the calculated average and distribution', async () => {
      // Update second review rating from 3 to 1
      await reviewsService.update(secondReviewId, anotherUserId, {
        rating: 1,
        comment: 'Disappointed after further testing',
      });

      const res = await request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}/summary`)
        .expect(200);

      // (5 + 1) / 2 = 3.0
      expect(res.body).toEqual({
        productId: existingProductId,
        averageRating: 3.0,
        reviewCount: 2,
        ratingDistribution: {
          '1': 1,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 1,
        },
      });
    });

    it('deleting a review should dynamically change the calculated average and count', async () => {
      await reviewsService.remove(secondReviewId, anotherUserId);

      const res = await request(app.getHttpServer())
        .get(`/reviews/products/${existingProductId}/summary`)
        .expect(200);

      // Only first review (rating 5) remains
      expect(res.body).toEqual({
        productId: existingProductId,
        averageRating: 5.0,
        reviewCount: 1,
        ratingDistribution: {
          '1': 0,
          '2': 0,
          '3': 0,
          '4': 0,
          '5': 1,
        },
      });
    });

    it('GET /products and GET /products/:id should include dynamic averageRating and reviewCount', async () => {
      // Single product endpoint
      const detailRes = await request(app.getHttpServer())
        .get(`/products/${existingProductId}`)
        .expect(200);

      expect(detailRes.body.averageRating).toBe(5.0);
      expect(detailRes.body.reviewCount).toBe(1);
      expect(detailRes.body.ratingSummary).toBeDefined();
      expect(detailRes.body.ratingSummary.ratingDistribution).toBeDefined();

      // Products listing endpoint
      const listRes = await request(app.getHttpServer())
        .get('/products')
        .expect(200);

      expect(Array.isArray(listRes.body)).toBe(true);
      const targetProduct = listRes.body.find((p: any) => p.id === existingProductId);
      expect(targetProduct).toBeDefined();
      expect(targetProduct.averageRating).toBe(5.0);
      expect(targetProduct.reviewCount).toBe(1);
    });

    it('should reject duplicate review for same user and product with 409 Conflict', async () => {
      await expect(
        reviewsService.create(existingProductId, tempUserId, {
          rating: 4,
          comment: 'Duplicate review attempt',
        }),
      ).rejects.toThrow('You have already submitted a review for this product');
    });

    it('should update review when customer is the owner', async () => {
      const updated = await reviewsService.update(createdReviewId, tempUserId, {
        rating: 4,
        comment: 'Revised rating after further testing',
      });

      expect(updated.rating).toBe(4);
      expect(updated.comment).toBe('Revised rating after further testing');
    });

    it('should reject review update with 403 Forbidden when user is not the owner', async () => {
      await expect(
        reviewsService.update(createdReviewId, anotherUserId, {
          rating: 1,
          comment: 'Unauthorized update attempt',
        }),
      ).rejects.toThrow('You do not have permission to update this review');
    });

    it('should reject review delete with 403 Forbidden when user is not the owner', async () => {
      await expect(
        reviewsService.remove(createdReviewId, anotherUserId),
      ).rejects.toThrow('You do not have permission to delete this review');
    });

    it('should delete review when customer is the owner', async () => {
      const result = await reviewsService.remove(createdReviewId, tempUserId);
      expect(result.message).toContain('deleted successfully');

      // Verify it is gone
      await expect(reviewsService.findOne(createdReviewId)).rejects.toThrow(
        `Review with ID ${createdReviewId} not found`,
      );
    });
  });

  describe('Post-test Database State Verification', () => {
    it('should have 0 test reviews remaining in database', async () => {
      const remainingTestReviews = await prisma.review.count({
        where: { userId: { in: [tempUserId, anotherUserId] } },
      });
      expect(remainingTestReviews).toBe(0);
    });
  });
});
