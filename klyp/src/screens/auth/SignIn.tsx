import { useAuth } from '../../store/auth';
import { firebaseConfigured } from '../../lib/firebase';
import { Spinner, Wordmark } from '../../components/ui/primitives';

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Abstract, slowly drifting timeline — the brand's signature motif. */
function TimelineMotif() {
  const rows = [
    [
      [4, 22],
      [28, 18],
      [50, 30],
      [84, 14],
    ],
    [
      [10, 14],
      [30, 26],
      [62, 20],
    ],
    [
      [0, 34],
      [38, 12],
      [55, 40],
    ],
    [
      [18, 20],
      [44, 16],
      [70, 26],
    ],
  ];
  const tones = ['#24242B', '#2C2340', '#14302B', '#24242B'];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[12%] h-44 overflow-hidden opacity-70 [mask-image:linear-gradient(90deg,transparent,black_20%,black_80%,transparent)]" aria-hidden>
      <div className="absolute inset-0 animate-[drift_40s_linear_infinite]" style={{ width: '200%' }}>
        {[0, 1].map((rep) => (
          <div key={rep} className="absolute top-0 h-full w-1/2" style={{ left: `${rep * 50}%` }}>
            {rows.map((r, i) => (
              <div key={i} className="absolute h-7" style={{ top: i * 38, left: 0, right: 0 }}>
                {r.map(([x, w], j) => (
                  <div key={j} className="absolute top-0 h-full rounded-[5px] border border-white/[0.04]" style={{ left: `${x}%`, width: `${w}%`, background: tones[i] }} />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="absolute bottom-0 top-0 left-1/2 w-px bg-volt" />
      <div className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-volt" />
      <style>{`@keyframes drift{from{transform:translateX(0)}to{transform:translateX(-50%)}}`}</style>
    </div>
  );
}

export function SignIn() {
  const { busy, error, signInGoogle, continueAsGuest } = useAuth();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-ink-950 px-6 pt-safe pb-safe">
      <TimelineMotif />
      <div className="relative mx-auto flex w-full max-w-sm flex-1 flex-col justify-end pb-10">
        <div className="mb-10">
          <Wordmark size={30} />
          <h1 className="mt-6 text-[32px] font-semibold leading-[1.1] tracking-[-0.02em]">Create without limits.</h1>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">
            A multi-track video editor built for your phone — keyframes, colour, effects and clean MP4 exports up to 4K.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            onClick={signInGoogle}
            disabled={busy || !firebaseConfigured}
            className="flex h-12 items-center justify-center gap-3 rounded-xl bg-white text-[15px] font-medium text-[#1f1f1f] transition-opacity hover:bg-[#f2f2f2] disabled:opacity-40"
          >
            {busy ? <Spinner /> : <GoogleG />}
            Continue with Google
          </button>
          <button onClick={continueAsGuest} className="h-12 rounded-xl bg-ink-800 text-[15px] font-medium text-fg transition-colors hover:bg-ink-750">
            Continue without an account
          </button>
          {!firebaseConfigured && <p className="mt-1 text-center text-2xs text-fg-faint">Google sign-in isn't configured in this build yet (see README → Google sign-in).</p>}
          {error && <p className="mt-1 text-center text-xs text-danger">{error}</p>}
        </div>
        <p className="mt-8 text-center text-2xs leading-relaxed text-fg-faint">Your projects and media are stored privately on this device.</p>
      </div>
    </div>
  );
}
