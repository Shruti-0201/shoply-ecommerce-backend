import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { Role } from '@prisma/client';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Category Management CRUD APIs End-to-End Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testCustomerEmail = 'admin.categories.test.customer@example.com';
  const testCustomerPassword = 'CustomerSecurePassword123!';
  let customerToken: string;

  const adminEmail = 'admin.categories.test.admin@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminToken: string;

  let createdCategoryId: number;
  let categoryWithProductsId: number;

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
        name: 'Categories Test Customer',
        email: testCustomerEmail,
        password: testCustomerPassword,
      });

    customerToken = customerRes.body.accessToken;

    // 2. Create isolated test administrator and log in via real auth endpoint
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        name: 'Categories Test Admin',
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

    // Find an existing category with products (e.g. Electronics or Fashion)
    const cat = await prisma.category.findFirst({
      where: {
        products: {
          some: {},
        },
      },
    });
    if (cat) {
      categoryWithProductsId = cat.id;
    }
  });

  afterAll(async () => {
    // Cleanup created test category if still exists
    if (createdCategoryId) {
      await prisma.category.deleteMany({
        where: { id: createdCategoryId },
      });
    }

    // Cleanup isolated test accounts
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    await app.close();
  });

  // -------------------------------------------------------------
  // RBAC & Authentication Security Gates
  // -------------------------------------------------------------
  describe('Security & RBAC Protection', () => {
    it('GET /admin/categories should return 401 Unauthorized when unauthenticated', async () => {
      const res = await request(app.getHttpServer()).get('/admin/categories');
      expect(res.status).toBe(401);
    });

    it('GET /admin/categories should return 403 Forbidden for CUSTOMER role', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/categories')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
    });

    it('POST /admin/categories should return 403 Forbidden for CUSTOMER role', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/categories')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'Unauthorized Category' });
      expect(res.status).toBe(403);
    });

    it('PATCH /admin/categories/:id should return 403 Forbidden for CUSTOMER role', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/categories/2`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'Unauthorized Update' });
      expect(res.status).toBe(403);
    });

    it('DELETE /admin/categories/:id should return 403 Forbidden for CUSTOMER role', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/admin/categories/2`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
    });
  });

  // -------------------------------------------------------------
  // Admin Category Creation (POST /admin/categories)
  // -------------------------------------------------------------
  describe('POST /admin/categories', () => {
    it('should successfully create a new category when authenticated as ADMIN', async () => {
      // Clean up previous test run if needed
      await prisma.category.deleteMany({
        where: { name: 'E2E Test Smart Home' },
      });

      const res = await request(app.getHttpServer())
        .post('/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'E2E Test Smart Home',
          description: 'Smart lighting, sensors and home automation gear',
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.name).toBe('E2E Test Smart Home');
      expect(res.body.description).toBe('Smart lighting, sensors and home automation gear');
      expect(res.body._count.products).toBe(0);

      createdCategoryId = res.body.id;
    });

    it('should reject creation with 409 Conflict if category name already exists (case-insensitive)', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'e2e test smart home',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('already exists');
    });

    it('should reject creation with 400 Bad Request if name is missing or too short', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'A',
        });

      expect(res.status).toBe(400);
    });
  });

  // -------------------------------------------------------------
  // Admin Category Listing (GET /admin/categories)
  // -------------------------------------------------------------
  describe('GET /admin/categories', () => {
    it('should return all categories with product counts for ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(1);

      const found = res.body.find((c: any) => c.id === createdCategoryId);
      expect(found).toBeDefined();
      expect(found.name).toBe('E2E Test Smart Home');
      expect(found._count.products).toBe(0);
    });

    it('should filter categories by search keyword', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/categories?search=smart+home')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
      expect(res.body[0].name).toContain('Smart Home');
    });
  });

  // -------------------------------------------------------------
  // Admin Category Details (GET /admin/categories/:id)
  // -------------------------------------------------------------
  describe('GET /admin/categories/:id', () => {
    it('should return single category with products list and counts', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/categories/${createdCategoryId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdCategoryId);
      expect(res.body.name).toBe('E2E Test Smart Home');
      expect(Array.isArray(res.body.products)).toBe(true);
      expect(res.body._count.products).toBe(0);
    });

    it('should return 404 Not Found for non-existent category ID', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/categories/999999')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
    });
  });

  // -------------------------------------------------------------
  // Admin Category Update (PATCH /admin/categories/:id)
  // -------------------------------------------------------------
  describe('PATCH /admin/categories/:id', () => {
    it('should update category name and description', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/categories/${createdCategoryId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'E2E Test Smart Living',
          description: 'Updated smart living and automation solutions',
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('E2E Test Smart Living');
      expect(res.body.description).toBe('Updated smart living and automation solutions');
    });

    it('should reject update with 409 Conflict if new name collides with another category', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/categories/${createdCategoryId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Electronics',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('already exists');
    });
  });

  // -------------------------------------------------------------
  // Safe Deletion Protection & Clean Deletion (DELETE /admin/categories/:id)
  // -------------------------------------------------------------
  describe('DELETE /admin/categories/:id', () => {
    it('should reject deletion with 409 Conflict when category has assigned products', async () => {
      expect(categoryWithProductsId).toBeDefined();

      const res = await request(app.getHttpServer())
        .delete(`/admin/categories/${categoryWithProductsId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('assigned product(s)');
      expect(res.body.message).toContain('Please reassign or delete the products first');
    });

    it('should successfully delete an unused category with 0 assigned products', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/admin/categories/${createdCategoryId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.id).toBe(createdCategoryId);

      // Verify record is gone from DB
      const check = await prisma.category.findUnique({
        where: { id: createdCategoryId },
      });
      expect(check).toBeNull();
      createdCategoryId = 0;
    });

    it('should return 404 Not Found when attempting to delete non-existent category', async () => {
      const res = await request(app.getHttpServer())
        .delete('/admin/categories/999999')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
    });
  });
});
