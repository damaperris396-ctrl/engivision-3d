import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useOutletContext } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Bell,
  Bot,
  Boxes,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  Film,
  Gauge,
  Globe2,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import {
  api,
  ApiError,
  type AdminBlockedKeyword,
  type AdminComment,
  type AdminCounts,
  type AdminEntry,
  type AdminPaymentGateway,
  type AdminPlatform,
  type AdminPost,
  type AdminProject,
  type AdminSecurityEvent,
  type AdminSubscriptionPlan,
  type AdminUser,
  type AdminVideo,
  type AiPreset,
  type ApiFooterLink,
  type ApiLegalPolicies,
  type ApiSiteSettings,
  type PaymentGatewayInput,
  type PaymentGatewayProvider,
  type SubscriptionPlanInput,
  type WarehouseModel,
  type WarehouseModelInput,
} from "../app/lib/api";
import type { AuthContext } from "../type";
import Navbar from "./Navbar";
import Button from "./ui/Button";
import { AlertsBanner, AlertsDrawer } from "./AlertCenter";
import { useSystemAlerts } from "../app/lib/alerts-store";

type AdminTab = "overview" | "projects" | "ai" | "warehouse" | "social" | "payments" | "security" | "footer";

const TABS: Array<{ id: AdminTab; label: string; icon: typeof Gauge }> = [
  { id: "overview", label: "Overview & Admins", icon: Gauge },
  { id: "projects", label: "Projects & Community", icon: Boxes },
  { id: "ai", label: "AI Models", icon: Bot },
  { id: "warehouse", label: "3D Warehouse", icon: Layers },
  { id: "social", label: "Social & Videos", icon: Film },
  { id: "payments", label: "Payments & Plans", icon: CreditCard },
  { id: "security", label: "Security & Moderation", icon: ShieldAlert },
  { id: "footer", label: "Footer & Legal", icon: MessageSquare },
];

function useAdminAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, setError, run };
}

/** Full-control administrator panel. All routes are RBAC-enforced server-side. */
export default function AdminPanel() {
  const { isAdmin, username } = useOutletContext<AuthContext>();
  const [tab, setTab] = useState<AdminTab>("overview");
  const alertState = useSystemAlerts(Boolean(isAdmin));

  if (!isAdmin) {
    return (
      <div className="graph-paper min-h-dvh">
        <Navbar />
        <main className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="studio-card p-10">
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-danger/10 text-danger">
              <ShieldCheck className="size-6" aria-hidden="true" />
            </span>
            <h1 className="heading-tight mt-4 text-2xl font-semibold text-ink">Administrator access required</h1>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              This area is restricted to verified administrators. If you believe you should have access, ask an administrator to add your username or email to the directory.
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
            <p className="micro-label text-brand">Admin Panel</p>
            <h1 className="heading-tight mt-2 text-3xl font-semibold text-ink">Full-control console</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Signed in as <span className="font-semibold text-ink">{username}</span>. Manage every resource, with server-side RBAC enforcement on every action.
            </p>
          </div>
          <Button
            variant="outline"
            size="md"
            onClick={() => alertState.setDrawerOpen(true)}
            leftIcon={<Bell className="size-4" aria-hidden="true" />}
          >
            Alerts
            {alertState.unreadCount > 0 ? (
              <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white tabular-nums">
                {alertState.unreadCount > 99 ? "99+" : alertState.unreadCount}
              </span>
            ) : null}
          </Button>
        </div>

        <AlertsBanner alertState={alertState} onOpen={() => alertState.setDrawerOpen(true)} />

        <div className="mt-7 flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white p-1">
          {TABS.map((entry) => {
            const Icon = entry.icon;
            const active = tab === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(entry.id)}
                className={[
                  "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium studio-transition",
                  active ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:bg-workspace hover:text-ink",
                ].join(" ")}
              >
                <Icon className="size-4" aria-hidden="true" />
                {entry.label}
              </button>
            );
          })}
        </div>

        <div className="mt-6">
          {tab === "overview" ? (
            <div className="space-y-6">
              <OverviewTab />
              <AdminsManager />
              <UsersManager />
            </div>
          ) : null}
          {tab === "projects" ? <ProjectsManager /> : null}
          {tab === "ai" ? <AiModelsManager /> : null}
          {tab === "warehouse" ? <WarehouseManager /> : null}
          {tab === "social" ? (
            <div className="space-y-6">
              <PlatformsManager />
              <ContentManager />
            </div>
          ) : null}
          {tab === "payments" ? (
            <div className="space-y-6">
              <PaymentGatewaysManager />
              <SubscriptionPlansManager />
            </div>
          ) : null}
          {tab === "security" ? (
            <div className="space-y-6">
              <SecurityMonitor />
              <BlockedKeywordsManager />
            </div>
          ) : null}
          {tab === "footer" ? <FooterLegalManager /> : null}
        </div>
      </main>
      <AlertsDrawer
        open={alertState.drawerOpen}
        onClose={() => alertState.setDrawerOpen(false)}
        alertState={alertState}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Overview                                                                  */
/* -------------------------------------------------------------------------- */

function OverviewTab() {
  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAdminAction();
  const [purged, setPurged] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.admin.overview();
      setCounts(res.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load overview");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats: Array<{ label: string; value: number }> = counts
    ? [
      { label: "Users", value: counts.users },
      { label: "Projects", value: counts.projects },
      { label: "Public renders", value: counts.publicProjects },
      { label: "Social videos", value: counts.videos },
      { label: "Scheduled posts", value: counts.scheduledPosts },
      { label: "Social accounts", value: counts.socialAccounts },
      { label: "Comment logs", value: counts.comments },
      { label: "Admin entries", value: counts.adminEntries },
    ]
    : [];

  return (
    <div className="space-y-6">
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading real counts…</div>
        ) : (
          stats.map((stat) => (
            <div key={stat.label} className="studio-card p-5">
              <p className="micro-label">{stat.label}</p>
              <p className="heading-tight mt-1 text-3xl font-semibold tabular-nums text-ink">{stat.value}</p>
            </div>
          ))
        )}
      </div>
      <section className="studio-card p-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><Database className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="micro-label text-brand">Cache maintenance</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Purge Redis cache namespaces</h2>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {(["all", "gallery", "platforms", "ai"] as const).map((ns) => (
            <Button key={ns} variant="outline" size="sm" disabled={busy === ns} onClick={() => void run(ns, async () => { const r = await api.admin.purgeCache(ns); setPurged(`Purged ${r.purged} key(s) from ${r.namespace}.`); await load(); })} leftIcon={busy === ns ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}>
              Purge {ns}
            </Button>
          ))}
        </div>
        {purged ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> {purged}</p> : null}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Admin directory                                                           */
/* -------------------------------------------------------------------------- */

