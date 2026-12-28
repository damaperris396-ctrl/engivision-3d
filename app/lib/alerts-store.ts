import { useCallback, useEffect, useSyncExternalStore } from "react";

import { api, isBackendUnavailable, type ApiSystemAlert } from "./api";

/**
 * Shared in-memory alert store.
 *
 * One poller per page (15s) feeds every consumer — the Navbar bell, the Admin
 * Panel banner/drawer and the Social page banner — so badges stay in sync and
 * we don't fire N independent requests. Falls back gracefully when the API is
 * offline (502 / connection refused).
 */

export interface AlertState {
  alerts: ApiSystemAlert[];
  unreadCount: number;
  total: number;
  isLoading: boolean;
  offline: boolean;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  clearAll: () => Promise<void>;
  setDrawerOpen: (open: boolean) => void;
  drawerOpen: boolean;
}

interface Snapshot {
  alerts: ApiSystemAlert[];
  unreadCount: number;
  total: number;
  isLoading: boolean;
  offline: boolean;
  drawerOpen: boolean;
}

const POLL_INTERVAL_MS = 15_000;

let snapshot: Snapshot = {
  alerts: [],
  unreadCount: 0,
  total: 0,
  isLoading: true,
  offline: false,
  drawerOpen: false,
};

const listeners = new Set<() => void>();
let pollTimer: number | null = null;
let inflight: Promise<void> | null = null;
let refCount = 0;

function emit(next: Partial<Snapshot>): void {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

async function fetchAlerts(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await api.admin.listAlerts(30);
      emit({
        alerts: res.alerts,
        unreadCount: res.unreadCount,
        total: res.total,
        offline: false,
        isLoading: false,
      });
    } catch (error) {
      if (isBackendUnavailable(error)) emit({ offline: true });
      emit({ isLoading: false });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  refCount += 1;
  if (refCount === 1) {
    void fetchAlerts();
    pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchAlerts();
    }, POLL_INTERVAL_MS);
  }
  return () => {
    listeners.delete(listener);
    refCount -= 1;
    if (refCount === 0 && pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };
}

function getSnapshot(): Snapshot {
  return snapshot;
}

export async function markAlertRead(id: string): Promise<void> {
  const alert = snapshot.alerts.find((entry) => entry.id === id);
  const wasUnread = alert ? !alert.readAt : false;
  emit({
    alerts: snapshot.alerts.map((entry) =>
      entry.id === id ? { ...entry, readAt: entry.readAt ?? new Date().toISOString() } : entry,
    ),
    unreadCount: wasUnread ? Math.max(0, snapshot.unreadCount - 1) : snapshot.unreadCount,
  });
  await api.admin.markAlertRead(id).catch(() => undefined);
  await fetchAlerts();
}

export async function markAllAlertsRead(): Promise<void> {
  emit({
    alerts: snapshot.alerts.map((entry) => (entry.readAt ? entry : { ...entry, readAt: new Date().toISOString() })),
    unreadCount: 0,
  });
  await api.admin.markAllAlertsRead().catch(() => undefined);
  await fetchAlerts();
}

export async function clearAllAlerts(): Promise<void> {
  emit({ alerts: [], unreadCount: 0, total: 0 });
  await api.admin.clearAlerts().catch(() => undefined);
  await fetchAlerts();
}

/** Signals the store to re-fetch (e.g. right after a mode switch). */
export function refreshAlerts(): Promise<void> {
  return fetchAlerts();
}

export function openAlertsDrawer(): void {
  emit({ drawerOpen: true });
}

export function closeAlertsDrawer(): void {
  emit({ drawerOpen: false });
}

/**
 * React hook exposing the shared alert state. Pass `enabled: false` to avoid
 * polling (e.g. for non-admins, since /api/admin/alerts is RBAC-guarded).
 */
export function useSystemAlerts(enabled = true): AlertState {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const refresh = useCallback(() => fetchAlerts(), []);
  useEffect(() => {
    if (!enabled) return;
    void fetchAlerts();
  }, [enabled]);
  return {
    ...state,
    refresh,
    markRead: markAlertRead,
    markAllRead: markAllAlertsRead,
    clearAll: clearAllAlerts,
    setDrawerOpen: (open: boolean) => (open ? openAlertsDrawer() : closeAlertsDrawer()),
    drawerOpen: state.drawerOpen,
  };
}

/** Signals all alert hooks on the page to refresh (after an action elsewhere). */
export function notifyAlertsChanged(): void {
  void fetchAlerts();
}

/** Human-readable colour classes per alert priority. */
export function alertPriorityClasses(priority: string): {
  card: string;
  pill: string;
  label: string;
} {
  if (priority === "high") {
    return {
      card: "border-danger/40 bg-danger/5",
      pill: "bg-danger text-white",
      label: "High",
    };
  }
  if (priority === "warning") {
    return {
      card: "border-warning/40 bg-warning/10",
      pill: "bg-warning text-ink",
      label: "Warning",
    };
  }
  return {
    card: "border-line bg-workspace",
    pill: "bg-brand-soft text-brand",
    label: "Info",
  };
}

/** Friendly label for an alert type. */
export function alertTypeLabel(type: string): string {
  switch (type) {
    case "AI_LIMIT_EXHAUSTED":
      return "AI models exhausted";
    case "MANUAL_MODE_ACTIVE":
      return "Manual mode active";
    case "DAILY_RESET":
      return "Daily reset";
    case "TOKEN_EXPIRED":
      return "Token expired";
    default:
      return type.replace(/_/g, " ").toLowerCase();
  }
}

export function formatAlertTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
