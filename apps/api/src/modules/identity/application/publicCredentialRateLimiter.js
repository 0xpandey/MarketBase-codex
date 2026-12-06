import { DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS } from '../../../shared/publicCredentialRateLimits.js';

export function createPublicCredentialRateLimiter({
  clock = () => Date.now(),
  limits = DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS,
  keyForToken,
  keyForIp,
} = {}) {
  if (typeof keyForToken !== 'function' || typeof keyForIp !== 'function') {
    throw new TypeError('Public credential rate-limit key functions are required.');
  }
  const tokens = new Map();
  const ips = new Map();

  function prune(bucket, now) {
    for (const [key, timestamps] of bucket) {
      const active = timestamps.filter((timestamp) => now - timestamp < limits.windowMs);
      if (active.length) bucket.set(key, active);
      else bucket.delete(key);
    }
  }

  function add(bucket, key, now) {
    const values = bucket.get(key) ?? [];
    values.push(now);
    bucket.set(key, values);
  }

  function remove(bucket, key, timestamp) {
    const values = bucket.get(key) ?? [];
    const index = values.lastIndexOf(timestamp);
    if (index >= 0) values.splice(index, 1);
    if (values.length) bucket.set(key, values);
    else bucket.delete(key);
  }

  return Object.freeze({
    consume({ ip, token }) {
      const now = clock();
      prune(tokens, now);
      prune(ips, now);
      const tokenKey = typeof token === 'string' && token.length ? keyForToken(token) : null;
      const ipKey = keyForIp(String(ip ?? ''));
      const tokenCount = tokenKey ? (tokens.get(tokenKey)?.length ?? 0) : 0;
      const ipCount = ips.get(ipKey)?.length ?? 0;
      if (tokenKey && tokenCount >= limits.token) {
        return {
          allowed: false,
          dimension: 'token',
          retryAfter: Math.max(
            1,
            Math.ceil((tokens.get(tokenKey)[0] + limits.windowMs - now) / 1000),
          ),
        };
      }
      if (ipCount >= limits.ip) {
        return {
          allowed: false,
          dimension: 'ip',
          retryAfter: Math.max(1, Math.ceil((ips.get(ipKey)[0] + limits.windowMs - now) / 1000)),
        };
      }
      add(ips, ipKey, now);
      if (tokenKey) add(tokens, tokenKey, now);
      let released = false;
      return {
        allowed: true,
        release() {
          if (released) return;
          released = true;
          remove(ips, ipKey, now);
          if (tokenKey) remove(tokens, tokenKey, now);
        },
      };
    },
  });
}
