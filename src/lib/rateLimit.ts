import { getRateLimitIpPerMin } from './env';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  check(key: string, now?: number): RateLimitResult;
  reset(key?: string): void;
}

/**
 * Limitador de ventana deslizante en memoria.
 * Interfaz RateLimitStore desacoplada para poder migrar a Redis si escala a multi-instancia.
 * Límite base: 60 req/min por IP para soportar toda una clase tras la misma IP pública.
 */
export class SlidingWindowRateLimiter implements RateLimitStore {
  private readonly hits = new Map<string, number[]>();
  private lastPrune = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number = 60_000,
  ) {}

  check(key: string, now: number = Date.now()): RateLimitResult {
    if (now - this.lastPrune > this.windowMs) {
      this.prune(now);
    }

    const windowStart = now - this.windowMs;
    const current = (this.hits.get(key) ?? []).filter((ts) => ts > windowStart);

    if (current.length >= this.limit) {
      const oldest = current[0] ?? now;
      const resetAt = oldest + this.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.hits.set(key, current);
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    current.push(now);
    this.hits.set(key, current);

    const oldest = current[0] ?? now;
    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - current.length),
      resetAt: oldest + this.windowMs,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.hits.delete(key);
    } else {
      this.hits.clear();
    }
  }

  private prune(now: number): void {
    this.lastPrune = now;
    const windowStart = now - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, active);
      }
    }
  }
}

/**
 * Backoff suave por username tras intentos fallidos consecutivos de login.
 * Protege cada cuenta individual sin bloquear a otros alumnos en la misma IP.
 */
export function computeLoginBackoffMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return 10_000;
  if (failedAttempts === 6) return 30_000;
  if (failedAttempts === 7) return 60_000;
  return 5 * 60_000;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local';
}

const globalForRateLimit = globalThis as unknown as {
  __favosimbaIpLimiter?: SlidingWindowRateLimiter;
};

export function getIpRateLimiter(): SlidingWindowRateLimiter {
  if (!globalForRateLimit.__favosimbaIpLimiter) {
    globalForRateLimit.__favosimbaIpLimiter = new SlidingWindowRateLimiter(
      getRateLimitIpPerMin(),
      60_000,
    );
  }
  return globalForRateLimit.__favosimbaIpLimiter;
}
