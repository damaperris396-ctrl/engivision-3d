import { config } from "../config.js";
import { prisma } from "../db.js";
import { registerInlineHandler, enqueue, QUEUE_NAMES } from "../messaging.js";
import { classifyComment, generateCommentReply, isSpamComment } from "../social/copy.js";
import { fetchComments, postComment, postReply, publishVideo, type Platform } from "../social/platforms.js";
import { BUILT_IN_PLATFORMS, fetchCustomComments, postCustomComment, publishCustom } from "../social/custom.js";
import { assembleBeforeAfterVideo, storeVideo } from "../social/video.js";
import { getAccessToken } from "../routes/social.routes.js";
import { cleanText } from "../sanitize.js";
import { checkProhibitedContent } from "../services/security.js";

/* -------------------------------------------------------------------------- */
/*  Video assembly                                                            */
/* -------------------------------------------------------------------------- */

export async function handleVideoAssembly(videoId: string): Promise<void> {
  const video = await prisma.socialVideo.findUnique({
    where: { id: videoId },
    include: { project: true },
  });
  if (!video) return;

  try {
    await prisma.socialVideo.update({ where: { id: video.id }, data: { status: "RENDERING" } });

    const project = video.project;
    if (!project || !project.renderedImage || !project.sourceImageUrl) {
      throw new Error("Project is missing the 2D source or 3D render");
    }

    const buffer = await assembleBeforeAfterVideo({
      sourceImage: project.sourceImageUrl,
      renderedImage: project.renderedImage,
      copy: {
        hook: video.hook,
        captions: (video.captions as Array<{ startMs: number; endMs: number; text: string }>) ?? [],
      },
      keyPrefix: `social/${video.id}`,
    });
    const stored = await storeVideo(`social/${video.id}.mp4`, buffer);

    await prisma.socialVideo.update({
      where: { id: video.id },
      data: { status: "READY", videoUrl: stored.url, videoFileKey: stored.key },
    });
  } catch (error) {
    console.error("[Panda Draft] video assembly failed", error);
    await prisma.socialVideo.update({
      where: { id: video.id },
      data: { status: "FAILED", error: error instanceof Error ? error.message : "Video assembly failed" },
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Auto-publisher                                                            */
/* -------------------------------------------------------------------------- */

export async function handlePublish(postId: string): Promise<void> {
  const post = await prisma.scheduledPost.findUnique({
    where: { id: postId },
    include: { video: true },
  });
  if (!post || post.status === "PUBLISHED" || post.status === "CANCELLED") return;

  await prisma.scheduledPost.update({
    where: { id: post.id },
    data: { status: "PUBLISHING", attempts: { increment: 1 }, lastError: null },
  });

  try {
    if (!post.video.videoUrl) throw new Error("Video is not ready yet");
    const account = await prisma.socialAccount.findUnique({ where: { id: post.accountId } });
    if (!account) throw new Error("Social account not found");
    const isBuiltIn = BUILT_IN_PLATFORMS.has(account.platform);

    let published: { platformPostId: string; postUrl: string };
    let publishToken = "";
    let publishAccountId = account.accountId;

    if (isBuiltIn) {
      const { token, accountId, platform } = await getAccessToken(post.accountId);
      publishToken = token;
      publishAccountId = accountId;
      published = await publishVideo({
        platform: platform as Platform,
        accessToken: token,
        accountId,
        videoUrl: post.video.videoUrl,
        title: post.video.title,
        caption: post.caption,
        hashtags: post.hashtags,
      });
    } else {
      const { token, definition } = await import("../social/custom.js").then((mod) => mod.resolveCustomAccount(post.accountId));
      publishToken = token;
      published = await publishCustom({
        platform: account.platform as Platform,
        accessToken: token,
        accountId: account.accountId,
        videoUrl: post.video.videoUrl,
        title: post.video.title,
        caption: post.caption,
        hashtags: post.hashtags,
        definition: definition ?? undefined,
      });
    }

    await prisma.scheduledPost.update({
      where: { id: post.id },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
        postUrl: published.postUrl,
        platformPostId: published.platformPostId,
      },
    });

    // Pinned first comment, immediately after publishing.
    if (post.commentText?.trim()) {
      try {
        const commentId = isBuiltIn
          ? await postComment(account.platform as Platform, publishToken, publishAccountId, published.platformPostId, post.commentText)
          : await postCustomComment(
              (await prisma.socialPlatformDefinition.findUnique({ where: { slug: account.platform } })) ?? {
                commentEndpoint: account.commentEndpoint,
                webhookUrl: account.webhookUrl,
                connectionMode: account.connectionMode,
              },
              publishToken,
              published.platformPostId,
              post.commentText,
            );
        await prisma.commentLog.create({
          data: {
            postId: post.id,
            platform: post.platform,
            platformCommentId: commentId,
            authorName: "Panda Draft",
            text: post.commentText,
            isOwnReply: true,
            replyText: post.commentText,
            replyStatus: "POSTED",
            postedAt: new Date(),
          },
        });
      } catch (error) {
        console.warn("[Panda Draft] first comment failed", error);
      }
    }
  } catch (error) {
    console.error(`[Panda Draft] publish failed for post ${post.id}`, error);
    await prisma.scheduledPost.update({
      where: { id: post.id },
      data: {
        status: "FAILED",
        lastError: error instanceof Error ? error.message : "Publish failed",
      },
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Comment monitor + auto-responder                                          */
/* -------------------------------------------------------------------------- */

export async function handleCommentMonitor(): Promise<void> {
  const published = await prisma.scheduledPost.findMany({
    where: { status: "PUBLISHED", platformPostId: { not: null } },
    include: { user: { include: { settings: true } } },
    take: 50,
  });

  for (const post of published) {
    try {
      const account = await prisma.socialAccount.findUnique({ where: { id: post.accountId } });
      if (!account) continue;
      const isBuiltIn = BUILT_IN_PLATFORMS.has(account.platform);

      let token: string;
      let platform: string = account.platform;
      let incoming: Awaited<ReturnType<typeof fetchComments>>;

      if (isBuiltIn) {
        const resolved = await getAccessToken(post.accountId);
        token = resolved.token;
        platform = resolved.platform;
        incoming = await fetchComments(resolved.platform as Platform, token, post.platformPostId!);
      } else {
        const resolved = await import("../social/custom.js").then((mod) => mod.resolveCustomAccount(post.accountId));
        token = resolved.token;
        incoming = resolved.definition
          ? await fetchCustomComments(resolved.definition, token, post.platformPostId!)
          : [];
      }

      for (const comment of incoming) {
        const exists = await prisma.commentLog.findFirst({
          where: { postId: post.id, platformCommentId: comment.platformCommentId },
        });
        if (exists) continue;

        if (isSpamComment(comment.text, comment.authorName)) {
          await prisma.commentLog.create({
            data: {
              postId: post.id,
              platform: post.platform,
              platformCommentId: comment.platformCommentId,
              authorName: comment.authorName,
              authorId: comment.authorId,
              text: comment.text,
              classification: "SPAM",
              replyStatus: "SKIPPED_SPAM",
            },
          });
          continue;
        }

        // Content & weapons safety filter: incoming social comments with prohibited
        // terms are logged + never auto-replied.
        const commentCheck = await checkProhibitedContent(comment.text, {
          source: `social comment (${post.platform})`,
          userId: post.userId,
        });
        if (commentCheck.blocked) {
          await prisma.commentLog.create({
            data: {
              postId: post.id,
              platform: post.platform,
              platformCommentId: comment.platformCommentId,
              authorName: comment.authorName,
              authorId: comment.authorId,
              text: comment.text,
              classification: "BLOCKED",
              replyStatus: "SKIPPED_PROHIBITED",
            },
          });
          continue;
        }

        const classification = classifyComment(comment.text);
        const canReply = await checkReplyRateLimit(post.accountId);
        if (!canReply) {
          await prisma.commentLog.create({
            data: {
              postId: post.id,
              platform: post.platform,
              platformCommentId: comment.platformCommentId,
              authorName: comment.authorName,
              authorId: comment.authorId,
              text: comment.text,
              classification,
              replyStatus: "RATE_LIMITED",
            },
          });
          continue;
        }

        const generatedReply = await generateCommentReply({
          comment: comment.text,
          classification,
          guidelines: post.user.settings?.commentGuidelines,
        });
        const replyCheck = await checkProhibitedContent(generatedReply, {
          source: `auto-generated reply (${post.platform})`,
          userId: post.userId,
        });
        const replyText = replyCheck.blocked
          ? "Thanks for the kind words! Glad you like the design."
          : generatedReply;

        const log = await prisma.commentLog.create({
          data: {
            postId: post.id,
            platform: post.platform,
            platformCommentId: comment.platformCommentId,
            authorName: comment.authorName,
            authorId: comment.authorId,
            text: comment.text,
            classification,
            replyText,
            replyStatus: "PENDING",
          },
        });

        try {
          const replyId = isBuiltIn
            ? await postReply(platform as Platform, token, comment.platformCommentId, replyText)
            : await postCustomComment(
                (await prisma.socialPlatformDefinition.findUnique({ where: { slug: account.platform } })) ?? {
                  commentEndpoint: account.commentEndpoint,
                  webhookUrl: account.webhookUrl,
                  connectionMode: account.connectionMode,
                },
                token,
                comment.platformCommentId,
                replyText,
              );
          await prisma.commentLog.update({
            where: { id: log.id },
            data: { replyStatus: "POSTED", postedAt: new Date() },
          });
          await prisma.commentLog.create({
            data: {
              postId: post.id,
              platform: post.platform,
              platformCommentId: replyId,
              authorName: "Panda Draft",
              text: replyText,
              isOwnReply: true,
              replyText,
              replyStatus: "POSTED",
              postedAt: new Date(),
            },
          });
        } catch (error) {
          console.warn("[Panda Draft] auto-reply failed", error);
          await prisma.commentLog.update({
            where: { id: log.id },
            data: { replyStatus: "FAILED" },
          });
        }
      }
    } catch (error) {
      console.warn(`[Panda Draft] comment poll failed for post ${post.id}`, error);
    }
  }
}

/** Enforces a per-account cooldown + hourly cap so we stay platform-safe. */
async function checkReplyRateLimit(accountId: string): Promise<boolean> {
  const now = Date.now();
  const cooldownCutoff = new Date(now - config.worker.replyCooldownSeconds * 1000);
  const hourCutoff = new Date(now - 60 * 60 * 1000);

  const [recent, hourly] = await Promise.all([
    prisma.commentLog.findFirst({
      where: { post: { accountId }, isOwnReply: true, postedAt: { gte: cooldownCutoff } },
    }),
    prisma.commentLog.count({
      where: { post: { accountId }, isOwnReply: true, postedAt: { gte: hourCutoff } },
    }),
  ]);
  return !recent && hourly < config.worker.maxRepliesPerHour;
}

/* -------------------------------------------------------------------------- */
/*  Scheduler ticks — pick due posts and enqueue them                         */
/* -------------------------------------------------------------------------- */

export async function handlePublishTick(): Promise<void> {
  const due = await prisma.scheduledPost.findMany({
    where: {
      status: "QUEUED",
      scheduledFor: { lte: new Date() },
      autopilot: true,
    },
    select: { id: true },
    take: 25,
  });
  for (const post of due) {
    await enqueuePublish(post.id);
  }
}

async function enqueuePublish(postId: string) {
  await enqueue(QUEUE_NAMES.publish, "publish", { postId });
}

/* -------------------------------------------------------------------------- */
/*  Storage cleanup (account / project deletion)                              */
/* -------------------------------------------------------------------------- */

export async function handleStorageCleanup(keys: string[]): Promise<void> {
  const { deleteObjects } = await import("../storage.js");
  await deleteObjects(keys.map((key) => cleanText(key, 300)));
}

/* -------------------------------------------------------------------------- */
/*  Register inline handlers (used when Redis/BullMQ is unavailable)          */
/* -------------------------------------------------------------------------- */

export function registerJobs() {
  registerInlineHandler(QUEUE_NAMES.video, async (_name, data) => {
    await handleVideoAssembly(String(data.videoId));
  });
  registerInlineHandler(QUEUE_NAMES.publish, async (_name, data) => {
    await handlePublish(String(data.postId));
  });
  registerInlineHandler(QUEUE_NAMES.comments, async () => {
    await handleCommentMonitor();
  });
  registerInlineHandler(QUEUE_NAMES.cleanup, async (_name, data) => {
    const keys = Array.isArray(data.keys) ? (data.keys as string[]) : [];
    await handleStorageCleanup(keys);
  });
}
