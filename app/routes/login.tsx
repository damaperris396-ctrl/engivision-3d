import { useState, type FormEvent } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Lock } from "lucide-react";

import type { AuthContext } from "../../type";
import { ApiError, SUPER_ADMIN_EMAIL } from "../lib/api";
import Button from "../../components/ui/Button";
import PandaLogo from "../../components/PandaLogo";

export function meta() {
  return [
    { title: "Log In — Panda Draft" },
    { name: "description", content: "Sign in to Panda Draft to access your saved designs and 3D workspace." },
  ];
}

const BENEFITS = [
  "Instant 2D floor plan to 3D visualization",
  "Interactive room-by-room and multi-floor walkthroughs",
  "Detailed 3D part inspection and exploded views",
  "Save, organize, and share your projects anywhere",
];

export default function LoginPage() {
  const { loginWithPassword, isSignedIn, isAdmin } = useOutletContext<AuthContext>();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    setIsBusy(true);
    try {
      if (!loginWithPassword) throw new Error("Sign in is temporarily unavailable");
      await loginWithPassword(email.trim(), password);
      if (email.trim().toLowerCase() === SUPER_ADMIN_EMAIL) {
        navigate("/admin", { replace: true });
      } else {
        navigate("/projects", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="graph-paper flex min-h-dvh flex-col">
      <header className="border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6 lg:px-8">
          <PandaLogo asLink size={30} />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center gap-10 px-4 py-12 sm:px-6 lg:flex-row lg:items-stretch lg:gap-16 lg:px-8">
        {/* Left rail: customer-facing hero */}
        <section className="hidden w-full max-w-md flex-col justify-center lg:flex">
          <PandaLogo size={96} showWordmark={false} className="mb-6" />
          <p className="micro-label text-brand">Panda Draft</p>
          <h1 className="heading-tight mt-3 text-4xl font-bold text-ink">
            Design. Visualize. Explore.
          </h1>
          <p className="mt-4 text-sm leading-7 text-ink-muted">
            Turn 2D floor plans into photorealistic 3D spaces, walk through multi-story interiors, and inspect
            detailed 3D models—all in one intuitive workspace.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-ink-muted">
            {BENEFITS.map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Right: form card */}
        <section className="w-full max-w-md self-center">
          <div className="studio-card p-7 sm:p-8">
            <p className="lg:hidden">
              <PandaLogo size={28} wordmarkClassName="text-lg" />
            </p>
            <p className="micro-label mt-3 text-brand lg:mt-0">Welcome Back</p>
            <h2 className="heading-tight mt-2 text-2xl font-semibold text-ink">Log in to Panda Draft</h2>
            <p className="mt-1.5 text-sm leading-6 text-ink-muted">
              Welcome back. Sign in to access your saved designs and 3D workspace.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="login-email" className="micro-label block">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="studio-input mt-1.5"
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="micro-label block">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="studio-input mt-1.5"
                  autoComplete="current-password"
                  placeholder="Your password"
                />
              </div>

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
                disabled={isBusy}
                leftIcon={isBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Lock className="size-4" aria-hidden="true" />}
                rightIcon={<ArrowRight className="size-4" aria-hidden="true" />}
              >
                {isBusy ? "Signing in…" : "Log In"}
              </Button>
            </form>

            {isSignedIn ? (
              <p className="mt-4 text-center text-xs text-ink-muted">
                You&apos;re already signed in.{" "}
                <Link to={isAdmin ? "/admin" : "/projects"} className="font-semibold text-brand hover:underline">
                  Continue →
                </Link>
              </p>
            ) : null}

            <p className="mt-5 text-center text-sm text-ink-muted">
              New to Panda Draft?{" "}
              <Link to="/signup" className="font-semibold text-brand studio-transition hover:text-brand-hover">
                Create an account
              </Link>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}