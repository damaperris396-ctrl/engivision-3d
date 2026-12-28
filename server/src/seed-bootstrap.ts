import { prisma } from "./db.js";
import { BUILT_IN_AI_MODELS, SAMPLE_VIDEOS } from "./public-catalog.js";
import { SEEDED_BLOCKED_KEYWORDS } from "./services/security.js";

/**
 * Idempotent bootstrap run after `prisma migrate deploy`:
 *  - ensures the four built-in social platform definitions exist
 *  - seeds the default site settings row (footer/legal)
 *  - seeds the pre-loaded AI models (3D render + video generation)
 *  - seeds the pre-configured direct-payout payment gateways (Paystack, M-Pesa Daraja, PayPal)
 *  - seeds the $0 Free Starter subscription plan
 *  - seeds the content & weapons safety filter keyword list
 *  - promotes the configured ROOT_ADMIN_EMAIL (if any) to ADMIN + AdminEntry
 */

const BUILT_INS = [
  { slug: "TIKTOK", name: "TikTok", brandColor: "#111827", connectionMode: "OAUTH" },
  { slug: "INSTAGRAM", name: "Instagram Reels", brandColor: "#c13584", connectionMode: "OAUTH" },
  { slug: "YOUTUBE", name: "YouTube Shorts", brandColor: "#ef4444", connectionMode: "OAUTH" },
  { slug: "X", name: "X (Twitter)", brandColor: "#111827", connectionMode: "OAUTH" },
] as const;

/** Direct-payout gateways: the admin fills in the owner's own merchant credentials. */
const PAYMENT_GATEWAYS = [
  {
    provider: "PAYSTACK",
    slug: "PAYSTACK",
    name: "Paystack (Card + M-Pesa)",
    description: "Cards, bank transfers and M-Pesa via Paystack — funds settle directly into your Paystack account.",
    currency: "KES",
    mode: "sandbox",
    mpesaAccountType: "till",
    paymentLink: null,
  },
  {
    provider: "MPESA",
    slug: "MPESA",
    name: "M-Pesa Daraja STK Push",
    description: "Safaricom Daraja STK Push (Shortcode / Paybill / Till) — customers pay straight into your M-Pesa account.",
    currency: "KES",
    mode: "sandbox",
    mpesaAccountType: "till",
    paymentLink: null,
  },
  {
    provider: "PAYPAL",
    slug: "PAYPAL",
    name: "PayPal",
    description: "Global card and PayPal balance checkout — funds settle directly into your PayPal business account.",
    currency: "USD",
    mode: "sandbox",
    mpesaAccountType: "till",
    paymentLink: null,
  },
] as const;

const FREE_STARTER_PLAN = {
  name: "Free Starter",
  description: "Get started free — 3 renders/month and a basic 3D preview.",
  priceKes: 0,
  priceUsd: 0,
  interval: "monthly",
  renderCreditsLimit: 3,
  featureMechanicLab: false,
  featureHouseDirector: false,
  featureSocialPosting: false,
  feature4kExport: false,
  isDefault: true,
  sortOrder: 0,
} as const;

export async function seedBuiltInAiModels(): Promise<void> {
  for (const model of BUILT_IN_AI_MODELS) {
    const existing = await prisma.aiModelPreset.findFirst({ where: { name: model.name } });
    if (existing) continue;
    await prisma.aiModelPreset.create({
      data: {
        name: model.name,
        provider: model.provider,
        model: model.model,
        prompt: model.prompt,
        style: model.style,
        type: model.type,
        endpointUrl: model.endpointUrl,
        isDefault: model.isDefault,
        isActive: true,
        isBuiltIn: true,
      },
    });
  }
}

