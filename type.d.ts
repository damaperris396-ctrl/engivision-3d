/**
 * Panda Draft — Global domain types.
 *
 * Every cross-cutting data contract used by routes, components, and the
 * API-backed services lives here so the entire app shares one source of truth.
 */

/* -------------------------------------------------------------------------- */
/*                              Authentication                                */
/* -------------------------------------------------------------------------- */

export interface AuthState {
  /** Whether the current visitor has an active session (Panda Draft account). */
  isSignedIn: boolean;
  /** Display name / username of the signed-in user, or `null` when signed out. */
  username: string | null;
  /** Stable id of the signed-in user, or `null` when signed out. */
  userId: string | null;
  /** Whether the signed-in user has been granted administrator privileges. */
  isAdmin: boolean;
  /** Email of the signed-in Panda Draft account. */
  email?: string | null;
}

/**
 * Auth state plus the async actions used to drive it.
 * This is the exact shape shared with every route through `<Outlet context>`.
 */
export interface AuthContext extends AuthState {
  /** Re-read the current session from scratch and sync local state. */
  refreshAuth: () => Promise<boolean>;
  /** Open the native email/password login page. */
  signIn: () => Promise<boolean>;
  /** End the current session and clear local auth state. */
  signOut: () => Promise<boolean>;
  /** Log in with a Panda Draft account (email + password). */
  loginWithPassword?: (email: string, password: string) => Promise<boolean>;
  /** Create a Panda Draft account. */
  registerWithPassword?: (email: string, password: string, name?: string) => Promise<boolean>;
}

/* -------------------------------------------------------------------------- */
/*                               Design Items                                 */
/* -------------------------------------------------------------------------- */

export interface DesignItem {
  /** Unique identifier of the design (also used in `/visualizer/:id`). */
  id: string;
  /** Human-friendly name shown in cards, headers, and the visualizer. */
  name: string;
  /** Original 2D floor plan / sketch, stored as a data URL or hosted URL. */
  sourceImage: string;
  /** AI-rendered 3D architectural visualization, when generation has finished. */
  renderedImage?: string;
  /** Unix epoch milliseconds (Date.now()) of creation or last update. */
  timestamp: number;
  /** Account id of the owner. Absent on legacy or anonymous designs. */
  ownerId?: string;
  /** Display name of the owner, used for attribution on public designs. */
  username?: string;
  /** Whether the design is visible to everyone in the community gallery. */
  isPublic: boolean;
  /** Whether an administrator has pinned the design as featured. */
  isFeatured?: boolean;
}

/* -------------------------------------------------------------------------- */
/*                           Administration Config                            */
/* -------------------------------------------------------------------------- */

export interface AdminConfig {
  /** Identifier of the AI model used for renders (e.g. "gemini-2.5-flash-image-preview"). */
  aiModel: string;
  /** System prompt that steers the 2D-to-3D architectural transformation. */
  renderPrompt: string;
  /** Maximum upload size accepted by the visualizer, in megabytes. */
  maxFileSizeMB: number;
  /** Global kill-switch for new uploads / renders. */
  allowUploads: boolean;
  /** When true, non-admin visitors see a maintenance notice instead of the app. */
  maintenanceMode: boolean;
}

/* -------------------------------------------------------------------------- */
/*                              Hosting / Assets                              */
/* -------------------------------------------------------------------------- */

/**
 * A file stored in Panda Draft's static hosting that backs a hosted build.
 */
export interface HostedAsset {
  /** File name as stored (e.g. "index.html", "assets/index-abc.js"). */
  name: string;
  /** Full path of the file (e.g. "/Panda Draft/hosting/index.html"). */
  path: string;
  /** Size of the file in bytes. */
  size: number;
  /** `true` for directories and `false` for regular files. */
  isDir: boolean;
  /** Last-modified time as a Unix epoch in milliseconds, when available. */
  modified?: number;
}

/**
 * Configuration describing a hosted Panda Draft static build.
 * Persisted as JSON and editable from `/admin`.
 */
export interface HostingConfig {
  /** Whether static hosting is currently enabled. */
  enabled: boolean;
  /** Hosting subdomain slug the published build is served from (e.g. `panda-draft-abc123`). */
  subdomain: string;
  /** Public host derived from `subdomain`. */
  domain: string;
  /** Directory prefix holding the build output. */
  rootDirectory: string;
  /** Entry document served for every route (SPA fallback). */
  entryFile: string;
  /** Timestamp (epoch ms) of the most recent deployment, when known. */
  deployedAt?: number;
  /** Files that make up the currently deployed build. */
  assets: HostedAsset[];
}
