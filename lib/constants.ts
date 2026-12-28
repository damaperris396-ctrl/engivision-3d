export const MAX_FILE_SIZE_MB = 10;

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export const DEFAULT_AI_MODEL = 'gemini-2.5-flash-image-preview';

export const DEFAULT_RENDER_PROMPT = `Convert the input 2D architectural floor plan into a photorealistic top-down 3D architectural render.

STRICT REQUIREMENTS:
- Remove all 2D text, letters, numbers, labels, and dimension lines.
- Preserve exact geometry: all walls, rooms, doors, and windows must match the exact lines and positions in the 2D plan without shifting or resizing.
- Add realistic modern furniture, flooring, textures, and fixtures matching the room layouts shown in the plan.
- Use clean, crisp edges, balanced shadows, and bright neutral architectural studio lighting.`;

const ENV_ADMIN_USERNAMES = (import.meta.env.VITE_ADMIN_USERNAMES ?? '')
  .split(',')
  .map((s: string) => s.trim().toLowerCase())
  .filter(Boolean);

export const SUPER_ADMIN_EMAIL = 'damaperris396@gmail.com';
export const SUPER_ADMIN_USERNAME = 'optimistic_house_901263';

const DEFAULT_ADMIN_USERNAMES = ['studio_admin', SUPER_ADMIN_USERNAME];

export const ADMIN_USERNAMES: readonly string[] = Array.from(
  new Set([...DEFAULT_ADMIN_USERNAMES, ...ENV_ADMIN_USERNAMES])
);
export const ADMIN_CONFIG_KV_KEY = 'panda_draft_admin_config';
export const ADMIN_CLAIM_KV_KEY = 'panda_draft_admin_claim';
export const ADMIN_LIST_KV_KEY = 'panda_draft_admin_emails';

export const DESIGN_STYLES = [
  'Modern Minimalist',
  'Scandinavian',
  'Warm Contemporary',
] as const;
export type DesignStyle = (typeof DESIGN_STYLES)[number];
export const DEFAULT_DESIGN_STYLE: DesignStyle = 'Modern Minimalist';
export function lightingPrompt(intensity: number): string {
  const level = Math.max(0, Math.min(1, intensity));
  if (level < 0.34) return 'Soft, low-contrast ambient daylight with gentle shadows.';
  if (level < 0.67) return 'Balanced bright studio lighting with soft architectural shadows.';
  return 'Bright high-key studio lighting with crisp, clearly defined shadows.';
}
