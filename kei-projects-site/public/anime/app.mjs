import { decodeTier, encodeTier, getEntry, groupByTier, sortSchedule, watchStates } from "./model.mjs";

const scores = {
  5: "めちゃくちゃ面白いしおすすめ",
  4: "面白いけど、たぶん私情交じりの評価だなと思うもの",
  3: "普通に面白いけど、どこがおもしろかったかといわれると回答に困る微妙なライン",
  2: "微妙",
  1: "また見たいとなることはない",
};

const storageKey = "kei-projects-anime-v1";
const byId = id => document.getElementById(id);
const content = byId("anime-content");
const search = byId("anime-search");
const collection = byId("anime-collection");
const dialog = byId("anime-details");
const form = byId("anime-form");
const stateField = byId("anime-state");
const dateField = byId("anime-date");
const saveMessage = byId("anime-save-message");
const board = byId("anime");
const dropDock = byId("anime-drop-dock");
const feedback = byId("anime-feedback");
const shareButton = byId("anime-share");
const shareOutput = byId("anime-share-output");
const shareUrlField = byId("anime-share-url");
const views = [...document.querySelectorAll("[data-anime-view]")];
const formatter = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const watchViews = {
  schedule: {
    statuses: ["planned", "candidate"],
    empty: "視聴予定はありません。作品を開いて「見る予定」を選ぶと追加できます。",
  },
  watching: {
    statuses: ["watching"],
    empty: "視聴途中の作品はありません。作品を開いて「視聴途中」を選ぶと追加できます。",
  },
  watched: {
    statuses: ["watched"],
    empty: "視聴済みの作品はありません。総合評価を付けると自動で追加されます。",
  },
};

let catalog = [];
let entries = {};
let view = "tier";
let sharedView = false;
let selected;
let selectedTrigger;
let manualStatus = "";
let drag;
let activeDrop;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function readEntries() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || "{}");
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {
    // The list is still usable when browser storage is unavailable.
  }
  return {};
}

function saveEntry(show, entry, message) {
  if (sharedView) return false;
  const next = { ...readEntries(), [show.id]: getEntry(show, { [show.id]: entry }) };
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    message.textContent = "ブラウザーに保存できませんでした。";
    return false;
  }
  entries = next;
  return true;
}

function focusCard(show) {
  const updated = [...content.querySelectorAll("[data-anime-id]")].find(button => button.dataset.animeId === show.id);
  (updated || search).focus({ preventScroll: true });
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // Titles without a verified image use the cover tile.
  }
}

function poster(show, detail = false) {
  const cover = element("div", "anime-poster");
  cover.setAttribute("aria-hidden", "true");
  cover.dataset.cover = String(Math.abs([...show.id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0)) % 4);
  cover.append(element("span", "anime-poster-title", show.title));
  const src = httpsUrl(show.poster?.url);
  if (src) {
    const img = element("img");
    img.alt = "";
    img.draggable = false;
    img.loading = detail ? "eager" : "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => img.remove(), { once: true });
    img.src = src;
    cover.append(img);
  }
  return cover;
}

function dropZone(target) {
  const zone = target instanceof Element ? target.closest("[data-anime-drop-score]") : null;
  return board.contains(zone) ? zone : null;
}

function highlightDrop(zone) {
  if (zone === activeDrop) return;
  activeDrop?.removeAttribute("data-anime-drop-active");
  activeDrop = zone;
  activeDrop?.setAttribute("data-anime-drop-active", "");
}

function endDrag() {
  if (!drag) return;
  drag = undefined;
  highlightDrop(null);
  dropDock.hidden = true;
  board.removeAttribute("data-anime-dragging");
}

function beginDrag(show, pointerId) {
  endDrag();
  drag = { show, pointerId };
  byId("anime-drag-title").textContent = show.title;
  feedback.textContent = "";
  board.setAttribute("data-anime-dragging", "");
  dropDock.hidden = false;
}

function finishDrop(zone) {
  if (!drag) return;
  const { show } = drag;
  endDrag();
  if (!zone) return;
  const score = Number(zone.dataset.animeDropScore);
  const previous = getEntry(show, readEntries());
  if (!saveEntry(show, { ...previous, score }, feedback)) return;
  render();
  focusCard(show);
  feedback.textContent = score
    ? `${show.title}を星${score}・視聴済みにしました。`
    : `${show.title}の総合評価を未評価にしました。`;
}

board.addEventListener("dragover", event => {
  if (!drag || drag.pointerId !== undefined) return;
  const zone = dropZone(event.target);
  highlightDrop(zone);
  if (!zone) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
});
board.addEventListener("drop", event => {
  if (!drag || drag.pointerId !== undefined) return;
  event.preventDefault();
  finishDrop(dropZone(event.target));
});

