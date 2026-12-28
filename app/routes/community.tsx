import { useCallback, useEffect, useMemo, useState } from "react";
import { ImageOff, RefreshCw, Search } from "lucide-react";

import { api, isBackendUnavailable, type ApiProject } from "../lib/api";
import Navbar from "../../components/Navbar";
import ProjectCard from "../../components/ProjectCard";
import Button from "../../components/ui/Button";

export function meta() {
  return [
    { title: "Community — Panda Draft" },
    { name: "description", content: "Browse public 2D-to-3D architectural transformations from the Panda Draft community." },
  ];
}

export default function Community() {
  const [projects, setProjects] = useState<ApiProject[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [styleFilter, setStyleFilter] = useState<string>("All");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Public community endpoint — works for signed-out visitors (no third-party auth).
      const { projects: list } = await api.public.community({ pageSize: 48 });
      setProjects(list);
      try {
        window.localStorage.setItem("panda_draft_public_gallery_v1", JSON.stringify(list));
      } catch {
        // ignore storage failures
      }
    } catch (err) {
      // Fall back to the last cached gallery when the server is offline (no 502 banner).
      if (isBackendUnavailable(err)) {
        try {
          const raw = window.localStorage.getItem("panda_draft_public_gallery_v1");
          if (raw) setProjects(JSON.parse(raw) as ApiProject[]);
          return;
        } catch {
          // ignore
        }
      }
      setError(err instanceof Error ? err.message : "Unable to load the community gallery");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const style = params.get("style");
    if (style) setStyleFilter(style);
  }, [load]);

  const styles = useMemo(
    () => ["All", ...Array.from(new Set(projects.map((project) => project.style)))],
    [projects],
  );

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return projects
      .filter((project) => styleFilter === "All" || project.style === styleFilter)
      .filter(
        (project) =>
          !term ||
          project.name.toLowerCase().includes(term) ||
          (project.user?.name ?? "").toLowerCase().includes(term),
      );
  }, [projects, query, styleFilter]);

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Community Gallery</p>
            <h1 className="heading-tight mt-2 text-3xl font-semibold text-ink sm:text-4xl">
              Real floor plans, reimagined in 3D
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Browse public 2D-to-3D transformations from the Panda Draft community. Love a look?
              Remix the style on your own floor plan.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search projects…"
                aria-label="Search projects"
                className="studio-input h-10 w-56 pl-9"
              />
            </div>
            <Button variant="outline" size="md" onClick={() => void load()} leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}>
              Refresh
            </Button>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {styles.map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => setStyleFilter(style)}
              className={[
                "inline-flex h-8 items-center rounded-full border px-3.5 text-xs font-semibold studio-transition",
                styleFilter === style
                  ? "border-brand bg-brand text-white"
                  : "border-line bg-white text-ink-muted hover:border-brand/40 hover:text-ink",
              ].join(" ")}
            >
              {style}
            </button>
          ))}
        </div>

        <div className="mt-8">
          {isLoading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((key) => (
                <div key={key} className="studio-card animate-pulse overflow-hidden">
                  <div className="aspect-[4/3] bg-line/70" />
                  <div className="space-y-3 p-5">
                    <div className="h-4 w-2/3 rounded bg-line/80" />
                    <div className="h-3 w-1/2 rounded bg-line/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="studio-card p-8 text-center text-sm text-danger">
              {error}
            </div>
          ) : visible.length === 0 ? (
            <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-xl bg-workspace text-ink-faint">
                <ImageOff className="size-6" aria-hidden="true" />
              </span>
              <p className="heading-tight text-lg font-semibold text-ink">No public projects yet</p>
              <p className="max-w-md text-sm leading-6 text-ink-muted">
                Publish a render from your Studio to be the first one in the community gallery.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((project) => (
                <ProjectCard key={project.id} project={project} showRemix />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
