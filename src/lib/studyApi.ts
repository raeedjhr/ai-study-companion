import { handleStaticApiRequest } from "./browserStore";

const IS_STATIC_MODE = process.env.NEXT_PUBLIC_STATIC_MODE === "true";

/**
 * Environment-aware fetch wrapper:
 * - Full-stack mode (local / Node server): calls real Next.js Route Handlers backed by SQLite + Prisma.
 * - Static GitHub Pages mode (NEXT_PUBLIC_STATIC_MODE=true): executes against browser localStorage store.
 */
export async function studyFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  if (IS_STATIC_MODE) {
    return handleStaticApiRequest(input, init);
  }
  return window.fetch(input, init);
}
