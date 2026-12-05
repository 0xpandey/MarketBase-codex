import { DEFAULT_LOGIN_RATE_LIMITS } from '../../../shared/loginRateLimits.js';

const WINDOW_MS = 15 * 60 * 1000;

function normalizedIdentifier(identifier) {
  return typeof identifier === 'string' ? identifier.trim().toLowerCase().slice(0, 254) : '';
}

function retryAfter(bucket, now) {
  return Math.max(1, Math.ceil((bucket[0] + WINDOW_MS - now) / 1000));
}

export function createLoginRateLimiter({
  clock = () => Date.now(),
  identifierKey = normalizedIdentifier,
  ipKey = (ip) => ip,
  limits = DEFAULT_LOGIN_RATE_LIMITS,
} = {}) {
  const { identifier: maxFailuresPerIdentifier, ip: maxFailuresPerIp } = {
    ...DEFAULT_LOGIN_RATE_LIMITS,
    ...limits,
  };
  const identifiers = new Map();
  const addresses = new Map();
  let lastPruneAt = 0;

  function pruneExpired(map, now) {
    for (const [key, entries] of map) {
      const validEntries = entries.filter((timestamp) => now - timestamp < WINDOW_MS);
      if (validEntries.length) map.set(key, validEntries);
      else map.delete(key);
    }
  }

  function check(map, key, limit, now) {
    if (!key) return { blocked: false, remaining: limit };
    const bucket = (map.get(key) ?? []).filter((timestamp) => now - timestamp < WINDOW_MS);
    if (bucket.length) map.set(key, bucket);
    else map.delete(key);
    return bucket.length >= limit
      ? { blocked: true, retryAfter: retryAfter(bucket, now) }
      : { blocked: false, remaining: limit - bucket.length };
  }

  function consume(map, key, limit, now) {
    if (!key) return;
    const bucket = (map.get(key) ?? []).filter((timestamp) => now - timestamp < WINDOW_MS);
    bucket.push(now);
    map.set(key, bucket);
  }

  return Object.freeze({
    consume({ ip, identifier }) {
      const now = clock();
      if (now - lastPruneAt >= WINDOW_MS) {
        pruneExpired(identifiers, now);
        pruneExpired(addresses, now);
        lastPruneAt = now;
      }
      const accountKey = identifierKey(normalizedIdentifier(identifier));
      const addressKey = typeof ip === 'string' ? ipKey(ip) : '';
      const account = check(identifiers, accountKey, maxFailuresPerIdentifier, now);
      const address = check(addresses, addressKey, maxFailuresPerIp, now);
      if (account.blocked || address.blocked) {
        return {
          allowed: false,
          retryAfter: Math.max(account.retryAfter ?? 0, address.retryAfter ?? 0),
          dimension: account.blocked ? 'identifier' : 'ip',
        };
      }
      consume(identifiers, accountKey, maxFailuresPerIdentifier, now);
      consume(addresses, addressKey, maxFailuresPerIp, now);
      let released = false;
      return {
        allowed: true,
        release() {
          if (released) return;
          released = true;
          for (const [map, key] of [
            [identifiers, accountKey],
            [addresses, addressKey],
          ]) {
            const bucket = map.get(key);
            if (!bucket) continue;
            const index = bucket.indexOf(now);
            if (index !== -1) bucket.splice(index, 1);
            if (!bucket.length) map.delete(key);
          }
        },
      };
    },
    clearIdentifier(identifier) {
      identifiers.delete(identifierKey(normalizedIdentifier(identifier)));
    },
  });
}
