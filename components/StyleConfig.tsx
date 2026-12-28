import { Sun, Sparkles } from "lucide-react";

import { DESIGN_STYLES, type DesignStyle } from "../lib/constants";

export interface StyleConfigProps {
  style: DesignStyle;
  onStyleChange: (style: DesignStyle) => void;
  lighting: number;
  onLightingChange: (value: number) => void;
}

const STYLE_DESCRIPTIONS: Record<DesignStyle, string> = {
  "Modern Minimalist": "Clean lines, neutral palette, sculptural furniture.",
  Scandinavian: "Light woods, soft textiles, airy and cozy.",
  "Warm Contemporary": "Warm tones, layered textures, inviting luxury.",
};

/** Style + studio-lighting controls for the 2D-to-3D Studio workspace. */
export default function StyleConfig({ style, onStyleChange, lighting, onLightingChange }: StyleConfigProps) {
  return (
    <div className="studio-card p-5 sm:p-6">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-9 items-center justify-center rounded-lg bg-brand-soft text-brand">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="micro-label text-brand">Style & Room Configuration</p>
          <h3 className="heading-tight text-base font-semibold text-ink">How should Panda Draft dress the room?</h3>
        </div>
      </div>

      <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
        {DESIGN_STYLES.map((option) => {
          const active = style === option;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => onStyleChange(option)}
              className={[
                "rounded-xl border px-4 py-3 text-left studio-transition",
                active
                  ? "border-brand bg-brand-soft ring-1 ring-brand/30"
                  : "border-line bg-white hover:border-brand/40 hover:bg-workspace",
              ].join(" ")}
            >
              <span className={`block text-sm font-semibold ${active ? "text-brand" : "text-ink"}`}>
                {option}
              </span>
              <span className="mt-1 block text-xs leading-5 text-ink-muted">
                {STYLE_DESCRIPTIONS[option]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5">
        <div className="flex items-center justify-between">
          <label htmlFor="studio-lighting" className="micro-label inline-flex items-center gap-1.5">
            <Sun className="size-3.5 text-brand" aria-hidden="true" />
            Studio Lighting
          </label>
          <span className="text-xs font-semibold tabular-nums text-ink-muted">
            {lighting < 0.34 ? "Soft" : lighting < 0.67 ? "Balanced" : "High-key"} · {Math.round(lighting * 100)}%
          </span>
        </div>
        <input
          id="studio-lighting"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={lighting}
          onChange={(event) => onLightingChange(Number(event.target.value))}
          className="mt-3 w-full accent-brand"
          aria-label="Studio lighting intensity"
        />
      </div>
    </div>
  );
}
