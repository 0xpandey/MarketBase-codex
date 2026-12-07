export function normalizeCompanyName(value) {
  if (typeof value !== 'string') throw new TypeError('Company name is required.');
  const normalized = value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
  if (!normalized || normalized.length > 200) throw new TypeError('Company name is invalid.');
  return normalized;
}

export function normalizeWebsite(value) {
  if (value === undefined || value === null || value === '')
    return { website: undefined, domain: undefined };
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/u.test(value)) {
    throw new TypeError('Website must be a valid URL.');
  }
  try {
    const candidate = /^[a-z][a-z\d+.-]*:\/\//iu.test(value) ? value : `https://${value}`;
    const url = new URL(candidate);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      throw new Error('invalid');
    }
    let hostname = url.hostname.toLowerCase().replace(/\.$/u, '');
    hostname = hostname.replace(/^www\./u, '');
    if (
      !hostname ||
      hostname.length > 253 ||
      !hostname.includes('.') ||
      hostname
        .split('.')
        .some((part) => !part || part.length > 63 || !/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/u.test(part))
    )
      throw new Error('invalid');
    url.hostname = url.hostname.toLowerCase().replace(/\.$/u, '');
    return {
      website: url
        .toString()
        .replace(/\/$/u, (match) => (url.pathname === '/' && !url.search ? '' : match)),
      domain: hostname,
    };
  } catch {
    throw new TypeError('Website must be a valid URL.');
  }
}
