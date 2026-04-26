const BASE = import.meta.env.VITE_API_URL || '/api';

export const fetchSubmissions = async (params = {}) => {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${BASE}/submissions${qs ? '?' + qs : ''}`);
  if (!res.ok) throw new Error('Failed to fetch submissions');
  return res.json();
};

export const fetchSubmission = async (id) => {
  const res = await fetch(`${BASE}/submissions/${id}`);
  if (!res.ok) throw new Error('Submission not found');
  return res.json();
};

export const fetchStats = async () => {
  const res = await fetch(`${BASE}/submissions/stats`);
  if (!res.ok) throw new Error('Failed to fetch stats');
  return res.json();
};

export const reviewSubmission = async (id, payload) => {
  const res = await fetch(`${BASE}/submissions/${id}/review`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to update submission');
  return res.json();
};

export const deleteSubmission = async (id) => {
  const res = await fetch(`${BASE}/submissions/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete');
  return res.json();
};

/**
 * Screenshot URL. Backend serves files at GET /uploads/:filename (Express static).
 * - Dev (Vite): rely on proxy /uploads → backend (see vite.config.js).
 * - Prod: set VITE_API_URL to absolute API root, e.g. https://api.example.com/api → uploads on same host.
 */
export const getImageUrl = (filename) => {
  if (!filename) return '';
  const safe = encodeURIComponent(filename);
  const apiUrl = import.meta.env.VITE_API_URL;
  if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
    const origin = apiUrl.replace(/\/api\/?$/, '');
    return `${origin}/uploads/${safe}`;
  }
  return `/uploads/${safe}`;
};
