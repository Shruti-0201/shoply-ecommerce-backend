import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SAFE_CUSTOMER_SELECT } from '../../auth/auth.service.js';
import { UpdateAdminProfileDto } from './dto/update-admin-profile.dto.js';
import { ChangeAdminPasswordDto } from './dto/change-admin-password.dto.js';

export const BCRYPT_SALT_ROUNDS = 10;

export interface SafeAdminProfile {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChangeAdminPasswordResponse {
  success: boolean;
  message: string;
}

@Injectable()
export class AdminProfileService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /admin/profile
   * Retrieve safe profile details of the currently authenticated ADMIN account.
   */
  async getProfile(adminId: number): Promise<SafeAdminProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: SAFE_CUSTOMER_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Administrator account not found');
    }

    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Only administrator accounts can access admin profile settings',
      );
    }

    return user as SafeAdminProfile;
  }

  /**
   * PATCH /admin/profile
   * Update authenticated admin's name and/or email.
   * Requires currentPassword when changing email, enforces email uniqueness,
   * and never allows role or userId modification.
   */
  async updateProfile(
    adminId: number,
    dto: UpdateAdminProfileDto,
  ): Promise<SafeAdminProfile> {
    if (dto.name === undefined && dto.email === undefined) {
      throw new BadRequestException(
        'At least one field (name or email) must be provided to update profile',
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        password: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Administrator account not found');
    }

    if (existing.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Only administrator accounts can update admin profile settings',
      );
    }

    const updateData: { name?: string; email?: string } = {};

    if (dto.name !== undefined) {
      const trimmedName = dto.name.trim();
      if (trimmedName.length < 2) {
        throw new BadRequestException(
          'Name must be at least 2 characters long',
        );
      }
      updateData.name = trimmedName;
    }

    if (dto.email !== undefined) {
      const normalizedEmail = dto.email.trim().toLowerCase();
      const isEmailChanging = normalizedEmail !== existing.email.toLowerCase();

      if (isEmailChanging) {
        if (!dto.currentPassword || !dto.currentPassword.trim()) {
          throw new BadRequestException(
            'Current password is required when changing your email address',
          );
        }

        const isPasswordValid = await bcrypt.compare(
          dto.currentPassword,
          existing.password,
        );
        if (!isPasswordValid) {
          throw new BadRequestException('Current password is incorrect');
        }

        const emailInUse = await this.prisma.user.findFirst({
          where: {
            email: normalizedEmail,
            id: { not: adminId },
          },
          select: { id: true },
        });

        if (emailInUse) {
          throw new ConflictException(
            'An account with this email already exists',
          );
        }

        updateData.email = normalizedEmail;
      }
    }

    try {
      const updated = await this.prisma.user.update({
        where: { id: adminId },
        data: updateData,
        select: SAFE_CUSTOMER_SELECT,
      });

      return updated as SafeAdminProfile;
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  /**
   * PATCH /admin/profile/password
   * Change authenticated admin's password after verifying currentPassword with bcrypt.compare
   * and matching newPassword with confirmPassword.
   */
  async changePassword(
    adminId: number,
    dto: ChangeAdminPasswordDto,
  ): Promise<ChangeAdminPasswordResponse> {
    if (dto.newPassword.length < 8) {
      throw new BadRequestException(
        'New password must be at least 8 characters long',
      );
    }

    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException(
        'New password and confirmation password do not match',
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        role: true,
        password: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Administrator account not found');
    }

    if (existing.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Only administrator accounts can change admin password',
      );
    }

    const isCurrentPasswordValid = await bcrypt.compare(
      dto.currentPassword,
      existing.password,
    );
    if (!isCurrentPasswordValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    const hashedPassword = await bcrypt.hash(
      dto.newPassword,
      BCRYPT_SALT_ROUNDS,
    );

    await this.prisma.user.update({
      where: { id: adminId },
      data: { password: hashedPassword },
      select: { id: true },
    });

    return {
      success: true,
      message: 'Administrator password updated successfully',
    };
  }
}
