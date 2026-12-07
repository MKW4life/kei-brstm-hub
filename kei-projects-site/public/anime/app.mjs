import { getEntry, groupByTier, sortSchedule, watchStates } from "./model.mjs";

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
const views = [...document.querySelectorAll("[data-anime-view]")];
const formatter = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

let catalog = [];
let entries = {};
let view = "tier";
let selected;
let selectedTrigger;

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
    img.loading = detail ? "eager" : "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => img.remove(), { once: true });
    img.src = src;
    cover.append(img);
  }
  return cover;
}

function card(show) {
  const button = element("button", "anime-card");
  button.type = "button";
  button.dataset.animeId = show.id;
  button.setAttribute("aria-haspopup", "dialog");
  button.append(poster(show), element("span", "anime-card-title", show.title));
  button.addEventListener("click", () => openDetails(show, button));
  return button;
}

function displayTier(shows) {
  const board = element("div", "anime-tiers");
  for (const [score, members] of groupByTier(shows, entries)) {
    if (score === 0 && !members.length) continue;
    const row = element("section", "anime-tier");
    row.dataset.animeTier = score;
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

function displaySchedule(shows) {
  const plan = sortSchedule(shows, entries);
  if (!plan.length) {
    return element("p", "anime-empty", "視聴予定はありません。作品の「視聴状況」で「見る予定」を選ぶと追加できます。");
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
    } else {
      meta.append(element("span", "", "日付未定"));
    }
    meta.append(element("span", "anime-plan-state", watchStates[entry.status]));
    button.append(meta);
    button.addEventListener("click", () => openDetails(show, button));
    row.append(button);
    list.append(row);
  }
  return list;
}

function render() {
  const query = search.value.trim().normalize("NFKC").toLocaleLowerCase("ja");
  const shows = catalog.filter(show =>
    (!collection.value || show.collection === collection.value) &&
    [show.title, ...show.installments.map(item => item.title)].some(title =>
      title.normalize("NFKC").toLocaleLowerCase("ja").includes(query)
    )
  );
  byId("anime-count").textContent = `${shows.length}作品`;
  for (const button of views) button.setAttribute("aria-pressed", String(button.dataset.animeView === view));
  content.replaceChildren(
    !shows.length ? element("p", "anime-empty", "該当する作品はありません。")
      : view === "schedule" ? displaySchedule(shows) : displayTier(shows)
  );
}

function ratingField(label, name, value) {
  const group = element("fieldset", "anime-rating");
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
  stateField.value = entry.status;
  dateField.value = entry.date;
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
  if (!selected) return;
  const data = new FormData(form);
  const score = Number(data.get("score"));
  const status = stateField.value || (dateField.value ? "planned" : "");
  const date = ["planned", "watching", "candidate"].includes(status) ? dateField.value : "";
  const seasons = Object.fromEntries(selected.installments.flatMap(item => {
    const rating = Number(data.get(`season:${item.id}`));
    return rating ? [[item.id, rating]] : [];
  }));
  const next = { ...readEntries(), [selected.id]: { score, status, date, seasons } };
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    saveMessage.textContent = "ブラウザーに保存できませんでした。";
    return;
  }
  entries = next;
  dialog.close();
  render();
  const updated = [...content.querySelectorAll("[data-anime-id]")].find(button => button.dataset.animeId === selected.id);
  (updated || search).focus({ preventScroll: true });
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
window.addEventListener("storage", event => {
  if ((event.key === storageKey || event.key === null) && catalog.length) {
    entries = readEntries();
    render();
  }
});
for (const button of views) {
  button.addEventListener("click", () => {
    view = button.dataset.animeView;
    render();
  });
}

try {
  const response = await fetch(new URL("./catalog.json", import.meta.url));
  if (!response.ok) throw new Error("Anime catalog unavailable");
  catalog = await response.json();
  entries = readEntries();
  collection.hidden = !catalog.some(show => show.collection === "memo");
  byId("anime-toolbar").hidden = false;
  byId("anime-footer").hidden = false;
  render();
} catch {
  content.replaceChildren(element("p", "anime-empty", "作品一覧を読み込めませんでした。"));
}
