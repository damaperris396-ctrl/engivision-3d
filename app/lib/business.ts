/**
 * Public business details shown in the footer and legal pages.
 * Sourced from VITE_* env vars (non-secret, safe to bundle).
 */
export const BUSINESS = {
  name: (import.meta.env.VITE_BUSINESS_NAME as string | undefined) || "Roomify Studio",
  address: (import.meta.env.VITE_BUSINESS_ADDRESS as string | undefined) || "",
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || "support@roomify.example",
  registrationId: (import.meta.env.VITE_BUSINESS_REGISTRATION_ID as string | undefined) || "",
} as const;
