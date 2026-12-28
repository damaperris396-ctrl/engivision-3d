import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Crown,
  Globe2,
  ImageOff,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";

import type { ApiProject } from "../app/lib/api";
import Button from "./ui/Button";

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export interface ProjectCardProps {
  project: ApiProject;
  /** When true, shows the Delete button + modal (My Projects view). */
  allowDelete?: boolean;
  /** Called after the project has been deleted server-side. */
  onDeleted?: (id: string) => void;
  /** Community cards show "Remix / Try Style". */
  showRemix?: boolean;
}

/** Project card with optional Delete Project + confirmation modal. */
export default function ProjectCard({ project, allowDelete, onDeleted, showRemix }: ProjectCardProps) {
  const navigate = useNavigate();
  const preview = project.renderedImage ?? project.sourceImageUrl;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      const { api } = await import("../app/lib/api");
      await api.projects.remove(project.id);
      setConfirmOpen(false);
      onDeleted?.(project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete this project");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <article className="studio-card group flex flex-col overflow-hidden studio-transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md">
        <Link to={`/visualizer/${project.id}`} className="relative block aspect-[4/3] overflow-hidden bg-workspace">
          {preview ? (
            <img
              src={preview}
              alt={`${project.name} preview`}
              loading="lazy"
              className="h-full w-full object-cover studio-transition group-hover:scale-[1.03]"
            />
          ) : (
            <div className="blueprint-grid-fine flex h-full w-full items-center justify-center text-ink-faint">
              <ImageOff className="size-8" aria-hidden="true" />
            </div>
          )}

          <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
            {project.isFeatured ? (
              <span className="status-pill border-transparent bg-brand text-white shadow-sm">
                <Crown className="size-3" aria-hidden="true" />
                Featured
              </span>
            ) : null}
            <span className="status-pill border-transparent bg-white/95 text-ink shadow-sm backdrop-blur">
              {project.style}
            </span>
          </div>

          <div className="absolute right-3 top-3 flex items-center gap-1.5">
            {project.isPublic ? (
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

          {project.renderedImage ? (
            <span className="status-pill absolute bottom-3 right-3 border-transparent bg-ink/80 text-white backdrop-blur">
              <Sparkles className="size-3" aria-hidden="true" />
              3D Render
            </span>
          ) : null}
        </Link>

        <div className="flex flex-1 flex-col gap-3 p-5">
          <div>
            <Link
              to={`/visualizer/${project.id}`}
              className="heading-tight block truncate text-base font-semibold text-ink studio-transition group-hover:text-brand"
            >
              {project.name}
            </Link>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
              <UserIcon className="size-3.5" aria-hidden="true" />
              {project.user?.name ?? "Roomify Studio"}
            </p>
          </div>

          <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-faint">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="size-3.5" aria-hidden="true" />
              {formatDate(project.createdAt)}
            </span>

            <div className="flex items-center gap-1.5">
              {allowDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-danger studio-transition hover:bg-danger/10"
                  aria-label={`Delete ${project.name}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Delete
                </button>
              ) : null}
              {showRemix ? (
                <button
                  type="button"
                  onClick={() => navigate(`/?style=${encodeURIComponent(project.style)}#upload`)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-brand studio-transition hover:bg-brand-soft"
                >
                  Remix Style
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              ) : (
                <Link
                  to={`/visualizer/${project.id}`}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-brand studio-transition hover:bg-brand-soft"
                >
                  Open
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </article>

      {confirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`delete-title-${project.id}`}
          onClick={(event) => {
            if (event.target === event.currentTarget && !isDeleting) setConfirmOpen(false);
          }}
        >
          <div className="studio-card relative w-full max-w-md p-7 shadow-xl">
            <button
              type="button"
              onClick={() => !isDeleting && setConfirmOpen(false)}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-ink-faint studio-transition hover:bg-workspace hover:text-ink"
              aria-label="Close"
            >
              <X className="size-4" aria-hidden="true" />
            </button>

            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-danger/10 text-danger">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </span>
            <h2 id={`delete-title-${project.id}`} className="heading-tight mt-4 text-xl font-semibold text-ink">
              Delete this project?
            </h2>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              Are you sure you want to permanently delete{" "}
              <span className="font-semibold text-ink">{project.name}</span>? This removes the
              database record and deletes both the 2D input and 3D output files from cloud
              storage. This action cannot be undone.
            </p>

            {error ? (
              <div role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm text-danger">
                {error}
              </div>
            ) : null}

            <div className="mt-6 flex items-center justify-end gap-2">
              <Button variant="outline" size="md" onClick={() => setConfirmOpen(false)} disabled={isDeleting}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="md"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
                leftIcon={
                  isDeleting ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="size-4" aria-hidden="true" />
                  )
                }
              >
                {isDeleting ? "Deleting…" : "Delete Permanently"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
