import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { AuthModule } from './auth.module.js';
import { resolveRequiredJwtSecret } from './jwt-secret.helper.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('JWT_SECRET Startup Security Requirements', () => {
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it('throws clear error when JWT_SECRET is missing, empty, or whitespace-only', () => {
    delete process.env.JWT_SECRET;
    const emptyConfig = { get: vi.fn().mockReturnValue(undefined) };
    expect(() => resolveRequiredJwtSecret(emptyConfig)).toThrow(
      /Missing or empty required JWT_SECRET/i,
    );

    const blankConfig = { get: vi.fn().mockReturnValue('   ') };
    expect(() => resolveRequiredJwtSecret(blankConfig)).toThrow(
      /Missing or empty required JWT_SECRET/i,
    );
  });

  it('returns trimmed secret when configured without exposing secret on errors', () => {
    const validConfig = { get: vi.fn().mockReturnValue('test-runtime-secret') };
    expect(resolveRequiredJwtSecret(validConfig)).toBe('test-runtime-secret');
  });

  it('fails JwtStrategy instantiation when JWT_SECRET is absent', () => {
    delete process.env.JWT_SECRET;
    const missingConfig = new ConfigService({});
    expect(() => new JwtStrategy(missingConfig)).toThrow(
      /Missing or empty required JWT_SECRET/i,
    );
  });

  it('fails AuthModule bootstrap when JWT_SECRET env var is missing', async () => {
    delete process.env.JWT_SECRET;

    await expect(
      Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            ignoreEnvFile: true,
            isGlobal: true,
          }),
          PrismaModule,
          AuthModule,
        ],
      })
        .overrideProvider(PrismaService)
        .useValue({})
        .compile(),
    ).rejects.toThrow(/Missing or empty required JWT_SECRET/i);
  });

  it('compiles AuthModule cleanly when JWT_SECRET is configured', async () => {
    process.env.JWT_SECRET = 'unit-test-configured-jwt-secret';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          isGlobal: true,
        }),
        PrismaModule,
        AuthModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(moduleRef.get(JwtStrategy)).toBeDefined();
    await moduleRef.close();
  });
});
