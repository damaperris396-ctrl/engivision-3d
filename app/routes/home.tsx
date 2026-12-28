import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useOutletContext } from "react-router";
import {
  ArrowRight,
  Calendar,
  Crown,
  Globe2,
  ImageOff,
  LayoutGrid,
  Lock,
  Sparkles,
  User as UserIcon,
  Wrench,
} from "lucide-react";

import type { AdminConfig, AuthContext, DesignItem } from "../../type";
import { DEFAULT_ADMIN_CONFIG, getAdminConfig, getProjects, createProject } from "../../lib/puter.action";
import { getOrCreateHostingConfig, uploadImageToHosting } from "../../lib/puter.hosting";
import { DEFAULT_DESIGN_STYLE, DESIGN_STYLES, type DesignStyle } from "../../lib/constants";
import { api, type ApiProject } from "../lib/api";
import Navbar from "../../components/Navbar";
import Upload from "../../components/Upload";
import StyleConfig from "../../components/StyleConfig";
import Button from "../../components/ui/Button";

export function meta() {
  return [
    { title: "Roomify Studio — AI 2D-to-3D Architectural Visualization" },
    {
      name: "description",
      content:
        "Transform 2D floor plans into photorealistic 3D renders. Upload a sketch or blueprint and compare the AI visualization side by side.",
    },
  ];
}

type GalleryFilter = "all" | "mine" | "featured";

/**
 * Data URLs longer than this (~150 KB of raw image) are hosted on Puter
 * instead of being stored inline on the project record, keeping comfortably
 * under Puter KV's 399 KB per-value limit.
 */
const KV_INLINE_MAX_IMAGE_CHARS = 200_000;

const PUBLIC_GALLERY_CACHE_KEY = "roomify_public_gallery_v1";

/** Maps an API project to the legacy DesignItem shape used by the home gallery. */
function apiProjectToDesign(project: ApiProject): DesignItem {
  return {
    id: project.id,
    name: project.name,
    sourceImage: project.sourceImageUrl ?? "",
    renderedImage: project.renderedImage ?? undefined,
    timestamp: new Date(project.createdAt).getTime(),
    ownerId: project.userId,
    username: project.user?.name,
    isPublic: project.isPublic,
    isFeatured: project.isFeatured,
  };
}

/** Public community gallery: backend first, localStorage fallback when offline. */
async function loadPublicCommunity(): Promise<DesignItem[]> {
  try {
    const { projects } = await api.public.community({ pageSize: 24 });
    const mapped = projects.map(apiProjectToDesign);
    try {
      window.localStorage.setItem(PUBLIC_GALLERY_CACHE_KEY, JSON.stringify(mapped));
    } catch {
      // ignore storage failures
    }
    return mapped;
  } catch {
    try {
      const raw = window.localStorage.getItem(PUBLIC_GALLERY_CACHE_KEY);
      if (raw) return JSON.parse(raw) as DesignItem[];
    } catch {
      // ignore
    }
    return [];
  }
}

const FILTER_TABS: Array<{ id: GalleryFilter; label: string }> = [
  { id: "all", label: "All Community" },
  { id: "mine", label: "My Projects" },
  { id: "featured", label: "Featured" },
];

