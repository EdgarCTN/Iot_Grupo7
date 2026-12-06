import { timingSafeEqual } from 'node:crypto';

export function bearerMatches(header, secret) {
  if (!secret || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const candidate = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function requestAccess(req, config, { ingest = false } = {}) {
  const { host, origin, authorization } = req.headers;
  if (typeof host !== 'string') return 403;
  if (config.appMode === 'remote') {
    const publicOrigin = new URL(config.publicOrigin);
    if (host.toLowerCase() !== publicOrigin.host || (origin && origin !== publicOrigin.origin)) return 403;
    if (!ingest && !bearerMatches(authorization, config.proxyToken)) return 401;
  } else if (!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(host)
    || (origin && origin !== `http://${host.toLowerCase()}`)) {
    return 403;
  }
  return 0;
}
