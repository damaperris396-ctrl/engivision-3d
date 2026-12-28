import type { SVGProps } from "react";
import { Link } from "react-router";

/**
 * Panda Draft — Designer Geometric Panda Head Brand Mark.
 *
 * A crisp, architectural CAD-style panda head built from faceted geometry:
 *   - Dark charcoal (#0F172A) ears and eye patches
 *   - Clean white (#FFFFFF) negative-space face geometry
 *   - Subtle Indigo (#4F46E5) drafting accent line + construction ticks
 *   - Crisp "Panda Draft" wordmark (optional, controlled via `showWordmark`)
 *
 * Usage:
 *   <PandaLogo />                  // icon + wordmark (default)
 *   <PandaLogo showWordmark={false} size={28} />  // icon only (favicons, loading states)
 *   <PandaLogo asLink />           // wrapped in a Link to "/" (Navbar)
 */

export interface PandaLogoProps {
  /** Square size of the icon in pixels. */
  size?: number;
  /** Render the "Panda Draft" wordmark next to the icon. */
  showWordmark?: boolean;
  /** Wrap the logo in a react-router Link to `/`. */
  asLink?: boolean;
  /** Optional label override for the link's aria-label. */
  ariaLabel?: string;
  /** Show the indigo drafting blueprint accent (axis ticks / guide line). */
  showDraftingLine?: boolean;
  className?: string;
  /** Wordmark styling overrides (used in dark contexts such as footers). */
  wordmarkClassName?: string;
  /** Force the white negative-space face to stay white even on dark backgrounds. */
  monochrome?: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Icon geometry — 64x64 viewBox, pure geometric CAD construction            */
/* -------------------------------------------------------------------------- */

export function PandaHeadGlyph({
  size = 32,
  showDraftingLine = true,
  monochrome = false,
  className,
  ...rest
}: {
  size?: number;
  showDraftingLine?: boolean;
  monochrome?: boolean;
  className?: string;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "viewBox" | "children">) {
  const CH = "#0F172A"; // Charcoal — ears, patches, nose
  const WH = "#FFFFFF"; // Negative-space face
  const IN = "#4F46E5"; // Indigo drafting accent
  const IN_SOFT = "#A5B4FC";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden={rest["aria-hidden"] ?? true}
      focusable="false"
      {...rest}
    >
      <defs>
        <linearGradient id="pd-face-sheen" x1="14" y1="18" x2="50" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor={monochrome ? "#E2E8F0" : "#EEF2FF"} />
        </linearGradient>
        <linearGradient id="pd-ear-shade" x1="10" y1="10" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1E293B" />
          <stop offset="1" stopColor={CH} />
        </linearGradient>
        <linearGradient id="pd-indigo-stroke" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={IN_SOFT} />
          <stop offset="0.55" stopColor={IN} />
          <stop offset="1" stopColor="#3730A3" />
        </linearGradient>
      </defs>

      {/* Blueprint drafting guide — subtle indigo axis line behind the head */}
      {showDraftingLine ? (
        <g opacity={0.9}>
          <line x1="32" y1="5" x2="32" y2="59" stroke="url(#pd-indigo-stroke)" strokeWidth="0.9" strokeDasharray="2 2.5" />
          <line x1="7" y1="35" x2="57" y2="35" stroke="url(#pd-indigo-stroke)" strokeWidth="0.9" strokeDasharray="2 2.5" />
          <circle cx="32" cy="35" r="17.5" stroke={IN} strokeOpacity="0.28" strokeWidth="0.75" />
        </g>
      ) : null}

      {/* Faceted ears — charcoal geometric half-hexagons */}
      <path d="M12.5 20.5 10.5 11.4 15.6 8.2 22.4 11.9 25.2 18.9 19.4 22.9Z" fill="url(#pd-ear-shade)" />
      <path d="M51.5 20.5 53.5 11.4 48.4 8.2 41.6 11.9 38.8 18.9 44.6 22.9Z" fill="url(#pd-ear-shade)" />
      {/* Inner ear facets */}
      <path d="M14.6 18.6 13.4 13.1 16.1 11.4 19.5 13.5 20.9 17.3Z" fill="#334155" />
      <path d="M49.4 18.6 50.6 13.1 47.9 11.4 44.5 13.5 43.1 17.3Z" fill="#334155" />

      {/* Head silhouette — faceted negative-space white polygon */}
      <path
        d="M32 12.6 43.6 16.1 51.5 23.3 54 34.6 50.6 44.6 42 51.9 32 55 22 51.9 13.4 44.6 10 34.6 12.5 23.3 20.4 16.1Z"
        fill="url(#pd-face-sheen)"
        stroke={CH}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />

      {/* Facet shading — CAD cut lines across the cheeks */}
      <path d="M32 12.6 32 24.2 24.2 30.6 12.5 23.3" stroke={CH} strokeOpacity="0.07" strokeWidth="0.9" fill="none" />
      <path d="M32 12.6 32 24.2 39.8 30.6 51.5 23.3" stroke={CH} strokeOpacity="0.07" strokeWidth="0.9" fill="none" />

      {/* Eye patches — rotated faceted diamonds */}
      <path d="M22.6 29.2 16.9 26.7 14.9 31.8 17.4 38.5 22.9 40.6 26.4 36 25.3 31.4Z" fill={CH} />
      <path d="M41.4 29.2 47.1 26.7 49.1 31.8 46.6 38.5 41.1 40.6 37.6 36 38.7 31.4Z" fill={CH} />

      {/* Eyes — crisp white glint with indigo iris highlight */}
      <ellipse cx="20.9" cy="33.1" rx="2.15" ry="2.35" fill={WH} />
      <ellipse cx="43.1" cy="33.1" rx="2.15" ry="2.35" fill={WH} />
      <circle cx="21.4" cy="33.4" r="0.95" fill={IN} />
      <circle cx="42.6" cy="33.4" r="0.95" fill={IN} />

      {/* Nose — geometric inverted pentagon */}
      <path d="M29.3 42.6 34.7 42.6 33.4 45.4 32 46.4 30.6 45.4Z" fill={CH} />

      {/* Mouth — small CAD notch */}
      <path d="M32 46.4 32 48.3 M27.9 47.4 32 48.3 36.1 47.4" stroke={CH} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />

      {/* Indigo drafting accent — a single crisp stroke under the jaw */}
      {showDraftingLine ? (
        <path
          d="M18.2 51.9 32 57.4 45.8 51.9"
          stroke="url(#pd-indigo-stroke)"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : null}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Full logo (glyph + wordmark)                                              */
/* -------------------------------------------------------------------------- */

export default function PandaLogo({
  size = 32,
  showWordmark = true,
  asLink = false,
  ariaLabel = "Panda Draft home",
  showDraftingLine = true,
  className = "",
  wordmarkClassName = "",
  monochrome = false,
}: PandaLogoProps) {
  const content = (
    <span className={["inline-flex items-center gap-2.5", className].join(" ")}>
      <PandaHeadGlyph size={size} showDraftingLine={showDraftingLine} monochrome={monochrome} />
      {showWordmark ? (
        <span
          className={[
            "heading-tight text-xl font-bold leading-none tracking-tight text-ink",
            wordmarkClassName,
          ].join(" ")}
        >
          Panda Draft
        </span>
      ) : null}
    </span>
  );

  if (!asLink) return content;

  return (
    <Link
      to="/"
      className="inline-flex items-center gap-2.5 rounded-lg studio-transition hover:opacity-90"
      aria-label={ariaLabel}
    >
      {content}
    </Link>
  );
}