function card(show) {
  const cell = element("div", "anime-card-cell");
  const button = element("button", "anime-card");
  button.type = "button";
  button.draggable = !sharedView;
  button.dataset.animeId = show.id;
  button.setAttribute("aria-haspopup", "dialog");
  button.append(poster(show), element("span", "anime-card-title", show.title));
  button.addEventListener("click", () => openDetails(show, button));
  cell.append(button);
  if (sharedView) return cell;
  button.addEventListener("dragstart", event => {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData("text/plain", show.title);
    event.dataTransfer.effectAllowed = "move";
    beginDrag(show);
  });
  button.addEventListener("dragend", endDrag);

  const grip = element("span", "anime-drag-grip", "⠿");
  grip.setAttribute("aria-hidden", "true");
  grip.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    beginDrag(show, event.pointerId);
  });
  grip.addEventListener("pointermove", event => {
    if (drag?.pointerId === event.pointerId) highlightDrop(dropZone(document.elementFromPoint(event.clientX, event.clientY)));
  });
  grip.addEventListener("pointerup", event => {
    if (drag?.pointerId === event.pointerId) finishDrop(dropZone(document.elementFromPoint(event.clientX, event.clientY)));
  });
  grip.addEventListener("lostpointercapture", event => {
    if (drag?.pointerId === event.pointerId) endDrag();
  });
  cell.append(grip);
  return cell;
}

function displayTier(shows) {
  const board = element("div", "anime-tiers");
  for (const [score, members] of groupByTier(shows, entries)) {
    if (score === 0 && !members.length) continue;
    const row = element("section", "anime-tier");
    row.dataset.animeTier = score;
    row.dataset.animeDropScore = score;
    const heading = element("div", "anime-tier-heading");
    const name = score ? `★ ${score}` : "未評価";
    heading.append(element("h3", "", name));
    if (score) heading.append(element("p", "", scores[score]));
    if (members.length) {
      const grid = element("div", "anime-grid");
      grid.append(...members.map(card));
      row.append(heading, grid);
    } else {
      row.append(heading, element("p", "anime-empty-tier", "—"));
    }
    board.append(row);
  }
  return board;
}

function displaySchedule(plan, empty) {
  if (!plan.length) {
    return element("p", "anime-empty", empty);
  }
  const list = element("ul", "anime-schedule");
  for (const show of plan) {
    const entry = getEntry(show, entries);
    const row = element("li");
    const button = element("button", "anime-plan-item");
    button.type = "button";
    button.dataset.animeId = show.id;
    button.setAttribute("aria-haspopup", "dialog");
    button.append(poster(show), element("span", "anime-plan-title", show.title));
    const meta = element("span", "anime-plan-meta");
    if (entry.date) {
      const time = element("time", "", formatter.format(new Date(entry.date)));
      time.dateTime = entry.date;
      meta.append(time);
    } else if (entry.status !== "watched") {
      meta.append(element("span", "", "日付未定"));
    }
    meta.append(element("span", "anime-plan-state", entry.score ? `★ ${entry.score}` : watchStates[entry.status]));
    button.append(meta);
    button.addEventListener("click", () => openDetails(show, button));
    row.append(button);
    list.append(row);
  }
  return list;
}

function render() {
  endDrag();
  const query = search.value.trim().normalize("NFKC").toLocaleLowerCase("ja");
  const shows = catalog.filter(show =>
    (!sharedView || getEntry(show, entries).score > 0) &&
    (!collection.value || show.collection === collection.value) &&
    [show.title, ...show.installments.map(item => item.title)].some(title =>
      title.normalize("NFKC").toLocaleLowerCase("ja").includes(query)
    )
  );
  const list = watchViews[view];
  const planned = list ? sortSchedule(shows, entries, list.statuses) : null;
  byId("anime-count").textContent = `${(planned || shows).length}作品`;
  byId("anime-drag-tip").hidden = sharedView || view !== "tier" || !shows.length;
  shareButton.hidden = sharedView || view !== "tier";
  shareButton.disabled = !catalog.some(show => getEntry(show, entries).score > 0);
  if (shareButton.hidden) shareOutput.hidden = true;
  for (const button of views) {
    button.hidden = sharedView;
    button.setAttribute("aria-pressed", String(button.dataset.animeView === view));
  }
  content.replaceChildren(
    !shows.length ? element("p", "anime-empty", "該当する作品はありません。")
      : list ? displaySchedule(planned, list.empty) : displayTier(shows)
  );
}

function ratingField(label, name, value) {
  const group = element("fieldset", "anime-rating");
  group.disabled = sharedView;
  group.append(element("legend", "", label));
  const options = element("div", "anime-stars");
  for (let score = 0; score <= 5; score++) {
    const option = element("label", score ? "anime-star" : "anime-unrated");
    const input = element("input", "visually-hidden");
    input.type = "radio";
    input.name = name;
    input.value = String(score);
    input.checked = score === value;
    input.setAttribute("aria-label", score ? `星${score}` : "未評価");
    const symbol = element("span", "", score ? "★" : "未評価");
    symbol.setAttribute("aria-hidden", "true");
    option.append(input, symbol);
    options.append(option);
  }
  group.append(options);
  return group;
}

