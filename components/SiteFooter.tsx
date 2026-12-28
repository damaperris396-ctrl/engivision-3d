import { useEffect, useState } from "react";
import { Link } from "react-router";

import { DEFAULT_SITE_SETTINGS, loadSiteSettings } from "../app/lib/site-settings";
import type { ApiSiteSettings } from "../app/lib/api";
import PandaLogo from "./PandaLogo";

const LEGAL_LINKS = [
  { to: "/privacy", label: "Privacy Policy" },
  { to: "/terms", label: "Terms of Service" },
  { to: "/refund-policy", label: "Refund & Cancellation Policy" },
  { to: "/cookies", label: "Cookie Policy" },
];

const SETTINGS_EVENT = "panda-draft:site-settings";

/**
 * Site-wide footer. Footer links, brand, business details and copyright are
 * loaded from the public backend endpoint (`/api/public/settings`) with a
 * localStorage fallback so logged-out visitors see the admin-configured
 * footer instantly without any third-party popup.
 */
export default function SiteFooter() {
  const [settings, setSettings] = useState<ApiSiteSettings>(DEFAULT_SITE_SETTINGS);

  useEffect(() => {
    let cancelled = false;
    void loadSiteSettings().then((loaded) => {
      if (!cancelled) setSettings(loaded);
    });
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<ApiSiteSettings>).detail;
      if (detail) setSettings(detail);
    };
    window.addEventListener(SETTINGS_EVENT, onUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(SETTINGS_EVENT, onUpdate);
    };
  }, []);

  const year = new Date().getFullYear();
  const copyright = settings.copyrightLine?.trim()
    ? settings.copyrightLine.replace("{year}", String(year))
    : `© ${year} ${settings.businessName}. All rights reserved.`;

  const footerLinks = settings.footerLinks.length > 0 ? settings.footerLinks : DEFAULT_SITE_SETTINGS.footerLinks;

  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-4 lg:px-8">
        <div>
          <PandaLogo size={28} wordmarkClassName="text-base" />
          <p className="mt-2 max-w-xs text-xs leading-5 text-ink-muted">{settings.tagline}</p>
        </div>

        <div>
          <p className="micro-label">Product</p>
          <ul className="mt-3 space-y-2 text-sm text-ink-muted">
            {footerLinks.map((link) => (
              <li key={`${link.href}-${link.label}`}>
                {link.href.startsWith("http") ? (
                  <a href={link.href} target="_blank" rel="noreferrer" className="hover:text-ink">
                    {link.label}
                  </a>
                ) : (
                  <Link to={link.href} className="hover:text-ink">
                    {link.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="micro-label">Legal</p>
          <ul className="mt-3 space-y-2 text-sm text-ink-muted">
            {LEGAL_LINKS.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className="hover:text-ink">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="micro-label">Business details</p>
          <address className="mt-3 space-y-1.5 text-sm not-italic text-ink-muted">
            <p className="font-medium text-ink">{settings.businessName}</p>
            {settings.address ? <p>{settings.address}</p> : null}
            <p>
              Support:{" "}
              <a href={`mailto:${settings.supportEmail}`} className="text-brand hover:underline">
                {settings.supportEmail}
              </a>
            </p>
            {settings.registrationId ? <p>Registration / Tax ID: {settings.registrationId}</p> : null}
          </address>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-ink-faint sm:flex-row sm:px-6 lg:px-8">
          <p>{copyright}</p>
          <p>Built with geometric precision — all statistics reflect real, live data.</p>
        </div>
      </div>
    </footer>
  );
}
