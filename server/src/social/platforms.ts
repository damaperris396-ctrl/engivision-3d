import { config } from "../config.js";

/** Supported social platforms. Order matches UI. */
export const PLATFORMS = ["TIKTOK", "INSTAGRAM", "YOUTUBE", "X"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes: string[];
}

export interface PlatformAccount {
  accountId: string;
  accountName: string;
}

export interface PublishInput {
  platform: Platform;
  accessToken: string;
  accountId: string;
  videoUrl: string;
  title: string;
  caption: string;
  hashtags: string[];
}

export interface PublishResult {
  platformPostId: string;
  postUrl: string;
}

export interface IncomingComment {
  platformCommentId: string;
  authorName: string;
  authorId: string;
  text: string;
}

/* -------------------------------------------------------------------------- */
/*  OAuth URL builders                                                        */
/* -------------------------------------------------------------------------- */

export function buildAuthUrl(platform: Platform, state: string): string {
  switch (platform) {
    case "TIKTOK": {
      const p = new URLSearchParams({
        client_key: config.oauth.tiktok.clientKey,
        response_type: "code",
        scope: "user.info.basic,video.publish,video.upload,video.list",
        redirect_uri: config.oauth.tiktok.redirectUri,
        state,
      });
      return `https://www.tiktok.com/v2/auth/authorize/?${p.toString()}`;
    }
    case "INSTAGRAM": {
      const p = new URLSearchParams({
        client_id: config.oauth.instagram.appId,
        response_type: "code",
        scope: "instagram_basic,instagram_content_publish,instagram_manage_comments,pages_show_list",
        redirect_uri: config.oauth.instagram.redirectUri,
        state,
      });
      return `https://www.facebook.com/v21.0/dialog/oauth?${p.toString()}`;
    }
    case "YOUTUBE": {
      const p = new URLSearchParams({
        client_id: config.oauth.youtube.clientId,
        response_type: "code",
        scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl",
        redirect_uri: config.oauth.youtube.redirectUri,
        access_type: "offline",
        prompt: "consent",
        state,
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
    }
    case "X": {
      const p = new URLSearchParams({
        client_id: config.oauth.x.clientId,
        response_type: "code",
        scope: "tweet.read tweet.write users.read offline.access media.write",
        redirect_uri: config.oauth.x.redirectUri,
        state,
        code_challenge: state,
        code_challenge_method: "plain",
      });
      return `https://twitter.com/i/oauth2/authorize?${p.toString()}`;
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  OAuth code exchange + profile lookup                                      */
/* -------------------------------------------------------------------------- */

export async function exchangeCode(platform: Platform, code: string): Promise<OAuthTokens & PlatformAccount> {
  switch (platform) {
    case "TIKTOK": {
      const body = new URLSearchParams({
        client_key: config.oauth.tiktok.clientKey,
        client_secret: config.oauth.tiktok.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: config.oauth.tiktok.redirectUri,
      });
      const tokenRes = await fetchJson<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(
        "https://open.tiktokapis.com/v2/oauth/token/",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
      );
      const info = await fetchJson<{ data?: { user?: { open_id: string; display_name?: string; username?: string } } }>(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username",
        { headers: { Authorization: `Bearer ${tokenRes.access_token}` } },
      );
      return {
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        expiresAt: tokenRes.expires_in ? new Date(Date.now() + tokenRes.expires_in * 1000) : undefined,
        scopes: (tokenRes.scope ?? "").split(",").filter(Boolean),
        accountId: info.data?.user?.open_id ?? "unknown",
        accountName: info.data?.user?.username ?? info.data?.user?.display_name ?? "TikTok account",
      };
    }
    case "INSTAGRAM": {
      const tokenRes = await fetchJson<{ access_token: string; expires_in?: number }>(
        `https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({
          client_id: config.oauth.instagram.appId,
          client_secret: config.oauth.instagram.appSecret,
          redirect_uri: config.oauth.instagram.redirectUri,
          code,
        }).toString()}`,
      );
      const pages = await fetchJson<{ data: Array<{ id: string; name: string; access_token: string; instagram_business_account?: { id: string } }> }>(
        `https://graph.facebook.com/v21.0/me/accounts?access_token=${tokenRes.access_token}`,
      );
      const page = pages.data.find((p) => p.instagram_business_account);
      if (!page?.instagram_business_account) throw new Error("No Instagram Business account linked to the selected Facebook page");
      return {
        accessToken: page.access_token || tokenRes.access_token,
        expiresAt: tokenRes.expires_in ? new Date(Date.now() + tokenRes.expires_in * 1000) : undefined,
        scopes: [],
        accountId: page.instagram_business_account.id,
        accountName: page.name,
      };
    }
    case "YOUTUBE": {
      const body = new URLSearchParams({
        code,
        client_id: config.oauth.youtube.clientId,
        client_secret: config.oauth.youtube.clientSecret,
        redirect_uri: config.oauth.youtube.redirectUri,
        grant_type: "authorization_code",
      });
      const tokenRes = await fetchJson<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(
        "https://oauth2.googleapis.com/token",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
      );
      const channel = await fetchJson<{ items?: Array<{ id: string; snippet: { title: string } }> }>(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${tokenRes.access_token}` } },
      );
      return {
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        expiresAt: tokenRes.expires_in ? new Date(Date.now() + tokenRes.expires_in * 1000) : undefined,
        scopes: (tokenRes.scope ?? "").split(" ").filter(Boolean),
        accountId: channel.items?.[0]?.id ?? "unknown",
        accountName: channel.items?.[0]?.snippet.title ?? "YouTube channel",
      };
    }
    case "X": {
      const basic = Buffer.from(`${config.oauth.x.clientId}:${config.oauth.x.clientSecret}`).toString("base64");
      const body = new URLSearchParams({
        code,
        grant_type: "authorization_code",
        redirect_uri: config.oauth.x.redirectUri,
      });
      const tokenRes = await fetchJson<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(
        "https://api.x.com/2/oauth2/token",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
          body,
        },
      );
      const me = await fetchJson<{ data?: { id: string; username: string } }>("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${tokenRes.access_token}` },
      });
      return {
        accessToken: tokenRes.access_token,
        refreshToken: tokenRes.refresh_token,
        expiresAt: tokenRes.expires_in ? new Date(Date.now() + tokenRes.expires_in * 1000) : undefined,
        scopes: (tokenRes.scope ?? "").split(" ").filter(Boolean),
        accountId: me.data?.id ?? "unknown",
        accountName: me.data?.username ?? "X account",
      };
    }
  }
}

export async function refreshAccessToken(platform: Platform, refreshToken: string): Promise<OAuthTokens> {
  switch (platform) {
    case "YOUTUBE": {
      const body = new URLSearchParams({
        refresh_token: refreshToken,
        client_id: config.oauth.youtube.clientId,
        client_secret: config.oauth.youtube.clientSecret,
        grant_type: "refresh_token",
      });
      const res = await fetchJson<{ access_token: string; expires_in?: number; scope?: string }>(
        "https://oauth2.googleapis.com/token",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
      );
      return {
        accessToken: res.access_token,
        refreshToken,
        expiresAt: res.expires_in ? new Date(Date.now() + res.expires_in * 1000) : undefined,
        scopes: (res.scope ?? "").split(" ").filter(Boolean),
      };
    }
    case "TIKTOK": {
      const body = new URLSearchParams({
        client_key: config.oauth.tiktok.clientKey,
        client_secret: config.oauth.tiktok.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      });
      const res = await fetchJson<{ access_token: string; refresh_token?: string; expires_in?: number }>(
        "https://open.tiktokapis.com/v2/oauth/token/",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
      );
      return {
        accessToken: res.access_token,
        refreshToken: res.refresh_token ?? refreshToken,
        expiresAt: res.expires_in ? new Date(Date.now() + res.expires_in * 1000) : undefined,
        scopes: [],
      };
    }
    case "X": {
      const basic = Buffer.from(`${config.oauth.x.clientId}:${config.oauth.x.clientSecret}`).toString("base64");
      const body = new URLSearchParams({ refresh_token: refreshToken, grant_type: "refresh_token" });
      const res = await fetchJson<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }>(
        "https://api.x.com/2/oauth2/token",
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` }, body },
      );
      return {
        accessToken: res.access_token,
        refreshToken: res.refresh_token ?? refreshToken,
        expiresAt: res.expires_in ? new Date(Date.now() + res.expires_in * 1000) : undefined,
        scopes: (res.scope ?? "").split(" ").filter(Boolean),
      };
    }
    case "INSTAGRAM":
      // Long-lived Instagram tokens are refreshed via fb_exchange_token.
      throw new Error("Instagram tokens are long-lived; reconnect required when expired");
  }
}

/* -------------------------------------------------------------------------- */
/*  Content publishing                                                        */
/* -------------------------------------------------------------------------- */

export async function publishVideo(input: PublishInput): Promise<PublishResult> {
  const captionText = `${input.caption}\n\n${input.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}`.trim();

  switch (input.platform) {
    case "TIKTOK":
      return publishTikTok(input, captionText);
    case "INSTAGRAM":
      return publishInstagram(input, captionText);
    case "YOUTUBE":
      return publishYouTube(input, captionText);
    case "X":
      return publishX(input, captionText);
  }
}

async function publishTikTok(input: PublishInput, caption: string): Promise<PublishResult> {
  void caption;
  const init = await fetchJson<{ data?: { publish_id?: string; upload_url?: string } }>(
    "https://open.tiktokapis.com/v2/post/publish/video/init/",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        post_info: { title: `${input.title}`.slice(0, 150), privacy_level: "PUBLIC_TO_EVERYONE", disable_comment: false },
        source_info: { source: "PULL_FROM_URL", video_url: input.videoUrl },
      }),
    },
  );
  const publishId = init.data?.publish_id;
  if (!publishId) throw new Error("TikTok publish init returned no publish_id");
  return {
    platformPostId: publishId,
    postUrl: `https://www.tiktok.com/@${input.accountId}/video/${publishId}`,
  };
}

async function publishInstagram(input: PublishInput, caption: string): Promise<PublishResult> {
  const container = await fetchJson<{ id: string }>(
    `https://graph.facebook.com/v21.0/${input.accountId}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ media_type: "REELS", video_url: input.videoUrl, caption, access_token: input.accessToken }),
    },
  );
  const published = await fetchJson<{ id: string }>(
    `https://graph.facebook.com/v21.0/${input.accountId}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: container.id, access_token: input.accessToken }),
    },
  );
  return {
    platformPostId: published.id,
    postUrl: `https://www.instagram.com/reel/${published.id}/`,
  };
}

async function publishYouTube(input: PublishInput, caption: string): Promise<PublishResult> {
  const videoResponse = await fetch(input.videoUrl);
  if (!videoResponse.ok) throw new Error("Unable to download rendered MP4 for YouTube upload");
  const videoBuffer = Buffer.from(await videoResponse.arrayBuffer());

  const boundary = `----panda-draft-${Date.now()}`;
  const metadata = JSON.stringify({
    snippet: {
      title: input.title.slice(0, 100),
      description: caption.slice(0, 5000),
      tags: input.hashtags.slice(0, 15),
      categoryId: "22",
    },
    status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
  });
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`,
    ),
    videoBuffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);

  const res = await fetchJson<{ id: string }>(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: body as unknown as BodyInit,
    },
  );
  return { platformPostId: res.id, postUrl: `https://youtube.com/shorts/${res.id}` };
}

async function publishX(input: PublishInput, caption: string): Promise<PublishResult> {
  const mediaRes = await fetchJson<{ data?: { media_id?: string } }>(
    "https://upload.twitter.com/1.1/media/upload.json",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ media_category: "tweet_video", media_url: input.videoUrl }),
    },
  );
  const tweet = await fetchJson<{ data?: { id: string } }>("https://api.x.com/2/tweets", {
    method: "POST",
    headers: { Authorization: `Bearer ${input.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: caption.slice(0, 280),
      ...(mediaRes.data?.media_id ? { media: { media_ids: [mediaRes.data.media_id] } } : {}),
    }),
  });
  if (!tweet.data?.id) throw new Error("X API returned no tweet id");
  return { platformPostId: tweet.data.id, postUrl: `https://x.com/i/web/status/${tweet.data.id}` };
}

/* -------------------------------------------------------------------------- */
/*  First comment + comment polling                                           */
/* -------------------------------------------------------------------------- */

export async function postComment(
  platform: Platform,
  accessToken: string,
  accountId: string,
  platformPostId: string,
  text: string,
): Promise<string> {
  switch (platform) {
    case "YOUTUBE": {
      const res = await fetchJson<{ id: string }>(
        "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            snippet: {
              videoId: platformPostId,
              topLevelComment: { snippet: { textOriginal: text } },
            },
          }),
        },
      );
      return res.id;
    }
    case "INSTAGRAM": {
      const res = await fetchJson<{ id: string }>(`https://graph.facebook.com/v21.0/${platformPostId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, access_token: accessToken }),
      });
      return res.id;
    }
    case "X": {
      const res = await fetchJson<{ data?: { id: string } }>("https://api.x.com/2/tweets", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text, reply: { in_reply_to_tweet_id: platformPostId } }),
      });
      if (!res.data?.id) throw new Error("X comment returned no id");
      return res.data.id;
    }
    case "TIKTOK":
      // TikTok's comment API is not publicly available for third-party apps.
      void accountId;
      return "tiktok-comment-unsupported";
  }
}

/** Posts our reply underneath an existing comment (the comment id is the reply-to target). */
export async function postReply(
  platform: Platform,
  accessToken: string,
  parentCommentId: string,
  text: string,
): Promise<string> {
  switch (platform) {
    case "YOUTUBE": {
      const res = await fetchJson<{ id: string }>(
        "https://www.googleapis.com/youtube/v3/comments?part=snippet",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            snippet: { parentId: parentCommentId, textOriginal: text },
          }),
        },
      );
      return res.id;
    }
    case "INSTAGRAM": {
      const res = await fetchJson<{ id: string }>(`https://graph.facebook.com/v21.0/${parentCommentId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, access_token: accessToken }),
      });
      return res.id;
    }
    case "X": {
      const res = await fetchJson<{ data?: { id: string } }>("https://api.x.com/2/tweets", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          reply: { in_reply_to_tweet_id: parentCommentId },
        }),
      });
      if (!res.data?.id) throw new Error("X reply returned no id");
      return res.data.id;
    }
    case "TIKTOK":
      throw new Error("TikTok comment replies are not supported by the public API");
  }
}