function syncWatchFields() {
  const rated = Number(form.querySelector('input[name="score"]:checked')?.value) > 0;
  stateField.value = rated ? "watched" : manualStatus;
  stateField.disabled = rated;
  dateField.disabled = stateField.value === "watched";
}

function openDetails(show, trigger) {
  const entry = getEntry(show, entries);
  selected = show;
  selectedTrigger = trigger;
  byId("anime-detail-title").textContent = show.title;
  byId("anime-detail-poster").replaceChildren(poster(show, true));
  const source = byId("anime-image-source");
  const sourceUrl = httpsUrl(show.poster?.source);
  source.hidden = !sourceUrl;
  if (sourceUrl) source.href = sourceUrl;
  byId("anime-overall").replaceChildren(ratingField("総合評価", "score", entry.score));
  byId("anime-characters").replaceChildren(ratingField("キャラクターの好み", "characters", entry.characterScore));
  byId("anime-plan-fields").hidden = sharedView;
  form.querySelector(".anime-dialog-actions").hidden = sharedView;
  manualStatus = entry.status;
  dateField.value = entry.date;
  syncWatchFields();
  saveMessage.textContent = "";

  const seasons = byId("anime-seasons");
  seasons.replaceChildren();
  if (show.installments.length) {
    const details = element("details", "anime-season-details");
    details.open = true;
    details.append(element("summary", "", "シーズン・関連作の評価"));
    for (const item of show.installments) {
      details.append(ratingField(item.title, `season:${item.id}`, entry.seasons[item.id] || 0));
    }
    seasons.append(details);
  }
  dialog.showModal();
  byId("anime-close").focus();
}

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!selected || sharedView) return;
  const data = new FormData(form);
  const score = Number(data.get("score"));
  const characterScore = Number(data.get("characters"));
  const status = stateField.value || (dateField.value ? "planned" : "");
  const date = ["planned", "watching", "candidate"].includes(status) ? dateField.value : "";
  const seasons = Object.fromEntries(selected.installments.flatMap(item => {
    const rating = Number(data.get(`season:${item.id}`));
    return rating ? [[item.id, rating]] : [];
  }));
  if (!saveEntry(selected, { score, characterScore, status, date, seasons }, saveMessage)) return;
  dialog.close();
  render();
  focusCard(selected);
});
form.addEventListener("change", event => {
  if (event.target === stateField) manualStatus = stateField.value;
  if (event.target === stateField || event.target.name === "score") syncWatchFields();
});

dialog.addEventListener("close", () => {
  if (selectedTrigger?.isConnected && !content.contains(document.activeElement)) {
    selectedTrigger.focus({ preventScroll: true });
  }
});
byId("anime-close").addEventListener("click", () => dialog.close());
for (const [value, label] of Object.entries(watchStates)) stateField.add(new Option(label, value));
search.addEventListener("input", render);
collection.addEventListener("change", render);
shareButton.addEventListener("click", async () => {
  const encoded = encodeTier(catalog, entries);
  if (!encoded) return;
  const url = new URL("/anime/", location.origin);
  url.hash = `tier=${encoded}`;
  shareOutput.hidden = false;
  shareUrlField.value = url.href;
  shareUrlField.select();
  try {
    await navigator.clipboard.writeText(url.href);
    feedback.textContent = "Tier表の共有リンクをコピーしました。";
  } catch {
    feedback.textContent = "共有するには、リンクをコピーしてください。";
  }
});

function loadView() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const shared = decodeTier(catalog, fragment.get("tier"));
  sharedView = shared !== null;
  entries = shared ?? readEntries();
  view = "tier";
  byId("anime-shared-notice").hidden = !sharedView;
  byId("anime-local-note").hidden = sharedView;
  feedback.textContent = "";
  shareOutput.hidden = true;
  render();
}

window.addEventListener("hashchange", () => { if (catalog.length) loadView(); });
window.addEventListener("storage", event => {
  if (!sharedView && (event.key === storageKey || event.key === null) && catalog.length) {
    entries = readEntries();
    render();
  }
});
for (const button of views) {
  button.addEventListener("click", () => {
    view = button.dataset.animeView;
    feedback.textContent = "";
    render();
  });
}

try {
  const response = await fetch(new URL("./catalog.json", import.meta.url));
  if (!response.ok) throw new Error("Anime catalog unavailable");
  catalog = await response.json();
  collection.hidden = !catalog.some(show => show.collection === "memo");
  byId("anime-toolbar").hidden = false;
  byId("anime-footer").hidden = false;
  loadView();
} catch {
  content.replaceChildren(element("p", "anime-empty", "作品一覧を読み込めませんでした。"));
}
