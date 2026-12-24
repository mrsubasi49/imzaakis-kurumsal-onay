import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc as fsDoc, onSnapshot, query, where } from 'firebase/firestore';
import { apiRequest } from './api';
import Layout from './components/Layout';
import {
  auth,
  db,
  handleFirestoreError,
  isEmbeddedPreview,
  normalizeLocalhostForAuth,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import AdminPage from './pages/AdminPage';
import DashboardPage, { canUserActOnDoc } from './pages/DashboardPage';
import DocumentDetailPage from './pages/DocumentDetailPage';
import EmailOutboxPage from './pages/EmailOutboxPage';
import GuestSignPage from './pages/GuestSignPage';
import NewDocumentPage from './pages/NewDocumentPage';
import ProfilePage from './pages/ProfilePage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function PortalApp() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showOpenInBrowser, setShowOpenInBrowser] = useState(() => isEmbeddedPreview());

  const [profile, setProfile] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [emails, setEmails] = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);

  useEffect(() => {
    normalizeLocalhostForAuth();
    let unsubProfile = null;
    let unsubDepts = null;
    let unsubDocs = null;
    let unsubEmailsA = null;
    let unsubEmailsB = null;

    const cleanupListeners = () => {
      unsubProfile?.();
      unsubDepts?.();
      unsubDocs?.();
      unsubEmailsA?.();
      unsubEmailsB?.();
      unsubProfile = null;
      unsubDepts = null;
      unsubDocs = null;
      unsubEmailsA = null;
      unsubEmailsB = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      cleanupListeners();
      setUser(fbUser);
      setAuthReady(true);

      if (!fbUser) {
        setProfile(null);
        setDepartments([]);
        setDocuments([]);
        setEmails([]);
        setDocsLoading(false);
        return;
      }

      setDocsLoading(true);
      try {
        await apiRequest('/api/bootstrap', { method: 'POST' });
      } catch (err) {
        console.error('Bootstrap error:', err);
      }

      const userEmail = (fbUser.email || '').toLowerCase();

      // 1. User profile real-time listener
      unsubProfile = onSnapshot(
        fsDoc(db, 'users', fbUser.uid),
        (snap) => {
          const p = snap.exists() ? snap.data() : null;
          setProfile(p);
          const isActiveAdmin = p?.role === 'ADMIN' && p?.isActive !== false;

          // Re-scope docs listener cleanly when role resolves
          unsubDocs?.();
          const docsQ = isActiveAdmin
            ? query(collection(db, 'documents'))
            : query(
                collection(db, 'documents'),
                where('participantEmails', 'array-contains', userEmail)
              );
          unsubDocs = onSnapshot(
            docsQ,
            (dSnap) => {
              const list = dSnap.docs
                .map((d) => ({ id: d.id, ...d.data() }))
                .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
              setDocuments(list);
              setDocsLoading(false);
            },
            (err) => {
              setDocsLoading(false);
              try {
                handleFirestoreError(err, OperationType.LIST, 'documents');
              } catch {}
            }
          );

          // Re-scope emailNotifications strictly to recipient or owner-simulated (admins see all)
          unsubEmailsA?.();
          unsubEmailsB?.();
          unsubEmailsA = null;
          unsubEmailsB = null;

          if (isActiveAdmin) {
            unsubEmailsA = onSnapshot(
              query(collection(db, 'emailNotifications')),
              (eSnap) => {
                const list = eSnap.docs
                  .map((d) => ({ id: d.id, ...d.data() }))
                  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
                setEmails(list);
              },
              (err) => {
                try {
                  handleFirestoreError(err, OperationType.LIST, 'emailNotifications');
                } catch {}
              }
            );
          } else {
            let byRecipient = [];
            let byOwnerSim = [];
            const mergeEmails = () => {
              const map = new Map();
              for (const item of [...byRecipient, ...byOwnerSim]) {
                map.set(item.id, item);
              }
              const merged = Array.from(map.values()).sort((a, b) =>
                String(b.createdAt).localeCompare(String(a.createdAt))
              );
              setEmails(merged);
            };

            unsubEmailsA = onSnapshot(
              query(collection(db, 'emailNotifications'), where('recipientEmail', '==', userEmail)),
              (eSnap) => {
                byRecipient = eSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
                mergeEmails();
              },
              (err) => {
                try {
                  handleFirestoreError(err, OperationType.LIST, 'emailNotifications');
                } catch {}
              }
            );
            unsubEmailsB = onSnapshot(
              query(
                collection(db, 'emailNotifications'),
                where('ownerId', '==', fbUser.uid),
                where('deliveryMode', '==', 'SIMULATED')
              ),
              (eSnap) => {
                byOwnerSim = eSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
                mergeEmails();
              },
              (err) => {
                try {
                  handleFirestoreError(err, OperationType.LIST, 'emailNotifications');
                } catch {}
              }
            );
          }
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
          } catch {}
        }
      );

      // 2. Corporate departments catalog listener
      unsubDepts = onSnapshot(
        collection(db, 'departments'),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
          setDepartments(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'departments');
          } catch {}
        }
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowOpenInBrowser(true);
        setAuthError(
          'Açılır oturum penceresi engellendi veya alan adı henüz yayılıyor. Aşağıdaki bağlantıyla yeni tarayıcı sekmesinde açıp giriş yapabilirsiniz.'
        );
      } else {
        setAuthError(err?.message || 'Google ile giriş yapılamadı.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const stats = useMemo(() => {
    if (!user) return { pending: 0, initiated: 0, completed: 0, rejected: 0, all: 0, emails: 0 };
    return {
      pending: documents.filter((d) => canUserActOnDoc(d, user)).length,
      initiated: documents.filter((d) => d.ownerId === user.uid).length,
      completed: documents.filter((d) => d.status === 'COMPLETED').length,
      rejected: documents.filter((d) => d.status === 'REJECTED').length,
      all: documents.length,
      emails: emails.length,
    };
  }, [documents, emails, user]);

  if (!authReady) {
    return (
      <div style={{ padding: 60, textAlign: 'center', color: 'var(--ink-500)' }}>
        İmzaAkış hazırlanıyor...
      </div>
    );
  }

  return (
    <Layout
      user={user}
      profile={profile}
      stats={stats}
      onSignIn={handleSignIn}
      onSignOut={handleSignOut}
      authLoading={authLoading}
    >
      <Routes>
        <Route
          path="/"
          element={
            <DashboardPage
              user={user}
              profile={profile}
              documents={documents}
              docsLoading={docsLoading}
              stats={stats}
              authError={authError}
              showOpenInBrowser={showOpenInBrowser}
              onSignIn={handleSignIn}
              authLoading={authLoading}
            />
          }
        />
        <Route
          path="/yeni"
          element={<NewDocumentPage user={user} profile={profile} departments={departments} />}
        />
        <Route
          path="/dokuman/:id"
          element={<DocumentDetailPage user={user} profile={profile} />}
        />
        <Route path="/epostalar" element={<EmailOutboxPage user={user} emails={emails} />} />
        <Route
          path="/profil"
          element={<ProfilePage user={user} profile={profile} departments={departments} />}
        />
        {profile?.role === 'ADMIN' && (
          <Route path="/yonetim" element={<AdminPage departments={departments} />} />
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/imza/:token" element={<GuestSignPage />} />
        <Route path="/*" element={<PortalApp />} />
      </Routes>
    </BrowserRouter>
  );
}
