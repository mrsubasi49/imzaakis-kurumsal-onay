const TOKEN_KEY = 'imzaakis_token';
const USER_KEY = 'imzaakis_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setAuthSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (token && !options.skipAuth) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && !options.skipAuth) {
    clearAuthSession();
    window.dispatchEvent(new Event('auth-expired'));
  }

  if (!res.ok) {
    let message = `İstek başarısız oldu (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // keep default
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  return res;
}

export function buildPdfUrl(docId, { download = false, cacheBust = '' } = {}) {
  const token = getToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (download) params.set('download', '1');
  if (cacheBust) params.set('v', String(cacheBust));
  return `/api/documents/${docId}/pdf?${params.toString()}`;
}

export function buildSavedSignatureUrl(cacheBust = '') {
  const token = getToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (cacheBust) params.set('v', String(cacheBust));
  return `/api/auth/signature?${params.toString()}`;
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
