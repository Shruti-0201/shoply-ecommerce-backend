import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Assign required roles to a controller or route handler.
 * Usage: @Roles(Role.ADMIN) or @Roles(Role.ADMIN, Role.CUSTOMER)
 */
export const Roles = (...roles: (Role | string)[]) =>
  SetMetadata(ROLES_KEY, roles);