/** Gives a user the 5 playable sample test videos (idempotent by title). */
export async function seedSampleVideosForUser(userId: string): Promise<void> {
  for (const sample of SAMPLE_VIDEOS) {
    const existing = await prisma.socialVideo.findFirst({
      where: { userId, title: sample.title, isSample: true },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.socialVideo.create({
      data: {
        userId,
        title: sample.title,
        hook: sample.description,
        voiceover: sample.description,
        hashtags: sample.hashtags,
        videoUrl: sample.videoUrl,
        durationSec: sample.durationSec,
        status: "READY",
        source: "SAMPLE",
        isSample: true,
      },
    });
  }
}

export async function ensureSiteSettings(): Promise<void> {
  const existing = await prisma.siteSetting.findUnique({ where: { id: "default" } });
  if (existing) return;
  await prisma.siteSetting.create({ data: { id: "default" } });
}

/**
 * Seeds Paystack, M-Pesa Daraja and PayPal gateway shells. Credentials are
 * intentionally blank — the owner enters their own to route funds directly.
 */
export async function ensurePaymentGateways(): Promise<void> {
  let order = 0;
  for (const gateway of PAYMENT_GATEWAYS) {
    const existing = await prisma.paymentGateway.findFirst({
      where: { OR: [{ provider: gateway.provider }, { slug: gateway.slug }] },
    });
    if (existing) {
      order += 1;
      continue;
    }
    await prisma.paymentGateway.create({
      data: {
        name: gateway.name,
        provider: gateway.provider,
        slug: gateway.slug,
        description: gateway.description,
        currency: gateway.currency,
        mode: gateway.mode,
        mpesaAccountType: gateway.mpesaAccountType,
        isActive: true,
        isBuiltIn: true,
        sortOrder: order,
      },
    });
    order += 1;
  }
}

/** Seeds the $0 Free Starter plan if no default plan exists yet. */
export async function ensureFreeStarterPlan(): Promise<void> {
  const existing = await prisma.subscriptionPlan.findFirst({ where: { isDefault: true } });
  if (existing) return;
  await prisma.subscriptionPlan.create({ data: { ...FREE_STARTER_PLAN } });
}

/** Seeds the pre-configured weapons / violence / injection safety terms. */
export async function ensureBlockedKeywords(): Promise<void> {
  for (const entry of SEEDED_BLOCKED_KEYWORDS) {
    const existing = await prisma.blockedKeyword.findUnique({ where: { phrase: entry.phrase } });
    if (existing) continue;
    await prisma.blockedKeyword.create({
      data: { phrase: entry.phrase, category: entry.category, isActive: true, isSeeded: true },
    });
  }
}

async function main() {
  for (const platform of BUILT_INS) {
    await prisma.socialPlatformDefinition.upsert({
      where: { slug: platform.slug },
      create: { ...platform, isBuiltIn: true, enabled: true },
      update: { isBuiltIn: true },
    });
  }

  await seedBuiltInAiModels();
  await ensureSiteSettings();
  await ensurePaymentGateways();
  await ensureFreeStarterPlan();
  await ensureBlockedKeywords();

  // Permanently authorized Super Admin (damaperris396@gmail.com by default).
  const superAdminEmail = (process.env.SUPER_ADMIN_EMAIL || "damaperris396@gmail.com").trim().toLowerCase();
  await prisma.adminEntry.upsert({
    where: { identifier: superAdminEmail },
    create: { identifier: superAdminEmail, isRoot: true },
    update: { isRoot: true },
  });
  await prisma.user.updateMany({ where: { email: superAdminEmail }, data: { role: "ADMIN" } });

  const rootEmail = process.env.ROOT_ADMIN_EMAIL?.trim().toLowerCase();
  if (rootEmail && rootEmail !== superAdminEmail) {
    await prisma.adminEntry.upsert({
      where: { identifier: rootEmail },
      create: { identifier: rootEmail, isRoot: true },
      update: { isRoot: true },
    });
    await prisma.user.updateMany({ where: { email: rootEmail }, data: { role: "ADMIN" } });
  }

  console.log("[panda-draft-bootstrap] platforms, AI models, site settings, payment gateways, plans, safety keywords, super admin ready");
}

if (process.argv[1] && /seed-bootstrap\.(ts|js)$/.test(process.argv[1])) {
  main()
    .catch((error) => {
      console.error("[panda-draft-bootstrap] failed", error);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
