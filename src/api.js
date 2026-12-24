import { auth } from './firebase';

export async function getFreshIdToken() {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!options.skipAuth) {
    const token = await getFreshIdToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `İstek başarısız oldu (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore parse errors
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res;
}

export async function buildAuthenticatedPdfUrl(docId, { download = false, cacheBust = '' } = {}) {
  const token = await getFreshIdToken();
  const params = new URLSearchParams();
  if (token) params.set('idToken', token);
  if (download) params.set('download', '1');
  if (cacheBust) params.set('v', String(cacheBust));
  return `/api/documents/${docId}/pdf?${params.toString()}`;
}

export function formatDateTR(isoStr) {
  if (!isoStr) return '—';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoStr));
  } catch {
    return isoStr;
  }
}

export const STEP_STATUS_TR = {
  WAITING: 'Sırada',
  ACTIVE: 'Onay Bekliyor',
  APPROVED: 'Onaylandı',
  REJECTED: 'Reddedildi',
  CANCELLED: 'İptal',
};

export const DOC_STATUS_TR = {
  IN_PROGRESS: 'Onay Sürecinde',
  COMPLETED: 'Tamamlandı · Kilitli',
  REJECTED: 'Reddedildi',
};
