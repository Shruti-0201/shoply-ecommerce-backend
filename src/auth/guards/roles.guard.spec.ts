import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard.js';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: {
    getAllAndOverride: ReturnType<typeof vi.fn>;
  };
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
    };
  };

  const createMockContext = (user?: any): ExecutionContext => {
    return {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({
          user,
        }),
      }),
    } as unknown as ExecutionContext;
  };

  beforeEach(() => {
    reflector = {
      getAllAndOverride: vi.fn(),
    };
    prisma = {
      user: {
        findUnique: vi.fn(),
      },
    };
    guard = new RolesGuard(reflector as unknown as Reflector, prisma as any);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  it('should allow access when no roles are required (public / unrestricted)', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    const context = createMockContext();
    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedException (401) when user is not authenticated', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);

    const context = createMockContext(undefined);

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('should allow access when user is verified ADMIN in database', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    prisma.user.findUnique.mockResolvedValue({ id: 10, role: Role.ADMIN });

    const context = createMockContext({ id: 10, role: Role.ADMIN });
    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 10 },
      select: { role: true },
    });
  });

  it('should throw ForbiddenException (403) when user is CUSTOMER attempting to access ADMIN endpoint', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    prisma.user.findUnique.mockResolvedValue({ id: 5, role: Role.CUSTOMER });

    const context = createMockContext({ id: 5, role: Role.CUSTOMER });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('should prevent stale token attack: reject user claiming ADMIN in JWT when DB role is CUSTOMER', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    // Stale or forged claim in token says ADMIN, but database shows demoted to CUSTOMER
    prisma.user.findUnique.mockResolvedValue({ id: 5, role: Role.CUSTOMER });

    const context = createMockContext({ id: 5, role: Role.ADMIN });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('should allow access when required role is CUSTOMER and user is CUSTOMER', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.CUSTOMER]);

    const context = createMockContext({ id: 5, role: Role.CUSTOMER });
    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    // Notice: non-admin endpoints don't need extra DB roundtrips!
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('should throw ForbiddenException (403) when required role is CUSTOMER and user is ADMIN', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.CUSTOMER]);

    const context = createMockContext({ id: 10, role: Role.ADMIN });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('should throw UnauthorizedException (401) if user account was deleted from DB', async () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);
    prisma.user.findUnique.mockResolvedValue(null); // Deleted user

    const context = createMockContext({ id: 999, role: Role.ADMIN });

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });
});
