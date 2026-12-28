import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export const config = {
  env: optional("NODE_ENV", "development"),
  port: Number(optional("PORT", "3001")),
  frontendUrl: optional("FRONTEND_URL", "http://localhost:5173").replace(/\/+$/, ""),
  allowedOrigins: optional("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:4173,http://localhost:8080,http://localhost:3001,http://localhost")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),

  databaseUrl: optional("DATABASE_URL"),
  redisUrl: optional("REDIS_URL", "redis://localhost:6379"),

  jwtSecret: required("JWT_SECRET", "dev-insecure-secret-change-me"),
  sessionCookieName: optional("SESSION_COOKIE_NAME", "panda_draft_session"),
  sessionTtlDays: Number(optional("SESSION_TTL_DAYS", "7")),
  cookieDomain: optional("COOKIE_DOMAIN"),

  // Permanently authorized Super Admin — always granted ADMIN role + /admin.
  superAdminEmail: optional("SUPER_ADMIN_EMAIL", "damaperris396@gmail.com"),

  tokenEncryptionKey: optional("TOKEN_ENCRYPTION_KEY"),

  // Public business details used as defaults for the footer & legal pages
  // (the Admin Panel can override them via SiteSetting).
  business: {
    name: optional("BUSINESS_NAME", "Panda Draft"),
    address: optional("BUSINESS_ADDRESS", ""),
    supportEmail: optional("SUPPORT_EMAIL", "hello@pandadraft.studio"),
    registrationId: optional("BUSINESS_REGISTRATION_ID", ""),
  },

  // Admin alert email notifications (system alerts created by the worker)
  alerts: {
    // Recipient when no adminAlertEmail is saved in SiteSetting
    adminEmail: optional("ADMIN_ALERT_EMAIL", ""),
    fromEmail: optional("SMTP_FROM", ""),
    // Generic SMTP relay (fallback when Resend is not configured)
    smtp: {
      host: optional("SMTP_HOST", ""),
      port: Number(optional("SMTP_PORT", "587")),
      secure: optional("SMTP_SECURE", "") === "true" || optional("SMTP_PORT", "587") === "465",
      user: optional("SMTP_USER", ""),
      pass: optional("SMTP_PASS", ""),
    },
    // Resend transactional email API (https://resend.com) — preferred when set
    resendApiKey: optional("RESEND_API_KEY", ""),
    resendFrom: optional("RESEND_FROM", ""),
    webhookUrl: optional("ALERT_WEBHOOK_URL", ""),
  },

  rateLimit: {
    windowSeconds: Number(optional("RATE_LIMIT_WINDOW_SECONDS", "60")),
    apiMax: Number(optional("RATE_LIMIT_API_MAX", "300")),
    authMax: Number(optional("RATE_LIMIT_AUTH_MAX", "20")),
  },

  cache: {
    ttlSeconds: Number(optional("CACHE_TTL_SECONDS", "60")),
    galleryTtlSeconds: Number(optional("CACHE_GALLERY_TTL_SECONDS", "120")),
  },

  storage: {
    endpoint: optional("S3_ENDPOINT", "https://s3.amazonaws.com"),
    region: optional("S3_REGION", "us-east-1"),
    bucket: optional("S3_BUCKET", "panda-draft-media"),
    accessKeyId: optional("S3_ACCESS_KEY_ID"),
    secretAccessKey: optional("S3_SECRET_ACCESS_KEY"),
    publicBaseUrl: optional("S3_PUBLIC_BASE_URL").replace(/\/+$/, ""),
  },

  ai: {
    provider: optional("AI_PROVIDER", "gemini"),
    geminiApiKey: optional("GEMINI_API_KEY"),
    openaiApiKey: optional("OPENAI_API_KEY"),
  },

  video: {
    ffmpegPath: optional("FFMPEG_PATH", "ffmpeg"),
    ffprobePath: optional("FFPROBE_PATH", "ffprobe"),
    ambientAudioUrl: optional("AMBIENT_AUDIO_URL"),
  },

  oauth: {
    tiktok: {
      clientKey: optional("TIKTOK_CLIENT_KEY"),
      clientSecret: optional("TIKTOK_CLIENT_SECRET"),
      redirectUri: optional("TIKTOK_REDIRECT_URI", "http://localhost:4000/api/social/oauth/tiktok/callback"),
    },
    instagram: {
      appId: optional("META_APP_ID"),
      appSecret: optional("META_APP_SECRET"),
      redirectUri: optional("INSTAGRAM_REDIRECT_URI", "http://localhost:4000/api/social/oauth/instagram/callback"),
    },
    youtube: {
      clientId: optional("GOOGLE_CLIENT_ID"),
      clientSecret: optional("GOOGLE_CLIENT_SECRET"),
      redirectUri: optional("YOUTUBE_REDIRECT_URI", "http://localhost:4000/api/social/oauth/youtube/callback"),
    },
    x: {
      clientId: optional("X_CLIENT_ID"),
      clientSecret: optional("X_CLIENT_SECRET"),
      redirectUri: optional("X_REDIRECT_URI", "http://localhost:4000/api/social/oauth/x/callback"),
    },
  },

  worker: {
    commentPollCron: optional("COMMENT_POLL_CRON", "*/7 * * * *"),
    publishTickCron: optional("PUBLISH_TICK_CRON", "* * * * *"),
    replyCooldownSeconds: Number(optional("REPLY_COOLDOWN_SECONDS", "30")),
    maxRepliesPerHour: Number(optional("MAX_REPLIES_PER_HOUR", "20")),
  },
} as const;

export function isStorageConfigured(): boolean {
  return Boolean(
    config.storage.accessKeyId && config.storage.secretAccessKey && config.storage.bucket,
  );
}