export async function fetchComments(
  platform: Platform,
  accessToken: string,
  platformPostId: string,
): Promise<IncomingComment[]> {
  switch (platform) {
    case "YOUTUBE": {
      const res = await fetchJson<{
        items?: Array<{ id: string; snippet: { topLevelComment: { snippet: { authorDisplayName: string; authorChannelId?: { value: string }; textOriginal: string } } } }>;
      }>(
        `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(platformPostId)}&maxResults=50`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      return (res.items ?? []).map((item) => ({
        platformCommentId: item.id,
        authorName: item.snippet.topLevelComment.snippet.authorDisplayName,
        authorId: item.snippet.topLevelComment.snippet.authorChannelId?.value ?? "",
        text: item.snippet.topLevelComment.snippet.textOriginal,
      }));
    }
    case "INSTAGRAM": {
      const res = await fetchJson<{ data?: Array<{ id: string; text: string; username: string }> }>(
        `https://graph.facebook.com/v21.0/${platformPostId}/comments?access_token=${accessToken}`,
      );
      return (res.data ?? []).map((c) => ({
        platformCommentId: c.id,
        authorName: c.username,
        authorId: c.username,
        text: c.text,
      }));
    }
    case "X": {
      const res = await fetchJson<{ data?: Array<{ id: string; text: string; author_id: string; includes?: unknown }> }>(
        `https://api.x.com/2/tweets/search/recent?query=conversation_id:${encodeURIComponent(platformPostId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      return (res.data ?? []).map((c) => ({
        platformCommentId: c.id,
        authorName: `user_${c.author_id}`,
        authorId: c.author_id,
        text: c.text,
      }));
    }
    case "TIKTOK":
      return [];
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      (data as { error?: { message?: string }; message?: string } | null)?.error?.message ??
      (data as { message?: string } | null)?.message ??
      text.slice(0, 200) ??
      `HTTP ${response.status}`;
    throw new Error(`${response.status}: ${message}`);
  }
  return data as T;
}
