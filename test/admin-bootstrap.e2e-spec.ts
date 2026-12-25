import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';

describe('Admin Bootstrap & Role Authorization Foundation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const testCustomerEmail = 'customer.role.test@example.com';
  const testCustomerPassword = 'CustomerPassword123!';
  let customerToken: string;
  let customerId: number;

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@shoply.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'AdminSecurePassword2026!';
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

    // Clean up any test customer from previous runs
    await prisma.user.deleteMany({
      where: {
        email: { in: [testCustomerEmail, 'malicious.admin.attempt@example.com'] },
      },
    });
  });

  afterAll(async () => {
    // Clean up test customer
    await prisma.user.deleteMany({
      where: {
        email: { in: [testCustomerEmail, 'malicious.admin.attempt@example.com'] },
      },
    });

    await app.close();
  });

  describe('1. Customer Registration & Default Role', () => {
    it('POST /auth/register - should assign role CUSTOMER by default to new users', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Regular Customer',
          email: testCustomerEmail,
          password: testCustomerPassword,
        })
        .expect(201);

      expect(res.body.user).toBeDefined();
      expect(res.body.user.role).toBe(Role.CUSTOMER);
      expect(res.body.accessToken).toBeDefined();

      customerId = res.body.user.id;
      customerToken = res.body.accessToken;

      // Verify in database
      const dbUser = await prisma.user.findUnique({
        where: { id: customerId },
      });
      expect(dbUser?.role).toBe(Role.CUSTOMER);
    });

    it('POST /auth/register - should reject request when client attempts to specify role ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Malicious Attacker',
          email: 'malicious.admin.attempt@example.com',
          password: 'Password123!',
          role: 'ADMIN', // Client-supplied role must be rejected
        })
        .expect(400);

      expect(res.body.message).toEqual(
        expect.arrayContaining([expect.stringContaining('should not exist')]),
      );

      // Verify no user was created
      const dbUser = await prisma.user.findUnique({
        where: { email: 'malicious.admin.attempt@example.com' },
      });
      expect(dbUser).toBeNull();
    });
  });

  describe('2. Customer Login & Profile with Role', () => {
    it('POST /auth/login - should include role CUSTOMER in response and in JWT payload', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: testCustomerEmail,
          password: testCustomerPassword,
        })
        .expect(200);

      expect(res.body.user.role).toBe(Role.CUSTOMER);

      // Decode JWT token payload
      const decoded: any = jwtService.decode(res.body.accessToken);
      expect(decoded.role).toBe(Role.CUSTOMER);
      expect(decoded.sub).toBe(customerId);
    });

    it('GET /auth/profile - should return role CUSTOMER for authenticated customer', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(res.body.id).toBe(customerId);
      expect(res.body.role).toBe(Role.CUSTOMER);
      expect(res.body.password).toBeUndefined();
    });
  });

  describe('3. Admin Account Verification & Separate Identity', () => {
    it('should verify seeded admin account exists in PostgreSQL with role ADMIN', async () => {
      const adminUser = await prisma.user.findUnique({
        where: { email: adminEmail.toLowerCase() },
      });

      expect(adminUser).toBeDefined();
      expect(adminUser?.role).toBe(Role.ADMIN);
      expect(adminUser?.email).toBe(adminEmail.toLowerCase());

      adminId = adminUser!.id;
      // Confirm customer and admin have completely different IDs and emails
      expect(adminId).not.toBe(customerId);
      expect(adminUser?.email).not.toBe(testCustomerEmail.toLowerCase());
    });

    it('POST /auth/login - administrator can log in and receives JWT with role ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: adminEmail,
          password: adminPassword,
        })
        .expect(200);

      expect(res.body.user.role).toBe(Role.ADMIN);
      expect(res.body.user.email).toBe(adminEmail.toLowerCase());

      adminToken = res.body.accessToken;

      // Decode JWT token payload
      const decoded: any = jwtService.decode(adminToken);
      expect(decoded.role).toBe(Role.ADMIN);
      expect(decoded.sub).toBe(adminId);
    });

    it('GET /auth/profile - should return role ADMIN for authenticated administrator', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.id).toBe(adminId);
      expect(res.body.role).toBe(Role.ADMIN);
      expect(res.body.password).toBeUndefined();
    });
  });

  describe('4. Account Separation & Idempotency Rules', () => {
    it('should confirm existing customer account is not promoted and retains role CUSTOMER', async () => {
      const existingCustomer = await prisma.user.findUnique({
        where: { id: 58 },
      });

      if (existingCustomer) {
        expect(existingCustomer.role).toBe(Role.CUSTOMER);
        expect(existingCustomer.email).not.toBe(adminEmail.toLowerCase());
      }
    });

    it('should verify passwords of both customer and admin are bcrypt hashes', async () => {
      const admin = await prisma.user.findUnique({ where: { id: adminId } });
      const customer = await prisma.user.findUnique({ where: { id: customerId } });

      expect(admin?.password.startsWith('$2b$') || admin?.password.startsWith('$2a$')).toBe(true);
      expect(customer?.password.startsWith('$2b$') || customer?.password.startsWith('$2a$')).toBe(true);

      const isCustomerPassValid = await bcrypt.compare(testCustomerPassword, customer!.password);
      expect(isCustomerPassValid).toBe(true);

      const isAdminPassValid = await bcrypt.compare(adminPassword, admin!.password);
      expect(isAdminPassValid).toBe(true);
    });
  });
});
