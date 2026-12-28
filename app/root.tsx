import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useNavigate,
  useRouteError,
} from "react-router";
import type { LinksFunction, MetaFunction } from "react-router";

import type { AuthContext, AuthState } from "../type";
import { api, ApiError, type ApiUser } from "./lib/api";
import { isBackendUnavailable } from "./lib/api";
import CookieConsent from "../components/CookieConsent";
import SiteFooter from "../components/SiteFooter";
import SiteAssistant from "../components/SiteAssistant";
import PandaLogo from "../components/PandaLogo";
import appCssHref from "./app.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: appCssHref },
  { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
];

export const meta: MetaFunction = () => [
  { title: "Panda Draft — AI 2D-to-3D Architectural Visualization & 3D Model Warehouse" },
  {
    name: "description",
    content:
      "Panda Draft turns floor plans and 2D sketches into photorealistic 3D architectural visualizations, with a GitHub-backed .glb model warehouse and interactive Three.js viewport.",
  },
  { property: "og:title", content: "Panda Draft — AI 2D-to-3D Architectural Visualization" },
  { property: "og:description", content: "Geometric CAD precision meets photorealistic 3D renders and interactive model inspection." },
];

const EMPTY_AUTH_STATE: AuthState = {
  isSignedIn: false,
  username: null,
  userId: null,
  isAdmin: false,
  email: null,
};

/** Permanently authorized Super Admin — always gets ADMIN role and /admin access. */
export const SUPER_ADMIN_EMAIL = "damaperris396@gmail.com";

const LOCAL_SESSION_KEY = "panda_draft_local_account_v1";

interface LocalAccountRecord {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
  passwordHash: string;
}

function authStateFromApiUser(user: ApiUser | null): AuthState {
  if (!user) return EMPTY_AUTH_STATE;
  const isSuperAdmin = user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  return {
    isSignedIn: true,
    username: user.name || user.email.split("@")[0] || "designer",
    userId: user.id,
    isAdmin: user.role === "ADMIN" || isSuperAdmin,
    email: user.email,
  };
}

/** True when the API could not service the request (unreachable or a static-asset 405/404). */
function shouldUseLocalFallback(error: unknown): boolean {
  if (isBackendUnavailable(error)) return true;
  if (error instanceof ApiError) return [0, 404, 405, 502, 503, 504].includes(error.status);
  return error instanceof Error && /unreachable|unexpected|405|not allowed/i.test(error.message);
}

/* -------------------------------------------------------------------------- */
/*  Resilient local/KV fallback auth                                          */
/*  Keeps login working when Postgres / the API is offline. Passwords are     */
/*  hashed with SHA-256 (Web Crypto) before touching localStorage.            */
/* -------------------------------------------------------------------------- */

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    // Very old fallback — not cryptographically strong, only for non-secure contexts.
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) hash = (hash * 31 + input.charCodeAt(i)) | 0;
    return `weak-${hash}`;
  }
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function readLocalAccount(): LocalAccountRecord | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSION_KEY);
    return raw ? (JSON.parse(raw) as LocalAccountRecord) : null;
  } catch {
    return null;
  }
}

function writeLocalAccount(record: LocalAccountRecord | null): void {
  try {
    if (record) window.localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(record));
    else window.localStorage.removeItem(LOCAL_SESSION_KEY);
  } catch {
    // ignore storage failures
  }
}

function localAccountToState(record: LocalAccountRecord): AuthState {
  return {
    isSignedIn: true,
    username: record.name || record.email.split("@")[0] || "designer",
    userId: record.id,
    isAdmin: record.role === "ADMIN" || record.email.toLowerCase() === SUPER_ADMIN_EMAIL,
    email: record.email,
  };
}

/** Signs in against the local fallback store (used only when the API is down). */
async function localLogin(email: string, password: string): Promise<AuthState> {
  const normalized = email.trim().toLowerCase();
  const isSuper = normalized === SUPER_ADMIN_EMAIL;
  const passwordHash = await sha256Hex(password);
  const existing = readLocalAccount();

  if (existing && existing.email.toLowerCase() === normalized) {
    if (existing.passwordHash !== passwordHash) throw new Error("Incorrect email or password");
    const upgraded = { ...existing, role: isSuper ? ("ADMIN" as const) : existing.role };
    writeLocalAccount(upgraded);
    return localAccountToState(upgraded);
  }

  if (!isSuper) {
    // No local record and the backend is offline — we cannot verify arbitrary accounts.
    throw new Error("The server is offline. Sign in as the Super Admin, or start the API to use other accounts.");
  }
  const record: LocalAccountRecord = {
    id: "super-admin-local",
    email: normalized,
    name: "Super Admin",
    role: "ADMIN",
    passwordHash,
  };
  writeLocalAccount(record);
  return localAccountToState(record);
}

async function localRegister(email: string, password: string, name?: string): Promise<AuthState> {
  const normalized = email.trim().toLowerCase();
  const isSuper = normalized === SUPER_ADMIN_EMAIL;
  const record: LocalAccountRecord = {
    id: `local-${Date.now().toString(36)}`,
    email: normalized,
    name: name?.trim() || normalized.split("@")[0] || "designer",
    role: isSuper ? "ADMIN" : "USER",
    passwordHash: await sha256Hex(password),
  };
  writeLocalAccount(record);
  return localAccountToState(record);
}

/* -------------------------------------------------------------------------- */
/*  Error boundary                                                            */
/* -------------------------------------------------------------------------- */

