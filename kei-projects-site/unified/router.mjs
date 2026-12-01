const music = {
  origin: "https://kei-brstm-hub.vercel.app",
  home: "/music",
  paths: ["/music", "/admin", "/api/admin", "/api/r2", "/api/ogg-catalog", "/_next", "/brstm-lab", "/pack-icons", "/favicon.ico"],
};
const lounge = {
  origin: "https://kei-lounge-cards.vercel.app",
  home: "/lounge",
  paths: ["/lounge", "/card", "/item-counter", "/api/ranks", "/api/player", "/api/item-counter", "/lounge-assets/_next", "/effects", "/fonts"],
};
const tableFiles = new Set([
  "/overlay", "/overlay.html", "/app.js", "/api-client.js", "/browser-engine.js", "/compact.css",
  "/gp-editor.js", "/i18n.js", "/image-command-model.js", "/image-commands.js", "/image-crop.js",
  "/markers.js", "/operator.css", "/overlay-model.js", "/overlay.css", "/overlay.js",
  "/preview-background.png", "/race-assistant.css", "/race-assistant.js", "/realtime.js", "/style.css",
  "/table-core.json", "/table-worker.js",
]);
const tableApi = new Set([
  "/api/health", "/api/session", "/api/state", "/api/connect", "/api/snapshot", "/api/source",
  "/api/commit", "/api/sake", "/api/face", "/api/ocr", "/api/action", "/api/config",
]);

function under(path, prefix) {
  return path === prefix || path.startsWith(prefix + "/");
}

async function forwardExternal(request, url, service) {
  const upstream = new URL(service.origin);
  upstream.pathname = url.pathname;
  upstream.search = url.search;
  const headers = new Headers(request.headers);
  // The other apps use independent login methods. In particular, the Table
  // owner cookie and the OBS read key should never be passed to Vercel.
  for (const name of ["Host", "Cookie", "Referer", "X-Forwarded-Host"]) headers.delete(name);
  if (!under(url.pathname, "/api")) headers.delete("Authorization");

  const forwarded = new Request(new Request(upstream, request), { headers, redirect: "manual" });
  const response = await fetch(forwarded);
  const outgoing = new Headers(response.headers);
  outgoing.delete("Set-Cookie");
  if (response.status >= 300 && response.status < 400 && outgoing.has("Location")) {
    const target = new URL(outgoing.get("Location"), upstream);
    if (target.origin === service.origin) {
      outgoing.set("Location", url.origin + (target.pathname === "/" ? service.home : target.pathname) +
        target.search + target.hash);
    }
  }
  return new Response(response.body, { status: response.status, headers: outgoing });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/table" || path === "/table/") {
      url.pathname = "/";
      return env.TABLE.fetch(new Request(url, request));
    }
    if (tableFiles.has(path) || tableApi.has(path) || under(path, "/pyodide")) {
      // Pass through upgrade responses as-is so Cloudflare keeps the socket live.
      return env.TABLE.fetch(request);
    }
    const service = [music, lounge].find(app => app.paths.some(prefix => under(path, prefix)));
    if (service) return forwardExternal(request, url, service);
    return new Response("Not found", { status: 404 });
  },
};
