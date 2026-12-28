import { prisma } from "./db.js";
import { BUILT_IN_AI_MODELS, SAMPLE_VIDEOS } from "./public-catalog.js";

/**
 * Idempotent bootstrap run after `prisma migrate deploy`:
 *  - ensures the four built-in social platform definitions exist
 *  - seeds the default site settings row (footer/legal)
 *  - seeds the pre-loaded AI models (3D render + video generation)
 *  - promotes the configured ROOT_ADMIN_EMAIL (if any) to ADMIN + AdminEntry
 */

const BUILT_INS = [
  { slug: "TIKTOK", name: "TikTok", brandColor: "#111827", connectionMode: "OAUTH" },
  { slug: "INSTAGRAM", name: "Instagram Reels", brandColor: "#c13584", connectionMode: "OAUTH" },
  { slug: "YOUTUBE", name: "YouTube Shorts", brandColor: "#ef4444", connectionMode: "OAUTH" },
  { slug: "X", name: "X (Twitter)", brandColor: "#111827", connectionMode: "OAUTH" },
] as const;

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

  const rootEmail = process.env.ROOT_ADMIN_EMAIL?.trim().toLowerCase();
  if (rootEmail) {
    await prisma.adminEntry.upsert({
      where: { identifier: rootEmail },
      create: { identifier: rootEmail, isRoot: true },
      update: { isRoot: true },
    });
    await prisma.user.updateMany({ where: { email: rootEmail }, data: { role: "ADMIN" } });
  }

  console.log("[roomify-bootstrap] platforms, AI models, site settings, root admin ready");
}

if (process.argv[1] && /seed-bootstrap\.(ts|js)$/.test(process.argv[1])) {
  main()
    .catch((error) => {
      console.error("[roomify-bootstrap] failed", error);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
