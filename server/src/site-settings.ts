import { config } from "./config.js";
import { prisma } from "./db.js";
import { CACHE_PREFIX, cacheDel, cacheGet, cacheSet } from "./redis.js";

export interface FooterLink {
  label: string;
  href: string;
}

export interface LegalPolicies {
  privacy?: string;
  terms?: string;
  refund?: string;
  cookies?: string;
}

export interface SiteSettings {
  brandTitle: string;
  tagline: string;
  businessName: string;
  address: string;
  registrationId: string;
  supportEmail: string;
  copyrightLine: string;
  adminAlertEmail: string;
  footerLinks: FooterLink[];
  legalPolicies: LegalPolicies;
  updatedAt: string | null;
}

export const DEFAULT_FOOTER_LINKS: FooterLink[] = [
  { label: "Studio", href: "/" },
  { label: "Community", href: "/community" },
  { label: "My Projects", href: "/projects" },
  { label: "Social Automation", href: "/social" },
];

export function defaultSiteSettings(): SiteSettings {
  return {
    brandTitle: config.business.name || "Panda Draft",
    tagline: "Turn 2D floor plans into photorealistic 3D renders, browse the .glb Model Warehouse, and automate social publishing.",
    businessName: config.business.name || "Panda Draft",
    address: config.business.address,
    registrationId: config.business.registrationId,
    supportEmail: config.business.supportEmail || "hello@pandadraft.studio",
    copyrightLine: "",
    adminAlertEmail: config.alerts.adminEmail,
    footerLinks: DEFAULT_FOOTER_LINKS,
    legalPolicies: {},
    updatedAt: null,
  };
}

function asLinks(value: unknown): FooterLink[] {
  if (!Array.isArray(value)) return DEFAULT_FOOTER_LINKS;
  const links = value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((entry) => ({
      label: typeof entry.label === "string" ? entry.label : "",
      href: typeof entry.href === "string" ? entry.href : "",
    }))
    .filter((entry) => entry.label.length > 0 && entry.href.length > 0);
  return links.length > 0 ? links : DEFAULT_FOOTER_LINKS;
}

function asPolicies(value: unknown): LegalPolicies {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const out: LegalPolicies = {};
  for (const key of ["privacy", "terms", "refund", "cookies"] as const) {
    if (typeof source[key] === "string" && (source[key] as string).trim().length > 0) {
      out[key] = source[key] as string;
    }
  }
  return out;
}

/** Reads the persisted site settings with a Redis cache; falls back to env defaults. */
export async function getSiteSettings(): Promise<SiteSettings> {
  const cached = await cacheGet<SiteSettings>(CACHE_PREFIX.siteSettings);
  if (cached) return cached;

  const defaults = defaultSiteSettings();
  try {
    const row = await prisma.siteSetting.findUnique({ where: { id: "default" } });
    const settings: SiteSettings = row
      ? {
        brandTitle: row.brandTitle || defaults.brandTitle,
        tagline: row.tagline || defaults.tagline,
        businessName: row.businessName || defaults.businessName,
        address: row.address ?? "",
        registrationId: row.registrationId ?? "",
        supportEmail: row.supportEmail || defaults.supportEmail,
        copyrightLine: row.copyrightLine ?? "",
        adminAlertEmail: row.adminAlertEmail || defaults.adminAlertEmail,
        footerLinks: asLinks(row.footerLinks),
        legalPolicies: asPolicies(row.legalPolicies),
        updatedAt: row.updatedAt.toISOString(),
      }
      : defaults;
    await cacheSet(CACHE_PREFIX.siteSettings, settings, config.cache.ttlSeconds);
    return settings;
  } catch {
    return defaults;
  }
}

export async function invalidateSiteSettings(): Promise<void> {
  await cacheDel(CACHE_PREFIX.siteSettings);
}
