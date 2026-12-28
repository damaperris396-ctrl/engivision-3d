import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import { ReactCompareSlider, ReactCompareSliderImage } from "react-compare-slider";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Crown,
  Download,
  Film,
  Globe2,
  ImageOff,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Trash2,
  User as UserIcon,
} from "lucide-react";

import type { AuthContext, DesignItem, HostingConfig } from "../../type";
import {
  createProject,
  deleteProject,
  getProjectById,
  updateProjectVisibility,
} from "../../lib/puter.action";
import { generate3DView } from "../../lib/ai.action";
import { getOrCreateHostingConfig, uploadImageToHosting } from "../../lib/puter.hosting";
import { api } from "../lib/api";
import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";

export function meta() {
  return [{ title: "Visualizer — Roomify" }];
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

/** Triggers a browser download of an image URL (data URL or remote URL). */
async function downloadImage(url: string, fileName: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Unable to download image (${response.status})`);
  const blob = await response.blob();

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // Give the browser a moment to begin the download before revoking.
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function safeFileName(name: string, suffix: string): string {
  const base = name
    .trim()
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `${base || "roomify-design"}-${suffix}.png`;
}

type StatusTone = "info" | "success" | "error";

interface StatusMessage {
  tone: StatusTone;
  text: string;
}

export default function Visualizer() {
  const { id } = useParams<{ id: string }>();
  const { isSignedIn, username, userId, isAdmin } = useOutletContext<AuthContext>();
  const navigate = useNavigate();

  const [project, setProject] = useState<DesignItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRendering, setIsRendering] = useState(false);
  const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const hostingRef = useRef<HostingConfig | null>(null);
  const renderStartedForRef = useRef<string | null>(null);
  // Set when the route id maps to a Roomify API project (not legacy Puter KV).
  const apiProjectRef = useRef<string | null>(null);

  /* ---------------------------------------------------------------------- */
  /*  Load the project from the URL param (works on hard refresh too)       */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    let cancelled = false;

    if (!id) {
      setIsLoading(false);
      setFatalError("No project ID was provided.");
      return;
    }

    // A different project route starts a brand new generation lifecycle.
    renderStartedForRef.current = null;
    setFatalError(null);
    setStatus(null);
    setProject(null);
    setIsLoading(true);

    void (async () => {
      // Prefer the Roomify API (project history + social pipeline) and fall
      // back to the legacy Puter KV catalog when the id isn't an API project.
      let found: DesignItem | null = null;
      let apiProjectId: string | null = null;
      try {
        const { project } = await api.projects.get(id);
        apiProjectId = project.id;
        found = {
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
      } catch {
        found = await getProjectById(id);
      }
      if (cancelled) return;
      apiProjectRef.current = apiProjectId;
      setProject(found);
      setIsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  /* ---------------------------------------------------------------------- */
  /*  Ensure we have a Puter hosting subdomain for uploaded images          */
  /* ---------------------------------------------------------------------- */

  const ensureHosting = useCallback(async (): Promise<HostingConfig | null> => {
    if (hostingRef.current) return hostingRef.current;
    const hosting = await getOrCreateHostingConfig();
    hostingRef.current = hosting;
    return hosting;
  }, []);

  /**
   * Uploads a data-URL image to Puter hosting under `projects/<id>/` and
   * returns its public URL, or `null` when hosting is unavailable. Used so
   * project records stored in KV stay small (Puter caps KV values at 399 KB).
   */
  const hostImage = useCallback(
    async (url: string, projectId: string, label: string): Promise<string | null> => {
      if (!url.startsWith("data:")) return url;
      const hosting = await ensureHosting();
      if (!hosting) return null;
      const uploaded = await uploadImageToHosting({ hosting, url, projectId, label });
      return uploaded?.url ?? null;
    },
    [ensureHosting],
  );

  /* ---------------------------------------------------------------------- */
  /*  AI 3D generation pipeline                                             */
  /* ---------------------------------------------------------------------- */

  const runGeneration = useCallback(
    async (current: DesignItem) => {
      setIsRendering(true);
      setFatalError(null);
      setStatus({ tone: "info", text: "Launching the AI render pipeline…" });

      try {
        // 1. Host the source image first so the AI call and the saved record
        //    reference a URL instead of a multi-hundred-KB data URL.
        let hostedSource = current.sourceImage;
        if (current.sourceImage.startsWith("data:")) {
          setStatus({ tone: "info", text: "Uploading floor plan to Roomify hosting…" });
          const uploadedSource = await hostImage(current.sourceImage, current.id, "source");
          if (uploadedSource) hostedSource = uploadedSource;
        }

        // 2. Generate the 3D architectural render.
        setStatus({ tone: "info", text: "Rendering 3D Architectural View…" });
        const { renderedImage } = await generate3DView({
          sourceImage: hostedSource,
        });

        // 3. Upload the rendered image so the project is self-contained.
        setStatus({ tone: "info", text: "Uploading renders to Roomify hosting…" });
        let hostedRendered = renderedImage;
        if (renderedImage.startsWith("data:")) {
          const uploadedRendered = await hostImage(renderedImage, current.id, "rendered");
          if (uploadedRendered) hostedRendered = uploadedRendered;
        }

        // 4. Persist the updated project so refreshes keep both images.
        const updated: DesignItem = {
          ...current,
          sourceImage: hostedSource,
          renderedImage: hostedRendered,
          timestamp: Date.now(),
        };

        if (apiProjectRef.current) {
          await api.projects
            .update(apiProjectRef.current, {
              renderedImage: hostedRendered,
              status: "READY",
            })
            .catch((error) => console.warn("Roomify: unable to save render to API", error));
        } else {
          await createProject(updated);
        }
        setProject(updated);
        setStatus({ tone: "success", text: "3D architectural render ready." });
      } catch (error) {
        console.error("Roomify: 3D render failed", error);
        setStatus({
          tone: "error",
          text:
            error instanceof Error
              ? `Render failed: ${error.message}`
              : "Render failed. Please try again.",
        });
      } finally {
        setIsRendering(false);
      }
    },
    [hostImage],
  );

  /* ---------------------------------------------------------------------- */
  /*  Auto-render when a project has a source image but no 3D render yet    */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    if (!project) return;
    if (project.renderedImage) return;
    if (!project.sourceImage) return;
    if (!isSignedIn) return;
    if (renderStartedForRef.current === project.id) return;

    renderStartedForRef.current = project.id;
    void runGeneration(project);
  }, [isSignedIn, project, runGeneration]);

  /* ---------------------------------------------------------------------- */
  /*  Permissions                                                           */
  /* ---------------------------------------------------------------------- */

  const isOwner = Boolean(
    project &&
      isSignedIn &&
      ((userId && project.ownerId === userId) ||
        (username && project.username === username)),
  );
  const canView = Boolean(project && (project.isPublic || isOwner || isAdmin));
  const canManage = Boolean(project && (isOwner || isAdmin));
  const canGenerate = isSignedIn;

  /* ---------------------------------------------------------------------- */
  /*  Action handlers                                                       */
  /* ---------------------------------------------------------------------- */

  const handleRegenerate = useCallback(async () => {
    if (!project || isRendering || !canGenerate) return;
    // Allow the pipeline to run again even though a render already exists.
    await runGeneration(project);
  }, [canGenerate, isRendering, project, runGeneration]);

  const handleToggleVisibility = useCallback(async () => {
    if (!project || isUpdatingVisibility || !canManage) return;

    setIsUpdatingVisibility(true);
    setStatus(null);
    try {
      const updated = await updateProjectVisibility(project.id, {
        isPublic: !project.isPublic,
      });
      if (updated) {
        setProject(updated);
        setStatus({
          tone: "success",
          text: updated.isPublic
            ? "Project is now public and visible in the community gallery."
            : "Project is now private. Only you and admins can view it.",
        });
      } else {
        setStatus({ tone: "error", text: "Unable to change project visibility." });
      }
    } catch (error) {
      console.error("Roomify: visibility update failed", error);
      setStatus({ tone: "error", text: "Unable to change project visibility." });
    } finally {
      setIsUpdatingVisibility(false);
    }
  }, [canManage, isUpdatingVisibility, project]);

  const handleExport = useCallback(async () => {
    if (!project || isExporting) return;
    const target = project.renderedImage ?? project.sourceImage;
    if (!target) {
      setStatus({ tone: "error", text: "Nothing to export yet — generate a render first." });
      return;
    }

    setIsExporting(true);
    setStatus(null);
    try {
      await downloadImage(target, safeFileName(project.name, "3d-render"));
      setStatus({ tone: "success", text: "PNG export started." });
    } catch (error) {
      console.error("Roomify: export failed", error);
      setStatus({ tone: "error", text: "Unable to export this render as a PNG." });
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, project]);

  const handleGenerateSocialVideo = useCallback(async () => {
    if (!apiProjectRef.current || isGeneratingVideo) return;
    setIsGeneratingVideo(true);
    setStatus(null);
    try {
      await api.videos.generate(apiProjectRef.current);
      setStatus({
        tone: "success",
        text: "Social video queued — track and schedule it in the Social Automation dashboard.",
      });
    } catch (error) {
      setStatus({
        tone: "error",
        text: error instanceof Error ? error.message : "Unable to generate a social video",
      });
    } finally {
      setIsGeneratingVideo(false);
    }
  }, [isGeneratingVideo]);

  const handleDelete = useCallback(async () => {
    if (!project || isDeleting || !canManage) return;
    setIsDeleting(true);
    try {
      if (apiProjectRef.current) {
        // API delete removes the DB record and purges the 2D + 3D cloud files.
        await api.projects.remove(apiProjectRef.current);
      } else {
        await deleteProject(project.id);
      }
      navigate("/projects");
    } catch {
      setStatus({ tone: "error", text: "Unable to delete this project. Please try again." });
      setIsDeleting(false);
    }
  }, [canManage, isDeleting, navigate, project]);

  /* ---------------------------------------------------------------------- */
  /*  Render                                                                */
  /* ---------------------------------------------------------------------- */

  const hasRender = Boolean(project?.renderedImage);

  let content: ReactNode;

  if (isLoading) {
    content = (
      <div className="studio-card flex items-center gap-2 p-8 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
        Loading project…
      </div>
    );
  } else if (fatalError) {
    content = (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{fatalError}</span>
      </div>
    );
  } else if (!project) {
    content = (
      <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-workspace text-ink-faint">
          <ImageOff className="size-6" aria-hidden="true" />
        </span>
        <p className="heading-tight text-lg font-semibold text-ink">Project not found</p>
        <p className="max-w-md text-sm leading-6 text-ink-muted">
          This project does not exist or was removed. Return to the studio to browse your
          other floor plans.
        </p>
        <Link to="/" className="mt-2">
          <Button variant="primary" size="sm">
            Back to Studio
          </Button>
        </Link>
      </div>
    );
  } else if (!canView) {
    content = (
      <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-warning/10 text-warning">
          <Lock className="size-6" aria-hidden="true" />
        </span>
        <p className="heading-tight text-lg font-semibold text-ink">This project is private</p>
        <p className="max-w-md text-sm leading-6 text-ink-muted">
          {isSignedIn
            ? "Only the owner of this project can view it."
            : "Sign in with the owner's Puter account to view this project."}
        </p>
        <Link to="/" className="mt-2">
          <Button variant="primary" size="sm">
            Back to Studio
          </Button>
        </Link>
      </div>
    );
  } else {
    content = (
      <>
        {/* Top panel: identity + actions */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="micro-label text-brand">Visualizer Studio</p>
            <h1 className="heading-tight mt-2 truncate text-3xl font-semibold text-ink">
              {project.name}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <UserIcon className="size-3.5" aria-hidden="true" />
                {project.username ?? "Roomify Studio"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="size-3.5" aria-hidden="true" />
                {formatDesignDate(project.timestamp)}
              </span>
              {project.isFeatured ? (
                <span className="status-pill border-transparent bg-brand text-white">
                  <Crown className="size-3" aria-hidden="true" />
                  Featured
                </span>
              ) : null}
              {project.isPublic ? (
                <span className="status-pill status-pill--public">
                  <Globe2 className="size-3" aria-hidden="true" />
                  Public
                </span>
              ) : (
                <span className="status-pill status-pill--private">
                  <Lock className="size-3" aria-hidden="true" />
                  Private
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/")}
              leftIcon={<ArrowLeft className="size-4" aria-hidden="true" />}
            >
              Exit Editor
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleRegenerate()}
              disabled={isRendering || !canGenerate}
              title={
                canGenerate
                  ? "Re-run the AI render with the current prompt and model"
                  : "Sign in to regenerate renders"
              }
              leftIcon={
                isRendering ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-4" aria-hidden="true" />
                )
              }
            >
              {isRendering ? "Rendering…" : "Regenerate"}
            </Button>

            {apiProjectRef.current && project.renderedImage ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleGenerateSocialVideo()}
                disabled={isGeneratingVideo}
                title="Create a 9:16 before/after short for TikTok, Reels, Shorts and X"
                leftIcon={
                  isGeneratingVideo ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Film className="size-4" aria-hidden="true" />
                  )
                }
              >
                {isGeneratingVideo ? "Queuing video…" : "Generate Social Video"}
              </Button>
            ) : null}

            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleToggleVisibility()}
              disabled={isUpdatingVisibility || !canManage}
              title={
                canManage
                  ? "Show or hide this project on the public community feed"
                  : "Only the owner or an admin can change visibility"
              }
              leftIcon={
                project.isPublic ? (
                  <Lock className="size-4" aria-hidden="true" />
                ) : (
                  <Globe2 className="size-4" aria-hidden="true" />
                )
              }
            >
              {isUpdatingVisibility
                ? "Updating…"
                : project.isPublic
                  ? "Make Private"
                  : "Make Public"}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleExport()}
              disabled={isExporting || !hasRender}
              title={hasRender ? "Download the 3D render as a PNG" : "Generate a render first"}
              leftIcon={
                isExporting ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-4" aria-hidden="true" />
                )
              }
            >
              {isExporting ? "Exporting…" : "Export Render"}
            </Button>

            {canManage ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
                leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
              >
                {isDeleting ? "Deleting…" : "Delete"}
              </Button>
            ) : null}
          </div>
        </div>

        {status ? (
          <div
            role={status.tone === "error" ? "alert" : "status"}
            className={[
              "mt-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm",
              status.tone === "error"
                ? "border-danger/30 bg-danger/5 text-danger"
                : status.tone === "success"
                  ? "border-success/30 bg-success/5 text-success"
                  : "border-brand/20 bg-brand-soft text-brand",
            ].join(" ")}
          >
            {status.tone === "error" ? (
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : status.tone === "success" ? (
              <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <Loader2
                className="mt-0.5 size-4 shrink-0 animate-spin"
                aria-hidden="true"
              />
            )}
            <span>{status.text}</span>
          </div>
        ) : null}

        <div className="studio-divider my-6" />

        {/* Before / After comparison */}
        <div className="relative">
          <div className="overflow-hidden rounded-xl border border-line bg-workspace">
            <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-2.5">
              <span className="micro-label">2D Source Floor Plan</span>
              <span className="micro-label text-brand">3D AI Render</span>
            </div>

            <div className="relative">
              {project.renderedImage ? (
                <ReactCompareSlider
                  itemOne={
                    <ReactCompareSliderImage
                      src={project.sourceImage}
                      alt={`${project.name} — 2D source floor plan`}
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  }
                  itemTwo={
                    <ReactCompareSliderImage
                      src={project.renderedImage}
                      alt={`${project.name} — 3D AI architectural render`}
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  }
                  defaultPosition={50}
                  className="aspect-[4/3] w-full bg-workspace"
                  style={{
                    width: "100%",
                    height: "100%",
                    ["--rcs-handle-color" as string]: "#4f46e5",
                  }}
                />
              ) : (
                <div className="blueprint-grid-fine flex aspect-[4/3] items-center justify-center p-6">
                  <img
                    src={project.sourceImage}
                    alt={`${project.name} source floor plan`}
                    className="max-h-full max-w-full rounded-lg object-contain"
                  />
                </div>
              )}

              {/* Generating overlay */}
              {isRendering ? (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 backdrop-blur-md">
                  <div className="studio-card flex max-w-sm flex-col items-center gap-3 px-8 py-7 text-center shadow-lg">
                    <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft text-brand animate-studio-pulse-ring">
                      <Sparkles className="size-6" aria-hidden="true" />
                    </span>
                    <p className="heading-tight text-lg font-semibold text-ink">
                      Rendering 3D Architectural View...
                    </p>
                    <p className="text-sm leading-6 text-ink-muted">
                      Preserving wall, door, and window geometry while adding realistic
                      furniture and studio lighting.
                    </p>
                    <div className="flex items-center gap-2 text-xs font-medium text-brand">
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      Working on your render…
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <p className="mt-3 text-xs text-ink-faint">
            Drag the divider to compare the 2D floor plan against its AI-generated 3D
            architectural visualization.
          </p>
        </div>
      </>
    );
  }

  return (
    <div className="min-h-dvh bg-workspace">
      <Navbar />
      <main className="relative min-h-[calc(100dvh-4rem)]">
        <div
          aria-hidden="true"
          className="blueprint-grid pointer-events-none absolute inset-0 opacity-60"
        />
        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="micro-label inline-flex items-center gap-1.5 text-ink-muted studio-transition hover:text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Back to Studio
          </Link>

          <div className="studio-card mt-6 p-6 sm:p-8">{content}</div>
        </div>
      </main>
    </div>
  );
}
