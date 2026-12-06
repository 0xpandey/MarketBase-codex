export const REFRESH_COOKIE_NAME = 'marketpulse_refresh';
export const CSRF_COOKIE_NAME = 'marketpulse_csrf';
export const AUTH_COOKIE_PATH = '/api/v1/auth';

export function readCookie(request, name) {
  const header = request.get('Cookie');
  if (typeof header !== 'string') return null;
  for (const cookie of header.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    return cookie.slice(separator + 1).trim();
  }
  return null;
}

function cookieOptions(config) {
  return {
    secure: config.NODE_ENV !== 'development',
    sameSite: 'Lax',
    path: AUTH_COOKIE_PATH,
  };
}

export function setCsrfCookie(response, csrfToken, config) {
  const options = cookieOptions(config);
  const secure = options.secure ? '; Secure' : '';
  response.append(
    'Set-Cookie',
    `${CSRF_COOKIE_NAME}=${csrfToken}; Path=${options.path}; Max-Age=604800; SameSite=${options.sameSite}${secure}`,
  );
}

export function setAuthCookies(response, { refreshToken, csrfToken }, config) {
  const options = cookieOptions(config);
  const secure = options.secure ? '; Secure' : '';
  response.append(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=${refreshToken}; Path=${options.path}; Max-Age=604800; HttpOnly; SameSite=${options.sameSite}${secure}`,
  );
  setCsrfCookie(response, csrfToken, config);
}

export function clearAuthCookies(response, config) {
  const options = cookieOptions(config);
  const secure = options.secure ? '; Secure' : '';
  const clear = `Path=${options.path}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=${options.sameSite}${secure}`;
  response.append('Set-Cookie', `${REFRESH_COOKIE_NAME}=; ${clear}; HttpOnly`);
  response.append('Set-Cookie', `${CSRF_COOKIE_NAME}=; ${clear}`);
}