export function ErrorBoundary() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-workspace p-6">
        <div className="studio-card w-full max-w-lg p-8">
          <PandaLogo showWordmark wordmarkClassName="text-sm" size={24} />
          <h1 className="heading-tight mt-4 text-3xl font-semibold text-ink">
            Blueprint not found
          </h1>
          <p className="mt-3 text-sm leading-6 text-ink-muted">
            The page you requested does not exist. Head back to the studio to keep
            drafting.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-brand px-4 text-sm font-medium text-white studio-transition hover:bg-brand-hover"
          >
            Back to Studio
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-workspace p-6">
      <div className="studio-card w-full max-w-lg p-8">
        <PandaLogo showWordmark wordmarkClassName="text-sm" size={24} />
        <h1 className="heading-tight mt-4 text-3xl font-semibold text-ink">
          Something went wrong
        </h1>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          Panda Draft hit an unexpected error. Your saved projects are safe — try reloading
          the page.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-brand px-4 text-sm font-medium text-white studio-transition hover:bg-brand-hover"
        >
          Back to Studio
        </Link>
      </div>
    </main>
  );
}

/* -------------------------------------------------------------------------- */
/*  Document shell                                                            */
/* -------------------------------------------------------------------------- */

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="min-h-dvh bg-canvas font-sans text-ink antialiased">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/* -------------------------------------------------------------------------- */
/*  App root — owns native email/password auth state                          */
/* -------------------------------------------------------------------------- */

export default function App() {
  const [authState, setAuthState] = useState<AuthState>(EMPTY_AUTH_STATE);
  const navigate = useNavigate();
  const location = useLocation();
  // Latest pathname for async callbacks, so we can avoid redirecting an admin
  // who is already on another page of the studio (e.g. the visualizer).
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  /**
   * Resolves the active session via the Panda Draft API httpOnly cookie, with
   * a local fallback when the backend is unreachable. Zero third-party calls.
   */
  const resolveSession = useCallback(async (): Promise<{ user: AuthState; isAdmin: boolean }> => {
    try {
      const { user } = await api.auth.me();
      if (user) {
        const state = authStateFromApiUser(user);
        setAuthState(state);
        return { user: state, isAdmin: state.isAdmin };
      }
    } catch {
      // API unreachable — check the local fallback below.
      const local = typeof window !== "undefined" ? readLocalAccount() : null;
      if (local) {
        const state = localAccountToState(local);
        setAuthState(state);
        return { user: state, isAdmin: state.isAdmin };
      }
    }

    const local = typeof window !== "undefined" ? readLocalAccount() : null;
    if (local) {
      const state = localAccountToState(local);
      setAuthState(state);
      return { user: state, isAdmin: state.isAdmin };
    }

    setAuthState(EMPTY_AUTH_STATE);
    return { user: EMPTY_AUTH_STATE, isAdmin: false };
  }, []);

  const refreshAuth = useCallback(async (): Promise<boolean> => {
    const { user } = await resolveSession();
    return user.isSignedIn;
  }, [resolveSession]);

  const loginWithPassword = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      try {
        const { user } = await api.auth.login(email, password);
        const state = authStateFromApiUser(user);
        setAuthState(state);
        if (state.isAdmin) navigate("/admin");
        return true;
      } catch (err) {
        // Network / API unavailable or 405 from static-only deploy → resilient local login fallback.
        if (shouldUseLocalFallback(err)) {
          const state = await localLogin(email, password);
          setAuthState(state);
          if (state.isAdmin) navigate("/admin");
          return true;
        }
        throw err;
      }
    },
    [navigate],
  );

  const registerWithPassword = useCallback(
    async (email: string, password: string, name?: string): Promise<boolean> => {
      try {
        const { user } = await api.auth.register(email, password, name, {
          agreeToTerms: true,
          ageConfirmed: true,
        });
        const state = authStateFromApiUser(user);
        setAuthState(state);
        if (state.isAdmin) navigate("/admin");
        return true;
      } catch (err) {
        if (shouldUseLocalFallback(err)) {
          const state = await localRegister(email, password, name);
          setAuthState(state);
          if (state.isAdmin) navigate("/admin");
          return true;
        }
        throw err;
      }
    },
    [navigate],
  );

  const signIn = useCallback(async (): Promise<boolean> => {
    // Native email + password auth — navigate to the dedicated /login page.
    navigate("/login");
    return false;
  }, [navigate]);

  const signOut = useCallback(async (): Promise<boolean> => {
    await api.auth.logout().catch(() => undefined);
    writeLocalAccount(null);
    setAuthState(EMPTY_AUTH_STATE);
    navigate("/");
    return true;
  }, [navigate]);

  // Hydrate the session exactly once on mount — no reload loops on re-renders.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { isAdmin } = await resolveSession();
      if (cancelled) return;
      // After sign-in the admin may land on the home page; send them straight
      // to the control panel. Never hijack another route.
      if (isAdmin && (pathnameRef.current === "/" || pathnameRef.current === "/login")) {
        navigate("/admin", { replace: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate, resolveSession]);

  const context: AuthContext = useMemo(
    () => ({ ...authState, refreshAuth, signIn, signOut, loginWithPassword, registerWithPassword }),
    [authState, refreshAuth, signIn, signOut, loginWithPassword, registerWithPassword],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex-1">
        <Outlet context={context} />
      </div>
      <SiteFooter />
      <CookieConsent />
      <SiteAssistant />
    </div>
  );
}