import { useEffect, useState } from "react";
import { Cookie, X } from "lucide-react";

import Button from "./ui/Button";

export interface ConsentPreferences {
  necessary: true;
  functional: boolean;
  analytics: boolean;
}

const STORAGE_KEY = "panda_draft_cookie_consent_v1";

function loadConsent(): ConsentPreferences | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConsentPreferences>;
    return { necessary: true, functional: Boolean(parsed.functional), analytics: Boolean(parsed.analytics) };
  } catch {
    return null;
  }
}

function saveConsent(prefs: ConsentPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prefs, decidedAt: new Date().toISOString() }));
  } catch {
    // ignore storage failures
  }
  // Non-essential scripts only initialize once consent is explicitly granted.
  window.dispatchEvent(new CustomEvent("panda-draft:consent", { detail: prefs }));
  if (prefs.analytics) {
    // Placeholder hook: analytics would be initialized here, only with consent.
  }
}

/**
 * GDPR / ePrivacy-compliant cookie consent banner.
 * Granular: Accept All, Reject Non-Essential, and Customize Preferences.
 */
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);
  const [customize, setCustomize] = useState(false);
  const [functional, setFunctional] = useState(false);
  const [analytics, setAnalytics] = useState(false);

  useEffect(() => {
    const existing = loadConsent();
    if (!existing) setVisible(true);
    else window.dispatchEvent(new CustomEvent("panda-draft:consent", { detail: existing }));
  }, []);

  if (!visible) return null;

  const decide = (prefs: ConsentPreferences) => {
    saveConsent(prefs);
    setVisible(false);
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 px-4 pb-4 sm:px-6"
      role="dialog"
      aria-live="polite"
      aria-label="Cookie consent"
    >
      <div className="mx-auto max-w-4xl rounded-xl border border-line bg-white p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
            <Cookie className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <p className="heading-tight text-base font-semibold text-ink">We value your privacy</p>
              <button
                type="button"
                onClick={() => decide({ necessary: true, functional: false, analytics: false })}
                className="rounded-lg p-1 text-ink-faint hover:bg-workspace hover:text-ink"
                aria-label="Reject non-essential cookies and close"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-sm leading-6 text-ink-muted">
              We use strictly necessary cookies to keep you signed in. With your consent we may use
              functional and analytics cookies to improve Panda Draft. Non-essential cookies stay off until you opt in.
            </p>

            {customize ? (
              <div className="mt-4 space-y-2 rounded-lg border border-line bg-workspace p-3 text-sm">
                <label className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block font-medium text-ink">Strictly necessary</span>
                    <span className="block text-xs text-ink-muted">Session &amp; security. Always on.</span>
                  </span>
                  <input type="checkbox" checked disabled className="mt-1 size-4 accent-brand" aria-label="Strictly necessary cookies (always on)" />
                </label>
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <span>
                    <span className="block font-medium text-ink">Functional</span>
                    <span className="block text-xs text-ink-muted">Remembers UI preferences like style selection.</span>
                  </span>
                  <input type="checkbox" checked={functional} onChange={(e) => setFunctional(e.target.checked)} className="mt-1 size-4 accent-brand" aria-label="Functional cookies" />
                </label>
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <span>
                    <span className="block font-medium text-ink">Analytics</span>
                    <span className="block text-xs text-ink-muted">Helps us understand aggregate usage.</span>
                  </span>
                  <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} className="mt-1 size-4 accent-brand" aria-label="Analytics cookies" />
                </label>
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => decide({ necessary: true, functional: true, analytics: true })}>
                Accept All
              </Button>
              <Button variant="outline" size="sm" onClick={() => decide({ necessary: true, functional: false, analytics: false })}>
                Reject Non-Essential
              </Button>
              {customize ? (
                <Button variant="ghost" size="sm" onClick={() => decide({ necessary: true, functional, analytics })}>
                  Save Preferences
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setCustomize(true)}>
                  Customize Preferences
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
