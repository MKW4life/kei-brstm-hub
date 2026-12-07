import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile, stat } from "node:fs/promises";
import { join, dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(projectDir, "public");
const screenshotsDir = process.env.KEI_TEST_SCREENSHOTS_DIRECTORY || join(projectDir, "artifacts");
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const sitePath = (pathname.endsWith("/") ? pathname + "index.html" : pathname).replace(/^\/+/, "");
  const filename = resolve(publicDir, sitePath);
  if (!filename.startsWith(publicDir + sep)) {
    response.writeHead(403).end();
    return;
  }
  try {
    if (!(await stat(filename)).isFile()) throw Error("Not a file");
    response.writeHead(200, {
      "content-type": types[extname(filename)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(await readFile(filename));
  } catch {
    response.writeHead(404).end("Not found");
  }
});

await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port;
let browser;
try {
  await mkdir(screenshotsDir, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.KEI_TEST_CHROME });

  for (const [device, width, height] of [
    ["desktop", 1440, 900],
    ["mobile", 390, 844],
    ["small-mobile", 320, 700],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load" });
    assert.equal(await page.title(), "Kei Projects");
    assert.equal(await page.getByRole("heading", { name: "Kei Projects" }).count(), 1);
    assert.equal(await page.locator(".project-card:visible").count(), 3);
    const social = page.getByRole("region", { name: "KeiのSNS" });
    assert.equal(await social.isVisible(), true);
    assert.equal(await social.getByRole("heading").count(), 0);
    assert.equal(await social.getByRole("link").count(), 6);
    assert.equal(await page.getByRole("region", { name: "アニメ評価" }).count(), 0);
    await social.getByRole("link", { name: "アニメ評価", exact: true }).click();
    assert.match(new URL(page.url()).pathname, /^\/anime\/?$/);
    const anime = page.getByRole("region", { name: "アニメ評価" });
    await anime.getByRole("button", { name: "Tier表", exact: true }).waitFor();
    const posterSizes = await anime.locator('.anime-card .anime-poster').evaluateAll(posters =>
      posters.map(poster => [poster.clientWidth, poster.clientHeight])
    );
    assert.ok(posterSizes.length >= 43, "MyList works are visible");
    assert.ok(posterSizes.every(([w, h]) =>
      Math.abs(w - posterSizes[0][0]) <= 1 && Math.abs(h - posterSizes[0][1]) <= 1
    ));
    const title = anime.getByRole("button", { name: "ワールドトリガー", exact: true });
    await title.click();
    const details = anime.getByRole("dialog", { name: "ワールドトリガー" });
    await details.getByText("シーズン・関連作の評価").waitFor();
    const season = details.getByRole("group", { name: /2ndシーズン/ });
    await season.locator('label:has(input[value="5"])').click();
    await details.getByRole("group", { name: "キャラクターの好み", exact: true }).locator('label:has(input[value="5"])').click();
    await details.getByLabel("視聴状況").selectOption("planned");
    await details.getByLabel("視聴予定日").fill("2027-01-03");
    await details.getByRole("button", { name: "保存", exact: true }).click();
    await anime.getByRole("button", { name: "視聴予定" }).click();
    assert.equal(await anime.locator('time[datetime="2027-01-03"]').count(), 1);
    await anime.getByRole("button", { name: /ワールドトリガー/ }).click();
    await details.getByLabel("視聴状況").selectOption("watching");
    await details.getByRole("button", { name: "保存", exact: true }).click();
    assert.equal(await anime.locator('time[datetime="2027-01-03"]').count(), 0);
    await anime.getByRole("button", { name: "視聴途中", exact: true }).click();
    await anime.getByRole("button", { name: /ワールドトリガー/ }).waitFor();
    await anime.getByRole("button", { name: "Tier表", exact: true }).click();
    await anime.getByRole("searchbox").fill("ワールドトリガー");
    const fourthTier = anime.locator('[data-anime-tier="4"]');
    await title.dragTo(fourthTier);
    await fourthTier.getByRole("button", { name: "ワールドトリガー", exact: true }).waitFor();
    await anime.getByRole("button", { name: "視聴済み", exact: true }).click();
    await anime.getByRole("button", { name: /ワールドトリガー/ }).waitFor();
    await page.reload({ waitUntil: "load" });
    await anime.locator('[data-anime-tier="4"]').getByRole("button", { name: "ワールドトリガー" }).click();
    assert.ok(await season.getByRole("radio", { name: "星5" }).isChecked());
    assert.equal(await details.getByLabel("視聴状況").inputValue(), "watched");
    assert.equal(await details.getByLabel("視聴状況").isDisabled(), true);
    await page.keyboard.press("Escape");
    await anime.getByRole("button", { name: "Tier表を共有", exact: true }).click();
    const share = await anime.getByLabel("共有リンク").inputValue();
    assert.match(share, /#tier=world-trigger:45\.world-trigger-s2:5/);
    const viewer = await browser.newPage({ viewport: { width, height } });
    await viewer.goto(share, { waitUntil: "load" });
    await viewer.getByText("共有されたTier表", { exact: false }).waitFor();
    await viewer.locator('[data-anime-tier="4"]').getByRole("button", { name: "ワールドトリガー", exact: true }).click();
    assert.equal(await viewer.getByRole("button", { name: "保存", exact: true }).isVisible(), false);
    assert.ok(await viewer.getByRole("group", { name: "キャラクターの好み", exact: true }).getByRole("radio", { name: "星5" }).isChecked());
    assert.equal(await viewer.evaluate(() => localStorage.getItem("kei-projects-anime-v1")), null);
    await viewer.close();
    assert.equal(await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    ), false, `Anime page horizontal overflow at width ${width}`);
    await page.getByRole("link", { name: "Kei Projects ホーム", exact: true }).click();
    assert.equal(new URL(page.url()).pathname, "/");
    assert.doesNotMatch(await page.locator("main").innerText(), /↗/);
    assert.equal(await page.getByRole("link", { name: /Item Overlay|Track Stats/ }).count(), 0);
    for (const [text, href] of [
      ["BRSTMを探す", "/music"],
      ["ラウンジカードを開く", "/lounge"],
      ["テーブルを開く", "/table"],
    ]) {
      const link = page.getByRole("link", { name: new RegExp(text) });
      assert.equal(await link.count(), 1);
      assert.equal(new URL(await link.getAttribute("href"), page.url()).pathname, href);
    }

    const horizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    assert.equal(horizontalOverflow, false, `Horizontal overflow at width ${width}`);
    assert.deepEqual(errors, [], `JavaScript errors on ${device}`);
    await page.screenshot({ path: join(screenshotsDir, `kei-projects-${device}.png`), fullPage: true });
    console.log(`PASS ${device} landing page links, layout, and screenshot`);

    await page.close();
  }

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mobile.goto(`http://127.0.0.1:${port}/anime/`);
  await mobile.getByRole("searchbox").fill("ワールドトリガー");
  const grip = mobile.locator(".anime-card-cell").filter({ hasText: "ワールドトリガー" }).locator(".anime-drag-grip");
  await grip.scrollIntoViewIfNeeded();
  const targets = await mobile.context().newCDPSession(mobile);
  const point = async locator => {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  };
  await targets.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await point(grip)] });
  const mobileDock = mobile.locator("#anime-drop-dock");
  await mobileDock.waitFor();
  const thirdStar = mobileDock.locator('[data-anime-drop-score="3"]');
  await targets.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [await point(thirdStar)] });
  await targets.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await mobile.locator('[data-anime-tier="3"]').getByRole("button", { name: "ワールドトリガー", exact: true }).waitFor();
  await mobile.close();
  console.log("PASS touch drag to the rating dock");
} finally {
  if (browser) await browser.close();
  await new Promise((ok) => server.close(ok));
}
