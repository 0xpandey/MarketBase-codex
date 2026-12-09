import { sendJson } from '../responses/sendJson.js';

export function createPublicRateLimit({
  limit,
  windowMs,
  clock = () => Date.now(),
  maxKeys = 5000,
}) {
  const buckets = new Map();
  return function publicRateLimit(request, response, next) {
    const now = clock();
    const ip = String(request.ip ?? 'unknown');
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    let bucket = buckets.get(ip);
    if (!bucket && buckets.size >= maxKeys) {
      return sendJson(response, 429, {
        error: { code: 'RATE_LIMITED', message: 'Please try again later.' },
      });
    }
    if (!bucket) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    if (bucket.count >= limit) {
      response.setHeader(
        'Retry-After',
        String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))),
      );
      return sendJson(response, 429, {
        error: { code: 'RATE_LIMITED', message: 'Please try again later.' },
      });
    }
    bucket.count += 1;
    return next();
  };
}
