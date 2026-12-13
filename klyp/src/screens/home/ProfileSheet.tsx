import { LogOut } from 'lucide-react';
import { Modal } from '../../components/ui/Overlay';
import { Button, Spinner } from '../../components/ui/primitives';
import { useAuth } from '../../store/auth';
import { firebaseConfigured, type KlypUser } from '../../lib/firebase';

export function Avatar({ user, size = 32 }: { user: KlypUser; size?: number }) {
  if (user.photo) return <img src={user.photo} alt="" referrerPolicy="no-referrer" className="rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span className="flex items-center justify-center rounded-full bg-ink-700 font-semibold text-fg" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function ProfileSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, signOut, signInGoogle, busy, error } = useAuth();
  if (!user) return null;
  const guest = user.provider === 'guest';
  return (
    <Modal open={open} onClose={onClose} title="Account">
      <div className="flex items-center gap-3 rounded-xl bg-ink-850 p-3">
        <Avatar user={user} size={48} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{user.name}</div>
          <div className="truncate text-xs text-fg-muted">{guest ? 'Guest · not signed in' : user.email}</div>
        </div>
      </div>
      {guest ? (
        <div className="mt-4">
          <p className="mb-3 text-xs leading-relaxed text-fg-muted">Sign in with Google to keep your projects tied to your account on this device. Your guest projects move over automatically.</p>
          <Button variant="light" className="w-full" disabled={!firebaseConfigured || busy} onClick={signInGoogle}>
            {busy && <Spinner />}
            Sign in with Google
          </Button>
          {!firebaseConfigured && <p className="mt-2 text-center text-2xs text-fg-faint">Google sign-in isn't configured in this build.</p>}
          {error && <p className="mt-2 text-center text-xs text-danger">{error}</p>}
          <Button variant="ghost" className="mt-2 w-full" icon={LogOut} onClick={() => (onClose(), signOut())}>
            Leave guest mode
          </Button>
        </div>
      ) : (
        <Button variant="secondary" className="mt-4 w-full" icon={LogOut} onClick={() => (onClose(), signOut())}>
          Sign out
        </Button>
      )}
    </Modal>
  );
}
