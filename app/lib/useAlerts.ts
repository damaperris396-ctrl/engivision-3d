import { useCallback, useEffect, useState } from "react";

import { api, isBackendUnavailable, type ApiSystemAlert } from "./api";

const ALERTS_EVENT = "panda-draft:alerts-changed";
const POLL_INTERVAL_MS = 15_000;

/**
 * Shared live-alert hook used by the Navbar bell, Admin Panel and Social page.
 *
 * Polls `/api/admin/alerts` every 15s (which is also the fallback when Redis
 * pub/sub is unavailable) and listens for in-page change events so marking an
 * alert read in one place immediately updates every badge.
 */
export function useAlerts(options?: { enabled?: boolean; poll?: boolean }) {
  const enabled = options?.enabled ?? true;
  const poll = options?.poll ?? true;

  const [alerts, setAlerts] = useState<ApiSystemAlert[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(enabled);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await api.admin.listAlerts(30);
      setAlerts(res.alerts);
      setUnreadCount(res.unreadCount);
      setTotal(res.total);
      setOffline(false);
    } catch (error) {
      if (isBackendUnavailable(error)) setOffline(true);
    } finally {
      setIsLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const onChanged = () => void refresh();
    window.addEventListener(ALERTS_EVENT, onChanged);
    const timer = poll ? window.setInterval(() => void refresh(), POLL_INTERVAL_MS) : undefined;
    return () => {
      window.removeEventListener(ALERTS_EVENT, onChanged);
      if (timer) window.clearInterval(timer);
    };
  }, [enabled, poll, refresh]);

  const markRead = useCallback(
    async (id: string) => {
      // Optimistic update so the badge responds instantly.
      setAlerts((current) => current.map((a) => (a.id === id ? { ...a, readAt: new Date().toISOString() } : a)));
      setUnreadCount((count) => Math.max(0, count - 1));
      try {
        await api.admin.markAlertRead(id);
      } catch {
        // refresh will reconcile
      }
      window.dispatchEvent(new CustomEvent(ALERTS_EVENT));
    },
    [],
  );

  const markAllRead = useCallback(async () => {
    setAlerts((current) => current.map((a) => (a.readAt ? a : { ...a, readAt: new Date().toISOString() })));
    setUnreadCount(0);
    try {
      await api.admin.markAllAlertsRead();
    } catch {
      // refresh will reconcile
    }
    window.dispatchEvent(new CustomEvent(ALERTS_EVENT));
  }, []);

  const clearAll = useCallback(async () => {
    setAlerts([]);
    setUnreadCount(0);
    setTotal(0);
    try {
      await api.admin.clearAlerts();
    } catch {
      // refresh will reconcile
    }
    window.dispatchEvent(new CustomEvent(ALERTS_EVENT));
  }, []);

  return { alerts, unreadCount, total, isLoading, offline, refresh, markRead, markAllRead, clearAll };
}

/** Signals all alert hooks on the page to refresh (after an action elsewhere). */
export function notifyAlertsChanged(): void {
  window.dispatchEvent(new CustomEvent(ALERTS_EVENT));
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
