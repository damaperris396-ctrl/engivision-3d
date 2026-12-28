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
import { signIn as puterSignIn, signOut as puterSignOut } from "../lib/puter.action";
import { api, type ApiUser } from "./lib/api";
import CookieConsent from "../components/CookieConsent";
import SiteFooter from "../components/SiteFooter";
import SiteAssistant from "../components/SiteAssistant";
import appCssHref from "./app.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: appCssHref },
  { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
];

export const meta: MetaFunction = () => [
  { title: "Roomify — AI 2D-to-3D Architectural Visualization" },
  {
    name: "description",
    content:
      "Turn floor plans and 2D sketches into photorealistic 3D architectural visualizations with AI.",
  },
];

const EMPTY_AUTH_STATE: AuthState = {
  isSignedIn: false,
  username: null,
  userId: null,
  isAdmin: false,
  email: null,
};

function authStateFromApiUser(user: ApiUser | null): AuthState {
  if (!user) return EMPTY_AUTH_STATE;
  return {
    isSignedIn: true,
    username: user.name || user.email.split("@")[0] || "designer",
    userId: user.id,
    isAdmin: user.role === "ADMIN",
    email: user.email,
  };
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
          <p className="micro-label text-brand">Roomify</p>
          <h1 className="heading-tight mt-3 text-3xl font-semibold text-ink">
            Blueprint not found
          </h1>
          <p className="mt-3 text-sm leading-6 text-ink-muted">
            The page you requested does not exist. Head back to the studio to keep
            building.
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
        <p className="micro-label text-danger">Roomify</p>
        <h1 className="heading-tight mt-3 text-3xl font-semibold text-ink">
          Something went wrong
        </h1>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          Roomify hit an unexpected error. Your saved projects are safe — try reloading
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
/*  App root — owns Puter auth state                                          */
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
   * Resolves the active session PASSIVELY via the Roomify API cookie only.
   *
   * ZERO `puter.*` calls happen on initial page load for unauthenticated
   * visitors — that is what used to trigger the Puter sign-in modal. The Puter
   * SDK is only touched inside the explicit `signIn()` click handler below.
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
      // API unreachable — treat as signed out (no Puter call, no popup).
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
      const { user } = await api.auth.login(email, password);
      const state = authStateFromApiUser(user);
      setAuthState(state);
      if (state.isAdmin) navigate("/admin");
      return true;
    },
    [navigate],
  );

  const registerWithPassword = useCallback(
    async (email: string, password: string, name?: string): Promise<boolean> => {
      const { user } = await api.auth.register(email, password, name, {
        agreeToTerms: true,
        ageConfirmed: true,
      });
      setAuthState(authStateFromApiUser(user));
      return true;
    },
    [],
  );

  const signIn = useCallback(async (): Promise<boolean> => {
    // Explicit user click ONLY: this is the one place Puter's sign-in popup may open.
    const started = await puterSignIn();
    if (!started) return false;
    const { user, isAdmin } = await resolveSession();
    if (isAdmin) navigate("/admin");
    return user.isSignedIn;
  }, [navigate, resolveSession]);

  const signOut = useCallback(async (): Promise<boolean> => {
    await api.auth.logout().catch(() => undefined);
    const signedOut = await puterSignOut();
    if (!signedOut) return false;
    setAuthState(EMPTY_AUTH_STATE);
    return true;
  }, []);

  // Hydrate the session exactly once on mount — no reload loops on re-renders.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { isAdmin } = await resolveSession();
      if (cancelled) return;
      // After an OAuth round-trip the admin may land on the home page; send
      // them straight to the control panel. Never hijack another route.
      if (isAdmin && pathnameRef.current === "/") {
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
