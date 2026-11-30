import { hubOggIndexKey } from "@/lib/hubOgg";

export async function GET() {
  const base = process.env.R2_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (!base) return Response.json({ entries: {} }, { status: 503 });
  try {
    const upstream = await fetch(`${base}/${hubOggIndexKey}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (upstream.status === 404) return Response.json({ entries: {} });
    if (!upstream.ok) throw new Error("OGG catalog unavailable");
    return new Response(upstream.body, { headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60, stale-while-revalidate=120",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return Response.json({ entries: {} }, { status: 503 });
  }
}
