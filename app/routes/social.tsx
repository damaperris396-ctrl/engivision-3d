import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { useOutletContext } from "react-router";
import {
  AlertTriangle,
  AtSign,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  Clapperboard,
  Clock,
  ExternalLink,
  Film,
  Loader2,
  MessageSquare,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Unplug,
} from "lucide-react";

import type { AuthContext } from "../../type";
import {
  api,
  isBackendUnavailable,
  type ApiAutonomyStatus,
  type ApiCommentLog,
  type ApiScheduledPost,
  type ApiSettings,
  type ApiSocialAccount,
  type ApiSocialVideo,
  type SocialPlatform,
} from "../lib/api";
import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";
import { AlertsBanner, AlertsDrawer } from "../../components/AlertCenter";
import { refreshAlerts, useSystemAlerts } from "../lib/alerts-store";

export function meta() {
  return [{ title: "Social Automation — Panda Draft" }];
}

const PLATFORMS: Array<{ id: SocialPlatform; label: string; color: string }> = [
  { id: "TIKTOK", label: "TikTok", color: "#111827" },
  { id: "INSTAGRAM", label: "Instagram Reels", color: "#c13584" },
  { id: "YOUTUBE", label: "YouTube Shorts", color: "#ef4444" },
  { id: "X", label: "X (Twitter)", color: "#111827" },
];

function PlatformIcon({ platform, className = "size-4" }: { platform: SocialPlatform; className?: string }) {
  switch (platform) {
    case "TIKTOK":
      return <Music2 className={className} aria-hidden="true" />;
    case "INSTAGRAM":
      return <Camera className={className} aria-hidden="true" />;
    case "YOUTUBE":
      return <Clapperboard className={className} aria-hidden="true" />;
    case "X":
      return <AtSign className={className} aria-hidden="true" />;
    default:
      return <Film className={className} aria-hidden="true" />;
  }
}

