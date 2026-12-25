import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import {
  AdminProfileService,
  BCRYPT_SALT_ROUNDS,
} from './admin-profile.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SAFE_CUSTOMER_SELECT } from '../../auth/auth.service.js';

describe('AdminProfileService', () => {
  let service: AdminProfileService;

  const mockPrisma = {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminProfileService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<AdminProfileService>(AdminProfileService);
    vi.clearAllMocks();
  });

  describe('getProfile', () => {
    it('should return safe admin profile without password hash', async () => {
      const now = new Date('2026-12-01T10:00:00.000Z');
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Shoply Administrator',
        email: 'admin@shoply.com',
        role: Role.ADMIN,
        createdAt: now,
        updatedAt: now,
      });

      const result = await service.getProfile(81);
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 81 },
        select: SAFE_CUSTOMER_SELECT,
      });
      expect((SAFE_CUSTOMER_SELECT as any).password).toBeUndefined();
      expect((result as any).password).toBeUndefined();
      expect(result.role).toBe(Role.ADMIN);
    });

    it('should throw NotFoundException when account does not exist and ForbiddenException for non-ADMIN', async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);
      await expect(service.getProfile(999)).rejects.toThrow(NotFoundException);

      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 58,
        role: Role.CUSTOMER,
      });
      await expect(service.getProfile(58)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('updateProfile', () => {
    it('should update admin name cleanly without modifying role', async () => {
      const now = new Date();
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Shoply Administrator',
        email: 'admin@shoply.com',
        role: Role.ADMIN,
        password: 'hashed_password',
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 81,
        name: 'Primary Admin',
        email: 'admin@shoply.com',
        role: Role.ADMIN,
        createdAt: now,
        updatedAt: now,
      });

      const result = await service.updateProfile(81, { name: '  Primary Admin  ' });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 81 },
        data: { name: 'Primary Admin' },
        select: SAFE_CUSTOMER_SELECT,
      });
      expect(result.name).toBe('Primary Admin');
      expect((result as any).password).toBeUndefined();
    });

    it('should update normalized email when currentPassword is verified and email is unique', async () => {
      const hashed = await bcrypt.hash('CurrentPass123!', BCRYPT_SALT_ROUNDS);
      const now = new Date();

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Test Admin',
        email: 'old@example.com',
        role: Role.ADMIN,
        password: hashed,
      });
      mockPrisma.user.findFirst.mockResolvedValue(null);
      mockPrisma.user.update.mockResolvedValue({
        id: 81,
        name: 'Test Admin',
        email: 'new.admin@example.com',
        role: Role.ADMIN,
        createdAt: now,
        updatedAt: now,
      });

      const result = await service.updateProfile(81, {
        email: '  New.Admin@EXAMPLE.com ',
        currentPassword: 'CurrentPass123!',
      });

      expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
        where: { email: 'new.admin@example.com', id: { not: 81 } },
        select: { id: true },
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 81 },
        data: { email: 'new.admin@example.com' },
        select: SAFE_CUSTOMER_SELECT,
      });
      expect(result.email).toBe('new.admin@example.com');
    });

    it('should require currentPassword and reject incorrect currentPassword when changing email', async () => {
      const hashed = await bcrypt.hash('CurrentPass123!', BCRYPT_SALT_ROUNDS);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Test Admin',
        email: 'old@example.com',
        role: Role.ADMIN,
        password: hashed,
      });

      await expect(
        service.updateProfile(81, { email: 'new@example.com' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateProfile(81, {
          email: 'new@example.com',
          currentPassword: 'WrongPassword!',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should throw ConflictException (409) if normalized email already belongs to another user', async () => {
      const hashed = await bcrypt.hash('CurrentPass123!', BCRYPT_SALT_ROUNDS);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        name: 'Test Admin',
        email: 'old@example.com',
        role: Role.ADMIN,
        password: hashed,
      });
      mockPrisma.user.findFirst.mockResolvedValue({ id: 58 });

      await expect(
        service.updateProfile(81, {
          email: 'existing@example.com',
          currentPassword: 'CurrentPass123!',
        }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should reject empty update payload', async () => {
      await expect(service.updateProfile(81, {})).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('changePassword', () => {
    it('should verify currentPassword, hash new password with bcrypt (10 rounds), and return no password hash', async () => {
      const currentHash = await bcrypt.hash('OldPass123!', BCRYPT_SALT_ROUNDS);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        role: Role.ADMIN,
        password: currentHash,
      });
      mockPrisma.user.update.mockResolvedValue({ id: 81 });

      const result = await service.changePassword(81, {
        currentPassword: 'OldPass123!',
        newPassword: 'NewSecurePassword99!',
        confirmPassword: 'NewSecurePassword99!',
      });

      expect(result).toEqual({
        success: true,
        message: 'Administrator password updated successfully',
      });

      const updateArgs = mockPrisma.user.update.mock.calls[0][0];
      expect(updateArgs.where).toEqual({ id: 81 });
      expect(updateArgs.data.role).toBeUndefined();
      expect(updateArgs.data.password).not.toBe('NewSecurePassword99!');
      expect(
        await bcrypt.compare('NewSecurePassword99!', updateArgs.data.password),
      ).toBe(true);
    });

    it('should reject mismatched confirmation, short password, and incorrect currentPassword', async () => {
      const currentHash = await bcrypt.hash('OldPass123!', BCRYPT_SALT_ROUNDS);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 81,
        role: Role.ADMIN,
        password: currentHash,
      });

      await expect(
        service.changePassword(81, {
          currentPassword: 'OldPass123!',
          newPassword: 'NewPassword123!',
          confirmPassword: 'DifferentPassword123!',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePassword(81, {
          currentPassword: 'OldPass123!',
          newPassword: 'short',
          confirmPassword: 'short',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePassword(81, {
          currentPassword: 'WrongCurrentPassword!',
          newPassword: 'NewPassword123!',
          confirmPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });
});
