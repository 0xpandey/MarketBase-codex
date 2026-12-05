export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BCRYPT_BYTES = 72;

function utf8ByteLength(value) {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function validatePassword(password) {
  if (typeof password !== 'string') throw new TypeError('Password must be text.');
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new TypeError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (utf8ByteLength(password) > PASSWORD_MAX_BCRYPT_BYTES) {
    throw new TypeError('Password must be no more than 72 UTF-8 bytes.');
  }
  return password;
}
