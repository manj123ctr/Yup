// Google sign-in via Firebase Authentication. Loaded lazily so the editor
// stays light; if no Firebase config is provided KLYP runs in guest mode.
import type { Auth, User } from 'firebase/auth';

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const firebaseConfigured = !!(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);

export interface KlypUser {
  uid: string;
  name: string;
  email: string | null;
  photo: string | null;
  provider: 'google' | 'guest';
}

let authP: Promise<Auth> | null = null;
async function auth(): Promise<Auth> {
  if (!firebaseConfigured) throw new Error('Google sign-in is not configured for this build.');
  if (!authP) {
    authP = (async () => {
      const { initializeApp } = await import('firebase/app');
      const { getAuth, setPersistence, indexedDBLocalPersistence, browserLocalPersistence } = await import('firebase/auth');
      const app = initializeApp(cfg as Required<typeof cfg>);
      const a = getAuth(app);
      await setPersistence(a, indexedDBLocalPersistence).catch(() => setPersistence(a, browserLocalPersistence));
      return a;
    })();
  }
  return authP;
}

const toUser = (u: User): KlypUser => ({
  uid: u.uid,
  name: u.displayName || u.email?.split('@')[0] || 'Creator',
  email: u.email,
  photo: u.photoURL,
  provider: 'google',
});

export async function watchAuth(cb: (u: KlypUser | null) => void): Promise<() => void> {
  const a = await auth();
  const { onAuthStateChanged, getRedirectResult } = await import('firebase/auth');
  getRedirectResult(a).catch(() => {});
  return onAuthStateChanged(a, (u) => cb(u ? toUser(u) : null));
}

export async function signInWithGoogle(): Promise<KlypUser> {
  const a = await auth();
  const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const r = await signInWithPopup(a, provider);
    return toUser(r.user);
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/cancelled-popup-request') {
      await signInWithRedirect(a, provider);
      return new Promise(() => {}); // page navigates away
    }
    if (code === 'auth/popup-closed-by-user') throw new Error('Sign-in was cancelled.');
    if (code === 'auth/unauthorized-domain') throw new Error('This domain is not authorised in Firebase → Authentication → Settings → Authorised domains.');
    throw new Error((e as Error).message || 'Sign-in failed.');
  }
}

export async function signOutGoogle() {
  const a = await auth();
  const { signOut } = await import('firebase/auth');
  await signOut(a);
}
