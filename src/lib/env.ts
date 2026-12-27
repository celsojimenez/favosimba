const DEV_FALLBACK_SECRET = 'dev-only-favosimba-secret-change-in-production-32bytes';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function getReservationTtlMs(): number {
  const minutes = parsePositiveInt(process.env.RESERVATION_TTL_MINUTES, 30);
  return minutes * 60 * 1000;
}

export function getRecycleCooldownMs(): number {
  const seconds = parseNonNegativeInt(
    process.env.USERNAME_RECYCLE_COOLDOWN_SECONDS,
    0,
  );
  return seconds * 1000;
}

export function getRateLimitIpPerMin(): number {
  return parsePositiveInt(process.env.RATE_LIMIT_IP_PER_MIN, 60);
}

export function getBcryptCost(): number {
  const fallback = process.env.NODE_ENV === 'test' ? 4 : 10;
  return parsePositiveInt(process.env.BCRYPT_COST, fallback);
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SESSION_SECRET debe estar definido (mínimo 16 caracteres) en producción.',
    );
  }
  return DEV_FALLBACK_SECRET;
}
