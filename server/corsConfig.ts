import type { Request } from 'express';

function normalizeOrigin(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin.toLowerCase();
  } catch {
    return null;
  }
}

export function getConfiguredOrigins(): string[] {
  const list: string[] = [];
  const rawAllowed = (process.env.ALLOWED_ORIGINS || '').trim();
  if (rawAllowed && rawAllowed !== '*') {
    for (const entry of rawAllowed.split(',')) {
      const normalized = normalizeOrigin(entry) || entry.trim().toLowerCase();
      if (normalized && normalized !== '*') {
        list.push(normalized);
      }
    }
  }
  const publicUrl = (process.env.PUBLIC_APP_URL || '').trim();
  if (publicUrl) {
    const normalized = normalizeOrigin(publicUrl);
    if (normalized) list.push(normalized);
  }
  return Array.from(new Set(list));
}

export function isAllowedOrigin(origin: string | undefined, reqHost?: string): boolean {
  // Non-browser requests (curl, server webhooks, native clients) omit Origin header
  if (!origin) return true;

  const normalizedOrigin = normalizeOrigin(origin);
  if (!normalizedOrigin) return false;

  // Allow explicitly configured origins (never wildcard '*' with credentials)
  const configured = getConfiguredOrigins();
  if (configured.includes(normalizedOrigin)) {
    return true;
  }

  // Allow exact same host as the incoming request (e.g. Render/Cloud Run/reverse proxy same-origin SPA calls)
  const cleanHost = (reqHost || '').split(',')[0].trim().toLowerCase();
  if (cleanHost) {
    try {
      const parsed = new URL(normalizedOrigin);
      if (parsed.host.toLowerCase() === cleanHost) {
        return true;
      }
    } catch {}
  }

  // In non-production dev/preview environments allow localhost & *.run.app previews
  if (process.env.NODE_ENV !== 'production') {
    try {
      const parsed = new URL(normalizedOrigin);
      const hostname = parsed.hostname.toLowerCase();
      if (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' ||
        hostname.endsWith('.run.app') ||
        hostname.endsWith('.aistudio.google.com')
      ) {
        return true;
      }
    } catch {}
  }

  return false;
}

export function getSafeAppBaseUrl(req?: Pick<Request, 'protocol' | 'get' | 'headers'>): string {
  const publicUrl = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (publicUrl) {
    try {
      return new URL(publicUrl).origin;
    } catch {}
  }

  const configured = getConfiguredOrigins();
  if (configured.length > 0) {
    return configured[0];
  }

  if (req) {
    const rawProto = (req.headers['x-forwarded-proto'] as string | undefined) || req.protocol || 'http';
    const proto = rawProto.split(',')[0].trim().toLowerCase() === 'https' ? 'https' : 'http';
    const rawHost = ((req.headers['x-forwarded-host'] as string | undefined) || req.get?.('host') || '').split(',')[0].trim();
    // Validate host strictly (hostname + optional port, no path/CRLF/userinfo injection)
    if (rawHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
      return `${proto}://${rawHost}`;
    }
  }

  const port = process.env.PORT || '3000';
  return `http://localhost:${port}`;
}
