import { api, type ApiSiteSettings } from "./api";
import { BUSINESS } from "./business";

const SITE_SETTINGS_CACHE_KEY = "roomify_site_settings_v1";

export const DEFAULT_SITE_SETTINGS: ApiSiteSettings = {
  brandTitle: BUSINESS.name || "Roomify Studio",
  tagline: "Turn 2D floor plans into photorealistic 3D renders and automate social publishing.",
  businessName: BUSINESS.name || "Roomify Studio",
  address: BUSINESS.address,
  registrationId: BUSINESS.registrationId,
  supportEmail: BUSINESS.supportEmail || "hello@roomify.studio",
  copyrightLine: "",
  footerLinks: [
    { label: "Studio", href: "/" },
    { label: "Community", href: "/community" },
    { label: "My Projects", href: "/projects" },
    { label: "Social Automation", href: "/social" },
  ],
  legalPolicies: {},
  updatedAt: null,
};

/**
 * Reads footer/business settings from the public backend endpoint with a
 * localStorage fallback — never from Puter, so signed-out visitors see the
 * admin-configured footer without triggering any popup.
 */
export async function loadSiteSettings(): Promise<ApiSiteSettings> {
  try {
    const res = await api.public.settings();
    const settings = res?.settings;
    if (settings && typeof settings === "object" && typeof settings.businessName === "string") {
      try {
        window.localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(settings));
      } catch {
        // ignore storage failures
      }
      return settings;
    }
  } catch {
    // fall through to local cache / defaults
  }
  try {
    const raw = window.localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ApiSiteSettings> | null;
      if (parsed && typeof parsed.businessName === "string") {
        return { ...DEFAULT_SITE_SETTINGS, ...parsed } as ApiSiteSettings;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_SITE_SETTINGS;
}

export function cacheSiteSettingsLocally(settings: ApiSiteSettings): void {
  try {
    window.localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
