import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

function equalSafe(left, right) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function createCredentialService(csrfSecret) {
  if (typeof csrfSecret !== 'string' || Buffer.byteLength(csrfSecret, 'utf8') < 32) {
    throw new TypeError('CSRF_SECRET must contain at least 32 UTF-8 bytes.');
  }
  const hmacKey = Buffer.from(csrfSecret, 'utf8');

  return Object.freeze({
    createTokenFamilyId() {
      return randomUUID();
    },
    createRefreshToken() {
      const token = randomBytes(32).toString('base64url');
      return { token, hash: createHash('sha256').update(token).digest('hex') };
    },
    createOneTimeToken() {
      const token = randomBytes(32).toString('base64url');
      return { token, hash: createHash('sha256').update(token).digest('hex') };
    },
    createInitialPlaceholderPassword() {
      return randomBytes(48).toString('base64url');
    },
    hashOneTimeToken(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return null;
      return createHash('sha256').update(token).digest('hex');
    },
    hashRefreshToken(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return null;
      return createHash('sha256').update(token).digest('hex');
    },
    createCsrfToken() {
      const nonce = randomBytes(32).toString('base64url');
      const signature = createHmac('sha256', hmacKey).update(nonce).digest('base64url');
      return `${nonce}.${signature}`;
    },
    verifyCsrfToken(cookieToken, submittedToken) {
      if (
        typeof cookieToken !== 'string' ||
        typeof submittedToken !== 'string' ||
        cookieToken.length > 128 ||
        !equalSafe(cookieToken, submittedToken)
      ) {
        return false;
      }
      const separator = cookieToken.indexOf('.');
      if (separator < 1 || cookieToken.indexOf('.', separator + 1) !== -1) return false;
      const nonce = cookieToken.slice(0, separator);
      const receivedSignature = cookieToken.slice(separator + 1);
      if (!/^[A-Za-z0-9_-]{43}$/u.test(nonce) || !/^[A-Za-z0-9_-]{43}$/u.test(receivedSignature)) {
        return false;
      }
      const expectedSignature = createHmac('sha256', hmacKey).update(nonce).digest('base64url');
      return equalSafe(receivedSignature, expectedSignature);
    },
    hashSecurityIdentifier(value) {
      return createHmac('sha256', hmacKey).update(`account:${value}`).digest('hex');
    },
  });
}
