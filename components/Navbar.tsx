import { useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router";
import { Bell, Box, LogIn, LogOut, Shield, Sparkles, Wand2 } from "lucide-react";

import type { AuthContext } from "../type";
import Button from "./ui/Button";
import AuthModal from "./AuthModal";
import { useSystemAlerts } from "../app/lib/alerts-store";

/**
 * Roomify Studio 2.0 top navigation bar.
 *
 * - Left: indigo isometric cube icon + bold "Roomify" wordmark.
 * - Center: Studio / Community links (plus Studio dashboard tabs when signed in).
 * - Right: ghost "Log In" (door-arrow icon) + solid indigo "Get Started" (sparkle).
 */
export default function Navbar() {
  const { isSignedIn, username, isAdmin, signOut } = useOutletContext<AuthContext>();
  const location = useLocation();
  const [isBusy, setIsBusy] = useState(false);
  const [authModal, setAuthModal] = useState<"login" | "register" | null>(null);
  // Live unread alert badge — polled for admins only (RBAC-guarded endpoint).
  const { unreadCount } = useSystemAlerts(Boolean(isAdmin));

  const handleSignOut = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await signOut();
    } finally {
      setIsBusy(false);
    }
  };

  const scrollToUpload = () => {
    if (location.pathname !== "/") {
      window.location.assign("/#upload");
      return;
    }
    document.getElementById("upload")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const linkClass = (path: string) =>
    [
      "inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium studio-transition",
      location.pathname === path
        ? "text-ink"
        : "text-ink-muted hover:text-ink",
    ].join(" ");

  return (
    <>
      <header className="sticky top-0 z-40 whitespace-nowrap border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Left: brand */}
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-lg text-ink studio-transition hover:opacity-90"
            aria-label="Roomify home"
          >
            <Box className="size-6 text-brand" strokeWidth={2.25} aria-hidden="true" />
            <span className="heading-tight text-xl font-bold tracking-tight">Roomify</span>
          </Link>

          {/* Center: navigation */}
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            <Link to="/" className={linkClass("/")}>
              Studio
            </Link>
            <Link to="/community" className={linkClass("/community")}>
              Community
            </Link>
            <Link to="/mechanic" className={linkClass("/mechanic")}>
              Mechanic Lab
            </Link>
            <Link to="/studio" className={linkClass("/studio")}>
              House Studio
            </Link>
            <Link to="/pricing" className={linkClass("/pricing")}>
              Pricing
            </Link>
            {isSignedIn ? (
              <>
                <Link to="/projects" className={linkClass("/projects")}>
                  My Projects
                </Link>
                <Link to="/social" className={linkClass("/social")}>
                  Social
                </Link>
              </>
            ) : null}
            {isAdmin ? (
              <Link
                to="/admin"
                className="relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-ink-muted studio-transition hover:text-ink"
                aria-label={unreadCount > 0 ? `Admin — ${unreadCount} unread alert${unreadCount === 1 ? "" : "s"}` : "Admin"}
              >
                <Shield className="size-4" aria-hidden="true" />
                Admin
                <Bell className="size-4" aria-hidden="true" />
                {unreadCount > 0 ? (
                  <span
                    className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white shadow-sm"
                    aria-hidden="true"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : null}
              </Link>
            ) : null}
          </nav>

          {/* Right: account controls */}
          <div className="flex items-center gap-2">
            {isSignedIn ? (
              <>
                <span className="hidden items-center gap-1.5 text-sm text-ink-muted sm:inline-flex">
                  Hi, <span className="font-semibold text-ink">{username ?? "designer"}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleSignOut}
                  disabled={isBusy}
                  leftIcon={<LogOut className="size-4" aria-hidden="true" />}
                >
                  Log Out
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setAuthModal("login")}
                  disabled={isBusy}
                  leftIcon={<LogIn className="size-4" aria-hidden="true" />}
                >
                  Log In
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setAuthModal("register")}
                  rightIcon={<Sparkles className="size-4" aria-hidden="true" />}
                >
                  Get Started
                </Button>
              </>
            )}
            {isSignedIn ? (
              <Button
                variant="primary"
                size="sm"
                onClick={scrollToUpload}
                rightIcon={<Wand2 className="size-4" aria-hidden="true" />}
              >
                New Render
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {authModal ? (
        <AuthModal
          mode={authModal}
          onModeChange={setAuthModal}
          onClose={() => setAuthModal(null)}
        />
      ) : null}
    </>
  );
}