function AdminsManager() {
  const [admins, setAdmins] = useState<AdminEntry[]>([]);
  const [identifier, setIdentifier] = useState("");
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async () => {
    const res = await api.admin.listAdmins();
    setAdmins(res.admins);
  }, []);
  useEffect(() => { void load().catch(() => undefined); }, [load]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!identifier.trim()) return;
    void run("add", async () => {
      await api.admin.addAdmin(identifier.trim());
      setIdentifier("");
      await load();
    });
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><ShieldCheck className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="micro-label text-brand">Administrator Directory</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Add administrators</h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">Add usernames, emails, or user IDs to grant full admin access. Changes persist in the database and invalidate cached settings.</p>
        <form onSubmit={add} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} className="studio-input flex-1" placeholder="username, email or user ID" aria-label="Admin identifier" />
          <Button type="submit" variant="primary" size="md" disabled={busy === "add" || !identifier.trim()} leftIcon={<Plus className="size-4" aria-hidden="true" />}>Add admin</Button>
        </form>
      </section>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Current administrators</h2>
        <div className="studio-divider my-5" />
        {admins.length === 0 ? (
          <p className="text-sm text-ink-muted">No extra admin entries yet.</p>
        ) : (
          <div className="space-y-3">
            {admins.map((admin) => (
              <div key={admin.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-4">
                <div>
                  <p className="text-sm font-semibold text-ink">{admin.identifier}</p>
                  <p className="text-xs text-ink-muted">{admin.isRoot ? "Root administrator" : "Granted admin"}</p>
                </div>
                <Button variant="outline" size="sm" disabled={admin.isRoot || busy === admin.id} onClick={() => void run(admin.id, async () => { await api.admin.removeAdmin(admin.id); await load(); })} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Remove</Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Projects manager                                                          */
/* -------------------------------------------------------------------------- */

function ProjectsManager() {
  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async (p = page, s = search) => {
    const res = await api.admin.listProjects(p, s);
    setProjects((res as { projects: AdminProject[] }).projects);
    setTotal(res.total);
  }, [page, search]);

  useEffect(() => { void load().catch(() => undefined); }, [load]);

  const toggle = (project: AdminProject, changes: Partial<Pick<AdminProject, "isPublic" | "isFeatured">>) =>
    void run(project.id, async () => { await api.admin.updateProject(project.id, changes); await load(); });

  const remove = (project: AdminProject) => {
    if (!window.confirm(`Permanently delete "${project.name}" and its cloud files? This cannot be undone.`)) return;
    void run(project.id, async () => { await api.admin.deleteProject(project.id); await load(); });
  };

  return (
    <section className="studio-card p-6 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="micro-label text-brand">Community Renders Manager</p>
          <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Projects ({total})</h2>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setPage(1); void load(1, search); }} className="flex gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} className="studio-input h-10 w-56" placeholder="Search projects…" aria-label="Search projects" />
          <Button type="submit" variant="outline" size="md">Search</Button>
        </form>
      </div>
      <div className="studio-divider my-5" />
      {error ? <p role="alert" className="mb-3 text-sm text-danger">{error}</p> : null}
      {projects.length === 0 ? (
        <p className="text-sm text-ink-muted">No projects found.</p>
      ) : (
        <div className="space-y-3">
          {projects.map((project) => (
            <article key={project.id} className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-line bg-white">
                  {project.renderedImage || project.sourceImageUrl ? (
                    <img src={(project.renderedImage ?? project.sourceImageUrl) as string} alt="2D floor plan converted to 3D render" className="h-full w-full object-cover" />
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{project.name}</p>
                  <p className="truncate text-xs text-ink-muted">{project.user?.name ?? "Unknown"} · {project.style} · {new Date(project.createdAt).toLocaleDateString()}</p>
                  <div className="mt-1 flex gap-1.5">
                    <span className={`status-pill ${project.isPublic ? "status-pill--public" : "status-pill--private"}`}>{project.isPublic ? "Public" : "Private"}</span>
                    {project.isFeatured ? <span className="status-pill border-transparent bg-brand text-white">Featured</span> : null}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={busy === project.id} onClick={() => toggle(project, { isPublic: !project.isPublic })}>{project.isPublic ? "Make Private" : "Make Public"}</Button>
                <Button variant="outline" size="sm" disabled={busy === project.id || !project.isPublic} onClick={() => toggle(project, { isFeatured: !project.isFeatured })}>{project.isFeatured ? "Unfeature" : "Feature"}</Button>
                <Button variant="danger" size="sm" disabled={busy === project.id} onClick={() => remove(project)} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button>
              </div>
            </article>
          ))}
        </div>
      )}
      {total > 20 ? (
        <div className="mt-4 flex items-center justify-between text-sm text-ink-muted">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => { const p = page - 1; setPage(p); void load(p, search); }}>Previous</Button>
          <span>Page {page} of {Math.ceil(total / 20)}</span>
          <Button variant="outline" size="sm" disabled={page >= Math.ceil(total / 20)} onClick={() => { const p = page + 1; setPage(p); void load(p, search); }}>Next</Button>
        </div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  AI models & prompt presets                                                */
/* -------------------------------------------------------------------------- */

const EMPTY_MODEL_FORM = {
  name: "",
  provider: "custom",
  model: "",
  type: "RENDER" as "RENDER" | "VIDEO" | "TEXT",
  endpointUrl: "",
  apiKey: "",
  prompt: "Convert the 2D floor plan into a photorealistic top-down 3D architectural render with realistic furniture and studio lighting.",
  style: "*",
  priority: "10",
  dailyLimit: "100",
  isDefault: false,
};

function AiModelsManager() {
  const [presets, setPresets] = useState<AiPreset[]>([]);
  const [form, setForm] = useState<typeof EMPTY_MODEL_FORM>(EMPTY_MODEL_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async () => { setPresets((await api.admin.listPresets()).presets); }, []);
  useEffect(() => { void load().catch(() => undefined); }, [load]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run("save", async () => {
      const payload = {
        name: form.name.trim(),
        provider: form.provider.trim() || "custom",
        model: form.model.trim(),
        type: form.type,
        prompt: form.prompt.trim() || "Render the 2D floor plan as a photorealistic top-down 3D render.",
        style: form.style.trim() || "*",
        endpointUrl: form.endpointUrl.trim() || undefined,
        apiKey: form.apiKey.trim() || undefined,
        priority: Math.max(1, Math.min(999, Math.round(Number(form.priority) || 10))),
        dailyLimit: Math.max(0, Math.min(100000, Math.round(Number(form.dailyLimit) || 0))),
        isDefault: form.isDefault,
      };
      if (editingId) await api.admin.updatePreset(editingId, payload);
      else await api.admin.createPreset(payload);
      setForm(EMPTY_MODEL_FORM);
      setEditingId(null);
      await load();
    });
  };

  const startEdit = (preset: AiPreset) => {
    setEditingId(preset.id);
    setForm({
      name: preset.name,
      provider: preset.provider,
      model: preset.model,
      type: (preset.type ?? "RENDER") as "RENDER" | "VIDEO" | "TEXT",
      endpointUrl: preset.endpointUrl ?? "",
      apiKey: "",
      prompt: preset.prompt ?? EMPTY_MODEL_FORM.prompt,
      style: preset.style,
      priority: String(preset.priority ?? 10),
      dailyLimit: String(preset.dailyLimit ?? 100),
      isDefault: preset.isDefault,
    });
  };

  const resetDailyQuotas = () => {
    void run("reset", async () => {
      await api.admin.resetModelQuotas();
      await load();
    });
  };

  const renderGroup = (type: "RENDER" | "VIDEO" | "TEXT", heading: string) => {
    const list = presets.filter((preset) => (preset.type ?? "RENDER") === type);
    return (
      <div>
        <h3 className="micro-label text-ink">{heading} ({list.length})</h3>
        {list.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">None yet.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {list.map((preset) => (
              <article key={preset.id} className="rounded-xl border border-line bg-workspace p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {preset.name}{" "}
                      <span className="font-normal text-ink-muted">· {preset.model}</span>
                      {preset.isBuiltIn ? <span className="ml-2 status-pill status-pill--neutral">Pre-loaded</span> : null}
                      {preset.isDefault ? <span className="ml-2 status-pill status-pill--public">Default</span> : null}
                      {!preset.isActive ? <span className="ml-2 status-pill status-pill--private">Inactive</span> : null}
                      {preset.status === "rate_limited" ? <span className="ml-2 status-pill status-pill--danger">Rate limited</span> : null}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Provider: {preset.provider}
                      {preset.endpointUrl ? ` · ${preset.endpointUrl}` : ""}
                      {preset.hasApiKey ? " · API key set" : ""}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Quota: {preset.requestsToday} / {preset.dailyLimit === 0 ? "∞" : preset.dailyLimit} today · priority {preset.priority}
                    </p>
                    {preset.prompt ? <p className="mt-1 line-clamp-2 text-xs text-ink-faint">{preset.prompt}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => startEdit(preset)}>Edit</Button>
                    <Button variant="outline" size="sm" disabled={busy === preset.id} onClick={() => void run(preset.id, async () => { await api.admin.updatePreset(preset.id, { isActive: !preset.isActive }); await load(); })}>{preset.isActive ? "Deactivate" : "Activate"}</Button>
                    <Button variant="danger" size="sm" disabled={busy === preset.id} onClick={() => { if (window.confirm("Delete this model?")) void run(preset.id, async () => { await api.admin.deletePreset(preset.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><Bot className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="micro-label text-brand">AI Render &amp; Video Models</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Pre-loaded models</h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
          Working models out of the box for 3D render and video generation. Add your own below.
        </p>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {renderGroup("RENDER", "3D Render models")}
          {renderGroup("VIDEO", "Video generation models")}
          {renderGroup("TEXT", "Prompt & comment models")}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" disabled={busy === "reset"} onClick={resetDailyQuotas} leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}>
            Reset daily quotas
          </Button>
          <span className="text-xs text-ink-muted">Models auto-reset every day at 00:00 UTC; the router fails over on 429.</span>
        </div>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">{editingId ? "Edit AI model" : "+ Add My Own AI Model"}</h2>
        <form onSubmit={save} className="mt-5 grid gap-4 lg:grid-cols-2">
          <div><label htmlFor="model-name" className="micro-label block">Model name</label><input id="model-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="studio-input mt-1.5" placeholder="My Render Model" required /></div>
          <div><label htmlFor="model-type" className="micro-label block">Type</label><select id="model-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as "RENDER" | "VIDEO" | "TEXT" })} className="studio-input mt-1.5"><option value="RENDER">3D Render</option><option value="VIDEO">Video Generation</option><option value="TEXT">Prompt &amp; Comment (Text)</option></select></div>
          <div><label htmlFor="model-provider" className="micro-label block">Provider</label><input id="model-provider" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} className="studio-input mt-1.5" placeholder="gemini / openai / custom" /></div>
          <div><label htmlFor="model-id" className="micro-label block">Model identifier</label><input id="model-id" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className="studio-input mt-1.5" placeholder="gemini-2.5-flash-image-preview" required /></div>
          <div className="lg:col-span-2"><label htmlFor="model-endpoint" className="micro-label block">Provider / Endpoint URL</label><input id="model-endpoint" value={form.endpointUrl} onChange={(e) => setForm({ ...form, endpointUrl: e.target.value })} className="studio-input mt-1.5" placeholder="https://api.example.com/v1/generate" /></div>
          <div><label htmlFor="model-key" className="micro-label block">API Key {editingId ? "(leave blank to keep)" : "(optional)"}</label><input id="model-key" type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} className="studio-input mt-1.5" autoComplete="off" placeholder="sk-…" /></div>
          <div><label htmlFor="model-style" className="micro-label block">Style (* = all)</label><input id="model-style" value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })} className="studio-input mt-1.5" /></div>
          <div><label htmlFor="model-priority" className="micro-label block">Priority (1 = tried first)</label><input id="model-priority" type="number" min={1} max={999} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="studio-input mt-1.5 tabular-nums" /></div>
          <div><label htmlFor="model-daily-limit" className="micro-label block">Daily quota limit (0 = unlimited)</label><input id="model-daily-limit" type="number" min={0} max={100000} value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })} className="studio-input mt-1.5 tabular-nums" /></div>
          <div className="lg:col-span-2"><label htmlFor="model-prompt" className="micro-label block">Prompt / instruction</label><textarea id="model-prompt" value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} rows={3} className="studio-input mt-1.5 font-mono text-xs" /></div>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} className="size-4 accent-brand" /> Mark as default</label>
          <div className="flex gap-2 lg:col-span-2">
            <Button type="submit" variant="primary" size="md" disabled={busy === "save"} leftIcon={<Save className="size-4" aria-hidden="true" />}>{editingId ? "Update model" : "Add model"}</Button>
            {editingId ? <Button variant="outline" size="md" onClick={() => { setEditingId(null); setForm(EMPTY_MODEL_FORM); }}>Cancel</Button> : null}
          </div>
        </form>
      </section>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Platforms manager                                                         */
/* -------------------------------------------------------------------------- */

function PlatformsManager() {
  const [platforms, setPlatforms] = useState<AdminPlatform[]>([]);
  const [draft, setDraft] = useState({ slug: "", name: "", brandColor: "#5B4FE9", connectionMode: "BEARER_TOKEN" as AdminPlatform["connectionMode"], publishEndpoint: "", commentEndpoint: "", webhookUrl: "" });
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async () => { setPlatforms((await api.admin.listPlatforms()).platforms); }, []);
  useEffect(() => { void load().catch(() => undefined); }, [load]);

  const create = (event: FormEvent) => {
    event.preventDefault();
    void run("create", async () => {
      await api.admin.createPlatform(draft);
      setDraft({ slug: "", name: "", brandColor: "#5B4FE9", connectionMode: "BEARER_TOKEN", publishEndpoint: "", commentEndpoint: "", webhookUrl: "" });
      await load();
    });
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <p className="micro-label text-brand">Social Platforms Manager</p>
        <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Add a custom platform</h2>
        <form onSubmit={create} className="mt-5 grid gap-4 lg:grid-cols-2">
          <div><label htmlFor="plat-slug" className="micro-label block">Slug (e.g. LINKEDIN)</label><input id="plat-slug" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} className="studio-input mt-1.5" required /></div>
          <div><label htmlFor="plat-name" className="micro-label block">Name</label><input id="plat-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="studio-input mt-1.5" required /></div>
          <div><label htmlFor="plat-mode" className="micro-label block">Connection mode</label><select id="plat-mode" value={draft.connectionMode} onChange={(e) => setDraft({ ...draft, connectionMode: e.target.value as AdminPlatform["connectionMode"] })} className="studio-input mt-1.5"><option value="BEARER_TOKEN">Bearer token + endpoints</option><option value="WEBHOOK">Webhook URL</option><option value="OAUTH">OAuth 2.0</option></select></div>
          <div><label htmlFor="plat-color" className="micro-label block">Brand color</label><input id="plat-color" value={draft.brandColor} onChange={(e) => setDraft({ ...draft, brandColor: e.target.value })} className="studio-input mt-1.5" /></div>
          <div><label htmlFor="plat-pub" className="micro-label block">Publish endpoint</label><input id="plat-pub" value={draft.publishEndpoint} onChange={(e) => setDraft({ ...draft, publishEndpoint: e.target.value })} className="studio-input mt-1.5" placeholder="https://api.example.com/publish" /></div>
          <div><label htmlFor="plat-comment" className="micro-label block">Comment endpoint</label><input id="plat-comment" value={draft.commentEndpoint} onChange={(e) => setDraft({ ...draft, commentEndpoint: e.target.value })} className="studio-input mt-1.5" placeholder="https://api.example.com/comments" /></div>
          <div className="lg:col-span-2"><label htmlFor="plat-hook" className="micro-label block">Webhook URL</label><input id="plat-hook" value={draft.webhookUrl} onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })} className="studio-input mt-1.5" placeholder="https://hooks.make.com/..." /></div>
          <div className="lg:col-span-2"><Button type="submit" variant="primary" size="md" disabled={busy === "create"} leftIcon={<Plus className="size-4" aria-hidden="true" />}>Add platform</Button></div>
        </form>
      </section>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Platforms ({platforms.length})</h2>
        <div className="studio-divider my-5" />
        <div className="space-y-3">
          {platforms.map((platform) => (
            <div key={platform.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex size-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: platform.brandColor }}><Film className="size-4" aria-hidden="true" /></span>
                <div>
                  <p className="text-sm font-semibold text-ink">{platform.name} <span className="font-normal text-ink-muted">· {platform.slug}</span></p>
                  <p className="text-xs text-ink-muted">{platform.isBuiltIn ? "Built-in" : "Custom"} · {platform.connectionMode} · {platform.enabled ? "Enabled" : "Disabled"}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={busy === platform.id} onClick={() => void run(platform.id, async () => { await api.admin.updatePlatform(platform.id, { enabled: !platform.enabled }); await load(); })}>{platform.enabled ? "Pause" : "Enable"}</Button>
                {!platform.isBuiltIn ? <Button variant="danger" size="sm" disabled={busy === platform.id} onClick={() => { if (window.confirm(`Delete platform "${platform.name}"?`)) void run(platform.id, async () => { await api.admin.deletePlatform(platform.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button> : null}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Content manager (videos, posts, comments)                                 */
/* -------------------------------------------------------------------------- */

function ContentManager() {
  const [videos, setVideos] = useState<AdminVideo[]>([]);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [sub, setSub] = useState<"videos" | "posts" | "comments">("videos");
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async () => {
    const [v, p, c] = await Promise.all([api.admin.listVideos(), api.admin.listPosts(), api.admin.listComments()]);
    setVideos((v as { videos: AdminVideo[] }).videos);
    setPosts((p as { posts: AdminPost[] }).posts);
    setComments((c as { comments: AdminComment[] }).comments);
  }, []);
  useEffect(() => { void load().catch(() => undefined); }, [load]);

  return (
    <section className="studio-card p-6 sm:p-8">
      <p className="micro-label text-brand">Social Content Manager</p>
      <div className="mt-3 flex gap-1 rounded-lg border border-line bg-workspace p-1 w-fit">
        {(["videos", "posts", "comments"] as const).map((id) => (
          <button key={id} type="button" onClick={() => setSub(id)} className={["h-8 rounded-md px-3 text-xs font-semibold capitalize studio-transition", sub === id ? "bg-white text-ink shadow-sm" : "text-ink-muted"].join(" ")}>{id}</button>
        ))}
      </div>
      <div className="studio-divider my-5" />
      {error ? <p role="alert" className="mb-3 text-sm text-danger">{error}</p> : null}
      {sub === "videos" ? (
        videos.length === 0 ? <p className="text-sm text-ink-muted">No videos.</p> : <div className="space-y-2">{videos.map((v) => (
          <div key={v.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-3">
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{v.title}</p><p className="text-xs text-ink-muted">{v.status} · {v.user?.email ?? "unknown"}</p></div>
            <div className="flex gap-2">{v.videoUrl ? <a href={v.videoUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand self-center">Open</a> : null}<Button variant="danger" size="sm" disabled={busy === v.id} onClick={() => { if (window.confirm("Delete this video and its file?")) void run(v.id, async () => { await api.admin.deleteVideo(v.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button></div>
          </div>
        ))}</div>
      ) : null}
      {sub === "posts" ? (
        posts.length === 0 ? <p className="text-sm text-ink-muted">No posts.</p> : <div className="space-y-2">{posts.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-3">
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{p.platform} · {p.status}</p><p className="truncate text-xs text-ink-muted">{p.caption}</p></div>
            <div className="flex gap-2">
              {p.status === "QUEUED" || p.status === "PENDING_APPROVAL" ? <Button variant="outline" size="sm" disabled={busy === p.id} onClick={() => void run(p.id, async () => { await api.admin.updatePost(p.id, "CANCELLED"); await load(); })}>Pause</Button> : null}
              <Button variant="danger" size="sm" disabled={busy === p.id} onClick={() => { if (window.confirm("Delete this scheduled post?")) void run(p.id, async () => { await api.admin.deletePost(p.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button>
            </div>
          </div>
        ))}</div>
      ) : null}
      {sub === "comments" ? (
        comments.length === 0 ? <p className="text-sm text-ink-muted">No comments.</p> : <div className="space-y-2">{comments.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-workspace p-3">
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{c.authorName ?? "Viewer"} · {c.classification ?? "OTHER"}</p><p className="truncate text-xs text-ink-muted">{c.text}</p></div>
            <Button variant="danger" size="sm" disabled={busy === c.id} onClick={() => { if (window.confirm("Delete this comment log?")) void run(c.id, async () => { await api.admin.deleteComment(c.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button>
          </div>
        ))}</div>
      ) : null}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Users & data governance                                                   */
/* -------------------------------------------------------------------------- */

function UsersManager() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async (s = search) => { const res = await api.admin.listUsers(1, s); setUsers((res as { users: AdminUser[] }).users); }, [search]);
  useEffect(() => { void load().catch(() => undefined); }, [load]);

  return (
    <section className="studio-card p-6 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="micro-label text-brand">Users &amp; Data Governance</p>
          <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Registered accounts ({users.length})</h2>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void load(search); }} className="flex gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} className="studio-input h-10 w-56" placeholder="Search users…" aria-label="Search users" />
          <Button type="submit" variant="outline" size="md">Search</Button>
        </form>
      </div>
      <div className="studio-divider my-5" />
      {error ? <p role="alert" className="mb-3 text-sm text-danger">{error}</p> : null}
      {users.length === 0 ? <p className="text-sm text-ink-muted">No registered accounts yet.</p> : (
        <div className="space-y-3">
          {users.map((u) => (
            <article key={u.id} className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{u.name} <span className="font-normal text-ink-muted">@{u.username}</span></p>
                <p className="truncate text-xs text-ink-muted">{u.email} · {u.role} · {u.status} · {u._count?.projects ?? 0} project(s)</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={busy === u.id} onClick={() => void run(u.id, async () => { await api.admin.updateUser(u.id, { status: u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }); await load(); })}>{u.status === "ACTIVE" ? "Suspend" : "Unsuspend"}</Button>
                <Button variant="outline" size="sm" disabled={busy === u.id} onClick={() => void run(u.id, async () => { await api.admin.updateUser(u.id, { role: u.role === "ADMIN" ? "USER" : "ADMIN" }); await load(); })}>{u.role === "ADMIN" ? "Demote" : "Make Admin"}</Button>
                <Button variant="danger" size="sm" disabled={busy === u.id} onClick={() => { if (window.confirm(`Permanently delete ${u.email} and all their data and files?`)) void run(u.id, async () => { await api.admin.deleteUser(u.id); await load(); }); }} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete data</Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Footer & Legal manager (brand, business details, links, legal policies)   */
/* -------------------------------------------------------------------------- */

function FooterLegalManager() {
  const [settings, setSettings] = useState<ApiSiteSettings | null>(null);
  const [links, setLinks] = useState<ApiFooterLink[]>([]);
  const [policies, setPolicies] = useState<ApiLegalPolicies>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.admin.getSiteSettings();
    setSettings(res.settings);
    setLinks(res.settings.footerLinks);
    setPolicies(res.settings.legalPolicies ?? {});
  }, []);

  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : "Unable to load site settings"));
  }, [load]);

  if (!settings) {
    return (
      <div className="flex items-center gap-2 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading footer settings…
      </div>
    );
  }

  const update = (patch: Partial<ApiSiteSettings>) => setSettings({ ...settings, ...patch });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await api.admin.saveSiteSettings({
        brandTitle: settings.brandTitle,
        tagline: settings.tagline,
        businessName: settings.businessName,
        address: settings.address,
        registrationId: settings.registrationId,
        supportEmail: settings.supportEmail,
        copyrightLine: settings.copyrightLine,
        adminAlertEmail: settings.adminAlertEmail ?? "",
        footerLinks: links,
        legalPolicies: policies,
      });
      setSettings(res.settings);
      setLinks(res.settings.footerLinks);
      setPolicies(res.settings.legalPolicies ?? {});
      setSaved(true);
      // Push the new settings to any visible footer immediately.
      window.dispatchEvent(new CustomEvent("panda-draft:site-settings", { detail: res.settings }));
      try {
        window.localStorage.setItem("panda_draft_site_settings_v1", JSON.stringify(res.settings));
      } catch {
        // ignore storage failures
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save settings");
    } finally {
      setIsSaving(false);
    }
  };

  const updateLink = (index: number, patch: Partial<ApiFooterLink>) => {
    setLinks((current) => current.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  };

  return (
    <form onSubmit={save} className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <p className="micro-label text-brand">Footer &amp; Site Settings</p>
        <h2 className="heading-tight mt-1 text-lg font-semibold text-ink">Brand &amp; business details</h2>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="site-brand-title" className="micro-label block">Brand title</label>
            <input id="site-brand-title" value={settings.brandTitle} onChange={(e) => update({ brandTitle: e.target.value })} className="studio-input mt-1.5" required />
          </div>
          <div>
            <label htmlFor="site-business-name" className="micro-label block">Registered business name</label>
            <input id="site-business-name" value={settings.businessName} onChange={(e) => update({ businessName: e.target.value })} className="studio-input mt-1.5" required />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="site-tagline" className="micro-label block">Tagline / description</label>
            <textarea id="site-tagline" value={settings.tagline} onChange={(e) => update({ tagline: e.target.value })} rows={2} className="studio-input mt-1.5" />
          </div>
          <div>
            <label htmlFor="site-address" className="micro-label block">Physical address</label>
            <input id="site-address" value={settings.address} onChange={(e) => update({ address: e.target.value })} className="studio-input mt-1.5" placeholder="221B Baker Street, London" />
          </div>
          <div>
            <label htmlFor="site-registration" className="micro-label block">Registration / Tax ID</label>
            <input id="site-registration" value={settings.registrationId} onChange={(e) => update({ registrationId: e.target.value })} className="studio-input mt-1.5" placeholder="VAT / company number" />
          </div>
          <div>
            <label htmlFor="site-support-email" className="micro-label block">Support email</label>
            <input id="site-support-email" type="email" value={settings.supportEmail} onChange={(e) => update({ supportEmail: e.target.value })} className="studio-input mt-1.5" required />
          </div>
          <div>
            <label htmlFor="site-copyright" className="micro-label block">Copyright line (use {"{year}"})</label>
            <input id="site-copyright" value={settings.copyrightLine} onChange={(e) => update({ copyrightLine: e.target.value })} className="studio-input mt-1.5" placeholder="© {year} Panda Draft. All rights reserved." />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="site-admin-alert-email" className="micro-label block">Admin Alert Email</label>
            <input
              id="site-admin-alert-email"
              type="email"
              value={settings.adminAlertEmail ?? ""}
              onChange={(e) => update({ adminAlertEmail: e.target.value })}
              className="studio-input mt-1.5"
              placeholder="alerts@yourdomain.com"
            />
            <p className="mt-1.5 text-xs leading-5 text-ink-muted">
              Receives an email whenever every AI model hits its daily limit, when Manual mode is switched on, or when a platform token expires. Leave blank to use <code className="rounded bg-workspace px-1 text-[11px]">ADMIN_ALERT_EMAIL</code> from <code className="rounded bg-workspace px-1 text-[11px]">.env</code>.
            </p>
          </div>
        </div>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Footer links</h2>
        <div className="studio-divider my-5" />
        <div className="space-y-3">
          {links.map((link, index) => (
            <div key={index} className="flex flex-col gap-2 rounded-xl border border-line bg-workspace p-3 sm:flex-row sm:items-center">
              <input value={link.label} onChange={(e) => updateLink(index, { label: e.target.value })} className="studio-input sm:w-48" placeholder="Label" aria-label={`Link ${index + 1} label`} />
              <input value={link.href} onChange={(e) => updateLink(index, { href: e.target.value })} className="studio-input flex-1" placeholder="/community or https://…" aria-label={`Link ${index + 1} URL`} />
              <Button variant="outline" size="sm" onClick={() => setLinks((current) => current.filter((_, i) => i !== index))} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Remove</Button>
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" className="mt-4" onClick={() => setLinks((current) => [...current, { label: "", href: "" }])} leftIcon={<Plus className="size-4" aria-hidden="true" />}>Add link</Button>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">Legal policies</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">Optional short overrides shown at the top of each legal page. Leave blank to keep the built-in policy.</p>
        <div className="studio-divider my-5" />
        <div className="grid gap-5 lg:grid-cols-2">
          {([
            { key: "privacy", label: "Privacy Policy" },
            { key: "terms", label: "Terms of Service" },
            { key: "refund", label: "Refund & Cancellation" },
            { key: "cookies", label: "Cookie Policy" },
          ] as const).map((entry) => (
            <div key={entry.key}>
              <label htmlFor={`policy-${entry.key}`} className="micro-label block">{entry.label}</label>
              <textarea
                id={`policy-${entry.key}`}
                value={policies[entry.key] ?? ""}
                onChange={(e) => setPolicies({ ...policies, [entry.key]: e.target.value })}
                rows={4}
                className="studio-input mt-1.5 text-xs leading-5"
                placeholder={`Override text for ${entry.label}…`}
              />
            </div>
          ))}
        </div>
      </section>

      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" size="md" disabled={isSaving} leftIcon={isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}>
          {isSaving ? "Saving…" : "Save footer settings"}
        </Button>
        {saved ? <span className="inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> Footer updated across the site</span> : null}
      </div>
    </form>
  );
}


/* -------------------------------------------------------------------------- */
/*  Payment gateways — direct-payout merchant credentials (admin-controlled)  */
/* -------------------------------------------------------------------------- */

const PROVIDER_META: Record<PaymentGatewayProvider, { label: string; badge: string; slug: string }> = {
  PAYSTACK: { label: "Paystack", badge: "Card + M-Pesa (Kenya)", slug: "PAYSTACK" },
  MPESA: { label: "M-Pesa Daraja STK Push", badge: "Shortcode / Paybill / Till", slug: "MPESA" },
  PAYPAL: { label: "PayPal", badge: "Client ID / Secret / Webhook ID", slug: "PAYPAL" },
  CUSTOM: { label: "Custom Payment Gateway", badge: "Any provider", slug: "" },
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard API may be unavailable (non-secure context) — fallback below.
      const el = document.createElement("textarea");
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="mt-3 rounded-lg border border-line bg-workspace p-3">
      <p className="micro-label">{label}</p>
      <div className="mt-1.5 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1.5 text-[11px] text-ink">{value}</code>
        <Button variant="outline" size="sm" onClick={() => void copy()} leftIcon={copied ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

function PaymentGatewaysManager() {
  const [gateways, setGateways] = useState<AdminPaymentGateway[]>([]);
  const [loading, setLoading] = useState(true);
  const { busy, error, run } = useAdminAction();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    provider: "CUSTOM" as PaymentGatewayProvider,
    slug: "",
    description: "",
    currency: "KES" as "KES" | "USD",
    mode: "sandbox" as "sandbox" | "live",
    isActive: true,
    publicKey: "",
    secretKey: "",
    mpesaConsumerKey: "",
    mpesaConsumerSecret: "",
    mpesaPasskey: "",
    mpesaShortcode: "",
    mpesaAccountType: "till" as "till" | "paybill",
    paypalClientId: "",
    paypalSecret: "",
    paypalWebhookId: "",
    webhookSecret: "",
    paymentLink: "",
  });

  const load = useCallback(async () => {
    const res = await api.admin.listGateways();
    setGateways(res.gateways);
  }, []);
  useEffect(() => {
    void load()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [load]);

  const resetForm = () => {
    setForm({
      name: "",
      provider: "CUSTOM",
      slug: "",
      description: "",
      currency: "KES",
      mode: "sandbox",
      isActive: true,
      publicKey: "",
      secretKey: "",
      mpesaConsumerKey: "",
      mpesaConsumerSecret: "",
      mpesaPasskey: "",
      mpesaShortcode: "",
      mpesaAccountType: "till",
      paypalClientId: "",
      paypalSecret: "",
      paypalWebhookId: "",
      webhookSecret: "",
      paymentLink: "",
    });
    setEditingId(null);
  };

  const startEdit = (gateway: AdminPaymentGateway) => {
    setEditingId(gateway.id);
    setShowForm(true);
    setForm({
      name: gateway.name,
      provider: gateway.provider as PaymentGatewayProvider,
      slug: gateway.slug,
      description: gateway.description,
      currency: gateway.currency === "USD" ? "USD" : "KES",
      mode: gateway.mode === "live" ? "live" : "sandbox",
      isActive: gateway.isActive,
      publicKey: gateway.publicKey ?? "",
      secretKey: "",
      mpesaConsumerKey: gateway.mpesaConsumerKey ?? "",
      mpesaConsumerSecret: "",
      mpesaPasskey: "",
      mpesaShortcode: gateway.mpesaShortcode ?? "",
      mpesaAccountType: gateway.mpesaAccountType === "paybill" ? "paybill" : "till",
      paypalClientId: gateway.paypalClientId ?? "",
      paypalSecret: "",
      paypalWebhookId: gateway.paypalWebhookId ?? "",
      webhookSecret: "",
      paymentLink: gateway.paymentLink ?? "",
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    void run("save-gateway", async () => {
      const input: PaymentGatewayInput = {
        name: form.name.trim(),
        provider: form.provider,
        slug: form.slug.trim() || undefined,
        description: form.description.trim(),
        currency: form.currency,
        mode: form.mode,
        isActive: form.isActive,
        publicKey: form.publicKey.trim(),
        ...(form.secretKey.trim() ? { secretKey: form.secretKey.trim() } : {}),
        mpesaConsumerKey: form.mpesaConsumerKey.trim(),
        ...(form.mpesaConsumerSecret.trim() ? { mpesaConsumerSecret: form.mpesaConsumerSecret.trim() } : {}),
        ...(form.mpesaPasskey.trim() ? { mpesaPasskey: form.mpesaPasskey.trim() } : {}),
        mpesaShortcode: form.mpesaShortcode.trim(),
        mpesaAccountType: form.mpesaAccountType,
        paypalClientId: form.paypalClientId.trim(),
        ...(form.paypalSecret.trim() ? { paypalSecret: form.paypalSecret.trim() } : {}),
        paypalWebhookId: form.paypalWebhookId.trim(),
        ...(form.webhookSecret.trim() ? { webhookSecret: form.webhookSecret.trim() } : {}),
        paymentLink: form.paymentLink.trim(),
      };
      if (editingId) {
        await api.admin.updateGateway(editingId, input);
        setNotice("Payment gateway updated.");
      } else {
        await api.admin.createGateway(input);
        setNotice("Payment gateway added.");
      }
      resetForm();
      setShowForm(false);
      await load();
    });
  };

  const remove = (id: string) => {
    void run(`delete-${id}`, async () => {
      await api.admin.deleteGateway(id);
      setNotice("Payment gateway deleted.");
      await load();
    });
  };

  const toggleActive = (gateway: AdminPaymentGateway) => {
    void run(`toggle-${gateway.id}`, async () => {
      await api.admin.updateGateway(gateway.id, { isActive: !gateway.isActive });
      await load();
    });
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><CreditCard className="size-5" aria-hidden="true" /></span>
            <div>
              <p className="micro-label text-brand">Direct-Payout Payment Gateways</p>
              <h2 className="heading-tight text-lg font-semibold text-ink">Owner-controlled checkout</h2>
            </div>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              resetForm();
              setShowForm((v) => !v);
            }}
            leftIcon={<Plus className="size-4" aria-hidden="true" />}
          >
            {showForm ? "Close form" : "Add Custom Payment Gateway"}
          </Button>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
          Customer payments go straight into the owner&apos;s accounts — Paystack, M-Pesa Daraja STK Push and PayPal are pre-seeded, plus any custom provider. Secret keys are encrypted with AES-256-GCM and never returned to the browser.
        </p>
        {notice ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> {notice}</p> : null}
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}

        {showForm ? (
          <form onSubmit={submit} className="mt-6 rounded-xl border border-line bg-workspace p-5">
            <h3 className="heading-tight text-base font-semibold text-ink">{editingId ? "Edit payment gateway" : "Add custom payment gateway"}</h3>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="gw-provider" className="micro-label block">Provider</label>
                <select id="gw-provider" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value as PaymentGatewayProvider })} className="studio-input mt-1.5" disabled={Boolean(editingId)}>
                  <option value="CUSTOM">Custom Payment Gateway</option>
                  <option value="PAYSTACK">Paystack</option>
                  <option value="MPESA">M-Pesa Daraja STK Push</option>
                  <option value="PAYPAL">PayPal</option>
                </select>
              </div>
              <div>
                <label htmlFor="gw-name" className="micro-label block">Gateway Name</label>
                <input id="gw-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="studio-input mt-1.5" placeholder="e.g. Flutterwave" required />
              </div>
              <div>
                <label htmlFor="gw-slug" className="micro-label block">Provider Slug (webhook path)</label>
                <input id="gw-slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} className="studio-input mt-1.5" placeholder="FLUTTERWAVE" disabled={Boolean(editingId)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gw-currency" className="micro-label block">Currency</label>
                  <select id="gw-currency" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as "KES" | "USD" })} className="studio-input mt-1.5">
                    <option value="KES">KES</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="gw-mode" className="micro-label block">Mode</label>
                  <select id="gw-mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as "sandbox" | "live" })} className="studio-input mt-1.5">
                    <option value="sandbox">Sandbox</option>
                    <option value="live">Live</option>
                  </select>
                </div>
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="gw-description" className="micro-label block">Description</label>
                <input id="gw-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="studio-input mt-1.5" placeholder="Shown to customers on the pricing page" />
              </div>

              {form.provider === "PAYSTACK" ? (
                <>
                  <div>
                    <label htmlFor="gw-pub" className="micro-label block">Public Key</label>
                    <input id="gw-pub" value={form.publicKey} onChange={(e) => setForm({ ...form, publicKey: e.target.value })} className="studio-input mt-1.5" placeholder="pk_test_…" />
                  </div>
                  <div>
                    <label htmlFor="gw-secret" className="micro-label block">Secret Key (AES-256-GCM)</label>
                    <input id="gw-secret" type="password" value={form.secretKey} onChange={(e) => setForm({ ...form, secretKey: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored key" : "sk_test_…"} autoComplete="new-password" />
                  </div>
                </>
              ) : null}

              {form.provider === "MPESA" ? (
                <>
                  <div>
                    <label htmlFor="gw-mpesa-key" className="micro-label block">Consumer Key</label>
                    <input id="gw-mpesa-key" value={form.mpesaConsumerKey} onChange={(e) => setForm({ ...form, mpesaConsumerKey: e.target.value })} className="studio-input mt-1.5" />
                  </div>
                  <div>
                    <label htmlFor="gw-mpesa-secret" className="micro-label block">Consumer Secret (encrypted)</label>
                    <input id="gw-mpesa-secret" type="password" value={form.mpesaConsumerSecret} onChange={(e) => setForm({ ...form, mpesaConsumerSecret: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored secret" : ""} autoComplete="new-password" />
                  </div>
                  <div>
                    <label htmlFor="gw-mpesa-passkey" className="micro-label block">Passkey (encrypted)</label>
                    <input id="gw-mpesa-passkey" type="password" value={form.mpesaPasskey} onChange={(e) => setForm({ ...form, mpesaPasskey: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored passkey" : ""} autoComplete="new-password" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="gw-mpesa-shortcode" className="micro-label block">Shortcode / Paybill / Till</label>
                      <input id="gw-mpesa-shortcode" value={form.mpesaShortcode} onChange={(e) => setForm({ ...form, mpesaShortcode: e.target.value })} className="studio-input mt-1.5" placeholder="174379" />
                    </div>
                    <div>
                      <label htmlFor="gw-mpesa-type" className="micro-label block">Account Type</label>
                      <select id="gw-mpesa-type" value={form.mpesaAccountType} onChange={(e) => setForm({ ...form, mpesaAccountType: e.target.value as "till" | "paybill" })} className="studio-input mt-1.5">
                        <option value="till">Till</option>
                        <option value="paybill">Paybill</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : null}

              {form.provider === "PAYPAL" ? (
                <>
                  <div>
                    <label htmlFor="gw-paypal-id" className="micro-label block">Client ID</label>
                    <input id="gw-paypal-id" value={form.paypalClientId} onChange={(e) => setForm({ ...form, paypalClientId: e.target.value })} className="studio-input mt-1.5" />
                  </div>
                  <div>
                    <label htmlFor="gw-paypal-secret" className="micro-label block">Client Secret (encrypted)</label>
                    <input id="gw-paypal-secret" type="password" value={form.paypalSecret} onChange={(e) => setForm({ ...form, paypalSecret: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored secret" : ""} autoComplete="new-password" />
                  </div>
                  <div>
                    <label htmlFor="gw-paypal-hook" className="micro-label block">Webhook ID</label>
                    <input id="gw-paypal-hook" value={form.paypalWebhookId} onChange={(e) => setForm({ ...form, paypalWebhookId: e.target.value })} className="studio-input mt-1.5" />
                  </div>
                </>
              ) : null}

              {form.provider === "CUSTOM" ? (
                <>
                  <div>
                    <label htmlFor="gw-custom-pub" className="micro-label block">Public Key</label>
                    <input id="gw-custom-pub" value={form.publicKey} onChange={(e) => setForm({ ...form, publicKey: e.target.value })} className="studio-input mt-1.5" />
                  </div>
                  <div>
                    <label htmlFor="gw-custom-secret" className="micro-label block">Secret Key (AES-256-GCM)</label>
                    <input id="gw-custom-secret" type="password" value={form.secretKey} onChange={(e) => setForm({ ...form, secretKey: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored secret" : ""} autoComplete="new-password" />
                  </div>
                  <div>
                    <label htmlFor="gw-webhook-secret" className="micro-label block">Webhook Secret (encrypted)</label>
                    <input id="gw-webhook-secret" type="password" value={form.webhookSecret} onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })} className="studio-input mt-1.5" placeholder={editingId ? "Leave blank to keep stored secret" : ""} autoComplete="new-password" />
                  </div>
                  <div>
                    <label htmlFor="gw-link" className="micro-label block">Payment Link (optional)</label>
                    <input id="gw-link" value={form.paymentLink} onChange={(e) => setForm({ ...form, paymentLink: e.target.value })} className="studio-input mt-1.5" placeholder="https://pay.example.com/checkout" />
                  </div>
                </>
              ) : null}

              <div className="lg:col-span-2 flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="size-4 accent-brand" />
                  Active (visible on /pricing)
                </label>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="md" disabled={busy === "save-gateway"} leftIcon={busy === "save-gateway" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}>
                {editingId ? "Save changes" : "Add gateway"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading payment gateways…</div>
      ) : gateways.length === 0 ? (
        <p className="text-sm text-ink-muted">No payment gateways configured yet.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {gateways.map((gateway) => (
            <section key={gateway.id} className="studio-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-ink">{gateway.name}</p>
                    <span className={["status-pill", gateway.isActive ? "border-success/30 bg-success/10 text-success" : "border-line bg-workspace text-ink-muted"].join(" ")}>
                      {gateway.isActive ? "Active" : "Inactive"}
                    </span>
                    <span className="status-pill border-line bg-workspace text-ink-muted">{gateway.currency}</span>
                    <span className="status-pill border-line bg-workspace text-ink-muted">{gateway.mode === "live" ? "Live" : "Sandbox"}</span>
                    {gateway.isBuiltIn ? <span className="status-pill border-line bg-workspace text-ink-muted">Pre-seeded</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{gateway.description || PROVIDER_META[gateway.provider as PaymentGatewayProvider]?.badge || "Payment provider"}</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => startEdit(gateway)}>Edit</Button>
                  <Button variant="outline" size="sm" disabled={busy === `toggle-${gateway.id}`} onClick={() => toggleActive(gateway)}>
                    {gateway.isActive ? "Disable" : "Enable"}
                  </Button>
                  <Button variant="outline" size="sm" disabled={gateway.isBuiltIn || busy === `delete-${gateway.id}`} onClick={() => remove(gateway.id)} leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}>
                    Delete
                  </Button>
                </div>
              </div>
              <CopyField label="Webhook Callback URL" value={gateway.webhookUrl} />
              <ul className="mt-3 space-y-1 text-[11px] text-ink-muted">
                {gateway.provider === "PAYSTACK" ? (
                  <>
                    <li>Public key: {gateway.publicKey ? "configured" : "missing"}</li>
                    <li>Secret key: {gateway.hasSecretKey ? "stored (encrypted)" : "missing"}</li>
                  </>
                ) : null}
                {gateway.provider === "MPESA" ? (
                  <>
                    <li>Shortcode: {gateway.mpesaShortcode || "missing"} ({gateway.mpesaAccountType})</li>
                    <li>Consumer secret: {gateway.hasMpesaConsumerSecret ? "stored (encrypted)" : "missing"} · Passkey: {gateway.hasMpesaPasskey ? "stored (encrypted)" : "missing"}</li>
                  </>
                ) : null}
                {gateway.provider === "PAYPAL" ? (
                  <>
                    <li>Client ID: {gateway.paypalClientId ? "configured" : "missing"}</li>
                    <li>Client secret: {gateway.hasPaypalSecret ? "stored (encrypted)" : "missing"} · Webhook ID: {gateway.paypalWebhookId ? "configured" : "missing"}</li>
                  </>
                ) : null}
                {gateway.provider === "CUSTOM" ? (
                  <>
                    <li>Secret key: {gateway.hasSecretKey ? "stored (encrypted)" : "missing"} · Webhook secret: {gateway.hasWebhookSecret ? "stored (encrypted)" : "missing"}</li>
                    {gateway.paymentLink ? <li>Payment link: configured</li> : null}
                  </>
                ) : null}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Subscription plans — Free Starter seeded + unlimited paid plans            */
/* -------------------------------------------------------------------------- */

const EMPTY_PLAN: SubscriptionPlanInput = {
  name: "",
  description: "",
  priceKes: 0,
  priceUsd: 0,
  interval: "monthly",
  renderCreditsLimit: 0,
  featureMechanicLab: false,
  featureHouseDirector: false,
  featureSocialPosting: false,
  feature4kExport: false,
  isActive: true,
};

function SubscriptionPlansManager() {
  const [plans, setPlans] = useState<AdminSubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const { busy, error, run } = useAdminAction();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SubscriptionPlanInput>(EMPTY_PLAN);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.admin.listPlans();
    setPlans(res.plans);
  }, []);
  useEffect(() => {
    void load()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [load]);

  const resetForm = () => {
    setForm(EMPTY_PLAN);
    setEditingId(null);
  };

  const startEdit = (plan: AdminSubscriptionPlan) => {
    setEditingId(plan.id);
    setShowForm(true);
    setForm({
      name: plan.name,
      description: plan.description,
      priceKes: plan.priceKes,
      priceUsd: plan.priceUsd,
      interval: plan.interval === "yearly" ? "yearly" : "monthly",
      renderCreditsLimit: plan.renderCreditsLimit,
      featureMechanicLab: plan.featureMechanicLab,
      featureHouseDirector: plan.featureHouseDirector,
      featureSocialPosting: plan.featureSocialPosting,
      feature4kExport: plan.feature4kExport,
      isActive: plan.isActive,
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    void run("save-plan", async () => {
      const input: SubscriptionPlanInput = {
        ...form,
        name: form.name.trim(),
        description: (form.description ?? "").trim(),
        priceKes: Number(form.priceKes) || 0,
        priceUsd: Number(form.priceUsd) || 0,
        renderCreditsLimit: Number(form.renderCreditsLimit) || 0,
      };
      if (editingId) {
        await api.admin.updatePlan(editingId, input);
        setNotice("Subscription plan updated.");
      } else {
        await api.admin.createPlan(input);
        setNotice("Subscription plan created.");
      }
      resetForm();
      setShowForm(false);
      await load();
    });
  };

  const remove = (id: string) => {
    void run(`delete-plan-${id}`, async () => {
      await api.admin.deletePlan(id);
      setNotice("Subscription plan deleted.");
      await load();
    });
  };

  const reorder = (id: string, direction: "up" | "down") => {
    void run(`reorder-${id}`, async () => {
      const res = await api.admin.reorderPlan(id, direction);
      setPlans(res.plans);
    });
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><CreditCard className="size-5" aria-hidden="true" /></span>
            <div>
              <p className="micro-label text-brand">Subscription Plans</p>
              <h2 className="heading-tight text-lg font-semibold text-ink">Render credits &amp; feature toggles</h2>
            </div>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              resetForm();
              setShowForm((v) => !v);
            }}
            leftIcon={<Plus className="size-4" aria-hidden="true" />}
          >
            {showForm ? "Close form" : "Add subscription plan"}
          </Button>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
          The $0 Free Starter plan is pre-seeded. Create unlimited paid plans priced in KES and USD, then activate them on the public /pricing page.
        </p>
        {notice ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> {notice}</p> : null}
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}

        {showForm ? (
          <form onSubmit={submit} className="mt-6 rounded-xl border border-line bg-workspace p-5">
            <h3 className="heading-tight text-base font-semibold text-ink">{editingId ? "Edit subscription plan" : "Create subscription plan"}</h3>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="plan-name" className="micro-label block">Plan name</label>
                <input id="plan-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="studio-input mt-1.5" placeholder="Pro Studio" required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="plan-kes" className="micro-label block">Price (KES)</label>
                  <input id="plan-kes" type="number" min={0} step="1" value={form.priceKes ?? 0} onChange={(e) => setForm({ ...form, priceKes: Number(e.target.value) })} className="studio-input mt-1.5" />
                </div>
                <div>
                  <label htmlFor="plan-usd" className="micro-label block">Price (USD)</label>
                  <input id="plan-usd" type="number" min={0} step="0.01" value={form.priceUsd ?? 0} onChange={(e) => setForm({ ...form, priceUsd: Number(e.target.value) })} className="studio-input mt-1.5" />
                </div>
              </div>
              <div>
                <label htmlFor="plan-interval" className="micro-label block">Billing interval</label>
                <select id="plan-interval" value={form.interval ?? "monthly"} onChange={(e) => setForm({ ...form, interval: e.target.value as "monthly" | "yearly" })} className="studio-input mt-1.5">
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <div>
                <label htmlFor="plan-credits" className="micro-label block">Render credits limit (0 = unlimited)</label>
                <input id="plan-credits" type="number" min={0} step="1" value={form.renderCreditsLimit ?? 0} onChange={(e) => setForm({ ...form, renderCreditsLimit: Number(e.target.value) })} className="studio-input mt-1.5" />
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="plan-description" className="micro-label block">Description</label>
                <input id="plan-description" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} className="studio-input mt-1.5" placeholder="Short summary shown on the pricing card" />
              </div>
              <fieldset className="lg:col-span-2">
                <legend className="micro-label">Feature toggles</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {([
                    { key: "featureMechanicLab", label: "Mechanic Lab" },
                    { key: "featureHouseDirector", label: "House Video Director" },
                    { key: "featureSocialPosting", label: "Autonomous Social Posting" },
                    { key: "feature4kExport", label: "4K Export" },
                  ] as const).map((toggle) => (
                    <label key={toggle.key} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink">
                      <input type="checkbox" checked={Boolean(form[toggle.key])} onChange={(e) => setForm({ ...form, [toggle.key]: e.target.checked })} className="size-4 accent-brand" />
                      {toggle.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="lg:col-span-2">
                <label className="inline-flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={form.isActive ?? true} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="size-4 accent-brand" />
                  Active (shown on /pricing)
                </label>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" size="md" disabled={busy === "save-plan"} leftIcon={busy === "save-plan" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}>
                {editingId ? "Save plan" : "Create plan"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading subscription plans…</div>
      ) : plans.length === 0 ? (
        <p className="text-sm text-ink-muted">No subscription plans yet.</p>
      ) : (
        <div className="space-y-3">
          {plans.map((plan, index) => (
            <section key={plan.id} className="studio-card p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-ink">{plan.name}</p>
                    {plan.isDefault ? <span className="status-pill border-brand/30 bg-brand-soft text-brand">Free Starter</span> : null}
                    <span className={["status-pill", plan.isActive ? "border-success/30 bg-success/10 text-success" : "border-line bg-workspace text-ink-muted"].join(" ")}>
                      {plan.isActive ? "Active" : "Hidden"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{plan.description || "No description"}</p>
                  <p className="mt-2 text-sm font-semibold text-ink tabular-nums">
                    {plan.priceKes > 0 ? `KES ${plan.priceKes.toLocaleString()}` : plan.priceUsd > 0 ? `$${plan.priceUsd.toFixed(2)}` : "Free"}
                    {plan.priceKes > 0 && plan.priceUsd > 0 ? ` · $${plan.priceUsd.toFixed(2)}` : ""}
                    <span className="ml-1 text-xs font-normal text-ink-muted">/ {plan.interval}</span>
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    {plan.renderCreditsLimit === 0 ? "Unlimited renders" : `${plan.renderCreditsLimit} renders / month`} ·{" "}
                    {[
                      plan.featureMechanicLab ? "Mechanic Lab" : null,
                      plan.featureHouseDirector ? "House Video Director" : null,
                      plan.featureSocialPosting ? "Autonomous Social Posting" : null,
                      plan.feature4kExport ? "4K Export" : null,
                    ]
                      .filter(Boolean)
                      .join(", ") || "Basic preview only"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" disabled={index === 0 || busy === `reorder-${plan.id}`} onClick={() => reorder(plan.id, "up")} aria-label="Move plan up">
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button variant="outline" size="sm" disabled={index === plans.length - 1 || busy === `reorder-${plan.id}`} onClick={() => reorder(plan.id, "down")} aria-label="Move plan down">
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => startEdit(plan)}>Edit</Button>
                  <Button variant="outline" size="sm" disabled={plan.isDefault || busy === `delete-plan-${plan.id}`} onClick={() => remove(plan.id)} leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}>
                    Delete
                  </Button>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Security & intrusion monitor                                              */
/* -------------------------------------------------------------------------- */

const SEVERITY_STYLE: Record<string, string> = {
  info: "border-line bg-workspace text-ink-muted",
  warning: "border-amber-300 bg-amber-50 text-amber-700",
  high: "border-danger/30 bg-danger/10 text-danger",
  critical: "border-transparent bg-danger text-white",
};

const EVENT_TYPES = [
  "ALL",
  "LOGIN_FAILED",
  "ADMIN_ACCESS_DENIED",
  "RATE_LIMIT",
  "XSS_INJECTION",
  "CONTENT_BLOCKED",
  "ACCOUNT_SUSPENDED",
  "IP_BANNED",
] as const;

function SecurityMonitor() {
  const [events, setEvents] = useState<AdminSecurityEvent[]>([]);
  const [blockedIps, setBlockedIps] = useState<Array<{ id: string; ip: string; reason: string; createdAt: string }>>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [eventType, setEventType] = useState<string>("ALL");
  const [severity, setSeverity] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const { busy, error, run } = useAdminAction();
  const [notice, setNotice] = useState<string | null>(null);
  const [manualIp, setManualIp] = useState("");

  const load = useCallback(async () => {
    const res = await api.admin.listSecurityEvents({
      search: search.trim() || undefined,
      eventType: eventType === "ALL" ? undefined : eventType,
      severity: severity === "ALL" ? undefined : severity,
    });
    setEvents(res.events);
    setBlockedIps(res.blockedIps);
    setTotal(res.total);
  }, [search, eventType, severity]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  const handleBan = (event: AdminSecurityEvent, action: "ip" | "account" | "both") => {
    void run(`ban-${event.id}`, async () => {
      const res = await api.admin.banFromEvent(event.id, action);
      const parts: string[] = [];
      if (res.bannedIp) parts.push(`IP ${res.bannedIp} banned`);
      if (res.suspendedUserId) parts.push("account suspended");
      setNotice(parts.length > 0 ? parts.join(" · ") : "No IP or matching account to action.");
      await load();
    });
  };

  const banManualIp = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    if (!manualIp.trim()) return;
    void run("manual-ban", async () => {
      await api.admin.createIpBlock(manualIp.trim(), "Manual ban from Security tab");
      setNotice(`IP ${manualIp.trim()} banned.`);
      setManualIp("");
      await load();
    });
  };

  const unban = (ip: string) => {
    void run(`unban-${ip}`, async () => {
      await api.admin.removeIpBlock(ip);
      setNotice(`IP ${ip} unbanned.`);
      await load();
    });
  };

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-danger/10 text-danger"><ShieldAlert className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="micro-label text-danger">Security Intrusion Monitor</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">Security &amp; intrusion log</h2>
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
          Automatically records failed logins, unauthorized /admin access attempts, rate-limit triggers, blocked XSS/injection payloads and prohibited content attempts.
        </p>
        <div className="mt-4 flex flex-col gap-2 lg:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} className="studio-input pl-9" placeholder="Search IP, user, route or details…" aria-label="Search security events" />
          </div>
          <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="studio-input lg:w-56" aria-label="Filter event type">
            {EVENT_TYPES.map((type) => (
              <option key={type} value={type}>{type === "ALL" ? "All event types" : type}</option>
            ))}
          </select>
          <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="studio-input lg:w-44" aria-label="Filter severity">
            <option value="ALL">All severities</option>
            <option value="info">info</option>
            <option value="warning">warning</option>
            <option value="high">high</option>
            <option value="critical">critical</option>
          </select>
          <Button variant="outline" size="md" onClick={() => void load()} leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}>Refresh</Button>
        </div>
        {notice ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> {notice}</p> : null}
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}

        <div className="mt-5 overflow-x-auto">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading security events…</div>
          ) : events.length === 0 ? (
            <p className="text-sm text-ink-muted">No security events recorded yet.</p>
          ) : (
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 pr-3 font-semibold">Event</th>
                  <th className="py-2 pr-3 font-semibold">Severity</th>
                  <th className="py-2 pr-3 font-semibold">IP</th>
                  <th className="py-2 pr-3 font-semibold">User / Email</th>
                  <th className="py-2 pr-3 font-semibold">Route</th>
                  <th className="py-2 pr-3 font-semibold">Details</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-b border-line/60 align-top">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-ink-muted">{new Date(event.createdAt).toLocaleString()}</td>
                    <td className="py-2.5 pr-3 font-semibold text-ink">{event.eventType}</td>
                    <td className="py-2.5 pr-3">
                      <span className={["status-pill", SEVERITY_STYLE[event.severity] ?? SEVERITY_STYLE.info].join(" ")}>{event.severity}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-ink">{event.ipAddress || "—"}</td>
                    <td className="py-2.5 pr-3 text-ink">{event.attemptedEmailOrUser || "—"}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-ink-muted">{event.targetRoute || "—"}</td>
                    <td className="max-w-[240px] py-2.5 pr-3 text-ink-muted">{event.details || "—"}</td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        <Button variant="outline" size="sm" disabled={!event.ipAddress || busy === `ban-${event.id}`} onClick={() => handleBan(event, "ip")} leftIcon={<Ban className="size-3.5" aria-hidden="true" />}>
                          Ban IP
                        </Button>
                        <Button variant="outline" size="sm" disabled={!event.attemptedEmailOrUser || busy === `ban-${event.id}`} onClick={() => handleBan(event, "account")}>
                          Suspend Account
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {total > events.length ? <p className="mt-2 text-xs text-ink-muted">Showing latest {events.length} of {total} events.</p> : null}
      </section>

      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-danger/10 text-danger"><Ban className="size-5" aria-hidden="true" /></span>
          <div>
            <p className="micro-label text-danger">Blocked IPs</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">IP ban list</h2>
          </div>
        </div>
        <form onSubmit={banManualIp} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input value={manualIp} onChange={(e) => setManualIp(e.target.value)} className="studio-input flex-1" placeholder="1.2.3.4" aria-label="IP address to ban" />
          <Button type="submit" variant="primary" size="md" disabled={busy === "manual-ban" || !manualIp.trim()} leftIcon={<Ban className="size-4" aria-hidden="true" />}>Ban IP</Button>
        </form>
        {blockedIps.length === 0 ? (
          <p className="mt-4 text-sm text-ink-muted">No blocked IPs.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {blockedIps.map((block) => (
              <li key={block.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-workspace px-3 py-2 text-xs">
                <div>
                  <p className="font-mono font-semibold text-ink">{block.ip}</p>
                  <p className="text-ink-muted">{block.reason || "No reason"} · {new Date(block.createdAt).toLocaleString()}</p>
                </div>
                <Button variant="outline" size="sm" disabled={busy === `unban-${block.ip}`} onClick={() => unban(block.ip)}>Unban</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Content moderation & prohibited keywords (weapons safety filter)          */
/* -------------------------------------------------------------------------- */

function BlockedKeywordsManager() {
  const [keywords, setKeywords] = useState<AdminBlockedKeyword[]>([]);
  const [loading, setLoading] = useState(true);
  const [phrase, setPhrase] = useState("");
  const [category, setCategory] = useState<"WEAPONS_VIOLENCE" | "XSS_INJECTION" | "OTHER">("WEAPONS_VIOLENCE");
  const [search, setSearch] = useState("");
  const { busy, error, run } = useAdminAction();
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.admin.listBlockedKeywords();
    setKeywords(res.keywords);
  }, []);
  useEffect(() => {
    void load()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [load]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!phrase.trim()) return;
    void run("add-keyword", async () => {
      await api.admin.createBlockedKeyword({ phrase: phrase.trim(), category });
      setNotice(`Added "${phrase.trim()}" to the prohibited filter.`);
      setPhrase("");
      await load();
    });
  };

  const toggle = (keyword: AdminBlockedKeyword) => {
    void run(`toggle-kw-${keyword.id}`, async () => {
      await api.admin.updateBlockedKeyword(keyword.id, { isActive: !keyword.isActive });
      await load();
    });
  };

  const remove = (keyword: AdminBlockedKeyword) => {
    void run(`del-kw-${keyword.id}`, async () => {
      await api.admin.deleteBlockedKeyword(keyword.id);
      setNotice(`Removed "${keyword.phrase}".`);
      await load();
    });
  };

  const filtered = keywords.filter((keyword) =>
    !search.trim() ? true : keyword.phrase.toLowerCase().includes(search.trim().toLowerCase()) || keyword.category.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section className="studio-card p-6 sm:p-8">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><ShieldCheck className="size-5" aria-hidden="true" /></span>
        <div>
          <p className="micro-label text-brand">Content Moderation</p>
          <h2 className="heading-tight text-lg font-semibold text-ink">Prohibited keywords &amp; weapons safety filter</h2>
        </div>
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
        Any AI prompt, upload description or social comment containing these terms is blocked automatically and logged in the security monitor above. Pre-seeded with weapon/violence terms and XSS/injection payloads — fully editable.
      </p>

      <form onSubmit={add} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input value={phrase} onChange={(e) => setPhrase(e.target.value)} className="studio-input flex-1" placeholder="Add a restricted word or phrase…" aria-label="New prohibited keyword" />
        <select value={category} onChange={(e) => setCategory(e.target.value as "WEAPONS_VIOLENCE" | "XSS_INJECTION" | "OTHER")} className="studio-input sm:w-56" aria-label="Keyword category">
          <option value="WEAPONS_VIOLENCE">Weapons &amp; Violence</option>
          <option value="XSS_INJECTION">XSS / Injection</option>
          <option value="OTHER">Other</option>
        </select>
        <Button type="submit" variant="primary" size="md" disabled={busy === "add-keyword" || !phrase.trim()} leftIcon={<Plus className="size-4" aria-hidden="true" />}>Add keyword</Button>
      </form>
      {notice ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden="true" /> {notice}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} className="studio-input pl-9" placeholder="Filter keywords…" aria-label="Filter prohibited keywords" />
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading prohibited keywords…</div>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-sm text-ink-muted">No matching keywords.</p>
      ) : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((keyword) => (
            <li key={keyword.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-workspace px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-ink">{keyword.phrase}</p>
                <p className="text-[10px] uppercase tracking-wide text-ink-faint">{keyword.category.replace("_", " ")}{keyword.isSeeded ? " · seeded" : ""}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggle(keyword)}
                  disabled={busy === `toggle-kw-${keyword.id}`}
                  className={["rounded-md px-2 py-1 text-[10px] font-semibold studio-transition", keyword.isActive ? "bg-success/15 text-success" : "bg-white text-ink-muted hover:text-ink"].join(" ")}
                >
                  {keyword.isActive ? "Active" : "Paused"}
                </button>
                <button
                  type="button"
                  onClick={() => remove(keyword)}
                  disabled={busy === `del-kw-${keyword.id}`}
                  className="rounded-md p-1 text-ink-muted studio-transition hover:text-danger"
                  aria-label={`Remove ${keyword.phrase}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
/* -------------------------------------------------------------------------- */
/*  3D Warehouse Manager — GitHub-backed .glb model catalog (admin CRUD)       */
/* -------------------------------------------------------------------------- */

const WAREHOUSE_CATEGORIES = ["architecture", "automotive", "interior", "product", "other"] as const;

const EMPTY_WAREHOUSE_FORM = {
  title: "",
  category: "architecture" as WarehouseModelInput["category"],
  glbUrl: "",
  thumbnailUrl: "",
  description: "",
  tags: "",
  floorHeights: "",
  parts: "",
  pivots: "",
  license: "CC0-1.0",
  author: "",
};

/** Parses the optional pivots JSON ({ "hood": { x, y, z } }) safely. */
function parsePivots(value: string): WarehouseModelInput["pivots"] {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, { x?: number; y?: number; z?: number }>;
    const out: NonNullable<WarehouseModelInput["pivots"]> = {};
    for (const [key, point] of Object.entries(parsed)) {
      if (point && typeof point.x === "number" && typeof point.y === "number" && typeof point.z === "number") {
        out[key] = { x: point.x, y: point.y, z: point.z };
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  } catch {
    return undefined;
  }
}

function splitCsv(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseNumbers(value: string): number[] {
  return splitCsv(value)
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n));
}

function WarehouseManager() {
  const [models, setModels] = useState<WarehouseModel[]>([]);
  const [form, setForm] = useState(EMPTY_WAREHOUSE_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const { busy, error, run } = useAdminAction();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.admin.listModels();
      setModels(res.models);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load().catch(() => setLoading(false));
  }, [load]);

  const resetForm = () => {
    setForm(EMPTY_WAREHOUSE_FORM);
    setEditingId(null);
  };

  const startEdit = (model: WarehouseModel) => {
    setEditingId(model.id);
    setForm({
      title: model.title,
      category: model.category,
      glbUrl: model.glbUrl,
      thumbnailUrl: model.thumbnailUrl ?? "",
      description: model.description ?? "",
      tags: (model.tags ?? []).join(", "),
      floorHeights: (model.floorHeights ?? []).join(", "),
      parts: (model.parts ?? []).join(", "),
      pivots: model.pivots ? JSON.stringify(model.pivots) : "",
      license: model.license ?? "CC0-1.0",
      author: model.author ?? "",
    });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run("save-model", async () => {
      const payload: WarehouseModelInput = {
        title: form.title.trim(),
        category: form.category,
        glbUrl: form.glbUrl.trim(),
        thumbnailUrl: form.thumbnailUrl.trim() || undefined,
        description: form.description.trim() || undefined,
        tags: splitCsv(form.tags),
        floorHeights: parseNumbers(form.floorHeights),
        parts: splitCsv(form.parts),
        pivots: parsePivots(form.pivots),
        license: form.license.trim() || "CC0-1.0",
        author: form.author.trim() || undefined,
      };
      if (editingId) await api.admin.updateModel(editingId, payload);
      else await api.admin.createModel(payload);
      resetForm();
      await load();
    });
  };

  const remove = (model: WarehouseModel) => {
    if (!window.confirm(`Delete "${model.title}" from the 3D Warehouse?`)) return;
    void run(model.id, async () => {
      await api.admin.deleteModel(model.id);
      await load();
    });
  };

  const filtered = models.filter((m) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return [m.title, m.category, m.description ?? "", ...(m.tags ?? [])].join(" ").toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <section className="studio-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <Globe2 className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="micro-label text-brand">3D Model Warehouse</p>
            <h2 className="heading-tight text-lg font-semibold text-ink">GitHub-backed .glb catalog</h2>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
          Manage the .glb model entries served by the Cloudflare Worker at{" "}
          <code className="rounded bg-workspace px-1 text-[11px]">/api/models/search</code> and streamed through{" "}
          <code className="rounded bg-workspace px-1 text-[11px]">/api/models/stream</code>. Each entry appears in the
          Model Warehouse search inside the House Studio and Mechanic Lab viewports.
        </p>
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">
          {editingId ? "Edit 3D model entry" : "Add a .glb model entry"}
        </h2>
        <form onSubmit={save} className="mt-5 grid gap-4 lg:grid-cols-2">
          <div>
            <label htmlFor="wm-title" className="micro-label block">Title</label>
            <input id="wm-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="studio-input mt-1.5" placeholder="Multi-Floor Modern House" required />
          </div>
          <div>
            <label htmlFor="wm-category" className="micro-label block">Category</label>
            <select id="wm-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as WarehouseModelInput["category"] })} className="studio-input mt-1.5">
              {WAREHOUSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="wm-glb" className="micro-label block">.glb URL (GitHub raw / CDN)</label>
            <input id="wm-glb" value={form.glbUrl} onChange={(e) => setForm({ ...form, glbUrl: e.target.value })} className="studio-input mt-1.5 font-mono text-xs" placeholder="models/architecture/multi-floor-house.glb or https://…/model.glb" required />
            <p className="mt-1 text-[11px] text-ink-faint">Relative paths resolve against <code className="rounded bg-workspace px-1">GITHUB_MODELS_REPO</code> (e.g. <code className="rounded bg-workspace px-1">damaperris/engivision-models</code>).</p>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="wm-thumb" className="micro-label block">Thumbnail URL (optional)</label>
            <input id="wm-thumb" value={form.thumbnailUrl} onChange={(e) => setForm({ ...form, thumbnailUrl: e.target.value })} className="studio-input mt-1.5 font-mono text-xs" placeholder="thumbnails/house.jpg" />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="wm-desc" className="micro-label block">Description</label>
            <textarea id="wm-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="studio-input mt-1.5" placeholder="Short description shown on the warehouse card…" />
          </div>
          <div>
            <label htmlFor="wm-tags" className="micro-label block">Tags (comma-separated)</label>
            <input id="wm-tags" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className="studio-input mt-1.5" placeholder="house, modern, walkthrough" />
          </div>
          <div>
            <label htmlFor="wm-floors" className="micro-label block">Floor heights (metres, comma-separated)</label>
            <input id="wm-floors" value={form.floorHeights} onChange={(e) => setForm({ ...form, floorHeights: e.target.value })} className="studio-input mt-1.5 tabular-nums" placeholder="0, 3.1, 6.2" />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="wm-parts" className="micro-label block">Interactive part names (comma-separated)</label>
            <input id="wm-parts" value={form.parts} onChange={(e) => setForm({ ...form, parts: e.target.value })} className="studio-input mt-1.5" placeholder="Hood Panel, Engine Block, Piston Assembly, Radiator" />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="wm-pivots" className="micro-label block">Part pivots — JSON (auto-filled by the Cython/C++ analyzer)</label>
            <textarea id="wm-pivots" value={form.pivots} onChange={(e) => setForm({ ...form, pivots: e.target.value })} rows={2} className="studio-input mt-1.5 font-mono text-xs" placeholder={'{"hood":{"x":0,"y":1.02,"z":1.5}}'} />
          </div>
          <div>
            <label htmlFor="wm-license" className="micro-label block">License</label>
            <input id="wm-license" value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value })} className="studio-input mt-1.5" placeholder="CC0-1.0" />
          </div>
          <div>
            <label htmlFor="wm-author" className="micro-label block">Author / source</label>
            <input id="wm-author" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} className="studio-input mt-1.5" placeholder="Poly Haven / Khronos (CC0)" />
          </div>
          <div className="flex gap-2 lg:col-span-2">
            <Button type="submit" variant="primary" size="md" disabled={busy === "save-model"} leftIcon={<Save className="size-4" aria-hidden="true" />}>
              {editingId ? "Update model" : "Add to warehouse"}
            </Button>
            {editingId ? <Button variant="outline" size="md" onClick={resetForm}>Cancel</Button> : null}
          </div>
        </form>
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
      </section>

      <section className="studio-card p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="heading-tight text-lg font-semibold text-ink">Warehouse models ({models.length})</h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} className="studio-input h-10 pl-9" placeholder="Filter models…" aria-label="Filter warehouse models" />
          </div>
        </div>
        <div className="studio-divider my-5" />
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading warehouse models…</div>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-ink-muted">{models.length === 0 ? "No models added yet. Add a .glb entry above, or connect your GitHub catalog.json." : "No matching models."}</p>
        ) : (
          <div className="space-y-3">
            {filtered.map((model) => (
              <article key={model.id} className="flex flex-col gap-3 rounded-xl border border-line bg-workspace p-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {model.title}{" "}
                    <span className="ml-1 status-pill status-pill--neutral">{model.category}</span>
                    {model.source ? <span className="ml-1.5 status-pill status-pill--private">{model.source}</span> : null}
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-ink-muted">{model.glbUrl}</p>
                  {model.description ? <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{model.description}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-ink-faint">
                    {(model.tags ?? []).slice(0, 8).map((tag) => (
                      <span key={tag} className="rounded-full border border-line bg-white px-2 py-0.5">{tag}</span>
                    ))}
                    {(model.floorHeights ?? []).length > 0 ? (
                      <span className="rounded-full border border-brand/30 bg-brand-soft px-2 py-0.5 text-brand">
                        {(model.floorHeights ?? []).length} floors
                      </span>
                    ) : null}
                    {(model.parts ?? []).length > 0 ? (
                      <span className="rounded-full border border-line bg-white px-2 py-0.5">
                        {(model.parts ?? []).length} parts
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => startEdit(model)}>Edit</Button>
                  <Button variant="danger" size="sm" disabled={busy === model.id} onClick={() => remove(model)} leftIcon={<Trash2 className="size-4" aria-hidden="true" />}>Delete</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="studio-card p-6 sm:p-8">
        <h2 className="heading-tight text-lg font-semibold text-ink">GitHub catalog.json layout</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          The repo (<code className="rounded bg-workspace px-1 text-[11px]">engivision-models</code>) should follow this structure.
          Copy <code className="rounded bg-workspace px-1 text-[11px]">warehouse-template/catalog.json</code> and{" "}
          <code className="rounded bg-workspace px-1 text-[11px]">README.md</code> from this project to get started.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-workspace p-4 text-xs leading-5 text-ink-muted">{`engivision-models/
├── catalog.json
├── README.md
└── models/
    ├── architecture/*.glb     # multi-floor house, pavilion, …
    └── automotive/*.glb       # sports car, inline-4 engine, …`}</pre>
      </section>
    </div>
  );
}