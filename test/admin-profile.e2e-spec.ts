import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { Role } from '@prisma/client';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin Profile & Password Management E2E Tests (Isolated Test Accounts)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  // Strictly isolated temporary test accounts (never depends on or mutates real admin)
  const isolatedAdminEmail = 'stage79b.isolated.admin@example.com';
  const isolatedAdminNewEmail = 'stage79b.updated.admin@example.com';
  const isolatedAdminInitialPassword = 'IsolatedAdminPass2026!';
  const isolatedAdminNewPassword = 'RotatedAdminPass2026!';
  let isolatedAdminId: number;
  let isolatedAdminToken: string;

  const isolatedCustomerEmail = 'stage79b.isolated.customer@example.com';
  const isolatedCustomerPassword = 'CustomerPass2026!';
  let isolatedCustomerId: number;
  let isolatedCustomerToken: string;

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

    // Cleanup any leftover isolated accounts from a prior failed run
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            isolatedAdminEmail,
            isolatedAdminNewEmail,
            isolatedCustomerEmail,
          ],
        },
      },
    });

    // 1. Register isolated customer via existing /auth/register API
    const custRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Stage 7.9B Customer',
        email: isolatedCustomerEmail,
        password: isolatedCustomerPassword,
      });
    isolatedCustomerToken = custRes.body.accessToken;
    isolatedCustomerId = custRes.body.user.id;

    // 3. Create isolated ADMIN account in DB using bcrypt (10 rounds) and log in
    const hashed = await bcrypt.hash(isolatedAdminInitialPassword, 10);
    const createdAdmin = await prisma.user.create({
      data: {
        name: 'Isolated Test Admin',
        email: isolatedAdminEmail,
        password: hashed,
        role: Role.ADMIN,
      },
    });
    isolatedAdminId = createdAdmin.id;

    const isolatedAdminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: isolatedAdminEmail,
        password: isolatedAdminInitialPassword,
      });
    isolatedAdminToken = isolatedAdminLogin.body.accessToken;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [isolatedAdminId, isolatedCustomerId].filter(Boolean),
        },
      },
    });
    await app.close();
  });

  describe('Security & RBAC Protection', () => {
    it('should reject unauthenticated requests with 401', async () => {
      expect((await request(app.getHttpServer()).get('/admin/profile')).status).toBe(401);
      expect(
        (
          await request(app.getHttpServer())
            .patch('/admin/profile')
            .send({ name: 'Hacker' })
        ).status,
      ).toBe(401);
      expect(
        (
          await request(app.getHttpServer())
            .patch('/admin/profile/password')
            .send({
              currentPassword: 'x',
              newPassword: 'NewPassword1!',
              confirmPassword: 'NewPassword1!',
            })
        ).status,
      ).toBe(401);
    });

    it('should reject CUSTOMER tokens with 403', async () => {
      expect(
        (
          await request(app.getHttpServer())
            .get('/admin/profile')
            .set('Authorization', `Bearer ${isolatedCustomerToken}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .patch('/admin/profile')
            .set('Authorization', `Bearer ${isolatedCustomerToken}`)
            .send({ name: 'Customer Attempt' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app.getHttpServer())
            .patch('/admin/profile/password')
            .set('Authorization', `Bearer ${isolatedCustomerToken}`)
            .send({
              currentPassword: isolatedCustomerPassword,
              newPassword: 'NewPassword123!',
              confirmPassword: 'NewPassword123!',
            })
        ).status,
      ).toBe(403);
    });

    it('should reject unexpected role or userId fields to block privilege escalation', async () => {
      const roleRes = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({ name: 'Safe Name', role: 'CUSTOMER' });
      expect(roleRes.status).toBe(400);

      const userIdRes = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({ name: 'Safe Name', userId: isolatedCustomerId });
      expect(userIdRes.status).toBe(400);
    });
  });

  describe('GET /admin/profile', () => {
    it('should return isolated admin safe profile read-only without password hash', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.email).toBe(isolatedAdminEmail.toLowerCase());
      expect(res.body.role).toBe(Role.ADMIN);
      expect(res.body.password).toBeUndefined();
      expect(res.body).toHaveProperty('id');
      expect(res.body).toHaveProperty('name');
      expect(res.body).toHaveProperty('createdAt');
      expect(res.body).toHaveProperty('updatedAt');
    });
  });

  describe('PATCH /admin/profile (Isolated Admin Account)', () => {
    it('should successfully update isolated admin display name', async () => {
      const res = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({ name: '  Isolated Renamed Admin  ' });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Isolated Renamed Admin');
      expect(res.body.role).toBe(Role.ADMIN);
      expect(res.body.password).toBeUndefined();
    });

    it('should reject email change without currentPassword or with incorrect currentPassword', async () => {
      const missingPw = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({ email: isolatedAdminNewEmail });
      expect(missingPw.status).toBe(400);

      const wrongPw = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          email: isolatedAdminNewEmail,
          currentPassword: 'WrongCurrentPassword!',
        });
      expect(wrongPw.status).toBe(400);
    });

    it('should reject duplicate email already in use with 409 Conflict', async () => {
      const dupRes = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          email: isolatedCustomerEmail,
          currentPassword: isolatedAdminInitialPassword,
        });
      expect(dupRes.status).toBe(409);
    });

    it('should update and normalize email when valid currentPassword is provided', async () => {
      const res = await request(app.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          email: '  Stage79B.Updated.Admin@EXAMPLE.com ',
          currentPassword: isolatedAdminInitialPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.email).toBe(isolatedAdminNewEmail);
      expect(res.body.password).toBeUndefined();
    });
  });

  describe('PATCH /admin/profile/password (Isolated Admin Account)', () => {
    it('should reject incorrect currentPassword, confirmation mismatch, and < 8 character password', async () => {
      const wrongCurrent = await request(app.getHttpServer())
        .patch('/admin/profile/password')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          currentPassword: 'IncorrectPassword!',
          newPassword: isolatedAdminNewPassword,
          confirmPassword: isolatedAdminNewPassword,
        });
      expect(wrongCurrent.status).toBe(400);

      const mismatch = await request(app.getHttpServer())
        .patch('/admin/profile/password')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          currentPassword: isolatedAdminInitialPassword,
          newPassword: isolatedAdminNewPassword,
          confirmPassword: 'MismatchPassword2026!',
        });
      expect(mismatch.status).toBe(400);

      const tooShort = await request(app.getHttpServer())
        .patch('/admin/profile/password')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          currentPassword: isolatedAdminInitialPassword,
          newPassword: 'short7!',
          confirmPassword: 'short7!',
        });
      expect(tooShort.status).toBe(400);
    });

    it('should hash and persist new password, never return hash, and allow login with new password', async () => {
      const changeRes = await request(app.getHttpServer())
        .patch('/admin/profile/password')
        .set('Authorization', `Bearer ${isolatedAdminToken}`)
        .send({
          currentPassword: isolatedAdminInitialPassword,
          newPassword: isolatedAdminNewPassword,
          confirmPassword: isolatedAdminNewPassword,
        });

      expect(changeRes.status).toBe(200);
      expect(changeRes.body.success).toBe(true);
      expect(changeRes.body.password).toBeUndefined();

      // Verify old password no longer logs in
      const oldLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: isolatedAdminNewEmail,
          password: isolatedAdminInitialPassword,
        });
      expect(oldLoginRes.status).toBe(401);

      // Verify new password logs in cleanly
      const newLoginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: isolatedAdminNewEmail,
          password: isolatedAdminNewPassword,
        });
      expect(newLoginRes.status).toBe(200);
      expect(newLoginRes.body.accessToken).toBeDefined();
      expect(newLoginRes.body.user.role).toBe(Role.ADMIN);
    });

    it('existing customer GET /auth/profile continues working unchanged', async () => {
      const profileRes = await request(app.getHttpServer())
        .get('/auth/profile')
        .set('Authorization', `Bearer ${isolatedCustomerToken}`);

      expect(profileRes.status).toBe(200);
      expect(profileRes.body.email).toBe(isolatedCustomerEmail);
      expect(profileRes.body.role).toBe(Role.CUSTOMER);
      expect(profileRes.body.password).toBeUndefined();
    });
  });
});
