import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { describe, it, expect } from 'vitest';
import { UpdateAdminProfileDto } from './update-admin-profile.dto.js';
import { ChangeAdminPasswordDto } from './change-admin-password.dto.js';

describe('AdminProfile DTO Validation', () => {
  describe('UpdateAdminProfileDto', () => {
    it('should accept, trim, and lowercase valid name and email update payloads', async () => {
      const dto = plainToInstance(UpdateAdminProfileDto, {
        name: '  Updated Admin Name  ',
        email: '  New.Admin@EXAMPLE.com ',
        currentPassword: 'CurrentPassword123!',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.name).toBe('Updated Admin Name');
      expect(dto.email).toBe('new.admin@example.com');
    });

    it('should reject invalid email or too-short name', async () => {
      const badEmail = plainToInstance(UpdateAdminProfileDto, {
        email: 'not-an-email',
      });
      expect((await validate(badEmail)).length).toBeGreaterThan(0);

      const shortName = plainToInstance(UpdateAdminProfileDto, {
        name: 'A',
      });
      expect((await validate(shortName)).length).toBeGreaterThan(0);
    });
  });

  describe('ChangeAdminPasswordDto', () => {
    it('should accept valid password change payload', async () => {
      const dto = plainToInstance(ChangeAdminPasswordDto, {
        currentPassword: 'OldPassword123!',
        newPassword: 'NewSecurePassword123!',
        confirmPassword: 'NewSecurePassword123!',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should reject newPassword shorter than 8 characters or missing fields', async () => {
      const shortPassword = plainToInstance(ChangeAdminPasswordDto, {
        currentPassword: 'OldPassword123!',
        newPassword: 'short7!',
        confirmPassword: 'short7!',
      });
      expect((await validate(shortPassword)).length).toBeGreaterThan(0);

      const missingConfirm = plainToInstance(ChangeAdminPasswordDto, {
        currentPassword: 'OldPassword123!',
        newPassword: 'ValidPassword123!',
      });
      expect((await validate(missingConfirm)).length).toBeGreaterThan(0);
    });
  });
});
