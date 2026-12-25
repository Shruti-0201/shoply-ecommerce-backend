import { ConfigService } from '@nestjs/config';

/**
 * Resolves the required JWT_SECRET from NestJS ConfigService or process.env.
 * Fails fast without a hardcoded fallback if missing or blank, and never
 * includes the secret value in error messages.
 */
export function resolveRequiredJwtSecret(
  configService?: Pick<ConfigService, 'get'>,
): string {
  const configured = configService?.get<string>('JWT_SECRET');
  const rawSecret =
    configured !== undefined ? configured : process.env.JWT_SECRET;
  const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';

  if (!secret) {
    throw new Error(
      'Missing or empty required JWT_SECRET environment variable. Configure JWT_SECRET before starting Shoply backend.',
    );
  }

  return secret;
}
