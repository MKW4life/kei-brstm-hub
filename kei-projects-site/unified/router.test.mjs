import assert from "node:assert/strict";
import test from "node:test";
import gateway from "./router.mjs";

const site = "https://kei-projects.kei-projects.workers.dev";
const tableCalls = [];
const upgrade = { status: 101, webSocket: {} };
const env = {
  TABLE: { fetch: async request => {
    tableCalls.push(request);
    return request.headers.has("Upgrade") ? upgrade : new Response("Table");
  } },
};

test("the editor and OBS assets are served by the same Table deployment", async () => {
  const editor = await gateway.fetch(new Request(site + "/table"), env);
  assert.equal(await editor.text(), "Table");
  assert.equal(tableCalls.at(-1).url, site + "/");
  for (const path of ["/overlay?session=test&key=key", "/pyodide/pyodide.mjs", "/api/state?session=test&key=key"]) {
    await gateway.fetch(new Request(site + path), env);
    assert.equal(tableCalls.at(-1).url, site + path);
  }
  const request = new Request(site + "/api/connect?session=test&key=key", {
    headers: { Origin: site, Upgrade: "websocket", Cookie: "pitwall_session=owner" },
  });
  assert.equal(await gateway.fetch(request, env), upgrade);
  assert.equal(tableCalls.at(-1).headers.get("Origin"), site);
  assert.equal(tableCalls.at(-1).headers.get("Cookie"), "pitwall_session=owner");
  assert.equal(tableCalls.at(-1).url, request.url);
});

test("Lounge and Music keep separate API and asset routes on fixed upstream hosts", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("OK"));
  for (const [path, host] of [
    ["/music", "kei-brstm-hub.vercel.app"],
    ["/admin/login", "kei-brstm-hub.vercel.app"],
    ["/api/ogg-catalog", "kei-brstm-hub.vercel.app"],
    ["/api/r2/upload-url", "kei-brstm-hub.vercel.app"],
    ["/_next/static/chunks/music.js", "kei-brstm-hub.vercel.app"],
    ["/brstm-lab/conversion-worker.mjs", "kei-brstm-hub.vercel.app"],
    ["/lounge", "kei-lounge-cards.vercel.app"],
    ["/card?data=abc", "kei-lounge-cards.vercel.app"],
    ["/api/player?name=Test", "kei-lounge-cards.vercel.app"],
    ["/lounge-assets/_next/static/chunks/lounge.js", "kei-lounge-cards.vercel.app"],
  ]) {
    const reply = await gateway.fetch(new Request(site + path, {headers: {Cookie: "pitwall_session=owner"}}), env);
    assert.equal(reply.status, 200);
    const request = upstream.mock.calls.at(-1).arguments[0];
    assert.equal(request.url, "https://" + host + path);
    assert.equal(request.headers.has("Cookie"), false);
    assert.equal(request.redirect, "manual");
  }
  const missing = await gateway.fetch(new Request(site + "/unmapped"), env);
  assert.equal(missing.status, 404);
  assert.equal(upstream.mock.callCount(), 10);
});

test("an admin API passes its bearer and body, while upstream cookies are discarded", async t => {
  t.mock.method(globalThis, "fetch", async request => {
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("Authorization"), "Bearer admin");
    assert.equal(request.headers.has("Referer"), false);
    assert.deepEqual(await request.json(), {key: "previews/test.ogg"});
    return new Response("{}", {headers: {"Set-Cookie": "pitwall_session=foreign"}});
  });
  const reply = await gateway.fetch(new Request(site + "/api/r2/upload-url", {
    method: "POST",
    body: '{"key":"previews/test.ogg"}',
    headers: {Authorization: "Bearer admin", Referer: site + "/admin"},
  }), env);
  assert.equal(reply.headers.has("Set-Cookie"), false);
});

test("same-service redirects stay on the unified host and root redirects return to the app", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(null, {status: 307, headers: {Location: "https://kei-lounge-cards.vercel.app/?lang=en#card"}}));
  const reply = await gateway.fetch(new Request(site + "/lounge"), env);
  assert.equal(reply.status, 307);
  assert.equal(reply.headers.get("Location"), site + "/lounge?lang=en#card");
});
