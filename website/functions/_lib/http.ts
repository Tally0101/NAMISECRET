export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

/** OpenAI-style error body, so the app's OpenAI client reads it. */
export const aiError = (status: number, message: string, code: string) =>
  json({ error: { message, type: "nami_error", code } }, status);

export async function readJson<T>(req: Request, maxBytes = 256_000): Promise<T | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text) as T; } catch { return null; }
}
