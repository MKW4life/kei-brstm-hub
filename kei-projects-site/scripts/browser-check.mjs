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
  ".png": "image/png",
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
    const social = page.getByRole("navigation", { name: "KeiのSNS" });
    assert.equal(await social.isVisible(), true);
    assert.equal(await social.getByRole("heading").count(), 0);
    assert.equal(await social.getByRole("link").count(), 3);
    assert.equal(await page.getByRole("region", { name: "アニメ評価" }).count(), 0);
    await page.getByRole("link", { name: "アニメ評価", exact: true }).click();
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
    await anime.getByRole("button", { name: "ギャラリー" }).click();
    assert.equal(await anime.locator(".anime-gallery .gallery-status").count(), posterSizes.length);
    await anime.getByRole("button", { name: "Tier表", exact: true }).click();
    const title = anime.getByRole("button", { name: "ワールドトリガー", exact: true });
    assert.equal(await anime.locator('#anime-drop-dock + .anime-tiers [data-anime-tier="0"]').count(), 1);
    assert.equal(await anime.locator('.anime-tiers:has([data-anime-tier="5"]) + #anime-drop-dock').count(), 1);
    await title.click();
    const details = anime.getByRole("dialog", { name: "ワールドトリガー" });
    await details.getByText("シーズン・関連作の評価").waitFor();
    const season = details.getByRole("group", { name: /2ndシーズン/ });
    await season.locator('label:has(input[value="5"])').click();
    await details.getByRole("group", { name: "キャラクターの好み", exact: true }).locator('label:has(input[value="5"])').click();
    await details.getByLabel("視聴状況").selectOption("unwatched");
    await details.getByLabel("視聴予定日").fill("2027-01-03");
    await details.getByRole("button", { name: "保存", exact: true }).click();
    assert.equal(await anime.getByRole("button", { name: "視聴予定", exact: true }).count(), 0);
    await anime.getByRole("button", { name: "未視聴", exact: true }).click();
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
    await title.dragTo(anime.locator('#anime-drop-dock [data-anime-drop-score="4"]'));
    await fourthTier.getByRole("button", { name: "ワールドトリガー", exact: true }).waitFor();
    await anime.getByRole("button", { name: "視聴済み", exact: true }).click();
    await anime.getByRole("button", { name: /ワールドトリガー/ }).waitFor();
    await page.reload({ waitUntil: "load" });
    await anime.locator('[data-anime-tier="4"]').getByRole("button", { name: "ワールドトリガー" }).click();
    assert.ok(await season.getByRole("radio", { name: "星5" }).isChecked());
    assert.equal(await details.getByLabel("視聴状況").inputValue(), "watched");
    await details.getByLabel("視聴状況").selectOption("watching");
    await details.getByRole("button", { name: "保存", exact: true }).click();
    await anime.getByRole("button", { name: "視聴途中", exact: true }).click();
    const inProgress = anime.getByRole("button", { name: /ワールドトリガー/ });
    await inProgress.waitFor();
    await inProgress.dragTo(anime.locator('[data-anime-drop-status="watched"]'));
    assert.equal(await inProgress.count(), 0);
    await anime.getByRole("button", { name: "視聴済み", exact: true }).click();
    await anime.getByRole("button", { name: /ワールドトリガー/ })
      .dragTo(anime.locator('[data-anime-drop-status="watching"]'));
    await anime.getByRole("button", { name: "視聴途中", exact: true }).click();
    await inProgress.waitFor();
    await anime.getByRole("button", { name: "Tier表", exact: true }).click();

    await anime.getByRole("button", { name: "設定", exact: true }).click();
    const settings = anime.getByRole("dialog", { name: "星ごとの評価コメント" });
    await settings.getByLabel("星 4", { exact: true }).fill("何度でも見たい");
    await settings.getByRole("button", { name: "保存", exact: true }).click();
    await fourthTier.getByText("何度でも見たい").waitFor();

    await anime.getByRole("button", { name: "作品を追加", exact: true }).click();
    const add = anime.getByRole("dialog", { name: "作品を追加" });
    await add.getByLabel("作品名", { exact: true }).fill("追加テスト作品");
    await add.getByLabel(/シーズン・関連作/).fill("シーズン1\n劇場版");
    await add.getByRole("button", { name: "追加", exact: true }).click();
    const newTitle = anime.getByRole("button", { name: "追加テスト作品", exact: true });
    await newTitle.click();
    const added = anime.getByRole("dialog", { name: "追加テスト作品" });
    await added.getByRole("group", { name: "劇場版", exact: true }).waitFor();
    await added.getByRole("group", { name: "総合評価" }).locator('label:has(input[value="5"])').click();
    assert.equal(await added.getByLabel("視聴状況").inputValue(), "watched");
    await added.getByRole("button", { name: "保存", exact: true }).click();
    await page.reload();
    await newTitle.waitFor();
    await fourthTier.getByText("何度でも見たい").waitFor();
    await anime.getByRole("searchbox").fill("ポケモン");
    await anime.getByRole("button", { name: "ポケットモンスター", exact: true }).click();
    const pokemon = anime.getByRole("dialog", { name: "ポケットモンスター", exact: true });
    await pokemon.getByRole("searchbox", { name: "シーズン・関連作を検索" }).fill("ミュウツーの逆襲");
    assert.equal(await pokemon.getByRole("group", { name: /劇場版 ミュウツーの逆襲/ }).count(), 2);
    await pokemon.getByRole("button", { name: "閉じる" }).click();
    await anime.getByRole("searchbox").fill("DATE A LIVE");
    await anime.getByRole("button", { name: "デート・ア・ライブ", exact: true }).click();
    const dateALive = anime.getByRole("dialog", { name: "デート・ア・ライブ", exact: true });
    await dateALive.getByRole("group", { name: "デート・ア・ライブⅤ", exact: true }).waitFor();
    await dateALive.getByRole("group", { name: /デート・ア・ライブF Last Date/ }).waitFor();
    await dateALive.getByRole("button", { name: "閉じる" }).click();
    await anime.getByRole("searchbox").clear();

    if (device === "desktop") {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await anime.getByRole("button", { name: "画像をコピー", exact: true }).click();
      await anime.getByText("Tier表の画像をコピーしました。").waitFor();
      assert.ok(await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return (await item.getType("image/png")).size > 1_000;
      }));
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        anime.getByRole("button", { name: "PNGを保存", exact: true }).click(),
      ]);
      assert.equal(download.suggestedFilename(), "kei-anime-tier.png");
      const png = await readFile(await download.path());
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.ok(png.readUInt32BE(16) > 600 && png.readUInt32BE(20) > 500);
    }
    await anime.getByRole("button", { name: "Tier表を共有", exact: true }).click();
    const share = await anime.getByLabel("共有リンク").inputValue();
    assert.match(share, /#tier=world-trigger:45\.world-trigger-s2:5/);
    const viewer = await browser.newPage({ viewport: { width, height } });
    await viewer.goto(share, { waitUntil: "load" });
    await viewer.getByText("共有されたTier表", { exact: false }).waitFor();
    await viewer.getByRole("button", { name: "追加テスト作品", exact: true }).waitFor();
    await viewer.getByText("何度でも見たい").waitFor();
    await viewer.locator('[data-anime-tier="4"]').getByRole("button", { name: "ワールドトリガー", exact: true }).click();
    assert.equal(await viewer.getByRole("button", { name: "保存", exact: true }).isVisible(), false);
    assert.equal(await viewer.locator("#anime-edit").isVisible(), false);
    assert.ok(await viewer.getByRole("group", { name: "キャラクターの好み", exact: true }).getByRole("radio", { name: "星5" }).isChecked());
    assert.equal(await viewer.evaluate(() => localStorage.getItem("kei-projects-anime-v1")), null);
    await viewer.close();
    await anime.getByRole("searchbox").fill("追加テスト作品");
    await newTitle.click();
    await added.getByLabel("視聴状況").selectOption("unwatched");
    assert.ok(await added.getByRole("group", { name: "総合評価" }).getByRole("radio", { name: "未視聴" }).isChecked());
    await added.getByRole("button", { name: "保存", exact: true }).click();
    assert.equal(await newTitle.count(), 0);
    const unwatchedTab = anime.getByRole("button", { name: "未視聴", exact: true });
    await unwatchedTab.click();
    const listCard = anime.getByRole("button", { name: /追加テスト作品/ });
    await listCard.dragTo(anime.locator('#anime-drop-dock [data-anime-drop-score="5"]'));
    await anime.getByRole("button", { name: "Tier表", exact: true }).click();
    const rated = anime.locator('[data-anime-tier="5"]').getByRole("button", { name: "追加テスト作品", exact: true });
    const unwatchedDrop = anime.locator('[data-anime-drop-status="unwatched"]');
    await unwatchedDrop.scrollIntoViewIfNeeded();
    await rated.dragTo(unwatchedDrop);
    assert.equal(await newTitle.count(), 0);
    await unwatchedTab.click();
    await listCard.dragTo(anime.locator('#anime-drop-dock [data-anime-drop-score="0"]'));
    await anime.getByRole("button", { name: "Tier表", exact: true }).click();
    const unrated = anime.locator('[data-anime-tier="0"]').getByRole("button", { name: "追加テスト作品", exact: true });
    await unrated.dragTo(anime.locator('[data-anime-drop-status="unwatched"]'));
    assert.equal(await newTitle.count(), 0);
    await unwatchedTab.click();
    await listCard.waitFor();
    if (device === "desktop") {
      await anime.getByRole("button", { name: "Tier表", exact: true }).click();
      await anime.getByRole("searchbox").fill("ワールドトリガー");
      await title.click();
      await details.getByRole("button", { name: "作品情報を編集" }).click();
      const edit = anime.getByRole("dialog", { name: "作品情報を編集" });
      await edit.getByLabel("作品名", { exact: true }).fill("ワールドトリガー 編集テスト");
      await edit.getByLabel("作品メモ").fill("ここだけの視聴メモ");
      await edit.getByLabel("画像URL").fill("https://example.com/anime-cover.png");
      const file = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 2;
        canvas.height = 3;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ff00ff";
        ctx.fillRect(0, 0, 2, 3);
        return canvas.toDataURL("image/png").split(",")[1];
      });
      await edit.getByLabel("画像ファイル").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from(file, "base64") });
      await edit.getByText("シーズン・関連作を編集", { exact: true }).click();
      await edit.getByRole("textbox", { name: "2ndシーズン", exact: true }).fill("第2期 新表記");
      await edit.getByLabel("関連作を追加（1行に1件）").fill("新しい特別編");
      await edit.getByRole("button", { name: "保存", exact: true }).click();
      const updated = anime.getByRole("dialog", { name: "ワールドトリガー 編集テスト" });
      await updated.getByText("ここだけの視聴メモ").waitFor();
      assert.ok(await updated.getByRole("group", { name: "第2期 新表記" }).getByRole("radio", { name: "星5" }).isChecked());
      await updated.getByRole("group", { name: "新しい特別編" }).waitFor();
      assert.match(await updated.locator("#anime-detail-poster img").getAttribute("src"), /^data:image\/jpeg;base64,/);
      await updated.getByRole("button", { name: "閉じる" }).click();
      await page.reload();
      await anime.getByRole("button", { name: "ワールドトリガー 編集テスト", exact: true }).waitFor();
      await anime.getByRole("button", { name: "画像をコピー", exact: true }).click();
      await anime.getByText("Tier表の画像をコピーしました。").waitFor();
      assert.ok(await page.evaluate(async () => {
        const [clipboard] = await navigator.clipboard.read();
        const image = await createImageBitmap(await clipboard.getType("image/png"));
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        image.close();
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let offset = 0; offset < data.length; offset += 4) {
          if (data[offset] > 235 && data[offset + 1] < 20 && data[offset + 2] > 235) return true;
        }
        return false;
      }), "The local cover appears in the exported image");
      await anime.getByRole("button", { name: "Tier表を共有", exact: true }).click();
      const editedShare = new URL(await anime.getByLabel("共有リンク").inputValue());
      const sharedEdit = JSON.parse(new URLSearchParams(editedShare.hash.slice(1)).get("settings")).edits["world-trigger"];
      assert.equal(sharedEdit.title, "ワールドトリガー 編集テスト");
      assert.equal(sharedEdit.posterUrl, "https://example.com/anime-cover.png");
      assert.equal(sharedEdit.localCover, undefined);
      assert.equal(sharedEdit.description, undefined);
      const coverViewer = await browser.newPage({ viewport: { width, height } });
      let canLoadCover = true;
      await coverViewer.route("https://example.com/anime-cover.png", route => canLoadCover
        ? route.fulfill({ contentType: "image/png", body: Buffer.from(file, "base64") })
        : route.abort());
      await coverViewer.goto(editedShare.href);
      await coverViewer.locator('[data-anime-id="world-trigger"] img').evaluate(image => image.decode());
      canLoadCover = false;
      const [coverDownload] = await Promise.all([
        coverViewer.waitForEvent("download"),
        coverViewer.getByRole("button", { name: "PNGを保存", exact: true }).click(),
      ]);
      assert.ok(await coverDownload.path());
      await coverViewer.getByText("1件のカバー画像は作品名で表示しました。", { exact: false }).waitFor();
      await coverViewer.close();
    }
    assert.equal(await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    ), false, `Anime page horizontal overflow at width ${width}`);
    await page.getByRole("link", { name: "Kei Projects ホーム", exact: true }).click();
    assert.equal(new URL(page.url()).pathname, "/");
    assert.doesNotMatch(await page.locator("main").innerText(), /↗/);
    assert.equal(await page.getByRole("link", { name: /Item Overlay|Track Stats/ }).count(), 0);
    for (const [text, href] of [
      ["曲を探す", "/music"],
      ["カードを作る", "/lounge"],
      ["テーブルを開く", "/table"],
    ]) {
      const link = page.getByRole("link", { name: new RegExp(text) });
      await link.waitFor({timeout:5000});
      assert.equal(await link.count(), 1, text);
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
  await mobile.getByRole("searchbox").fill("");
  const lastGrip = mobile.locator(".anime-card-cell").filter({ hasText: "ワンパンマン" }).locator(".anime-drag-grip");
  await lastGrip.scrollIntoViewIfNeeded();
  const dockTop = (await mobileDock.boundingBox()).y;
  assert.ok(dockTop >= 0 && dockTop < 72, "The drop dock follows the long catalog list");
  await targets.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await point(lastGrip)] });
  const watching = mobileDock.locator('[data-anime-drop-status="watching"]');
  await targets.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [await point(watching)] });
  await targets.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await mobile.getByRole("button", { name: "視聴途中", exact: true }).click();
  await mobile.getByRole("button", { name: /ワンパンマン/ }).waitFor();
  await lastGrip.scrollIntoViewIfNeeded();
  await targets.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await point(lastGrip)] });
  await targets.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [await point(mobileDock.locator('[data-anime-drop-status="unwatched"]'))] });
  await targets.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await mobile.getByRole("button", { name: "未視聴", exact: true }).click();
  await mobile.getByRole("button", { name: /ワンパンマン/ }).waitFor();
  await mobile.close();
  console.log("PASS touch drag to the rating dock");
} finally {
  if (browser) await browser.close();
  await new Promise((ok) => server.close(ok));
}
