import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { Role } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Product Management CRUD APIs End-to-End Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testCustomerEmail = 'admin.products.test.customer@example.com';
  const testCustomerPassword = 'CustomerSecurePassword123!';
  let customerToken: string;

  const adminEmail = 'admin.products.test.admin@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminToken: string;

  let createdProductId: number;
  let existingCategoryId: number;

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
        name: 'Products Test Customer',
        email: testCustomerEmail,
        password: testCustomerPassword,
      });

    customerToken = customerRes.body.accessToken;

    // 2. Create isolated test administrator and log in via real auth endpoint
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        name: 'Products Test Admin',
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

    // Find any existing category for testing relations
    const category = await prisma.category.findFirst();
    if (category) {
      existingCategoryId = category.id;
    }
  });

  afterAll(async () => {
    // Clean up isolated test accounts
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    // Clean up test product if still present
    if (createdProductId) {
      await prisma.product.deleteMany({
        where: { id: createdProductId },
      });
    }

    await app.close();
  });

  describe('1. POST /admin/products (Create Product)', () => {
    it('should create product when called by ADMIN with valid data', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'E2E Test Ergonomic Mouse',
          description: 'High precision wireless mouse',
          price: 1499.5,
          originalPrice: 1999,
          stock: 35,
          imageUrl: 'https://example.com/mouse.jpg',
          categoryId: existingCategoryId,
        })
        .expect(201);

      expect(res.body).toHaveProperty('id');
      expect(res.body.name).toBe('E2E Test Ergonomic Mouse');
      expect(Number(res.body.price)).toBe(1499.5);
      expect(Number(res.body.originalPrice)).toBe(1999);
      expect(res.body.stock).toBe(35);
      expect(res.body.category).toBeDefined();

      createdProductId = res.body.id;
    });

    it('should reject creation if originalPrice is less than price', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Invalid Discount Product',
          price: 2000,
          originalPrice: 1500, // Invalid: originalPrice < price
          stock: 10,
        })
        .expect(400);

      expect(res.body.message).toContain('originalPrice cannot be less than price');
    });

    it('should reject creation if categoryId does not exist', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Missing Category Product',
          price: 1000,
          categoryId: 999999,
        })
        .expect(400);

      expect(res.body.message).toContain('Category with ID 999999 does not exist');
    });

    it('should reject creation with negative price or negative stock', async () => {
      await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Negative Product',
          price: -50,
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Negative Stock Product',
          price: 100,
          stock: -5,
        })
        .expect(400);
    });

    it('should deny creation to CUSTOMER with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          name: 'Hacker Product',
          price: 500,
        })
        .expect(403);
    });

    it('should reject creation without token with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .post('/admin/products')
        .send({
          name: 'Anon Product',
          price: 500,
        })
        .expect(401);
    });
  });

  describe('2. GET /admin/products (Paginated & Filterable Product List)', () => {
    it('should return paginated products for ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/products?page=1&limit=5')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('products');
      expect(res.body).toHaveProperty('total');
      expect(res.body).toHaveProperty('page');
      expect(res.body).toHaveProperty('limit');
      expect(res.body).toHaveProperty('totalPages');

      expect(Array.isArray(res.body.products)).toBe(true);
      expect(res.body.products.length).toBeLessThanOrEqual(5);
      expect(res.body.page).toBe(1);
      expect(res.body.limit).toBe(5);
    });

    it('should search products by name', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/products?search=Ergonomic+Mouse')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.products.length).toBeGreaterThanOrEqual(1);
      expect(res.body.products[0].name).toContain('Ergonomic Mouse');
    });

    it('should deny product list to CUSTOMER with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .get('/admin/products')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });

    it('should reject unauthenticated request with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .get('/admin/products')
        .expect(401);
    });
  });

  describe('3. GET /admin/products/:id (Get Product by ID)', () => {
    it('should return product details for valid ID', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.id).toBe(createdProductId);
      expect(res.body.name).toBe('E2E Test Ergonomic Mouse');
      expect(res.body.category).toBeDefined();
    });

    it('should return 404 for non-existent product ID', async () => {
      await request(app.getHttpServer())
        .get('/admin/products/999999')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });

    it('should deny single product to CUSTOMER with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .get(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });
  });

  describe('4. PATCH /admin/products/:id (Update Product)', () => {
    it('should update product fields partially', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          price: 1399,
          stock: 40,
        })
        .expect(200);

      expect(Number(res.body.price)).toBe(1399);
      expect(res.body.stock).toBe(40);
      expect(res.body.name).toBe('E2E Test Ergonomic Mouse'); // Unchanged field preserved
    });

    it('should reject update if new originalPrice is less than effective price', async () => {
      await request(app.getHttpServer())
        .patch(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          originalPrice: 1000, // Price is 1399, originalPrice cannot be 1000
        })
        .expect(400);
    });

    it('should return 404 when updating non-existent product', async () => {
      await request(app.getHttpServer())
        .patch('/admin/products/999999')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Non Existent',
        })
        .expect(404);
    });

    it('should deny update to CUSTOMER with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .patch(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          price: 10,
        })
        .expect(403);
    });
  });

  describe('5. DELETE /admin/products/:id (Safe Product Deletion)', () => {
    it('should block deletion with 409 Conflict if product is referenced by historical order items', async () => {
      const referencedProduct = await prisma.product.findFirst({
        where: { orderItems: { some: {} } },
        orderBy: { id: 'asc' },
      });
      expect(referencedProduct).toBeDefined();

      const res = await request(app.getHttpServer())
        .delete(`/admin/products/${referencedProduct!.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      expect(res.body.message).toContain('Cannot delete product because it is referenced in');
    });

    it('should safely delete product when it has no dependent order items or reviews', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.id).toBe(createdProductId);

      // Verify it is no longer in database
      await request(app.getHttpServer())
        .get(`/admin/products/${createdProductId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      createdProductId = 0; // Mark as deleted for afterAll
    });

    it('should return 404 when deleting non-existent product', async () => {
      await request(app.getHttpServer())
        .delete('/admin/products/999999')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });

    it('should deny deletion to CUSTOMER with 403 Forbidden', async () => {
      const anyProduct = await prisma.product.findFirst({ orderBy: { id: 'asc' } });
      expect(anyProduct).toBeDefined();

      await request(app.getHttpServer())
        .delete(`/admin/products/${anyProduct!.id}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });
  });

  describe('6. Public Customer Storefront API Compatibility', () => {
    it('GET /products should remain public and functional', async () => {
      const res = await request(app.getHttpServer())
        .get('/products')
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body[0]).toHaveProperty('averageRating');
    });

    it('GET /products/:id should remain public and functional', async () => {
      const anyProduct = await prisma.product.findFirst({ orderBy: { id: 'asc' } });
      expect(anyProduct).toBeDefined();

      const res = await request(app.getHttpServer())
        .get(`/products/${anyProduct!.id}`)
        .expect(200);

      expect(res.body.id).toBe(anyProduct!.id);
      expect(res.body).toHaveProperty('ratingSummary');
    });
  });
});
