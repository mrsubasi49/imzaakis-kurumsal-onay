import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  apiRequest,
  clearAuthSession,
  getStoredUser,
  getToken,
  setAuthSession,
} from './api';
import Layout from './components/Layout';
import AdminPage from './pages/AdminPage';
import DashboardPage from './pages/DashboardPage';
import DocumentDetailPage from './pages/DocumentDetailPage';
import EmailOutboxPage from './pages/EmailOutboxPage';
import GuestSignPage from './pages/GuestSignPage';
import LoginPage from './pages/LoginPage';
import NewDocumentPage from './pages/NewDocumentPage';
import ProfilePage from './pages/ProfilePage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function AuthenticatedApp({ user, onLogout, onUserUpdate }) {
  const [stats, setStats] = useState(null);

  const refreshStats = useCallback(() => {
    apiRequest('/api/documents/stats')
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  return (
    <Layout user={user} stats={stats} onLogout={onLogout}>
      <Routes>
        <Route
          path="/"
          element={<DashboardPage user={user} stats={stats} onRefreshStats={refreshStats} />}
        />
        <Route path="/yeni" element={<NewDocumentPage onRefreshStats={refreshStats} />} />
        <Route
          path="/dokuman/:id"
          element={
            <DocumentDetailPage
              user={user}
              onRefreshStats={refreshStats}
              onUserUpdate={onUserUpdate}
            />
          }
        />
        <Route path="/epostalar" element={<EmailOutboxPage />} />
        <Route path="/profil" element={<ProfilePage user={user} onUserUpdate={onUserUpdate} />} />
        {user.role === 'ADMIN' && <Route path="/yonetim" element={<AdminPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getStoredUser() : null));
  const [bootstrapped, setBootstrapped] = useState(false);

  useEffect(() => {
    const handleExpired = () => setUser(null);
    window.addEventListener('auth-expired', handleExpired);

    if (getToken()) {
      apiRequest('/api/auth/me')
        .then((u) => {
          setAuthSession(getToken(), u);
          setUser(u);
        })
        .catch(() => {
          clearAuthSession();
          setUser(null);
        })
        .finally(() => setBootstrapped(true));
    } else {
      setBootstrapped(true);
    }

    return () => window.removeEventListener('auth-expired', handleExpired);
  }, []);

  const handleLoginSuccess = (token, loggedInUser) => {
    setAuthSession(token, loggedInUser);
    setUser(loggedInUser);
  };

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
  };

  const handleUserUpdate = (updatedUser) => {
    if (getToken()) {
      setAuthSession(getToken(), updatedUser);
    }
    setUser(updatedUser);
  };

  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        {/* Zero-account External Customer Magic Link Route */}
        <Route path="/imza/:token" element={<GuestSignPage />} />

        {/* Authenticated Corporate Portal */}
        <Route
          path="/*"
          element={
            !bootstrapped ? (
              <div style={{ padding: 60, textAlign: 'center', color: 'var(--ink-500)' }}>
                İmzaAkış başlatılıyor...
              </div>
            ) : user ? (
              <AuthenticatedApp
                user={user}
                onLogout={handleLogout}
                onUserUpdate={handleUserUpdate}
              />
            ) : (
              <LoginPage onLoginSuccess={handleLoginSuccess} />
            )
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
