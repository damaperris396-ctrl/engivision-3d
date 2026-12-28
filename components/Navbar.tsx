import { useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router";
import { Bell, LogIn, LogOut, Shield, Sparkles, Wand2 } from "lucide-react";

import type { AuthContext } from "../type";
import Button from "./ui/Button";
import AuthModal from "./AuthModal";
import PandaLogo from "./PandaLogo";
import { useSystemAlerts } from "../app/lib/alerts-store";

/**
 * Panda Draft top navigation bar.
 *
 * - Left: geometric Panda Head logo + bold "Panda Draft" wordmark.
 * - Center: Studio / Community / Mechanic Lab / House Studio / Pricing links,
 *   plus the Admin Panel link when the signed-in account is an administrator.
 * - Right: native Log In / Get Started buttons + New Render shortcut.
 */
export default function Navbar() {
  const { isSignedIn, username, isAdmin, signOut } = useOutletContext<AuthContext>();
  const location = useLocation();
  const navigate = useNavigate();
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
      location.pathname === path ? "text-ink" : "text-ink-muted hover:text-ink",
    ].join(" ");

  return (
    <>
      <header className="sticky top-0 z-40 whitespace-nowrap border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Left: brand */}
          <PandaLogo asLink size={30} />

          {/* Center: navigation */}
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            <Link to="/" className={linkClass("/")}>
              Studio
            </Link>
            <Link to="/studio" className={linkClass("/studio")}>
              House Studio
            </Link>
            <Link to="/mechanic" className={linkClass("/mechanic")}>
              Mechanic Lab
            </Link>
            <Link to="/community" className={linkClass("/community")}>
              Community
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
                className={[
                  "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold studio-transition",
                  location.pathname === "/admin"
                    ? "bg-brand-soft text-brand"
                    : "text-brand hover:bg-brand-soft",
                ].join(" ")}
                aria-label={unreadCount > 0 ? `Admin Panel — ${unreadCount} unread alert${unreadCount === 1 ? "" : "s"}` : "Admin Panel"}
              >
                <Shield className="size-4" aria-hidden="true" />
                Admin Panel
                {unreadCount > 0 ? (
                  <span
                    className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white shadow-sm"
                    aria-hidden="true"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : (
                  <Bell className="size-3.5 opacity-60" aria-hidden="true" />
                )}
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
                  onClick={() => navigate("/login")}
                  disabled={isBusy}
                  leftIcon={<LogIn className="size-4" aria-hidden="true" />}
                >
                  Log In
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => navigate("/signup")}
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