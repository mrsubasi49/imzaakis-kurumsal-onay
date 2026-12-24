import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ALLOWED_CORPORATE_DOMAINS = ['rmagroup.com', 'ford.com', 'ford.com.tr'];
export const ADMIN_EXCEPTION_EMAIL = 'mrsubasi49@gmail.com';
export const DOMAIN_ERROR_MESSAGE =
  'Yalnızca @rmagroup.com, @ford.com ve @ford.com.tr kurumsal e-posta adresleriyle giriş yapılabilir.';

export function isAllowedCorporateEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm || !norm.includes('@')) return false;
  if (norm === ADMIN_EXCEPTION_EMAIL) return true;
  const parts = norm.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return ALLOWED_CORPORATE_DOMAINS.includes(parts[1]);
}

export function isUserVerifiedForAccess(fbUser) {
  if (!fbUser) return false;
  const email = (fbUser.email || '').toLowerCase();
  if (!isAllowedCorporateEmail(email)) return false;
  return fbUser.emailVerified === true;
}

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

export function handleFirestoreError(error, operationType, path) {
  const u = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId || null,
      providerInfo:
        u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function normalizeLocalhostForAuth() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return true;
  }
  return false;
}

export function isEmbeddedPreview() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function signInWithCorporateEmail(email, password) {
  const norm = String(email || '').trim().toLowerCase();
  if (!isAllowedCorporateEmail(norm)) {
    throw new Error(DOMAIN_ERROR_MESSAGE);
  }
  const cred = await signInWithEmailAndPassword(auth, norm, password);
  return cred.user;
}

export async function registerWithCorporateEmail(fullName, email, password) {
  const norm = String(email || '').trim().toLowerCase();
  if (!isAllowedCorporateEmail(norm)) {
    throw new Error(DOMAIN_ERROR_MESSAGE);
  }
  const cleanName = String(fullName || '').trim();
  if (cleanName.length < 2) {
    throw new Error('Lütfen adınızı ve soyadınızı girin.');
  }
  const cred = await createUserWithEmailAndPassword(auth, norm, password);
  await updateProfile(cred.user, { displayName: cleanName });
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) throw new Error('Aktif oturum bulunamadı.');
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser() {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  return auth.currentUser;
}

export async function sendCorporatePasswordReset(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!isAllowedCorporateEmail(norm)) {
    throw new Error(DOMAIN_ERROR_MESSAGE);
  }
  await sendPasswordResetEmail(auth, norm);
}

export async function signInWithGoogle() {
  if (normalizeLocalhostForAuth()) return null;
  const cred = await signInWithPopup(auth, googleProvider);
  if (!isAllowedCorporateEmail(cred.user?.email)) {
    await signOut(auth);
    throw new Error(DOMAIN_ERROR_MESSAGE);
  }
  return cred.user;
}

export async function signOutUser() {
  await signOut(auth);
}
