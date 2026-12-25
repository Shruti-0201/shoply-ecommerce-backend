import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Read role metadata from handler or controller class
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // If no roles are required, allow access immediately
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // 2. Reject unauthenticated requests
    if (!user) {
      throw new UnauthorizedException(
        'Authentication required to access this resource. Please provide a valid Bearer token.',
      );
    }

    // 3. Prevent stale role claims:
    // If the resource requires ADMIN privileges, verify the current role directly
    // from the PostgreSQL database using the authenticated customer ID.
    // This prevents demoted or tampered claims in long-lived JWT tokens from accessing admin routes.
    let effectiveRole = user.role;

    if (requiredRoles.includes(Role.ADMIN) && user.id) {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { role: true },
      });

      if (!dbUser) {
        throw new UnauthorizedException('User account no longer exists.');
      }

      effectiveRole = dbUser.role;
      // Synchronize verified role onto request.user
      request.user.role = effectiveRole;
    }

    // 4. Verify whether the user's role matches any required role
    const hasRole = requiredRoles.includes(effectiveRole);

    if (!hasRole) {
      throw new ForbiddenException(
        'Access denied. You do not have the required permissions to access this resource.',
      );
    }

    return true;
  }
}