function platformLabel(platform: SocialPlatform): string {
  return PLATFORMS.find((entry) => entry.id === platform)?.label ?? platform;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

type TabId = "autonomy" | "accounts" | "videos" | "queue" | "comments" | "settings";

const SOCIAL_SNAPSHOT_KEY = "panda_draft_social_snapshot_v1";

interface SocialSnapshot {
  accounts: ApiSocialAccount[];
  videos: ApiSocialVideo[];
  posts: ApiScheduledPost[];
  comments: ApiCommentLog[];
}

function persistSocialSnapshot(snapshot: SocialSnapshot): void {
  try {
    window.localStorage.setItem(SOCIAL_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage failures
  }
}

function readSocialSnapshot(): SocialSnapshot {
  try {
    const raw = window.localStorage.getItem(SOCIAL_SNAPSHOT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SocialSnapshot>;
      return {
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        videos: Array.isArray(parsed.videos) ? parsed.videos : [],
        posts: Array.isArray(parsed.posts) ? parsed.posts : [],
        comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      };
    }
  } catch {
    // ignore
  }
  return { accounts: [], videos: [], posts: [], comments: [] };
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Film }> = [
  { id: "autonomy", label: "Autonomous Engine", icon: Sparkles },
  { id: "videos", label: "Videos", icon: Film },
  { id: "queue", label: "Content Calendar", icon: CalendarClock },
  { id: "comments", label: "Comments", icon: MessageSquare },
  { id: "accounts", label: "Social Accounts", icon: Unplug },
  { id: "settings", label: "Automation Settings", icon: Settings2 },
];

export default function SocialAutomation() {
  const { isSignedIn, isAdmin } = useOutletContext<AuthContext>();
  // Alert Center (Admin + Social): banner at the top of the page + shared drawer.
  const alertState = useSystemAlerts(Boolean(isAdmin));

  const [tab, setTab] = useState<TabId>("autonomy");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<ApiSocialAccount[]>([]);
  const [videos, setVideos] = useState<ApiSocialVideo[]>([]);
  const [posts, setPosts] = useState<ApiScheduledPost[]>([]);
  const [comments, setComments] = useState<ApiCommentLog[]>([]);
  const [settings, setSettings] = useState<ApiSettings | null>(null);
  const [projects, setProjects] = useState<Array<{ id: string; name: string; renderedImage: string | null }>>([]);
  const [offline, setOffline] = useState(false);
  const [autonomy, setAutonomy] = useState<ApiAutonomyStatus | null>(null);
  const [modeBusy, setModeBusy] = useState(false);

  const load = useCallback(async () => {
    if (!isSignedIn) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const [dashboard, settingsRes, projectsRes, autonomyRes] = await Promise.all([
        api.social.dashboard(),
        api.settings.get(),
        api.projects.list("mine").catch(() => ({ projects: [] as never[] })),
        api.autonomy.status().catch(() => null),
      ]);
      setAccounts(dashboard.accounts);
      setVideos(dashboard.videos);
      setPosts(dashboard.posts);
      setComments(dashboard.comments);
      setSettings(settingsRes.settings);
      if (autonomyRes) setAutonomy(autonomyRes);
      setProjects(
        (projectsRes.projects ?? [])
          .filter((project) => Boolean(project.renderedImage))
          .map((project) => ({ id: project.id, name: project.name, renderedImage: project.renderedImage })),
      );
      persistSocialSnapshot({ accounts: dashboard.accounts, videos: dashboard.videos, posts: dashboard.posts, comments: dashboard.comments });
      setOffline(false);
    } catch (err) {
      // Graceful offline fallback: when the Node server is stopped (502 / ECONNREFUSED),
      // render from the last known local snapshot instead of a red error banner.
      if (isBackendUnavailable(err)) {
        const snapshot = readSocialSnapshot();
        setAccounts(snapshot.accounts);
        setVideos(snapshot.videos);
        setPosts(snapshot.posts);
        setComments(snapshot.comments);
        setOffline(true);
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to load the social automation dashboard");
    } finally {
      setIsLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    if (connected === "success") {
      setTab("accounts");
    } else if (connected === "error") {
      setError(params.get("message") ?? "Account connection failed");
      setTab("accounts");
    }
  }, [load]);

  const currentMode: "auto" | "manual" = autonomy?.operationMode ?? settings?.operationMode ?? "auto";

  const changeMode = async (next: "auto" | "manual") => {
    if (modeBusy || next === currentMode) return;
    setModeBusy(true);
    try {
      await api.autonomy.setMode(next);
      // Switching to Manual raises a warning alert — refresh the badge + banner.
      void refreshAlerts();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change operation mode");
    } finally {
      setModeBusy(false);
    }
  };

  if (!isSignedIn) {
    return (
      <div className="graph-paper min-h-dvh">
        <Navbar />
        <main className="mx-auto max-w-3xl px-4 py-20 text-center">
          <div className="studio-card p-10">
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Sparkles className="size-6" aria-hidden="true" />
            </span>
            <h1 className="heading-tight mt-4 text-2xl font-semibold text-ink">Social Automation</h1>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              Log in to connect your social accounts, generate before/after videos, and automate
              scheduling, posting and commenting.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Automation Pipeline</p>
            <h1 className="heading-tight mt-2 text-3xl font-semibold text-ink">Social Automation</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Turn finished 3D renders into 9:16 short-form videos, schedule them on a recurring
              calendar, auto-publish to each platform, and auto-reply to real comments.
            </p>
          </div>
          <Button
            variant="outline"
            size="md"
            onClick={() => void load()}
            leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}
          >
            Refresh
          </Button>
        </div>

        {error ? (
          <div role="alert" className="mt-6 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {isAdmin ? (
          <AlertsBanner alertState={alertState} onOpen={() => alertState.setDrawerOpen(true)} />
        ) : null}

        {offline ? (
          <div role="status" className="mt-6 flex items-start gap-2 rounded-lg border border-line bg-workspace px-4 py-3 text-sm text-ink-muted">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>Showing your last saved state — the Panda Draft server is offline. Start it with <code className="rounded bg-white px-1 text-xs">npm run dev:all</code> to sync.</span>
          </div>
        ) : null}

        {/* Operation Mode toggle — Automatic (default) vs Manual */}
        <section
          className="mt-6 flex flex-col gap-4 rounded-xl border border-line bg-white p-5 sm:flex-row sm:items-center sm:justify-between"
          aria-label="Operation mode"
        >
          <div>
            <p className="micro-label text-brand">Operation Mode</p>
            <p className="mt-1 text-sm text-ink">
              {currentMode === "auto"
                ? "Automatic (Default) — hands-off: AI writes prompts, renders videos, publishes on schedule, replies to comments and drip-comments in your niche."
                : "Manual — automation is paused. AI prompts, videos and reply drafts wait in the Pending Approval queue for you to review, edit or publish."}
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="Select operation mode"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-workspace p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={currentMode === "auto"}
              disabled={modeBusy}
              onClick={() => void changeMode("auto")}
              className={[
                "inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold studio-transition",
                currentMode === "auto" ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:text-ink",
              ].join(" ")}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              Automatic (Default)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={currentMode === "manual"}
              disabled={modeBusy}
              onClick={() => void changeMode("manual")}
              className={[
                "inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold studio-transition",
                currentMode === "manual" ? "bg-ink text-white shadow-sm" : "text-ink-muted hover:text-ink",
              ].join(" ")}
            >
              <Settings2 className="size-4" aria-hidden="true" />
              Manual
            </button>
          </div>
        </section>

        {autonomy?.sleepMode?.sleeping ? (
          <div role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-ink">
            <Clock className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              All AI models reached daily limit — resuming automatically at midnight reset.
            </span>
          </div>
        ) : null}

        {/* Tabs */}
        <div className="mt-7 flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white p-1">
          {TABS.map((entry) => {
            const Icon = entry.icon;
            const active = tab === entry.id;
            const count =
              entry.id === "accounts"
                ? accounts.length
                : entry.id === "videos"
                  ? videos.length
                  : entry.id === "queue"
                    ? posts.length
                    : entry.id === "comments"
                      ? comments.length
                      : undefined;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(entry.id)}
                className={[
                  "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3.5 text-sm font-medium studio-transition",
                  active ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:bg-workspace hover:text-ink",
                ].join(" ")}
              >
                <Icon className="size-4" aria-hidden="true" />
                {entry.label}
                {count !== undefined ? (
                  <span
                    className={[
                      "rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                      active ? "bg-white/20 text-white" : "bg-workspace text-ink-faint",
                    ].join(" ")}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="mt-6">
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
              Loading automation pipeline…
            </div>
          ) : tab === "autonomy" ? (
            <AutonomyTab autonomy={autonomy} onChanged={load} currentMode={currentMode} />
          ) : tab === "accounts" ? (
            <AccountsTab accounts={accounts} onChanged={load} />
          ) : tab === "videos" ? (
            <VideosTab
              videos={videos}
              projects={projects}
              accounts={accounts}
              onChanged={load}
            />
          ) : tab === "queue" ? (
            <QueueTab posts={posts} videos={videos} accounts={accounts} onChanged={load} />
          ) : tab === "comments" ? (
            <CommentsTab comments={comments} />
          ) : (
            <SettingsTab settings={settings} onChanged={load} />
          )}
        </div>
      </main>
      {isAdmin ? (
        <AlertsDrawer
          open={alertState.drawerOpen}
          onClose={() => alertState.setDrawerOpen(false)}
          alertState={alertState}
        />
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Autonomous Engine tab                                                     */
/* -------------------------------------------------------------------------- */

function AutonomyTab({
  autonomy,
  onChanged,
  currentMode,
}: {
  autonomy: ApiAutonomyStatus | null;
  onChanged: () => Promise<void>;
  currentMode: "auto" | "manual";
}) {
  const [limit, setLimit] = useState("");
  const [nicheText, setNicheText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (autonomy) {
      setLimit(String(autonomy.dailyNicheCommentsLimit));
      setNicheText(autonomy.nicheKeywords.join(", "));
    }
  }, [autonomy]);

  if (!autonomy) {
    return (
      <div className="flex items-center gap-2 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
        Loading autonomous engine status…
      </div>
    );
  }

  const saveDripSettings = async () => {
    setIsSaving(true);
    setMessage(null);
    try {
      const numeric = Math.max(0, Math.min(100, Math.round(Number(limit) || 0)));
      const keywords = nicheText.split(",").map((k) => k.trim()).filter(Boolean);
      await api.settings.update({ dailyNicheCommentsLimit: numeric, nicheKeywords: keywords });
      setMessage("Drip settings saved");
      await onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Unable to save");
    } finally {
      setIsSaving(false);
    }
  };

  const generatePromptNow = async () => {
    setBusy("prompt");
    setMessage(null);
    try {
      await api.autonomy.generatePrompt();
      setMessage("Generated a brand-new prompt");
      await onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Unable to generate a prompt");
    } finally {
      setBusy(null);
    }
  };

  const approveComment = async (id: string) => {
    setBusy(id);
    try {
      await api.autonomy.approveNicheComment(id);
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const deleteComment = async (id: string) => {
    setBusy(id);
    try {
      await api.autonomy.deleteNicheComment(id);
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const runDripNow = async () => {
    setBusy("drip");
    try {
      await api.autonomy.dripNow();
      setMessage("Drip gate cleared — the next worker tick will post");
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const pendingNiche = autonomy.nicheComments.filter((c) => c.status === "PENDING_APPROVAL");
  const postedNiche = autonomy.nicheComments.filter((c) => c.status === "POSTED");
  const activeModels = autonomy.modelQuota.filter((m) => m.status === "active");

  return (
    <div className="space-y-6">
      {/* Autonomous pipeline summary */}
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Sparkles className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">Autonomous Engine</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">
              {currentMode === "auto" ? "Automatic mode is running hands-off" : "Manual mode — awaiting your approval"}
            </h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
          {currentMode === "auto"
            ? "Each tick the engine writes a fresh prompt, renders the 9:16 video through the active AI model, writes captions + hashtags, publishes to every connected account, replies to comments and drip-comments in your niche."
            : "Automatic posting and drip-commenting are paused. New prompts, videos and reply drafts are queued for your review below."}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-workspace p-4">
            <p className="micro-label">AI model pool</p>
            <p className="mt-1 text-sm font-semibold text-ink">
              {activeModels.length} active / {autonomy.modelQuota.length}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {autonomy.allModelsExhausted ? "All reached daily limit" : "Failover ready"}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-workspace p-4">
            <p className="micro-label">Niche comments today</p>
            <p className="mt-1 text-sm font-semibold text-ink">
              {autonomy.commentsToday} / {autonomy.dailyNicheCommentsLimit}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {autonomy.nextDripAt ? `Next drip ${formatDateTime(autonomy.nextDripAt)}` : "Drip idle"}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-workspace p-4">
            <p className="micro-label">Drip pace</p>
            <p className="mt-1 text-sm font-semibold text-ink">
              ~{autonomy.dripIntervalMinutes} min between comments
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">Hours {autonomy.activeHoursStart}:00–{autonomy.activeHoursEnd}:00</p>
          </div>
        </div>
      </section>

      {/* Drip settings + niche keywords */}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Niche &amp; drip pacing</h2>
        <div className="studio-divider my-5" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="daily-niche-limit" className="micro-label block">
              Daily Niche Comments Limit (0–100)
            </label>
            <input
              id="daily-niche-limit"
              type="number"
              min={0}
              max={100}
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              className="studio-input mt-1.5 tabular-nums"
            />
            <p className="mt-1.5 text-xs text-ink-muted">
              Spread evenly across active hours with randomized jitter — never a burst. Set 0 to disable.
            </p>
          </div>
          <div>
            <label htmlFor="niche-keywords" className="micro-label block">
              Niche keywords / hashtags (comma separated)
            </label>
            <input
              id="niche-keywords"
              value={nicheText}
              onChange={(event) => setNicheText(event.target.value)}
              className="studio-input mt-1.5"
              placeholder="floor plans, interior design, architecture, 3d render"
            />
            <p className="mt-1.5 text-xs text-ink-muted">
              Used by the self-writing prompt generator and niche video discovery.
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => void saveDripSettings()}
            disabled={isSaving}
            leftIcon={isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
          >
            {isSaving ? "Saving…" : "Save drip settings"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => void runDripNow()}
            disabled={busy === "drip"}
          >
            Run drip now
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => void generatePromptNow()}
            disabled={busy === "prompt"}
            leftIcon={busy === "prompt" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
          >
            Generate a fresh prompt
          </Button>
          {message ? <span className="text-sm text-ink-muted">{message}</span> : null}
        </div>
      </section>

      {/* Niche comments (drip-fed outreach) */}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Niche outreach comments</h2>
        <p className="mt-1 text-xs text-ink-muted">
          {pendingNiche.length > 0
            ? `${pendingNiche.length} draft comment(s) awaiting your approval (Manual mode).`
            : `${postedNiche.length} comment(s) posted to niche videos today.`}
        </p>
        <div className="studio-divider my-5" />
        {autonomy.nicheComments.length === 0 ? (
          <p className="text-sm text-ink-muted">No niche comments yet. Connect an account with a comment endpoint and the dripper will find matching videos.</p>
        ) : (
          <div className="space-y-3">
            {autonomy.nicheComments.map((comment) => (
              <article key={comment.id} className="rounded-xl border border-line bg-workspace p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{comment.platform}</span>
                  <span className={`status-pill ${comment.status === "POSTED" ? "status-pill--public" : comment.status === "PENDING_APPROVAL" ? "status-pill--private" : "status-pill--neutral"}`}>
                    {comment.status.replace("_", " ")}
                  </span>
                  {comment.authorName ? <span className="text-xs text-ink-muted">on {comment.authorName}&apos;s video</span> : null}
                  <span className="ml-auto text-xs text-ink-faint">{formatDateTime(comment.createdAt)}</span>
                </div>
                <p className="mt-2 text-sm text-ink">{comment.text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {comment.status === "PENDING_APPROVAL" ? (
                    <Button variant="primary" size="sm" disabled={busy === comment.id} onClick={() => void approveComment(comment.id)} leftIcon={<Check className="size-4" aria-hidden="true" />}>
                      Approve &amp; post
                    </Button>
                  ) : null}
                  {comment.targetUrl ? (
                    <a href={comment.targetUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg border border-line px-3 text-xs font-medium text-brand">
                      View target
                    </a>
                  ) : null}
                  <Button variant="outline" size="sm" disabled={busy === comment.id} onClick={() => void deleteComment(comment.id)} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>
                    Remove
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Self-writing prompt history */}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Self-writing prompt history</h2>
        <p className="mt-1 text-xs text-ink-muted">
          Prompts are hashed and stored so the generator never repeats one. {autonomy.prompts.length} generated.
        </p>
        <div className="studio-divider my-5" />
        {autonomy.prompts.length === 0 ? (
          <p className="text-sm text-ink-muted">No prompts generated yet.</p>
        ) : (
          <div className="space-y-2">
            {autonomy.prompts.slice(0, 12).map((prompt) => (
              <article key={prompt.id} className="rounded-xl border border-line bg-workspace p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-ink">{prompt.hook}</p>
                  <span className={`status-pill ${prompt.status === "USED" ? "status-pill--public" : "status-pill--neutral"}`}>{prompt.status}</span>
                  <span className="ml-auto text-xs text-ink-faint">{formatDateTime(prompt.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{prompt.visual}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* AI model quota + failover snapshot */}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">AI model quota &amp; failover</h2>
        <p className="mt-1 text-xs text-ink-muted">The router picks the highest-priority active model with remaining daily quota and fails over on 429.</p>
        <div className="studio-divider my-5" />
        {autonomy.modelQuota.length === 0 ? (
          <p className="text-sm text-ink-muted">No AI models configured yet. Add models in the Admin Panel → AI Models tab.</p>
        ) : (
          <div className="space-y-2">
            {autonomy.modelQuota.map((model) => (
              <article key={model.id} className="flex flex-col gap-2 rounded-xl border border-line bg-workspace p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {model.name}{" "}
                    <span className="font-normal text-ink-muted">· {model.type} · priority {model.priority}</span>
                  </p>
                  <p className="text-xs text-ink-muted">
                    {model.requestsToday} / {model.dailyLimit === 0 ? "∞" : model.dailyLimit} today
                    {model.quotaResetAt ? ` · resets ${formatDateTime(model.quotaResetAt)}` : ""}
                  </p>
                </div>
                <span className={`status-pill ${model.status === "active" ? "status-pill--public" : "status-pill--danger"}`}>
                  {model.status === "active" ? "Active" : "Rate limited"}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Accounts tab                                                              */
/* -------------------------------------------------------------------------- */

function AccountsTab({ accounts, onChanged }: { accounts: ApiSocialAccount[]; onChanged: () => Promise<void> }) {
  const [manualPlatform, setManualPlatform] = useState<SocialPlatform | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [isBusy, setIsBusy] = useState<string | null>(null);

  const connectOAuth = async (platform: SocialPlatform) => {
    setIsBusy(platform);
    try {
      const { url } = await api.social.startOAuth(platform);
      window.location.assign(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Unable to start OAuth");
      setIsBusy(null);
    }
  };

  const disconnect = async (account: ApiSocialAccount) => {
    if (!window.confirm(`Disconnect ${account.accountName} (${platformLabel(account.platform)})?`)) return;
    setIsBusy(account.id);
    try {
      await api.social.disconnect(account.id);
      await onChanged();
    } finally {
      setIsBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Unplug className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">Account Connections</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Connect your social accounts</h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
          Connect via official OAuth 2.0, or paste manual API credentials. Access and refresh
          tokens are encrypted at rest with AES-256-GCM.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {PLATFORMS.map((platform) => {
            const connected = accounts.find((account) => account.platform === platform.id);
            return (
              <div
                key={platform.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ backgroundColor: platform.color }}
                  >
                    <PlatformIcon platform={platform.id} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{platform.label}</p>
                    <p className="truncate text-xs text-ink-muted">
                      {connected ? connected.accountName : "Not connected"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setManualPlatform(platform.id)}
                    disabled={isBusy === platform.id}
                  >
                    Manual
                  </Button>
                  <Button
                    variant={connected ? "outline" : "primary"}
                    size="sm"
                    onClick={() => void connectOAuth(platform.id)}
                    disabled={isBusy === platform.id}
                    leftIcon={isBusy === platform.id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : undefined}
                  >
                    {connected ? "Reconnect" : "Connect"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="outline" size="md" onClick={() => setCustomOpen(true)} leftIcon={<Plus className="size-4" aria-hidden="true" />}>
            Add Custom Social Platform
          </Button>
          <span className="text-xs text-ink-muted">
            Facebook Pages, LinkedIn, Pinterest, Threads, Reddit, Snapchat, Telegram, WhatsApp Channels, or Make/Zapier/n8n webhooks.
          </span>
        </div>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Connected accounts</h2>
        <div className="studio-divider my-5" />
        {accounts.length === 0 ? (
          <p className="text-sm text-ink-muted">No accounts connected yet.</p>
        ) : (
          <div className="space-y-3">
            {accounts.map((account) => {
              const expired = account.status === "TOKEN_EXPIRED";
              return (
                <article
                  key={account.id}
                  className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-9 items-center justify-center rounded-lg bg-white text-ink">
                      <PlatformIcon platform={account.platform} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {account.accountName}{" "}
                        <span className="font-normal text-ink-muted">· {platformLabel(account.platform)}</span>
                      </p>
                      <p className="text-xs text-ink-muted">
                        ID <span className="font-mono">{account.accountId}</span> · connected{" "}
                        {formatDateTime(account.connectedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`status-pill ${expired ? "status-pill--danger" : "status-pill--public"
                        }`}
                    >
                      {expired ? <AlertTriangle className="size-3" aria-hidden="true" /> : <CheckCircle2 className="size-3" aria-hidden="true" />}
                      {expired ? "Token Expired" : account.status === "RECONNECT" ? "Reconnect" : "Connected"}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void disconnect(account)}
                      disabled={isBusy === account.id}
                      leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
                    >
                      Disconnect
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {manualPlatform ? (
        <ManualAccountModal
          platform={manualPlatform}
          onClose={() => setManualPlatform(null)}
          onSaved={async () => {
            setManualPlatform(null);
            await onChanged();
          }}
        />
      ) : null}

      {customOpen ? (
        <CustomPlatformModal
          onClose={() => setCustomOpen(false)}
          onSaved={async () => {
            setCustomOpen(false);
            await onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

/** Builder for connecting any custom platform (Bearer token endpoints or webhook). */
function CustomPlatformModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [platformName, setPlatformName] = useState("");
  const [accountHandle, setAccountHandle] = useState("");
  const [brandColor, setBrandColor] = useState("#5B4FE9");
  const [connectionMode, setConnectionMode] = useState<"BEARER_TOKEN" | "WEBHOOK" | "OAUTH">("BEARER_TOKEN");
  const [accountId, setAccountId] = useState("");
  const [publishEndpoint, setPublishEndpoint] = useState("");
  const [commentEndpoint, setCommentEndpoint] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const slug = platformName.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      await api.social.createPlatform({
        slug,
        name: platformName.trim(),
        brandColor,
        connectionMode,
        publishEndpoint: publishEndpoint.trim() || undefined,
        commentEndpoint: commentEndpoint.trim() || undefined,
        webhookUrl: webhookUrl.trim() || undefined,
      });
      await api.social.connectManual({
        platform: slug,
        accountName: accountHandle.trim() || platformName.trim(),
        accountHandle: accountHandle.trim() || undefined,
        accountId: accountId.trim() || slug,
        brandColor,
        connectionMode,
        publishEndpoint: publishEndpoint.trim() || undefined,
        commentEndpoint: commentEndpoint.trim() || undefined,
        webhookUrl: webhookUrl.trim() || undefined,
        accessToken: accessToken.trim() || undefined,
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add custom platform");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add custom social platform">
      <form onSubmit={submit} className="studio-card max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto p-7 shadow-xl">
        <h2 className="heading-tight text-xl font-semibold text-ink">Add Custom Social Platform</h2>
        <p className="text-sm leading-6 text-ink-muted">
          Connect any platform via API token + publish/comment endpoints, or a webhook (Make, Zapier, n8n). Tokens are encrypted at rest.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="cp-name" className="micro-label block">Platform name</label>
            <input id="cp-name" required value={platformName} onChange={(e) => setPlatformName(e.target.value)} className="studio-input mt-1.5" placeholder="LinkedIn" />
          </div>
          <div>
            <label htmlFor="cp-handle" className="micro-label block">Account handle / Page ID</label>
            <input id="cp-handle" value={accountHandle} onChange={(e) => setAccountHandle(e.target.value)} className="studio-input mt-1.5" placeholder="@pandadraft or page id" />
          </div>
          <div>
            <label htmlFor="cp-color" className="micro-label block">Brand color / badge</label>
            <input id="cp-color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="studio-input mt-1.5" />
          </div>
          <div>
            <label htmlFor="cp-mode" className="micro-label block">Connection mode</label>
            <select id="cp-mode" value={connectionMode} onChange={(e) => setConnectionMode(e.target.value as typeof connectionMode)} className="studio-input mt-1.5">
              <option value="BEARER_TOKEN">Bearer API token + endpoints</option>
              <option value="WEBHOOK">Webhook URL</option>
              <option value="OAUTH">OAuth 2.0 credentials</option>
            </select>
          </div>
        </div>
        {connectionMode === "WEBHOOK" ? (
          <div>
            <label htmlFor="cp-hook" className="micro-label block">Webhook URL</label>
            <input id="cp-hook" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} className="studio-input mt-1.5" placeholder="https://hooks.example.com/panda-draft" />
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="cp-account" className="micro-label block">Platform account ID</label>
              <input id="cp-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="studio-input mt-1.5" placeholder="account or page id" />
            </div>
            <div>
              <label htmlFor="cp-pub" className="micro-label block">Publish endpoint</label>
              <input id="cp-pub" value={publishEndpoint} onChange={(e) => setPublishEndpoint(e.target.value)} className="studio-input mt-1.5" placeholder="https://api.example.com/publish" />
            </div>
            <div>
              <label htmlFor="cp-com" className="micro-label block">Comment endpoint</label>
              <input id="cp-com" value={commentEndpoint} onChange={(e) => setCommentEndpoint(e.target.value)} className="studio-input mt-1.5" placeholder="https://api.example.com/comments" />
            </div>
            <div>
              <label htmlFor="cp-token" className="micro-label block">Access token (Bearer)</label>
              <textarea id="cp-token" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} rows={2} className="studio-input mt-1.5 font-mono text-xs" />
            </div>
          </>
        )}
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="md" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button type="submit" variant="primary" size="md" disabled={isSaving}>{isSaving ? "Connecting…" : "Connect platform"}</Button>
        </div>
      </form>
    </div>
  );
}

function ManualAccountModal({
  platform,
  onClose,
  onSaved,
}: {
  platform: SocialPlatform;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [accountName, setAccountName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await api.social.connectManual({
        platform,
        accountName: accountName.trim(),
        accountId: accountId.trim(),
        accessToken: accessToken.trim(),
        refreshToken: refreshToken.trim() || undefined,
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save credentials");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="studio-card w-full max-w-md space-y-4 p-7 shadow-xl">
        <h2 className="heading-tight text-xl font-semibold text-ink">
          Manual credentials — {platformLabel(platform)}
        </h2>
        <p className="text-sm leading-6 text-ink-muted">
          For accounts where you already hold an access token. Tokens are encrypted before storage.
        </p>
        <div>
          <label className="micro-label block" htmlFor="manual-name">Account name</label>
          <input id="manual-name" required value={accountName} onChange={(event) => setAccountName(event.target.value)} className="studio-input mt-1.5" placeholder="Panda Draft Studio" />
        </div>
        <div>
          <label className="micro-label block" htmlFor="manual-id">Platform account ID</label>
          <input id="manual-id" required value={accountId} onChange={(event) => setAccountId(event.target.value)} className="studio-input mt-1.5" placeholder="123456789" />
        </div>
        <div>
          <label className="micro-label block" htmlFor="manual-token">Access token</label>
          <textarea id="manual-token" required value={accessToken} onChange={(event) => setAccessToken(event.target.value)} rows={3} className="studio-input mt-1.5 font-mono text-xs" />
        </div>
        <div>
          <label className="micro-label block" htmlFor="manual-refresh">Refresh token (optional)</label>
          <textarea id="manual-refresh" value={refreshToken} onChange={(event) => setRefreshToken(event.target.value)} rows={2} className="studio-input mt-1.5 font-mono text-xs" />
        </div>
        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="md" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button type="submit" variant="primary" size="md" disabled={isSaving}>
            {isSaving ? "Saving…" : "Save account"}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Videos tab                                                                */
/* -------------------------------------------------------------------------- */

function VideosTab({
  videos,
  projects,
  accounts,
  onChanged,
}: {
  videos: ApiSocialVideo[];
  projects: Array<{ id: string; name: string; renderedImage: string | null }>;
  accounts: ApiSocialAccount[];
  onChanged: () => Promise<void>;
}) {
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const handleVideoFile = async (file: File) => {
    setError(null);
    if (!file.type.startsWith("video/") && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      setError("Please choose an MP4, WEBM, or MOV video file.");
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError("Video is too large (max 200 MB).");
      return;
    }
    setIsUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Unable to read file")));
        reader.onerror = () => reject(new Error("Unable to read file"));
        reader.readAsDataURL(file);
      });
      await api.videos.upload({
        title: file.name.replace(/\.[^.]+$/, "") || "Uploaded video",
        videoUrl: dataUrl,
        fileName: file.name,
      });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to upload the video");
    } finally {
      setIsUploading(false);
    }
  };

  const generate = async () => {
    if (!selectedProject || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      await api.videos.generate(selectedProject);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start video generation");
    } finally {
      setIsGenerating(false);
    }
  };

  const remove = async (id: string) => {
    await api.videos.remove(id);
    await onChanged();
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Film className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">Before / After Video Generator</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Generate a 9:16 short</h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
          Stitch the 2D floor plan and 3D render into a vertical short with a wipe reveal, an AI
          hook title, burned-in captions, and an ambient track. The worker assembles a ready-to-post MP4.
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="video-project" className="micro-label block">Completed render</label>
            <select
              id="video-project"
              value={selectedProject}
              onChange={(event) => setSelectedProject(event.target.value)}
              className="studio-input mt-1.5"
            >
              <option value="">Select a rendered project…</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => void generate()}
            disabled={!selectedProject || isGenerating}
            leftIcon={isGenerating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
          >
            {isGenerating ? "Queuing…" : "Generate Social Video"}
          </Button>
        </div>
        {projects.length === 0 ? (
          <p className="mt-3 text-xs text-ink-muted">
            No completed renders yet — create and render a project in the Studio first.
          </p>
        ) : null}
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
        {accounts.length === 0 ? (
          <p className="mt-3 text-xs text-ink-muted">
            Tip: connect at least one social account so you can schedule this video after it renders.
          </p>
        ) : null}
      </section>

      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Film className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">Device Upload</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Upload Video from Device</h2>
          </div>
        </div>
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload a video file from your device"
          onClick={() => !isUploading && uploadInputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (!isUploading) uploadInputRef.current?.click();
            }
          }}
          onDragOver={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            if (!isUploading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            setIsDragging(false);
            const file = event.dataTransfer.files?.[0];
            if (file && !isUploading) void handleVideoFile(file);
          }}
          className={[
            "mt-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center studio-transition",
            isDragging ? "border-brand bg-brand-soft" : "border-line bg-workspace hover:border-brand/50",
          ].join(" ")}
        >
          {isUploading ? (
            <>
              <Loader2 className="size-6 animate-spin text-brand" aria-hidden="true" />
              <p className="text-sm font-medium text-ink">Uploading video…</p>
            </>
          ) : (
            <>
              <Film className="size-6 text-brand" aria-hidden="true" />
              <p className="text-sm font-medium text-ink">Drag &amp; drop a video, or click to browse</p>
              <p className="text-xs text-ink-muted">MP4, MOV, or WEBM — added straight to your scheduling queue.</p>
            </>
          )}
          <input
            ref={uploadInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="sr-only"
            tabIndex={-1}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              const file = event.target.files?.[0];
              if (file) void handleVideoFile(file);
              event.target.value = "";
            }}
          />
        </div>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Video library</h2>
        <p className="mt-1 text-xs text-ink-muted">Includes 5 pre-loaded sample test videos you can preview and schedule, plus your generated and uploaded videos.</p>
        <div className="studio-divider my-5" />
        {videos.length === 0 ? (
          <p className="text-sm text-ink-muted">No videos yet.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {videos.map((video) => (
              <article key={video.id} className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{video.title}</p>
                    <p className="truncate text-xs text-ink-muted">
                      {video.isSample ? "Sample test video" : video.source === "UPLOAD" ? "Uploaded from device" : (video.project?.name ?? "Project")} · {video.durationSec}s
                    </p>
                  </div>
                  <span
                    className={`status-pill ${video.status === "READY"
                        ? "status-pill--public"
                        : video.status === "FAILED"
                          ? "status-pill--danger"
                          : "status-pill--neutral"
                      }`}
                  >
                    {video.status === "READY" ? <CheckCircle2 className="size-3" aria-hidden="true" /> : <Clock className="size-3" aria-hidden="true" />}
                    {video.status}
                  </span>
                </div>
                {video.status === "READY" && video.videoUrl ? (
                  <video src={video.videoUrl} controls playsInline preload="metadata" className="aspect-[9/16] w-full max-w-[180px] rounded-lg border border-line bg-black" aria-label={`${video.title} preview`} />
                ) : video.status === "FAILED" ? (
                  <p className="text-xs text-danger">{video.error ?? "Video assembly failed"}</p>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    Assembling the 9:16 MP4 in the background…
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {video.hashtags.slice(0, 8).map((tag) => (
                    <span key={tag} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-ink-muted">{tag}</span>
                  ))}
                </div>
                <div className="mt-auto flex items-center justify-between">
                  <span className="text-xs text-ink-faint">{formatDateTime(video.createdAt)}</span>
                  <button
                    type="button"
                    onClick={() => void remove(video.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-danger studio-transition hover:bg-danger/10"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Queue / calendar tab                                                      */
/* -------------------------------------------------------------------------- */

function QueueTab({
  posts,
  videos,
  accounts,
  onChanged,
}: {
  posts: ApiScheduledPost[];
  videos: ApiSocialVideo[];
  accounts: ApiSocialAccount[];
  onChanged: () => Promise<void>;
}) {
  const readyVideos = useMemo(() => videos.filter((video) => video.status === "READY"), [videos]);
  const [videoId, setVideoId] = useState("");
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [scheduledFor, setScheduledFor] = useState("");
  const [caption, setCaption] = useState("");
  const [commentText, setCommentText] = useState("");
  const [autopilot, setAutopilot] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedVideo = readyVideos.find((video) => video.id === videoId);
  const toggleAccount = (id: string) => {
    setAccountIds((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!videoId || accountIds.length === 0 || !scheduledFor) return;
    setIsSaving(true);
    setError(null);
    try {
      await api.posts.create({
        videoId,
        accountIds,
        scheduledFor: new Date(scheduledFor).toISOString(),
        caption: caption.trim() || undefined,
        commentText: commentText.trim() || undefined,
        autopilot,
        approvalMode: !autopilot,
      });
      setVideoId("");
      setAccountIds([]);
      setCaption("");
      setCommentText("");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to schedule the post");
    } finally {
      setIsSaving(false);
    }
  };

  const approve = async (id: string) => {
    await api.posts.approve(id);
    await onChanged();
  };
  const publishNow = async (id: string) => {
    await api.posts.publishNow(id);
    await onChanged();
  };
  const remove = async (id: string) => {
    if (!window.confirm("Remove this scheduled post?")) return;
    await api.posts.remove(id);
    await onChanged();
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <CalendarClock className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">Content Calendar</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Schedule a post</h2>
          </div>
        </div>

        <form onSubmit={submit} className="mt-5 grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="queue-video" className="micro-label block">Video</label>
            <select id="queue-video" value={videoId} onChange={(event) => setVideoId(event.target.value)} className="studio-input mt-1.5">
              <option value="">Select a ready video…</option>
              {readyVideos.map((video) => (
                <option key={video.id} value={video.id}>{video.title}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="queue-when" className="micro-label block">Scheduled time</label>
            <input
              id="queue-when"
              type="datetime-local"
              value={scheduledFor}
              onChange={(event) => setScheduledFor(event.target.value)}
              className="studio-input mt-1.5"
            />
          </div>

          <div className="lg:col-span-2">
            <p className="micro-label">Target accounts</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {accounts.length === 0 ? (
                <p className="text-xs text-ink-muted">Connect an account first.</p>
              ) : (
                accounts.map((account) => {
                  const selected = accountIds.includes(account.id);
                  return (
                    <button
                      key={account.id}
                      type="button"
                      onClick={() => toggleAccount(account.id)}
                      className={[
                        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium studio-transition",
                        selected ? "border-brand bg-brand-soft text-brand" : "border-line bg-white text-ink-muted hover:text-ink",
                      ].join(" ")}
                    >
                      {selected ? <Check className="size-3.5" aria-hidden="true" /> : <PlatformIcon platform={account.platform} className="size-3.5" />}
                      {account.accountName} · {platformLabel(account.platform)}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="queue-caption" className="micro-label block">Caption</label>
            <textarea
              id="queue-caption"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              rows={3}
              placeholder={selectedVideo?.hook ?? "Leave empty to use the AI-generated hook"}
              className="studio-input mt-1.5"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="queue-comment" className="micro-label block">Pinned first comment (optional)</label>
            <input
              id="queue-comment"
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
              placeholder="Want to turn your own 2D floor plan into a 3D render? Try Panda Draft Studio 2.0 via the link in bio!"
              className="studio-input mt-1.5"
            />
          </div>

          <label className="lg:col-span-2 flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-workspace px-4 py-3">
            <input
              type="checkbox"
              checked={autopilot}
              onChange={(event) => setAutopilot(event.target.checked)}
              className="mt-0.5 size-4 accent-brand"
            />
            <span>
              <span className="block text-sm font-medium text-ink">100% Autopilot</span>
              <span className="mt-0.5 block text-xs leading-5 text-ink-muted">
                Unchecked = Approval Mode: the post waits in PENDING_APPROVAL until you review the
                caption and approve it. Checked = the worker publishes automatically at the scheduled time.
              </span>
            </span>
          </label>

          {error ? <p role="alert" className="lg:col-span-2 text-sm text-danger">{error}</p> : null}

          <div className="lg:col-span-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSaving || !videoId || accountIds.length === 0 || !scheduledFor}
              leftIcon={isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
            >
              {isSaving ? "Scheduling…" : "Add to Queue"}
            </Button>
          </div>
        </form>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Content queue</h2>
        <div className="studio-divider my-5" />
        {posts.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing scheduled yet.</p>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => (
              <article key={post.id} className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <PlatformIcon platform={post.platform} className="size-4 text-ink" />
                    <p className="truncate text-sm font-semibold text-ink">
                      {post.video?.title ?? "Video"}
                    </p>
                    <span
                      className={`status-pill ${post.status === "PUBLISHED"
                          ? "status-pill--public"
                          : post.status === "FAILED"
                            ? "status-pill--danger"
                            : post.status === "PENDING_APPROVAL"
                              ? "status-pill--private"
                              : "status-pill--neutral"
                        }`}
                    >
                      {post.status.replace("_", " ")}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-ink-muted">
                    {post.account?.accountName ?? "Account"} · {formatDateTime(post.scheduledFor)}
                    {post.postUrl ? (
                      <>
                        {" "}·{" "}
                        <a href={post.postUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:text-brand-hover">
                          View post <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      </>
                    ) : null}
                  </p>
                  <p className="mt-1 line-clamp-1 text-xs text-ink-faint">{post.caption}</p>
                  {post.lastError ? <p className="mt-1 text-xs text-danger">{post.lastError}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {post.status === "PENDING_APPROVAL" ? (
                    <Button variant="primary" size="sm" onClick={() => void approve(post.id)} leftIcon={<Check className="size-4" aria-hidden="true" />}>
                      Approve
                    </Button>
                  ) : null}
                  {post.status !== "PUBLISHED" ? (
                    <Button variant="outline" size="sm" onClick={() => void publishNow(post.id)} leftIcon={<Send className="size-4" aria-hidden="true" />}>
                      Publish Now
                    </Button>
                  ) : null}
                  <Button variant="outline" size="sm" onClick={() => void remove(post.id)} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>
                    Remove
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Comments tab                                                              */
/* -------------------------------------------------------------------------- */

function CommentsTab({ comments }: { comments: ApiCommentLog[] }) {
  const [filter, setFilter] = useState<"all" | "replied" | "skipped">("all");

  const visible = comments.filter((comment) => {
    if (filter === "replied") return comment.replyStatus === "POSTED" && !comment.isOwnReply;
    if (filter === "skipped") return comment.replyStatus === "SKIPPED_SPAM" || comment.replyStatus === "RATE_LIMITED";
    return true;
  });

  return (
    <section className="studio-card p-6 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="micro-label text-brand">AI Auto-Commenter</p>
          <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Comment inbox</h2>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-line bg-workspace p-1">
          {(["all", "replied", "skipped"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={[
                "h-8 rounded-md px-3 text-xs font-semibold capitalize studio-transition",
                filter === id ? "bg-white text-ink shadow-sm" : "text-ink-muted hover:text-ink",
              ].join(" ")}
            >
              {id}
            </button>
          ))}
        </div>
      </div>
      <div className="studio-divider my-5" />
      {visible.length === 0 ? (
        <p className="text-sm text-ink-muted">
          No comments logged yet. The worker polls published posts every 5–10 minutes, filters spam,
          classifies real comments, and replies within rate limits.
        </p>
      ) : (
        <div className="space-y-3">
          {visible.map((comment) => (
            <article key={comment.id} className="rounded-xl border border-line bg-workspace p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-ink">{comment.authorName ?? "Viewer"}</span>
                {comment.classification ? (
                  <span className="status-pill status-pill--neutral">{comment.classification}</span>
                ) : null}
                <span
                  className={`status-pill ${comment.replyStatus === "POSTED"
                      ? "status-pill--public"
                      : comment.replyStatus === "FAILED"
                        ? "status-pill--danger"
                        : "status-pill--private"
                    }`}
                >
                  {comment.replyStatus.replace("_", " ")}
                </span>
                <span className="ml-auto text-xs text-ink-faint">{formatDateTime(comment.createdAt)}</span>
              </div>
              <p className="mt-2 text-sm text-ink">{comment.text}</p>
              {comment.replyText && !comment.isOwnReply ? (
                <p className="mt-2 rounded-lg border-l-2 border-brand bg-white px-3 py-2 text-sm text-ink-muted">
                  <span className="font-semibold text-brand">Panda Draft reply:</span> {comment.replyText}
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Settings tab                                                              */
/* -------------------------------------------------------------------------- */

function SettingsTab({ settings, onChanged }: { settings: ApiSettings | null; onChanged: () => Promise<void> }) {
  const [draft, setDraft] = useState<ApiSettings | null>(settings);
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  if (!draft) return <p className="text-sm text-ink-muted">Loading settings…</p>;

  const save = async () => {
    setIsSaving(true);
    setSaved(false);
    try {
      await api.settings.update(draft);
      setSaved(true);
      await onChanged();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="studio-card p-6 sm:p-8">
      <p className="micro-label text-brand">Automation Settings</p>
      <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Publishing defaults & comment guidelines</h2>
      <div className="studio-divider my-5" />

      <div className="grid gap-5 lg:grid-cols-2">
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-workspace px-4 py-3">
          <input type="checkbox" checked={draft.autopilot} onChange={(event) => setDraft({ ...draft, autopilot: event.target.checked })} className="mt-0.5 size-4 accent-brand" />
          <span>
            <span className="block text-sm font-medium text-ink">Autopilot by default</span>
            <span className="mt-0.5 block text-xs leading-5 text-ink-muted">New scheduled posts publish automatically without approval.</span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-workspace px-4 py-3">
          <input type="checkbox" checked={draft.approvalMode} onChange={(event) => setDraft({ ...draft, approvalMode: event.target.checked })} className="mt-0.5 size-4 accent-brand" />
          <span>
            <span className="block text-sm font-medium text-ink">Approval Mode</span>
            <span className="mt-0.5 block text-xs leading-5 text-ink-muted">Hold captions and hashtags for review before publishing.</span>
          </span>
        </label>

        <div className="lg:col-span-2">
          <label htmlFor="first-comment" className="micro-label block">Default pinned first comment</label>
          <input
            id="first-comment"
            value={draft.firstComment}
            onChange={(event) => setDraft({ ...draft, firstComment: event.target.value })}
            className="studio-input mt-1.5"
          />
        </div>

        <div className="lg:col-span-2">
          <label htmlFor="comment-guidelines" className="micro-label block">AI reply guidelines</label>
          <textarea
            id="comment-guidelines"
            value={draft.commentGuidelines}
            onChange={(event) => setDraft({ ...draft, commentGuidelines: event.target.value })}
            rows={5}
            placeholder="Be warm, concise, never invent prices, point pricing questions to the link in bio…"
            className="studio-input mt-1.5"
          />
        </div>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <Button variant="primary" size="md" onClick={() => void save()} disabled={isSaving} leftIcon={isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}>
          {isSaving ? "Saving…" : "Save settings"}
        </Button>
        {saved ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-success">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            Settings saved
          </span>
        ) : null}
      </div>

      <AccountDangerZone />
    </section>
  );
}

/** Self-service data erasure (GDPR/CCPA): permanently deletes the account and all data. */
function AccountDangerZone() {
  const [confirmText, setConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deleteAccount = async () => {
    if (confirmText !== "DELETE" || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      await api.auth.deleteAccount();
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete your account");
      setIsDeleting(false);
    }
  };

  return (
    <div className="mt-8 rounded-xl border border-danger/30 bg-danger/5 p-5">
      <h3 className="heading-tight text-base font-semibold text-danger">Delete My Account &amp; All Data</h3>
      <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink-muted">
        Permanently erases your profile, projects, social tokens, and all stored media files from the database and cloud storage. This cannot be undone.
      </p>
      <label htmlFor="delete-confirm" className="micro-label mt-4 block">Type DELETE to confirm</label>
      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
        <input id="delete-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="studio-input flex-1" placeholder="DELETE" aria-label="Type DELETE to confirm account deletion" />
        <Button variant="danger" size="md" disabled={confirmText !== "DELETE" || isDeleting} onClick={() => void deleteAccount()}>
          {isDeleting ? "Deleting…" : "Delete My Account & All Data"}
        </Button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
    </div>
  );
}
