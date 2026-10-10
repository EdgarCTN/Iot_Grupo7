async function req(method, path, { params, body } = {}) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Sin conexión con el servidor');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((Array.isArray(data?.detail) ? data.detail.join('; ') : data?.error) || `Error ${res.status}`);
  return data;
}

export const api = {
  get: (p, params) => req('GET', p, { params }),
  put: (p, body) => req('PUT', p, { body }),
  post: (p, body) => req('POST', p, { body }),
};
