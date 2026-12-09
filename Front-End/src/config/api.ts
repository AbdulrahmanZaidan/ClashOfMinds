// Set VITE_API_URL (e.g. in Vercel env vars or a local .env) to point the site at another backend.
export const API_URL: string =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ||
  "https://clashofminds-production.up.railway.app";
