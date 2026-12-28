import { useState, type FormEvent } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import { AlertCircle, ArrowRight, Loader2, UserPlus } from "lucide-react";

import type { AuthContext } from "../../type";
import { ApiError, SUPER_ADMIN_EMAIL } from "../lib/api";
import Button from "../../components/ui/Button";
import PandaLogo from "../../components/PandaLogo";

export function meta() {
  return [
    { title: "Create Account — Panda Draft" },
    { name: "description", content: "Create a free Panda Draft account and start turning 2D floor plans into 3D spaces." },
  ];
}

const FEATURE_CARDS = [
  { title: "2D to 3D Studio", desc: "Photorealistic home & room renders" },
  { title: "3D Model Library", desc: "Ready-to-explore architectural & mechanical models" },
  { title: "Interactive Walkthrough", desc: "Explore interiors from any angle" },
  { title: "Part Inspector", desc: "Exploded views & X-ray inspection" },
];

export default function SignupPage() {
  const { registerWithPassword } = useOutletContext<AuthContext>();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    if (!agreeToTerms) {
      setError("Please agree to the Terms of Service and Privacy Policy.");
      return;
    }
    if (!ageConfirmed) {
      setError("You must confirm that you are at least 13 years old (or have parental consent).");
      return;
    }
    setIsBusy(true);
    try {
      if (!registerWithPassword) throw new Error("Account creation is temporarily unavailable");
      await registerWithPassword(email.trim(), password, name.trim() || undefined);
      navigate(email.trim().toLowerCase() === SUPER_ADMIN_EMAIL ? "/admin" : "/projects", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Unable to create account");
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
        <section className="hidden w-full max-w-md flex-col justify-center lg:flex">
          <PandaLogo size={96} showWordmark={false} className="mb-6" />
          <p className="micro-label text-brand">Panda Draft</p>
          <h1 className="heading-tight mt-3 text-4xl font-bold text-ink">
            Create your 3D design workspace.
          </h1>
          <p className="mt-4 text-sm leading-7 text-ink-muted">
            One free account unlocks 3D floor plan visualization, interactive home walkthroughs, and detailed 3D
            model inspection.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3 text-xs">
            {FEATURE_CARDS.map((tile) => (
              <div key={tile.title} className="rounded-xl border border-line bg-white p-3.5">
                <p className="font-semibold text-ink">{tile.title}</p>
                <p className="mt-1 leading-5 text-ink-muted">{tile.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="w-full max-w-md self-center">
          <div className="studio-card p-7 sm:p-8">
            <p className="lg:hidden">
              <PandaLogo size={28} wordmarkClassName="text-lg" />
            </p>
            <p className="micro-label mt-3 text-brand lg:mt-0">Get Started Free</p>
            <h2 className="heading-tight mt-2 text-2xl font-semibold text-ink">Create your Panda Draft account</h2>
            <p className="mt-1.5 text-sm leading-6 text-ink-muted">
              Start creating for free—your 3D projects and designs stay saved in one place.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="signup-name" className="micro-label block">
                  Name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="studio-input mt-1.5"
                  autoComplete="name"
                  placeholder="Your name"
                />
              </div>

              <div>
                <label htmlFor="signup-email" className="micro-label block">
                  Email
                </label>
                <input
                  id="signup-email"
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
                <label htmlFor="signup-password" className="micro-label block">
                  Password
                </label>
                <input
                  id="signup-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="studio-input mt-1.5"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
              </div>

              <div className="space-y-2.5 rounded-lg border border-line bg-workspace p-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-ink-muted">
                  <input
                    type="checkbox"
                    checked={agreeToTerms}
                    onChange={(e) => setAgreeToTerms(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-brand"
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
                    onChange={(e) => setAgeConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-brand"
                  />
                  <span>I confirm I am at least 13 years old (16 in the EU/UK), or I have verifiable parental consent.</span>
                </label>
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
                disabled={isBusy || !agreeToTerms || !ageConfirmed}
                leftIcon={isBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />}
                rightIcon={<ArrowRight className="size-4" aria-hidden="true" />}
              >
                {isBusy ? "Creating account…" : "Create Account"}
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-ink-muted">
              Already have an account?{" "}
              <Link to="/login" className="font-semibold text-brand studio-transition hover:text-brand-hover">
                Log in
              </Link>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}