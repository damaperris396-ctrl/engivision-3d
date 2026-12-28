import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import Navbar from "./Navbar";
import { loadSiteSettings } from "../app/lib/site-settings";
import type { ApiLegalPolicies } from "../app/lib/api";

export interface LegalLayoutProps {
  title: string;
  updatedAt: string;
  /** Which admin-editable policy override to render first (if any). */
  policyKey?: keyof ApiLegalPolicies;
  children: ReactNode;
}

/**
 * Shared shell for legal pages: navbar, readable prose column, last-updated
 * stamp, and the business-details footer. If an admin saved a custom policy
 * override in the Admin Panel → Footer & Legal tab, it is shown first.
 */
export default function LegalLayout({ title, updatedAt, policyKey, children }: LegalLayoutProps) {
  const [override, setOverride] = useState<string>("");

  useEffect(() => {
    if (!policyKey) return;
    let cancelled = false;
    void loadSiteSettings()
      .then((settings) => {
        if (!cancelled) setOverride(settings.legalPolicies?.[policyKey] ?? "");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [policyKey]);

  return (
    <div className="graph-paper flex min-h-dvh flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-xs text-ink-faint">
          <Link to="/" className="hover:text-ink">
            Studio
          </Link>{" "}
          / <span className="text-ink-muted">{title}</span>
        </nav>
        <h1 className="heading-tight mt-3 text-3xl font-semibold text-ink sm:text-4xl">{title}</h1>
        <p className="mt-2 text-xs text-ink-faint">Last updated: {updatedAt}</p>
        {override ? (
          <section className="mt-8 rounded-xl border border-line bg-white p-5 text-sm leading-7 text-ink-muted">
            <p className="whitespace-pre-line">{override}</p>
          </section>
        ) : null}
        <article className="legal-prose mt-8 space-y-6 text-sm leading-7 text-ink-muted">{children}</article>
      </main>
    </div>
  );
}
