# Roomify Studio 2.0 — API & Automation Worker

Node 22 + Express + Prisma (PostgreSQL) + BullMQ/node-cron backend for the Roomify
frontend in `../app`. The frontend talks to this service through
`app/lib/api.ts` (`VITE_API_URL`, default `http://localhost:3001/api`).

## Layout

```
server/
├─ prisma/schema.prisma        # User, Project, SocialAccount, SocialVideo, ScheduledPost, CommentLog, AppSetting
├─ src/
│  ├─ index.ts                 # Express app (routes, CORS, cookies, error handling)
│  ├─ config.ts                # Typed env config
│  ├─ db.ts                    # Prisma client singleton
│  ├─ auth.ts                  # JWT sessions (httpOnly cookie), requireAuth/optionalAuth
│  ├─ crypto.ts                # scrypt passwords, AES-256-GCM token encryption at rest
│  ├─ storage.ts               # S3-compatible object storage (SigV4, no SDK)
│  ├─ messaging.ts             # BullMQ enqueue with in-process fallback when Redis is absent
│  ├─ routes/
│  │  ├─ auth.routes.ts        # POST /auth/register, /auth/login, /auth/logout, GET /auth/me
│  │  ├─ projects.routes.ts    # CRUD + DELETE that purges 2D & 3D cloud files
│  │  ├─ social.routes.ts      # Accounts, OAuth 2.0 start/callback, GET /social/dashboard
│  │  └─ automation.routes.ts  # Videos, Scheduled posts (approve / publish-now), Comments, Settings
│  ├─ social/
│  │  ├─ platforms.ts          # TikTok / Instagram / YouTube / X OAuth, publish, comments
│  │  ├─ copy.ts               # AI hook/voiceover/captions/hashtags + spam filter + reply gen
│  │  └─ video.ts              # ffmpeg 9:16 before/after assembly (wipe reveal, captions, audio)
│  └─ worker/
│     ├─ index.ts              # BullMQ consumers + node-cron ticks
│     └─ jobs.ts               # Video assembly, auto-publish + pinned comment, comment monitor
└─ .env.example                # (repo root) every API key & OAuth credential
```

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create account, set session cookie |
| POST | `/api/auth/login` | Log in, set session cookie |
| POST | `/api/auth/logout` | Clear session |
| GET | `/api/auth/me` | Current user |
| GET | `/api/projects?scope=mine\|community` | List projects (public gallery or own) |
| GET | `/api/projects/:id` | Project detail (private requires owner) |
| POST | `/api/projects` | Create project; large data-URL images move to object storage |
| PATCH | `/api/projects/:id` | Update name/style/lighting/visibility/render |
| DELETE | `/api/projects/:id` | **Delete record + 2D input + 3D output (and videos) from storage** |
| GET | `/api/social/accounts` | Connected accounts |
| POST | `/api/social/accounts` | Manual credential connection (encrypted at rest) |
| DELETE | `/api/social/accounts/:id` | Disconnect |
| GET | `/api/social/oauth/:platform/start` | OAuth 2.0 authorize URL + state |
| GET | `/api/social/oauth/:platform/callback` | Code exchange, token storage, redirect to `/social` |
| GET | `/api/social/dashboard` | Accounts + videos + posts + comments |
| GET | `/api/videos` | Generated social videos |
| POST | `/api/videos/generate` | Queue a 9:16 before/after MP4 for a rendered project |
| DELETE | `/api/videos/:id` | Delete a video |
| GET | `/api/posts` | Content queue / calendar |
| POST | `/api/posts` | Schedule a video to one or more accounts (Approval Mode or Autopilot) |
| PATCH | `/api/posts/:id` | Edit caption/hashtags/comment/time/status |
| POST | `/api/posts/:id/approve` | Approve a `PENDING_APPROVAL` post |
| POST | `/api/posts/:id/publish-now` | Publish immediately |
| DELETE | `/api/posts/:id` | Remove from queue |
| GET | `/api/comments` | Comment log + auto-replies |
| GET/PUT | `/api/settings` | Autopilot / approval / recurring slots / comment guidelines / first comment |
| GET | `/api/autonomy/status` | Autonomous engine status (mode, sleep mode, drip counters, quotas) |
| PUT | `/api/autonomy/mode` | Switch `operationMode` between `auto` (default) and `manual` |
| GET/POST | `/api/autonomy/prompts` | Self-writing prompt history + manual generate |
| GET/POST/DELETE | `/api/autonomy/niche-comments` | Drip niche comment queue + approve |
| GET | `/api/admin/alerts` | Recent system alerts + unread count (+ `adminAlertEmail`) |
| GET | `/api/admin/alerts/unread-count` | Fast unread badge count |
| POST | `/api/admin/alerts/:id/read` | Mark a single alert as read |
| POST | `/api/admin/alerts/read-all` | Mark every alert as read |
| DELETE | `/api/admin/alerts` | Clear all alerts |

## Background worker

Run the API (`npm run api:dev`) and the worker (`npm run api:worker`) separately in
production. The worker:

1. **Video assembly** (`video-assembly` queue): builds a 1080×1920 MP4 from the 2D floor
   plan and 3D render: `2D FLOOR PLAN` label → `xfade=wipeleft` → zoomed `3D RENDER` with the hook
   title and burned-in captions, optional ambient audio, uploaded to object storage.
2. **Scheduler** (`PUBLISH_TICK_CRON`, every minute): picks `QUEUED` + `autopilot` posts whose
   `scheduledFor` has passed and enqueues them.
3. **Auto-publisher** (`auto-post` queue): uploads the MP4 via each platform's Content
   Publishing API, marks the post `PUBLISHED` with a live URL, then posts the pinned first
   comment.
4. **Comment monitor** (`COMMENT_POLL_CRON`, default every 7 minutes): fetches comments on
   published posts, filters spam/bots, classifies real comments
   (`QUESTION`/`PRICING`/`COMPLIMENT`/`OTHER`), generates brand-safe replies with the user's
   guidelines, and enforces a per-account cooldown (`REPLY_COOLDOWN_SECONDS`) and hourly cap
   (`MAX_REPLIES_PER_HOUR`).

When Redis is not reachable the API falls back to running the same handlers in-process, so
the pipeline still works in local development.

## Setup

```bash
cp .env.example .env            # at repo root (server reads it)
npm --prefix server install
npm run api:prisma:generate
npm run api:prisma:migrate      # needs DATABASE_URL
npm run api:dev                 # http://localhost:3001
npm run api:worker              # in another terminal
```

## Notes

- Social tokens are encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`); passwords use scrypt.
- YouTube/Instagram/X publishing use the official Content Publishing APIs; TikTok's comment
  endpoint is not public so TikTok auto-replies are recorded as skipped.
- Deleting a project deletes its `sourceFileKey`, `outputFileKey` and any video keys from
  object storage before removing the DB row.