/** Generates a collision-resistant project id without external dependencies. */
function createDesignId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `design-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatDesignDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.[^./\\]+$/, "").trim() || "Untitled Floor Plan";
}

export default function Home() {
  const { isSignedIn, username, userId, isAdmin } = useOutletContext<AuthContext>();
  const navigate = useNavigate();
  const location = useLocation();

  const [adminConfig, setAdminConfig] = useState<AdminConfig>(DEFAULT_ADMIN_CONFIG);
  const [designs, setDesigns] = useState<DesignItem[]>([]);
  const [isLoadingDesigns, setIsLoadingDesigns] = useState(true);
  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [style, setStyle] = useState<DesignStyle>(DEFAULT_DESIGN_STYLE);
  const [lighting, setLighting] = useState(0.65);

  const uploadSectionRef = useRef<HTMLElement>(null);

  // Load the admin config and project catalog once on mount.
  // Signed-out visitors are served strictly from `/api/public/community`
  // (localStorage fallback) — NEVER from Puter, which would open a modal.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      // 1. Admin config only matters when signed in (Puter-backed).
      if (isSignedIn) {
        const config = await getAdminConfig().catch(() => DEFAULT_ADMIN_CONFIG);
        const catalog = await getProjects().catch(() => [] as DesignItem[]);
        if (cancelled) return;
        setAdminConfig(config);
        setDesigns(catalog);
        setIsLoadingDesigns(false);
        return;
      }

      // 2. Public community gallery from the backend (works offline via fallback).
      const community = await loadPublicCommunity();
      if (cancelled) return;
      setDesigns(community);
      setIsLoadingDesigns(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  // Support navigating to /#upload or /?style=... from the community Remix button.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const requested = params.get("style");
    if (requested && (DESIGN_STYLES as readonly string[]).includes(requested)) {
      setStyle(requested as DesignStyle);
    }
  }, [location.search]);

  // Support navigating to /#upload or /#projects from other routes.
  useEffect(() => {
    if (!location.hash) return;
    const target = document.getElementById(location.hash.slice(1));
    if (target) {
      window.requestAnimationFrame(() =>
        target.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  }, [location.hash]);

  const scrollToUpload = useCallback(() => {
    uploadSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const handleUploadComplete = useCallback(
    async (base64DataUrl: string, fileName: string) => {
      const id = createDesignId();

      // Large floor plans are uploaded to Puter hosting first: Puter KV values
      // are capped at 399 KB, so a multi-hundred-KB image cannot be stored
      // inline on the project record.
      let sourceImage = base64DataUrl;
      if (base64DataUrl.length > KV_INLINE_MAX_IMAGE_CHARS) {
        const hosting = await getOrCreateHostingConfig();
        if (hosting) {
          const uploaded = await uploadImageToHosting({
            hosting,
            url: base64DataUrl,
            projectId: id,
            label: "source",
          });
          if (uploaded) sourceImage = uploaded.url;
        }
      }

      const design: DesignItem = {
        id,
        name: stripFileExtension(fileName),
        sourceImage,
        timestamp: Date.now(),
        ownerId: userId ?? undefined,
        username: username ?? undefined,
        isPublic: false,
        isFeatured: false,
      };

      // Best-effort: mirror the build into the Roomify API so it appears in
      // My Projects and can feed the social video pipeline. The Puter KV copy
      // below keeps the legacy Studio routes working when the API is offline.
      let apiProjectId: string | null = null;
      if (isSignedIn) {
        try {
          const { project } = await api.projects.create({
            name: design.name,
            style,
            lighting,
            sourceImage,
            isPublic: false,
          });
          apiProjectId = project.id;
        } catch {
          apiProjectId = null;
        }
      }

      setDesigns((current) => [design, ...current.filter((item) => item.id !== id)]);
      await createProject(design);
      navigate(apiProjectId ? `/visualizer/${apiProjectId}` : `/visualizer/${id}`);
    },
    [navigate, userId, username, isSignedIn, style, lighting],
  );

  const visibleDesigns = useMemo(() => {
    const sorted = [...designs].sort((a, b) => b.timestamp - a.timestamp);

    if (filter === "mine") {
      if (!isSignedIn) return [];
      return sorted.filter(
        (design) =>
          (userId && design.ownerId === userId) ||
          (username && design.username === username),
      );
    }

    if (filter === "featured") {
      return sorted.filter((design) => design.isFeatured === true);
    }

    // All Community: public designs from everyone plus the signed-in user's own.
    return sorted.filter(
      (design) =>
        design.isPublic ||
        (isSignedIn &&
          ((userId && design.ownerId === userId) ||
            (username && design.username === username))),
    );
  }, [designs, filter, isSignedIn, userId, username]);

  const showMaintenance = adminConfig.maintenanceMode && !isAdmin;

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />

      <main>
        {/* ------------------------------ Hero ------------------------------ */}
        <section className="relative overflow-hidden border-b border-line">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[42rem] -translate-x-1/2 rounded-full bg-brand/10 blur-3xl"
          />

          <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-14 sm:px-6 sm:pt-20 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <span className="brand-pill">
                <Sparkles className="size-3.5" aria-hidden="true" />
                ROOMIFY STUDIO 2.0
              </span>

              <h1 className="heading-tight mt-5 text-4xl font-bold text-ink sm:text-5xl lg:text-6xl">
                Transform 2D Floor Plans into{" "}
                <span className="text-brand">Photorealistic 3D Renders</span>
              </h1>

              <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-ink-muted sm:text-lg">
                Upload a blueprint or sketch and Roomify&apos;s AI rebuilds it as a
                fully furnished, top-down 3D architectural visualization — exact
                geometry preserved, labels removed, studio lighting applied.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={scrollToUpload}
                  rightIcon={<ArrowRight className="size-4" aria-hidden="true" />}
                >
                  Start Building
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => navigate("/community")}
                  leftIcon={<LayoutGrid className="size-4" aria-hidden="true" />}
                >
                  Browse Community
                </Button>
              </div>
            </div>

            {/* Uploader / maintenance */}
            <section
              id="upload"
              ref={uploadSectionRef}
              aria-label="Upload a floor plan"
              className="mx-auto mt-12 max-w-2xl scroll-mt-24 space-y-4"
            >
              {showMaintenance ? (
                <div className="studio-card flex flex-col items-center gap-4 p-8 text-center sm:p-12">
                  <span className="inline-flex size-12 items-center justify-center rounded-xl bg-warning/10 text-warning">
                    <Wrench className="size-6" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="micro-label text-warning">Maintenance Mode</p>
                    <p className="heading-tight mt-2 text-xl font-semibold text-ink">
                      Roomify is undergoing scheduled maintenance
                    </p>
                    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-ink-muted">
                      New uploads and renders are paused while we upgrade the studio.
                      Your saved projects remain available below — please check back soon.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <StyleConfig
                    style={style}
                    onStyleChange={setStyle}
                    lighting={lighting}
                    onLightingChange={setLighting}
                  />
                  <Upload adminConfig={adminConfig} onComplete={handleUploadComplete} />
                </>
              )}
            </section>
          </div>
        </section>

        {/* --------------------------- Projects gallery --------------------------- */}
        <section
          id="projects"
          aria-label="Projects gallery"
          className="scroll-mt-20 bg-workspace"
        >
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="micro-label text-brand">Gallery</p>
                <h2 className="heading-tight mt-2 text-3xl font-semibold text-ink">
                  Community Projects
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-ink-muted">
                  Explore architectural visualizations rendered by the Roomify community.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Filter projects"
                className="inline-flex w-fit items-center gap-1 rounded-xl border border-line bg-surface p-1"
              >
                {FILTER_TABS.map((tab) => {
                  const isActive = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setFilter(tab.id)}
                      className={[
                        "inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-xs font-semibold studio-transition",
                        isActive
                          ? "bg-brand text-white shadow-sm"
                          : "text-ink-muted hover:bg-workspace hover:text-ink",
                      ].join(" ")}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-8">
              {isLoadingDesigns ? (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {[0, 1, 2].map((placeholder) => (
                    <div
                      key={placeholder}
                      className="studio-card animate-pulse overflow-hidden"
                    >
                      <div className="aspect-[4/3] bg-line/70" />
                      <div className="space-y-3 p-5">
                        <div className="h-4 w-2/3 rounded bg-line/80" />
                        <div className="h-3 w-1/2 rounded bg-line/70" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleDesigns.length === 0 ? (
                <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
                  <span className="inline-flex size-12 items-center justify-center rounded-xl bg-workspace text-ink-faint">
                    <ImageOff className="size-6" aria-hidden="true" />
                  </span>
                  <p className="heading-tight text-lg font-semibold text-ink">
                    {filter === "mine"
                      ? isSignedIn
                        ? "You haven't created any projects yet"
                        : "Sign in to see your projects"
                      : filter === "featured"
                        ? "No featured projects yet"
                        : "No community projects yet"}
                  </p>
                  <p className="max-w-md text-sm leading-6 text-ink-muted">
                    {filter === "mine" && !isSignedIn
                      ? "Log in with Puter to upload floor plans and keep your renders in one place."
                      : filter === "featured"
                        ? "Featured designs will appear here once an administrator pins them."
                        : "Be the first to transform a 2D floor plan into a photorealistic 3D render."}
                  </p>
                  {filter !== "mine" || isSignedIn ? (
                    <Button
                      variant="primary"
                      size="sm"
                      className="mt-2"
                      onClick={scrollToUpload}
                      leftIcon={<Sparkles className="size-4" aria-hidden="true" />}
                    >
                      Upload a Floor Plan
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleDesigns.map((design) => (
                    <ProjectCard key={design.id} design={design} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Project card                                                              */
/* -------------------------------------------------------------------------- */

function ProjectCard({ design }: { design: DesignItem }) {
  const navigate = useNavigate();
  const preview = design.renderedImage ?? design.sourceImage;

  const open = () => navigate(`/visualizer/${design.id}`);

  return (
    <article
      role="link"
      tabIndex={0}
      aria-label={`Open ${design.name} in the visualizer`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      }}
      className="studio-card group flex cursor-pointer flex-col overflow-hidden studio-transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-workspace">
        {preview ? (
          <img
            src={preview}
            alt={`${design.name} floor plan preview`}
            loading="lazy"
            className="h-full w-full object-cover studio-transition group-hover:scale-[1.03]"
          />
        ) : (
          <div className="blueprint-grid-fine flex h-full w-full items-center justify-center text-ink-faint">
            <ImageOff className="size-8" aria-hidden="true" />
          </div>
        )}

        <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
          {design.isFeatured ? (
            <span className="status-pill border-transparent bg-brand text-white shadow-sm">
              <Crown className="size-3" aria-hidden="true" />
              Featured
            </span>
          ) : null}
          {design.isPublic ? (
            <span className="status-pill status-pill--public bg-white/95 backdrop-blur">
              <Globe2 className="size-3" aria-hidden="true" />
              Public
            </span>
          ) : (
            <span className="status-pill status-pill--private bg-white/95 backdrop-blur">
              <Lock className="size-3" aria-hidden="true" />
              Private
            </span>
          )}
        </div>

        {design.renderedImage ? (
          <span className="status-pill absolute bottom-3 right-3 border-transparent bg-ink/80 text-white backdrop-blur">
            <Sparkles className="size-3" aria-hidden="true" />
            3D Render
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="heading-tight truncate text-base font-semibold text-ink studio-transition group-hover:text-brand">
            {design.name}
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
            <UserIcon className="size-3.5" aria-hidden="true" />
            {design.username ?? "Roomify Studio"}
          </p>
        </div>

        <div className="mt-auto flex items-center justify-between border-t border-line pt-3 text-xs text-ink-faint">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="size-3.5" aria-hidden="true" />
            {formatDesignDate(design.timestamp)}
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-brand">
            Open
            <ArrowRight className="size-3.5 studio-transition group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </article>
  );
}
