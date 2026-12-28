import { useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ChevronRight,
  Info,
  Mail,
  Trash2,
  X,
} from "lucide-react";

import {
  alertPriorityClasses,
  alertTypeLabel,
  formatAlertTime,
  type AlertState,
} from "../app/lib/alerts-store";
import Button from "./ui/Button";

/**
 * Admin alert surfaces:
 *  - `AlertsBanner`   — compact top-of-page banner (heavy/icon button) that opens the drawer.
 *  - `AlertsDrawer`   — right-side slide-over with the full alert list, "Mark as Read",
 *                       "Mark all as read" and "Clear All".
 */

function PriorityIcon({ priority, className = "size-4" }: { priority: string; className?: string }) {
  if (priority === "high") return <AlertTriangle className={className} aria-hidden="true" />;
  if (priority === "warning") return <BellRing className={className} aria-hidden="true" />;
  return <Info className={className} aria-hidden="true" />;
}

export function AlertsBanner({
  alertState,
  onOpen,
}: {
  alertState: Pick<AlertState, "unreadCount" | "isLoading" | "offline" | "alerts">;
  onOpen: () => void;
}) {
  const { unreadCount, alerts, offline } = alertState;
  if (offline || unreadCount === 0) return null;
  const newest = alerts.find((alert) => !alert.readAt) ?? alerts[0];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-6 flex w-full items-center gap-3 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-left studio-transition hover:bg-danger/10"
      aria-label={`${unreadCount} unread system alert${unreadCount === 1 ? "" : "s"} — open alerts`}
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-danger text-white">
        <BellRing className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          {unreadCount} unread alert{unreadCount === 1 ? "" : "s"}
        </span>
        {newest ? (
          <span className="mt-0.5 block truncate text-xs text-ink-muted">{newest.title}</span>
        ) : null}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-danger">
        View alerts
        <ChevronRight className="size-4" aria-hidden="true" />
      </span>
    </button>
  );
}

export function AlertsDrawer({
  open,
  onClose,
  alertState,
}: {
  open: boolean;
  onClose: () => void;
  alertState: AlertState;
}) {
  const { alerts, unreadCount, total, isLoading, markRead, markAllRead, clearAll, refresh } = alertState;
  const [busy, setBusy] = useState<string | null>(null);

  if (!open) return null;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="System alerts">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <aside className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Bell className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="micro-label text-brand">Alert Center</p>
              <h2 className="heading-tight text-lg font-semibold text-ink">
                {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-9 items-center justify-center rounded-lg text-ink-muted studio-transition hover:bg-workspace hover:text-ink"
            aria-label="Close alerts"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-workspace px-5 py-3">
          <Button
            variant="outline"
            size="sm"
            disabled={unreadCount === 0 || busy === "all"}
            onClick={() => void run("all", markAllRead)}
            leftIcon={<CheckCheck className="size-4" aria-hidden="true" />}
          >
            Mark all as read
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={total === 0 || busy === "clear"}
            onClick={() => {
              if (window.confirm("Clear all system alerts? This cannot be undone.")) {
                void run("clear", clearAll);
              }
            }}
            leftIcon={<Trash2 className="size-4" aria-hidden="true" />}
          >
            Clear All
          </Button>
          <span className="ml-auto text-xs text-ink-faint">{total} total</span>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <p className="text-sm text-ink-muted">Loading alerts…</p>
          ) : alerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-workspace p-8 text-center">
              <Bell className="mx-auto size-6 text-ink-faint" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-ink">No alerts right now</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted">
                You will be notified here (and by email) when all AI models hit their daily limit, when Manual mode is switched on, when platform tokens expire, or after the midnight reset.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {alerts.map((alert) => {
                const styles = alertPriorityClasses(alert.priority);
                const unread = !alert.readAt;
                return (
                  <li
                    key={alert.id}
                    className={`rounded-xl border p-4 ${styles.card} ${unread ? "ring-1 ring-brand/20" : "opacity-75"}`}
                  >
                    <div className="flex items-start gap-3">
                      <PriorityIcon priority={alert.priority} className="mt-0.5 size-4 shrink-0 text-ink-muted" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${styles.pill}`}>
                            {styles.label}
                          </span>
                          <span className="text-[11px] font-medium text-ink-muted">{alertTypeLabel(alert.type)}</span>
                          {unread ? <span className="size-2 rounded-full bg-brand" aria-label="Unread" /> : null}
                          <span className="ml-auto text-[11px] text-ink-faint">{formatAlertTime(alert.createdAt)}</span>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-ink">{alert.title}</p>
                        <p className="mt-1 text-xs leading-5 text-ink-muted">{alert.message}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {alert.emailSent ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                              <Mail className="size-3" aria-hidden="true" />
                              Emailed
                            </span>
                          ) : alert.emailError ? (
                            <span className="text-[11px] text-ink-faint" title={alert.emailError}>
                              Email not sent
                            </span>
                          ) : null}
                          {unread ? (
                            <button
                              type="button"
                              disabled={busy === alert.id}
                              onClick={() => void run(alert.id, () => markRead(alert.id))}
                              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2 py-1 text-[11px] font-semibold text-ink studio-transition hover:bg-brand-soft hover:text-brand"
                            >
                              <Check className="size-3" aria-hidden="true" />
                              Mark as Read
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="border-t border-line px-5 py-3 text-xs text-ink-faint">
          <button type="button" onClick={() => void refresh()} className="font-medium text-brand hover:text-brand-hover">
            Refresh now
          </button>
          <span className="ml-2">· updates every 15 seconds</span>
        </footer>
      </aside>
    </div>
  );
}
