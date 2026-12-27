import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AuthServiceError } from './authService';
import { BoardServiceError } from './boardService';
import { extractClientIp, getIpRateLimiter } from './rateLimit';
import { getSessionFromRequest } from './session';

export function requireUserSession(
  req: Request,
): { userId: string } | NextResponse {
  const session = getSessionFromRequest(req);
  if (!session || session.kind !== 'user') {
    return NextResponse.json(
      {
        error: 'UNAUTHORIZED',
        message: 'Debes iniciar sesión o guardar tu cuenta para realizar esta acción.',
      },
      { status: 401 },
    );
  }
  return { userId: session.sub };
}

export function checkIpRateLimit(req: Request): NextResponse | null {
  const ip = extractClientIp(req);
  const result = getIpRateLimiter().check(ip);

  if (!result.allowed) {
    return NextResponse.json(
      {
        error: 'RATE_LIMITED',
        message: `Demasiadas peticiones desde tu red. Espera ${result.retryAfterSeconds}s.`,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(result.retryAfterSeconds),
          'X-RateLimit-Limit': String(result.limit),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
        },
      },
    );
  }

  return null;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AuthServiceError) {
    const headers: Record<string, string> = {};
    if (err.retryAfterSeconds) {
      headers['Retry-After'] = String(err.retryAfterSeconds);
    }
    return NextResponse.json(
      {
        error: err.code,
        message: err.message,
        ...(err.retryAfterSeconds
          ? { retryAfterSeconds: err.retryAfterSeconds }
          : {}),
      },
      { status: err.httpStatus, headers },
    );
  }

  if (err instanceof BoardServiceError) {
    return NextResponse.json(
      {
        error: err.code,
        message: err.message,
      },
      { status: err.httpStatus },
    );
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    return NextResponse.json(
      {
        error: 'VALIDATION_ERROR',
        message: firstIssue?.message ?? 'Datos de entrada inválidos.',
        issues: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  console.error('[api] Error no controlado:', err);
  return NextResponse.json(
    {
      error: 'INTERNAL_ERROR',
      message: 'Ha ocurrido un error inesperado. Inténtalo de nuevo.',
    },
    { status: 500 },
  );
}

export async function readJsonBody(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  return JSON.parse(text);
}
