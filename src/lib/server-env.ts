/**
 * Server-only. Reads a Cloudflare Worker secret / env var: process.env first, then the
 * Worker env binding. Never import this from browser code.
 */
export async function serverEnv(name: string): Promise<string | undefined> {
  const fromProcess = typeof process !== "undefined" ? process.env?.[name] : undefined;
  if (fromProcess) return fromProcess;
  try {
    const mod = "cloudflare:workers";
    const cf = (await import(/* @vite-ignore */ mod)) as { env?: Record<string, unknown> };
    const v = cf.env?.[name];
    return typeof v === "string" ? v : undefined;
  } catch {
    return undefined;
  }
}
