import { useCallback, useEffect, useState } from "react";
import { useOutletContext } from "react-router";
import { FolderOpen, ImageOff, Loader2, RefreshCw, Sparkles } from "lucide-react";

import type { AuthContext } from "../../type";
import { api, type ApiProject } from "../lib/api";
import Navbar from "../../components/Navbar";
import ProjectCard from "../../components/ProjectCard";
import Button from "../../components/ui/Button";

export function meta() {
  return [{ title: "My Projects — Panda Draft" }];
}

export default function MyProjects() {
  const { isSignedIn, username } = useOutletContext<AuthContext>();
  const [projects, setProjects] = useState<ApiProject[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSignedIn) {
      setIsLoading(false);
      setProjects([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const { projects: list } = await api.projects.list("mine");
      setProjects(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load your projects");
    } finally {
      setIsLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDeleted = (id: string) => {
    setProjects((current) => current.filter((project) => project.id !== id));
  };

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="micro-label text-brand">Project History</p>
            <h1 className="heading-tight mt-2 text-3xl font-semibold text-ink sm:text-4xl">My Projects</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
              Every saved build, its style, and its creation date. Deleting a project permanently
              removes its record and both cloud image files.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-ink-muted">
              <FolderOpen className="size-4 text-brand" aria-hidden="true" />
              {projects.length} {projects.length === 1 ? "project" : "projects"}
            </span>
            <Button variant="outline" size="md" onClick={() => void load()} leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}>
              Refresh
            </Button>
          </div>
        </div>

        <div className="mt-8">
          {!isSignedIn ? (
            <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <FolderOpen className="size-6" aria-hidden="true" />
              </span>
              <p className="heading-tight text-lg font-semibold text-ink">
                Log in to see your projects
              </p>
              <p className="max-w-md text-sm leading-6 text-ink-muted">
                Your saved renders and their social videos live in your Panda Draft Studio workspace.
              </p>
            </div>
          ) : isLoading ? (
            <div className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
              Loading your projects…
            </div>
          ) : error ? (
            <div role="alert" className="studio-card p-8 text-center text-sm text-danger">
              {error}
            </div>
          ) : projects.length === 0 ? (
            <div className="studio-card flex flex-col items-center gap-3 px-6 py-16 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-xl bg-workspace text-ink-faint">
                <ImageOff className="size-6" aria-hidden="true" />
              </span>
              <p className="heading-tight text-lg font-semibold text-ink">
                {username ? `No projects yet, ${username}` : "No projects yet"}
              </p>
              <p className="max-w-md text-sm leading-6 text-ink-muted">
                Upload a floor plan in the Studio to create your first 3D render.
              </p>
              <a href="/#upload" className="mt-2">
                <Button variant="primary" size="sm" leftIcon={<Sparkles className="size-4" aria-hidden="true" />}>
                  Start Building
                </Button>
              </a>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  allowDelete
                  onDeleted={handleDeleted}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
