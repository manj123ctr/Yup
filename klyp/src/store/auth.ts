import { create } from 'zustand';
import { firebaseConfigured, signInWithGoogle, signOutGoogle, watchAuth, type KlypUser } from '../lib/firebase';
import { migrateOwner } from './library';

const GUEST: KlypUser = { uid: 'guest', name: 'Guest', email: null, photo: null, provider: 'guest' };
const GUEST_KEY = 'klyp.guest';

interface AuthState {
  status: 'loading' | 'signedOut' | 'ready';
  user: KlypUser | null;
  busy: boolean;
  error: string | null;
  init(): void;
  signInGoogle(): Promise<void>;
  continueAsGuest(): void;
  signOut(): Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  busy: false,
  error: null,

  init() {
    const guest = localStorage.getItem(GUEST_KEY) === '1';
    if (!firebaseConfigured) {
      set(guest ? { status: 'ready', user: GUEST } : { status: 'signedOut' });
      return;
    }
    // Fall back to guest/signed-out if Firebase can't be reached (offline).
    const timer = setTimeout(() => {
      if (get().status === 'loading') set(guest ? { status: 'ready', user: GUEST } : { status: 'signedOut' });
    }, 4000);
    watchAuth(async (u) => {
      clearTimeout(timer);
      if (u) {
        if (localStorage.getItem(GUEST_KEY) === '1') {
          // Moving from guest → Google: bring local guest projects along.
          await migrateOwner(GUEST.uid, u.uid).catch(() => {});
          localStorage.removeItem(GUEST_KEY);
        }
        set({ status: 'ready', user: u, busy: false });
      } else if (localStorage.getItem(GUEST_KEY) === '1') set({ status: 'ready', user: GUEST });
      else set({ status: 'signedOut', user: null });
    }).catch((e) => {
      clearTimeout(timer);
      set({ status: guest ? 'ready' : 'signedOut', user: guest ? GUEST : null, error: (e as Error).message });
    });
  },

  async signInGoogle() {
    set({ busy: true, error: null });
    try {
      await signInWithGoogle();
      // onAuthStateChanged completes the transition.
    } catch (e) {
      set({ busy: false, error: (e as Error).message });
    }
  },

  continueAsGuest() {
    localStorage.setItem(GUEST_KEY, '1');
    set({ status: 'ready', user: GUEST, error: null });
  },

  async signOut() {
    const u = get().user;
    if (u?.provider === 'google') await signOutGoogle().catch(() => {});
    localStorage.removeItem(GUEST_KEY);
    set({ status: 'signedOut', user: null });
  },
}));
