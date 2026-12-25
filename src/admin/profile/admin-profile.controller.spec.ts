import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import { AdminProfileController } from './admin-profile.controller.js';
import {
  AdminProfileService,
  BCRYPT_SALT_ROUNDS,
} from './admin-profile.service.js';
import { AuthModule } from '../../auth/auth.module.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../auth/guards/roles.guard.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { PrismaService } from '../../prisma/prisma.service.js';

describe('AdminProfileController', () => {
  describe('Unit delegation', () => {
    let controller: AdminProfileController;
    let service: {
      getProfile: ReturnType<typeof vi.fn>;
      updateProfile: ReturnType<typeof vi.fn>;
      changePassword: ReturnType<typeof vi.fn>;
    };

    beforeEach(async () => {
      service = {
        getProfile: vi.fn(),
        updateProfile: vi.fn(),
        changePassword: vi.fn(),
      };
      const module: TestingModule = await Test.createTestingModule({
        controllers: [AdminProfileController],
        providers: [
          {
            provide: AdminProfileService,
            useValue: service,
          },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .compile();

      controller = module.get<AdminProfileController>(AdminProfileController);
    });

    it('should delegate getProfile, updateProfile, and changePassword using authenticated adminId', async () => {
      const profile = { id: 81, name: 'Admin', email: 'admin@shoply.com', role: Role.ADMIN };
      service.getProfile.mockResolvedValue(profile);
      service.updateProfile.mockResolvedValue(profile);
      service.changePassword.mockResolvedValue({ success: true, message: 'OK' });

      expect(await controller.getProfile(81)).toEqual(profile);
      expect(service.getProfile).toHaveBeenCalledWith(81);

      expect(await controller.updateProfile(81, { name: 'New Name' })).toEqual(profile);
      expect(service.updateProfile).toHaveBeenCalledWith(81, { name: 'New Name' });

      const pwDto = {
        currentPassword: 'OldPassword1!',
        newPassword: 'NewPassword1!',
        confirmPassword: 'NewPassword1!',
      };
      expect(await controller.changePassword(81, pwDto)).toEqual({
        success: true,
        message: 'OK',
      });
      expect(service.changePassword).toHaveBeenCalledWith(81, pwDto);
    });
  });

  describe('Auth, RBAC, Role Escalation & HTTP Contracts (in-memory with mocked Prisma)', () => {
    let app: INestApplication | undefined;
    let jwtService: JwtService;

    const mockPrisma = {
      user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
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
        controllers: [AdminProfileController],
        providers: [AdminProfileService],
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

    it('should reject unauthenticated requests with 401', async () => {
      expect((await request(app!.getHttpServer()).get('/admin/profile')).status).toBe(401);
      expect(
        (
          await request(app!.getHttpServer())
            .patch('/admin/profile')
            .send({ name: 'X' })
        ).status,
      ).toBe(401);
      expect(
        (
          await request(app!.getHttpServer())
            .patch('/admin/profile/password')
            .send({})
        ).status,
      ).toBe(401);
    });

    it('should reject CUSTOMER tokens with 403', async () => {
      const customerToken = await signCustomerToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.CUSTOMER });

      expect(
        (
          await request(app!.getHttpServer())
            .get('/admin/profile')
            .set('Authorization', `Bearer ${customerToken}`)
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app!.getHttpServer())
            .patch('/admin/profile')
            .set('Authorization', `Bearer ${customerToken}`)
            .send({ name: 'Customer Try' })
        ).status,
      ).toBe(403);

      expect(
        (
          await request(app!.getHttpServer())
            .patch('/admin/profile/password')
            .set('Authorization', `Bearer ${customerToken}`)
            .send({
              currentPassword: 'a',
              newPassword: 'NewPassword123!',
              confirmPassword: 'NewPassword123!',
            })
        ).status,
      ).toBe(403);
    });

    it('should reject unexpected fields such as role or userId (role escalation defense)', async () => {
      const adminToken = await signAdminToken();
      mockPrisma.user.findUnique.mockResolvedValue({ role: Role.ADMIN });

      const roleEscalation = await request(app!.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Valid Name', role: 'CUSTOMER' });
      expect(roleEscalation.status).toBe(400);

      const userIdSpoof = await request(app!.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Valid Name', userId: 58 });
      expect(userIdSpoof.status).toBe(400);

      const passwordUnexpected = await request(app!.getHttpServer())
        .patch('/admin/profile/password')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          currentPassword: 'OldPassword1!',
          newPassword: 'NewPassword1!',
          confirmPassword: 'NewPassword1!',
          role: 'CUSTOMER',
        });
      expect(passwordUnexpected.status).toBe(400);
    });

    it('GET /admin/profile and PATCH /admin/profile should never return password hash', async () => {
      const adminToken = await signAdminToken();
      const now = new Date('2026-12-01T10:00:00.000Z');
      const hashed = await bcrypt.hash('SecretPass1!', BCRYPT_SALT_ROUNDS);

      mockPrisma.user.findUnique
        .mockResolvedValueOnce({ role: Role.ADMIN }) // RolesGuard
        .mockResolvedValueOnce({
          id: 81,
          name: 'Admin User',
          email: 'admin@shoply.com',
          role: Role.ADMIN,
          createdAt: now,
          updatedAt: now,
        });

      const getRes = await request(app!.getHttpServer())
        .get('/admin/profile')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.password).toBeUndefined();
      expect(getRes.body.email).toBe('admin@shoply.com');

      mockPrisma.user.findUnique
        .mockResolvedValueOnce({ role: Role.ADMIN }) // RolesGuard
        .mockResolvedValueOnce({
          id: 81,
          name: 'Admin User',
          email: 'admin@shoply.com',
          role: Role.ADMIN,
          password: hashed,
        });
      mockPrisma.user.update.mockResolvedValue({
        id: 81,
        name: 'Updated Name',
        email: 'admin@shoply.com',
        role: Role.ADMIN,
        createdAt: now,
        updatedAt: now,
      });

      const patchRes = await request(app!.getHttpServer())
        .patch('/admin/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Name' });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.name).toBe('Updated Name');
      expect(patchRes.body.password).toBeUndefined();
    });
  });
});
