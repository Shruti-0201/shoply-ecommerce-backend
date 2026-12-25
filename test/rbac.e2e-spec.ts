import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';

describe('Role-Based Access Control (RBAC) End-to-End Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const testCustomerEmail = 'rbac.customer.test@example.com';
  const testCustomerPassword = 'CustomerSecurePassword123!';
  let customerToken: string;
  let customerId: number;

  const adminEmail = 'rbac.admin.test@example.com';
  const adminPassword = 'AdminSecurePassword2026!';
  let adminToken: string;
  let adminId: number;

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

    // Clean up isolated test accounts if already exist
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    // 1. Register test customer via API
    const customerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'RBAC Customer Test',
        email: testCustomerEmail,
        password: testCustomerPassword,
      });

    customerToken = customerRes.body.accessToken;
    customerId = customerRes.body.user.id;

    // 2. Create isolated test administrator and log in via real auth endpoint
    const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
    await prisma.user.create({
      data: {
        name: 'RBAC Admin Test',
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
  });

  afterAll(async () => {
    // Clean up isolated test accounts
    await prisma.user.deleteMany({
      where: { email: { in: [testCustomerEmail, adminEmail] } },
    });

    await app.close();
  });

  describe('1. Admin Access Verification (GET /admin/access-check)', () => {
    it('should allow ADMIN with valid JWT to access /admin/access-check (HTTP 200)', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Admin access verified');
      expect(res.body.user).toBeDefined();
      expect(res.body.user.id).toBe(adminId);
      expect(res.body.user.role).toBe(Role.ADMIN);
      expect(res.body.user.email).toBe(adminEmail.toLowerCase());
    });

    it('should deny CUSTOMER with valid JWT with HTTP 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      expect(res.body.statusCode).toBe(403);
      expect(res.body.message).toContain('Access denied');
    });

    it('should reject unauthenticated request with HTTP 401 Unauthorized (missing JWT)', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .expect(401);

      expect(res.body.statusCode).toBe(401);
      expect(res.body.message).toContain('Authentication required');
    });

    it('should reject invalid or malformed JWT with HTTP 401 Unauthorized', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', 'Bearer invalid.token.signature123')
        .expect(401);

      expect(res.body.statusCode).toBe(401);
    });
  });

  describe('2. Client Privilege Escalation & Tampering Defense', () => {
    it('should prevent CUSTOMER from becoming ADMIN via request body injection', async () => {
      // Customer attempts to call register or login specifying role ADMIN
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Hacker',
          email: 'hacker@example.com',
          password: 'Password123!',
          role: 'ADMIN',
        })
        .expect(400);

      expect(res.body.message).toEqual(
        expect.arrayContaining([expect.stringContaining('should not exist')]),
      );
    });

    it('should prevent client-side JWT tampering (localStorage forged token fails cryptographic signature)', async () => {
      // Attacker takes their customer token, modifies the payload to role: "ADMIN", but cannot forge the secret signature
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const fakePayload = Buffer.from(
        JSON.stringify({
          sub: customerId,
          email: testCustomerEmail,
          name: 'Tampered Customer',
          role: 'ADMIN', // Forged role claim
        }),
      ).toString('base64url');
      const forgedToken = `${header}.${fakePayload}.fake_signature_hash`;

      await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${forgedToken}`)
        .expect(401);
    });

    it('should prevent CUSTOMER from gaining access by passing role: ADMIN in query parameters', async () => {
      // Customer tries GET /admin/access-check?role=ADMIN
      const res = await request(app.getHttpServer())
        .get('/admin/access-check?role=ADMIN')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      expect(res.body.statusCode).toBe(403);
    });

    it('should prevent stale token attack: token with role: ADMIN is rejected if database role is CUSTOMER', async () => {
      // Sign a valid token containing role: ADMIN, but for customerId (whose DB role is CUSTOMER)
      const staleToken = jwtService.sign({
        sub: customerId,
        email: testCustomerEmail,
        name: 'Stale Admin Claim',
        role: Role.ADMIN, // Stale claim in JWT
      });

      // The RolesGuard checks the database for ADMIN endpoints and rejects with 403 Forbidden!
      const res = await request(app.getHttpServer())
        .get('/admin/access-check')
        .set('Authorization', `Bearer ${staleToken}`)
        .expect(403);

      expect(res.body.statusCode).toBe(403);
      expect(res.body.message).toContain('Access denied');
    });
  });

  describe('3. Customer Endpoints Compatibility (No Role Restriction)', () => {
    it('customer profile GET /auth/profile continues working for authenticated customers', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(res.body.id).toBe(customerId);
      expect(res.body.role).toBe(Role.CUSTOMER);
    });

    it('customer orders GET /orders/my-orders continues working for authenticated customers', async () => {
      const res = await request(app.getHttpServer())
        .get('/orders/my-orders')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });

    it('public product catalog GET /products continues working without any authentication', async () => {
      const res = await request(app.getHttpServer())
        .get('/products')
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
    });
  });
});
