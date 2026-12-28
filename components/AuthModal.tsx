import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import { AlertCircle, Loader2, LogIn, UserPlus, X } from "lucide-react";

import type { AuthContext } from "../type";
import { ApiError } from "../app/lib/api";
import Button from "./ui/Button";

export interface AuthModalProps {
  mode: "login" | "register";
  onModeChange: (mode: "login" | "register") => void;
  onClose: () => void;
}

/** Clean modal for Roomify Studio account sign-in and registration. */
export default function AuthModal({ mode, onModeChange, onClose }: AuthModalProps) {
  const { loginWithPassword, registerWithPassword, signIn } = useOutletContext<AuthContext>();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    setIsBusy(true);
    try {
      if (mode === "login") {
        if (!loginWithPassword) throw new Error("Account login is not available");
        await loginWithPassword(email.trim(), password);
      } else {
        if (!registerWithPassword) throw new Error("Account registration is not available");
        if (!agreeToTerms) throw new Error("Please agree to the Terms of Service and Privacy Policy.");
        if (!ageConfirmed) throw new Error("You must confirm that you are at least 13 years old (or have parental consent).");
        await registerWithPassword(email.trim(), password, name.trim() || undefined);
      }
      onClose();
      navigate("/projects");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setIsBusy(false);
    }
  };

  const handlePuter = async () => {
    if (isBusy || !signIn) return;
    setIsBusy(true);
    setError(null);
    try {
      const ok = await signIn();
      if (ok) onClose();
    } catch {
      setError("Puter sign-in failed. Please try again.");
    } finally {
      setIsBusy(false);
    }
  };

  const isLogin = mode === "login";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="studio-card relative w-full max-w-md p-7 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-ink-faint studio-transition hover:bg-workspace hover:text-ink"
          aria-label="Close"
        >
          <X className="size-4" aria-hidden="true" />
        </button>

        <p className="micro-label text-brand">Roomify Studio 2.0</p>
        <h2 id="auth-modal-title" className="heading-tight mt-2 text-2xl font-semibold text-ink">
          {isLogin ? "Welcome back" : "Create your Studio account"}
        </h2>
        <p className="mt-1.5 text-sm leading-6 text-ink-muted">
          {isLogin
            ? "Log in to access your renders, projects, and social automation."
            : "Start turning 2D floor plans into photorealistic 3D renders in minutes."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {!isLogin ? (
            <div>
              <label htmlFor="auth-name" className="micro-label block">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="studio-input mt-1.5"
                autoComplete="name"
                placeholder="Ada Lovelace"
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="auth-email" className="micro-label block">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="studio-input mt-1.5"
              autoComplete="email"
              placeholder="you@studio.com"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="micro-label block">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="studio-input mt-1.5"
              autoComplete={isLogin ? "current-password" : "new-password"}
              placeholder="At least 8 characters"
            />
          </div>

          {!isLogin ? (
            <div className="space-y-2.5 rounded-lg border border-line bg-workspace p-3">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-ink-muted">
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(event) => setAgreeToTerms(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-brand"
                  aria-required="true"
                />
                <span>
                  I agree to the{" "}
                  <Link to="/terms" target="_blank" className="font-semibold text-brand hover:underline">Terms of Service</Link>{" "}
                  and{" "}
                  <Link to="/privacy" target="_blank" className="font-semibold text-brand hover:underline">Privacy Policy</Link>, including the{" "}
                  <Link to="/cookies" target="_blank" className="font-semibold text-brand hover:underline">Cookie Policy</Link>.
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-ink-muted">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(event) => setAgeConfirmed(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-brand"
                  aria-required="true"
                />
                <span>
                  I confirm I am at least 13 years old (16 in the EU/UK), or I have verifiable parental consent.
                </span>
              </label>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            disabled={isBusy || (!isLogin && (!agreeToTerms || !ageConfirmed))}
            leftIcon={
              isBusy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : isLogin ? (
                <LogIn className="size-4" aria-hidden="true" />
              ) : (
                <UserPlus className="size-4" aria-hidden="true" />
              )
            }
          >
            {isBusy ? "Please wait…" : isLogin ? "Log In" : "Create Account"}
          </Button>
        </form>

        <div className="my-5 flex items-center gap-3 text-xs text-ink-faint">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        <Button variant="outline" size="md" fullWidth onClick={() => void handlePuter()} disabled={isBusy}>
          Continue with Puter
        </Button>

        <p className="mt-5 text-center text-sm text-ink-muted">
          {isLogin ? "New to Roomify?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="font-semibold text-brand studio-transition hover:text-brand-hover"
            onClick={() => {
              setError(null);
              onModeChange(isLogin ? "register" : "login");
            }}
          >
            {isLogin ? "Get Started" : "Log In"}
          </button>
        </p>
      </div>
    </div>
  );
}
