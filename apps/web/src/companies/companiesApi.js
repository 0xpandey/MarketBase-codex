export function createCompaniesApi({ request }) {
  if (typeof request !== 'function') throw new TypeError('An authenticated request is required.');
  return Object.freeze({
    list: (query = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value !== '' && value !== undefined && value !== null) params.set(key, String(value));
      return request(`/companies${params.size ? `?${params}` : ''}`);
    },
    detail: (id) => request(`/companies/${id}`),
    history: (id) => request(`/companies/${id}/ownership-history`),
    lifecycleHistory: (id) => request(`/companies/${id}/lifecycle-history`),
    representatives: () => request('/companies/sales-representatives'),
    create: (body) => request('/companies', { method: 'POST', body }),
    update: (id, body) => request(`/companies/${id}`, { method: 'PATCH', body }),
    reassign: (id, body) => request(`/companies/${id}/assignment`, { method: 'PATCH', body }),
    archive: (id, expectedRevision) =>
      request(`/companies/${id}/archive`, { method: 'POST', body: { expectedRevision } }),
    reactivate: (id, expectedRevision) =>
      request(`/companies/${id}/reactivation`, { method: 'POST', body: { expectedRevision } }),
  });
}
