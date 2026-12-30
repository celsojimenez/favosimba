import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import { getSessionSecret } from './env';

export const SESSION_COOKIE_NAME = 'favosimba_session';
export const USER_SESSION_TTL_MS = 70 * 60 * 1000;

export type SessionInput =
  | {
      kind: 'reservation';
      sub: string; // reservationId
      draftSessionId: string;
    }
  | {
      kind: 'user';
      sub: string; // userId
    };

export type SessionPayload = SessionInput & {
  iat: number;
  exp: number;
};

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
}

export function createSessionToken(
  payload: SessionInput,
  ttlMs: number,
  now: number = Date.now(),
): string {
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlMs,
  };

  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = sign(encoded);
  return `${encoded}.${signature}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  now: number = Date.now(),
): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;

  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0) return null;

  const encoded = token.slice(0, dotIndex);
  const signature = token.slice(dotIndex + 1);
  if (!encoded || !signature) return null;

  const expected = sign(encoded);
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<SessionPayload>;

    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }

    if (parsed.kind === 'reservation') {
      if (typeof parsed.draftSessionId !== 'string') return null;
      return {
        kind: 'reservation',
        sub: parsed.sub,
        draftSessionId: parsed.draftSessionId,
        iat: parsed.iat,
        exp: parsed.exp,
      };
    }

    if (parsed.kind === 'user') {
      return {
        kind: 'user',
        sub: parsed.sub,
        iat: parsed.iat,
        exp: parsed.exp,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function parseCookieHeader(
  cookieHeader: string | null,
  cookieName: string = SESSION_COOKIE_NAME,
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function getSessionFromRequest(
  req: Request,
  now: number = Date.now(),
): SessionPayload | null {
  const token = parseCookieHeader(req.headers.get('cookie'));
  return verifySessionToken(token, now);
}

export function setSessionCookie(
  res: NextResponse,
  token: string,
  maxAgeSeconds: number,
): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.max(0, Math.floor(maxAgeSeconds)),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
