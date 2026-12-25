import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
  };
  let jwtService: {
    signAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
    };

    jwtService = {
      signAsync: vi.fn().mockResolvedValue('mock_jwt_token_xyz'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    it('should successfully register a customer, hash password, and return safe user with JWT', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 1,
        name: 'Test User',
        email: 'test.user@example.com',
        role: 'CUSTOMER',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.register({
        name: '  Test User  ',
        email: '  Test.User@Example.COM  ',
        password: 'StrongPassword123',
      });

      // Verify email was normalized
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'test.user@example.com' },
      });

      // Verify password was hashed (not plain text) and role defaulted to CUSTOMER
      const createCall = prisma.user.create.mock.calls[0][0];
      expect(createCall.data.email).toBe('test.user@example.com');
      expect(createCall.data.name).toBe('Test User');
      expect(createCall.data.role).toBe('CUSTOMER');
      expect(createCall.data.password).not.toBe('StrongPassword123');
      expect(createCall.data.password).toMatch(/^\$2[aby]\$\d+\$/); // bcrypt hash format

      // Verify response
      expect(result.accessToken).toBe('mock_jwt_token_xyz');
      expect(result.user.id).toBe(1);
      expect(result.user.name).toBe('Test User');
      expect(result.user.role).toBe('CUSTOMER');
      expect((result.user as any).password).toBeUndefined();
    });

    it('should reject duplicate email addresses with ConflictException (409)', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 1,
        email: 'customer@example.com',
      });

      await expect(
        service.register({
          name: 'Test User',
          email: 'customer@example.com',
          password: 'StrongPassword123',
        }),
      ).rejects.toThrow(ConflictException);

      expect(prisma.user.create).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('should successfully log in customer with correct credentials and return safe user with JWT', async () => {
      const hashedPassword = await bcrypt.hash('StrongPassword123', 10);
      prisma.user.findUnique.mockResolvedValue({
        id: 5,
        name: 'Test User',
        email: 'test.user@example.com',
        password: hashedPassword,
        role: 'CUSTOMER',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.login({
        email: '  TEST.USER@example.com  ',
        password: 'StrongPassword123',
      });

      expect(result.accessToken).toBe('mock_jwt_token_xyz');
      expect(result.user.id).toBe(5);
      expect(result.user.email).toBe('test.user@example.com');
      expect(result.user.role).toBe('CUSTOMER');
      expect((result.user as any).password).toBeUndefined();
    });

    it('should reject nonexistent email with UnauthorizedException (401)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'nonexistent@example.com',
          password: 'AnyPassword123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject incorrect password with UnauthorizedException (401)', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword123', 10);
      prisma.user.findUnique.mockResolvedValue({
        id: 5,
        name: 'Test User',
        email: 'test.user@example.com',
        password: hashedPassword,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(
        service.login({
          email: 'test.user@example.com',
          password: 'WrongPassword999',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getProfile', () => {
    it('should return safe profile for existing customer', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 5,
        name: 'Test User',
        email: 'test.user@example.com',
        role: 'CUSTOMER',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const profile = await service.getProfile(5);
      expect(profile.id).toBe(5);
      expect(profile.name).toBe('Test User');
      expect(profile.role).toBe('CUSTOMER');
      expect((profile as any).password).toBeUndefined();
    });

    it('should throw NotFoundException (404) if customer no longer exists', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getProfile(999)).rejects.toThrow(NotFoundException);
    });
  });
});
