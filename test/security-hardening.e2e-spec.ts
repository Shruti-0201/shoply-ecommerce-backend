import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Stage 7.13A Legacy Product/Category RBAC & Security Hardening (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const customerEmail = 'stage713a.customer@example.com';
  const adminEmail = 'stage713a.admin@example.com';
  const testPassword = 'Stage713APass123!';

  let customerToken: string;
  let adminToken: string;
  let customerId: number;
  let adminId: number;

  let isolatedCategoryId: number;
  let isolatedProductId: number;
  const createdCategoryIds: number[] = [];
  const createdProductIds: number[] = [];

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

    await prisma.user.deleteMany({
      where: { email: { in: [customerEmail, adminEmail] } },
    });
    await prisma.product.deleteMany({
      where: { name: { startsWith: 'Stage 7.13A Isolated Product' } },
    });
    await prisma.category.deleteMany({
      where: { name: { startsWith: 'Stage 7.13A Isolated Category' } },
    });

    const customerReg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.13A Customer',
        email: customerEmail,
        password: testPassword,
      })
      .expect(201);
    customerId = customerReg.body.user.id;
    customerToken = customerReg.body.accessToken;

    const adminHash = await bcrypt.hash(testPassword, 10);
    const adminUser = await prisma.user.create({
      data: {
        name: 'Stage 7.13A Admin',
        email: adminEmail,
        password: adminHash,
        role: Role.ADMIN,
      },
    });
    adminId = adminUser.id;

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password: testPassword })
      .expect(200);
    adminToken = adminLogin.body.accessToken;

    const cat = await prisma.category.create({
      data: {
        name: `Stage 7.13A Isolated Category ${Date.now()}`,
        description: 'Isolated category for security test',
      },
    });
    isolatedCategoryId = cat.id;
    createdCategoryIds.push(cat.id);

    const prod = await prisma.product.create({
      data: {
        name: `Stage 7.13A Isolated Product ${Date.now()}`,
        price: 499,
        stock: 10,
        categoryId: cat.id,
      },
    });
    isolatedProductId = prod.id;
    createdProductIds.push(prod.id);
  });

  afterAll(async () => {
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
      });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [customerId, adminId].filter(Boolean) } },
    });
    await app.close();
  });

  describe('Legacy Product Routes Security', () => {
    it('keeps public GET /products and GET /products/:id accessible without authentication', async () => {
      await request(app.getHttpServer()).get('/products').expect(200);
      const single = await request(app.getHttpServer())
        .get(`/products/${isolatedProductId}`)
        .expect(200);
      expect(single.body.id).toBe(isolatedProductId);
    });

    it('rejects anonymous POST, PATCH, and DELETE on /products with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .post('/products')
        .send({ name: 'Unauthorized Product', price: 100, stock: 5 })
        .expect(401);

      await request(app.getHttpServer())
        .patch(`/products/${isolatedProductId}`)
        .send({ price: 1 })
        .expect(401);

      await request(app.getHttpServer())
        .delete(`/products/${isolatedProductId}`)
        .expect(401);
    });

    it('rejects CUSTOMER POST, PATCH, and DELETE on /products with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .post('/products')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'Customer Forbidden Product', price: 100, stock: 5 })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/products/${isolatedProductId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ price: 1 })
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/products/${isolatedProductId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });

    it('allows ADMIN to create, update, and delete isolated product via /products and /admin/products', async () => {
      const legacyCreated = await request(app.getHttpServer())
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Stage 7.13A Isolated Product Legacy ${Date.now()}`,
          price: 299,
          stock: 4,
          categoryId: isolatedCategoryId,
        })
        .expect(201);
      createdProductIds.push(legacyCreated.body.id);

      await request(app.getHttpServer())
        .patch(`/products/${legacyCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ price: 349 })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/products/${legacyCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const adminCreated = await request(app.getHttpServer())
        .post('/admin/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Stage 7.13A Isolated Product Admin ${Date.now()}`,
          price: 399,
          stock: 6,
          categoryId: isolatedCategoryId,
        })
        .expect(201);
      createdProductIds.push(adminCreated.body.id);

      await request(app.getHttpServer())
        .delete(`/admin/products/${adminCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });

  describe('Legacy Category Routes Security', () => {
    it('keeps public GET /categories and GET /categories/:id accessible without authentication', async () => {
      await request(app.getHttpServer()).get('/categories').expect(200);
      const single = await request(app.getHttpServer())
        .get(`/categories/${isolatedCategoryId}`)
        .expect(200);
      expect(single.body.id).toBe(isolatedCategoryId);
    });

    it('rejects anonymous POST, PATCH, and DELETE on /categories with 401 Unauthorized', async () => {
      await request(app.getHttpServer())
        .post('/categories')
        .send({ name: 'Unauthorized Category' })
        .expect(401);

      await request(app.getHttpServer())
        .patch(`/categories/${isolatedCategoryId}`)
        .send({ name: 'Hacked Category' })
        .expect(401);

      await request(app.getHttpServer())
        .delete(`/categories/${isolatedCategoryId}`)
        .expect(401);
    });

    it('rejects CUSTOMER POST, PATCH, and DELETE on /categories with 403 Forbidden', async () => {
      await request(app.getHttpServer())
        .post('/categories')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'Customer Forbidden Category' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/categories/${isolatedCategoryId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ name: 'Hacked Category' })
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/categories/${isolatedCategoryId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });

    it('allows ADMIN to create, update, and delete isolated category via /categories and /admin/categories', async () => {
      const legacyCreated = await request(app.getHttpServer())
        .post('/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Stage 7.13A Isolated Category Legacy ${Date.now()}`,
        })
        .expect(201);
      createdCategoryIds.push(legacyCreated.body.id);

      await request(app.getHttpServer())
        .patch(`/categories/${legacyCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: `Stage 7.13A Updated Category Legacy ${Date.now()}` })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/categories/${legacyCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const adminCreated = await request(app.getHttpServer())
        .post('/admin/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Stage 7.13A Isolated Category Admin ${Date.now()}`,
          description: 'Admin created via /admin/categories',
        })
        .expect(201);
      createdCategoryIds.push(adminCreated.body.id);

      await request(app.getHttpServer())
        .delete(`/admin/categories/${adminCreated.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });
});
