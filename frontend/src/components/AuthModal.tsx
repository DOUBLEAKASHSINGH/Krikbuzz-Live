import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../lib/api';
import type { AuthUser } from '../types/match';
import { StatusBanner } from './Skeletons';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser | null;
  onLogin: (email: string, password: string) => Promise<void>;
  onSignup: (email: string, password: string, name: string) => Promise<void>;
  onLogout: () => void;
}

export function AuthModal({
  open,
  onClose,
  user,
  onLogin,
  onSignup,
  onLogout,
}: AuthModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      setErrorMessage(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without native <dialog closedby="any">.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onClose();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await onLogin(email.trim(), password);
      } else {
        await onSignup(email.trim(), password, name.trim());
      }
      setPassword('');
      setName('');
      dialogRef.current?.close();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Could not connect to authentication service.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: 'login' | 'signup') => {
    setMode(nextMode);
    setErrorMessage(null);
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="auth-dialog-title"
      onClose={handleClose}
      className="auth-dialog m-auto w-[min(92vw,26rem)] rounded-2xl p-0 shadow-2xl"
    >
      <div className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h1 id="auth-dialog-title" className="text-xl font-bold tracking-tight">
            {user ? 'Your Account' : mode === 'login' ? 'Log in to Krikbuzz Live' : 'Create account'}
          </h1>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close sign in dialog"
            className="surface-muted inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition hover:brightness-95"
          >
            <svg
              viewBox="0 0 20 20"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {user ? (
          <div className="mt-4 flex flex-col gap-4">
            <div className="surface-muted rounded-xl p-4 text-sm">
              <p className="font-semibold">{user.name}</p>
              <p className="text-muted mt-0.5">{user.email}</p>
              <span className="badge-ok mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase">
                {user.role}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onLogout();
                dialogRef.current?.close();
              }}
              className="btn-secondary w-full cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              Log out
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} method="post" className="mt-4 flex flex-col gap-4">
            <div className="surface-muted grid grid-cols-2 gap-1 rounded-xl p-1" role="group" aria-label="Authentication mode">
              <button
                type="button"
                aria-pressed={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition ${
                  mode === 'login' ? 'surface-card shadow-sm' : 'text-muted'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                aria-pressed={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition ${
                  mode === 'signup' ? 'surface-card shadow-sm' : 'text-muted'
                }`}
              >
                Sign up
              </button>
            </div>

            {errorMessage && (
              <StatusBanner tone="error" message={errorMessage} onDismiss={() => setErrorMessage(null)} />
            )}

            {mode === 'signup' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-name" className="text-sm font-medium">
                  Full name
                </label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="field-input rounded-xl px-3.5 py-2.5"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-email" className="text-sm font-medium">
                Email
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field-input rounded-xl px-3.5 py-2.5"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="auth-password" className="text-sm font-medium">
                  Password
                </label>
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-muted cursor-pointer text-xs font-medium underline underline-offset-2"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'signup' ? 8 : 1}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={mode === 'signup' ? 'auth-password-help' : undefined}
                className="field-input rounded-xl px-3.5 py-2.5"
              />
              {mode === 'signup' && (
                <p id="auth-password-help" className="text-muted text-xs">
                  At least 8 characters.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? mode === 'login'
                  ? 'Logging in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Log in'
                  : 'Create account'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}
