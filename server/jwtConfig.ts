import crypto from 'crypto';

let ephemeralRuntimeSecret: string | null = null;

export function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (!ephemeralRuntimeSecret) {
    ephemeralRuntimeSecret = crypto.randomBytes(32).toString('hex');
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        '[Security] JWT_SECRET environment variable is missing or shorter than 16 chars; generated a per-process ephemeral secret.'
      );
    }
  }
  return ephemeralRuntimeSecret;
}
