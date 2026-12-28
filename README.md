# Roomify Studio 2.0

AI-powered 2D-to-3D architectural visualization SaaS. Upload a floor plan and Roomify renders a
photorealistic top-down 3D architectural visualization, with a before/after comparison slider, a
community gallery, project history, and an automated AI social media video generation,
scheduling, posting, and commenting pipeline.

## Stack

**Frontend**
- React 19 + Vite 8 + TypeScript
- React Router v7 (framework mode, `ssr: false`)
- Tailwind CSS v4
- Lucide React icons
- `react-compare-slider`
- `@heyputer/puter.js` for AI image generation (and legacy auth/storage fallback)

**Backend (`server/`)**
- Express 4 + Zod validation, JWT sessions in httpOnly cookies (`jose`)
- Prisma 6 + PostgreSQL
- BullMQ (Redis) background jobs with an in-process fallback for local dev
- node-cron scheduler ticks (publish + comment polling)
- ffmpeg 9:16 before/after video assembly
- S3-compatible object storage (AWS S3 / Cloudflare R2 / MinIO) via SigV4
- TikTok, Instagram Reels, YouTube Shorts, and X OAuth 2.0 + publishing + comments

See [`server/README.md`](server/README.md) for the backend layout, API reference, and pipeline docs.

## Run locally

```sh
# 1. Backend (single terminal — starts API on :3001 + the Vite frontend together)
cp .env.example server/.env      # fill in DATABASE_URL, JWT_SECRET, etc.
cd server && npm install && npx prisma migrate dev --name init && cd ..
npm install                      # installs frontend deps + concurrently
npm run dev:all                  # API :3001 + Vite :5173 (proxy /api → :3001)
```

The backend API listens on **http://localhost:3001**; `vite.config.ts` proxies `/api` to it.
The dedicated worker is optional in dev (jobs run inline without Redis):

```sh
npm run api:worker               # background worker
```

Environment variables are listed in [`.env.example`](.env.example).

## Frontend scripts

- `npm run dev:all` — start the backend API (:3001) **and** the Vite dev server together
- `npm run dev` — start the Vite dev server only (proxies `/api` to :3001)
- `npm run build` — build the client bundle (`build/client`)
- `npm run preview` — serve the dev server on port 4173
- `npm run typecheck` — generate route types and run `tsc --noEmit`
- `npm run api:dev` / `api:worker` / `api:prisma:generate` / `api:prisma:migrate`

## Frontend routes

| Route | Purpose |
| --- | --- |
| `/` | Hero + Studio workspace (style/lighting config, drag-drop upload incl. PDF, gallery) |
| `/community` | Public Community gallery with style tags + Remix Style |
| `/projects` | My Projects history with Delete + confirmation modal |
| `/visualizer/:id` | Before/After comparison slider, export, publish toggle, Regenerate, Generate Social Video, Delete |
| `/social` | Social Automation: Accounts, Videos, Content Calendar, Comments, Settings |
| `/admin` | Admin control panel (existing) |

## Frontend configuration

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Base URL of the Roomify API (default `/api`, proxied to `http://localhost:3001`). |
| `VITE_ADMIN_USERNAMES` | Comma-separated Puter usernames granted admin access. |
| `VITE_PUTER_WORKER_URL` | Deployed URL of `lib/puter.worker.js` (legacy Puter KV catalog). |
