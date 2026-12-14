import { decodeTier, encodeTier, getEntry, groupByTier, sortSchedule, watchStates } from "./model.mjs";
import { applyShowEdits, coverUrl, customShow, defaultComments, httpsUrl, parsePreferences, titleKey } from "./preferences.mjs";

const storageKey = "kei-projects-anime-v1";
const preferencesKey = "kei-projects-anime-preferences-v1";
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
const copyImageButton = byId("anime-copy-image");
const saveImageButton = byId("anime-save-image");
const settingsButton = byId("anime-settings");
const addButton = byId("anime-add");
const settingsForm = byId("anime-settings-form");
const addForm = byId("anime-add-form");
const editDialog = byId("anime-edit-dialog");
const editForm = byId("anime-edit-form");
const editButton = byId("anime-edit");
const views = [...document.querySelectorAll("[data-anime-view]")];
const formatter = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const watchViews = {
  unwatched: {
    statuses: ["unwatched", "candidate"],
    empty: "「未視聴」にした作品と視聴予定がここに表示されます。",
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

let baseCatalog = [];
let catalog = [];
let preferences = parsePreferences();
let entries = {};
let view = "tier";
let sharedView = false;
let selected;
let selectedTrigger;
let editRevision = 0;
let useLocalCover = false;
let editPreviewUrl;
let drag;
let activeDrop;
let exporting = false;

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

function readPreferences() {
  try {
    return parsePreferences(localStorage.getItem(preferencesKey));
  } catch {
    return parsePreferences();
  }
}

function applyPreferences(next) {
  preferences = next;
  catalog = applyShowEdits([...baseCatalog, ...next.shows], next.edits);
}

function savePreferences(next, message) {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(next));
  } catch {
    message.textContent = "ブラウザーに保存できませんでした。";
    return false;
  }
  applyPreferences(next);
  return true;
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

function findCard(show) {
  return content.querySelector(`[data-anime-id="${CSS.escape(show.id)}"]`);
}

function focusCard(show) {
  const item = findCard(show);
  (item || search).focus({ preventScroll: true });
  if (item && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    item.animate([{ boxShadow: "0 0 0 3px #ffce72, 0 0 30px #ffcb6955" }, {boxShadow:"none"}], { duration: 640 });
  }
}

function poster(show, detail = false, src = coverUrl(show.poster?.url)) {
  const cover = element("div", "anime-poster");
  cover.setAttribute("aria-hidden", "true");
  cover.dataset.cover = String(Math.abs([...show.id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0)) % 4);
  cover.append(element("span", "anime-poster-title", show.title));
  if (src) {
    const img = element("img");
    img.alt = "";
    img.draggable = false;
    img.loading = detail ? "eager" : "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    if (show.poster?.source && src === show.poster.url) img.crossOrigin = "anonymous";
    img.addEventListener("error", () => img.remove(), { once: true });
    img.src = src;
    cover.append(img);
  }
  return cover;
}

function dropZone(target) {
  const zone = target instanceof Element ? target.closest("[data-anime-drop-score], [data-anime-drop-status]") : null;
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
  board.removeAttribute("data-anime-dragging");
}

function beginDrag(show, pointerId) {
  endDrag();
  drag = { show, pointerId };
  board.setAttribute("data-anime-dragging", "");
}

function finishDrop(zone) {
  if (!drag) return;
  const { show } = drag;
  endDrag();
  if (!zone) return;
  const previous = getEntry(show, readEntries());
  const status = zone.dataset.animeDropStatus;
  const score = Number(zone.dataset.animeDropScore);
  const next = status !== undefined
    ? { ...previous, status, statusOverride: true, date: status ? previous.date : "" }
    : { ...previous, score, ...(score ? { status: "watched", statusOverride: false }
      : previous.status === "unwatched" ? { status: "", date: "" } : {}) };
  if (!saveEntry(show, next, feedback)) return;
  render();
  focusCard(show);
  feedback.textContent = status !== undefined
    ? `${show.title}を「${watchStates[status]}」にしました。`
    : score ? `${show.title}を星${score}・視聴済みにしました。`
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

function animeButton(show, className) {
  const button = element("button", className);
  button.type = "button";
  button.draggable = !sharedView;
  button.dataset.animeId = show.id;
  button.setAttribute("aria-haspopup", "dialog");
  button.addEventListener("click", () => openDetails(show, button));
  return button;
}

function addDragControl(cell, button, show) {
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

function card(show) {
  const cell = element("div", "anime-card-cell");
  const button = animeButton(show, "anime-card");
  button.append(poster(show), element("span", "anime-card-title", show.title));
  return addDragControl(cell, button, show);
}

function galleryCard(show) {
  const item = card(show);
  const entry = getEntry(show, entries);
  const badge = element("span", "gallery-status", entry.score ? "★ " + entry.score : watchStates[entry.status] || "未評価");
  if (!entry.score && !entry.status) badge.textContent = "未評価";
  if (entry.score) badge.classList.add("rated");
  item.querySelector(".anime-poster").append(badge);
  return item;
}

function displayTiers(tiers) {
  const board = element("div", "anime-tiers");
  for (const [score, members] of tiers) {
    const row = element("section", "anime-tier");
    row.dataset.animeTier = score;
    row.dataset.animeDropScore = score;
    const heading = element("div", "anime-tier-heading");
    const name = score ? `★ ${score}` : "未評価";
    heading.append(element("h3", "", name));
    if (score) heading.append(element("p", "", preferences.comments[score] ?? defaultComments[score]));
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
    const row = element("li", "anime-card-cell");
    const button = animeButton(show, "anime-plan-item");
    button.append(poster(show), element("span", "anime-plan-title", show.title));
    const meta = element("span", "anime-plan-meta");
    if (entry.date) {
      const time = element("time", "", formatter.format(new Date(entry.date)));
      time.dateTime = entry.date;
      meta.append(time);
    } else if (entry.status !== "watched" && entry.status !== "unwatched") {
      meta.append(element("span", "", "日付未定"));
    }
    meta.append(element("span", "anime-plan-state", entry.score ? `★ ${entry.score}` : watchStates[entry.status]));
    button.append(meta);
    list.append(addDragControl(row, button, show));
  }
  return list;
}

function render() {
  endDrag();
  const query = titleKey(search.value);
  const shows = catalog.filter(show =>
    (!sharedView || getEntry(show, entries).score > 0) &&
    (!collection.value || show.collection === collection.value) &&
    [show.title, ...(show.aliases ?? []), ...show.installments.map(item => item.title)].some(title =>
      titleKey(title).includes(query)
    )
  );
  const list = watchViews[view];
  const planned = list ? sortSchedule(shows, entries, list.statuses) : null;
  const tiers = list ? null : groupByTier(shows, entries);
  const gallery = view === "gallery";
  const count = gallery ? shows.length : planned ? planned.length : [...tiers.values()].reduce((total, members) => total + members.length, 0);
  byId("anime-count").textContent = `${count}作品`;
  dropDock.hidden = sharedView;
  byId("anime-drag-tip").hidden = sharedView || !count;
  settingsButton.hidden = sharedView;
  addButton.hidden = sharedView;
  shareButton.hidden = sharedView || view !== "tier";
  shareButton.disabled = !catalog.some(show => getEntry(show, entries).score > 0);
  for (const button of [copyImageButton, saveImageButton]) {
    button.hidden = view !== "tier";
    button.disabled = shareButton.disabled || exporting;
  }
  if (shareButton.hidden) shareOutput.hidden = true;
  for (const button of views) {
    button.hidden = sharedView;
    button.setAttribute("aria-pressed", String(button.dataset.animeView === view));
  }
  if (!shows.length || (!list && !count)) {
    content.replaceChildren(dropDock, element("p", "anime-empty", "該当する作品はありません。"));
  } else if (gallery) {
    const grid = element("div", "anime-grid anime-gallery");
    grid.append(...shows.map(galleryCard));
    content.replaceChildren(dropDock, grid);
  } else if (list) {
    content.replaceChildren(dropDock, displaySchedule(planned, list.empty));
  } else {
    const unrated = tiers.get(0);
    tiers.delete(0);
    const sections = [displayTiers(tiers), dropDock];
    if (unrated.length) sections.push(displayTiers([[0, unrated]]));
    content.replaceChildren(...sections);
  }
}

function ratingField(label, name, value) {
  const group = element("fieldset", "anime-rating");
  group.disabled = sharedView;
  group.append(element("legend", "", label));
  const options = element("div", "anime-stars");
  const choices = name === "score" && !sharedView ? ["unwatched", 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5];
  for (const choice of choices) {
    const star = typeof choice === "number" && choice > 0;
    const label = choice === "unwatched" ? "未視聴" : "未評価";
    const option = element("label", star ? "anime-star" : "anime-unrated");
    const input = element("input", "visually-hidden");
    input.type = "radio";
    input.name = name;
    input.value = String(choice);
    input.checked = choice === value;
    input.setAttribute("aria-label", star ? `星${choice}` : label);
    const symbol = element("span", "", star ? "★" : label);
    symbol.setAttribute("aria-hidden", "true");
    option.append(input, symbol);
    options.append(option);
  }
  group.append(options);
  return group;
}

function syncWatchFields() {
  const status = stateField.value;
  dateField.disabled = status === "watched";
  const overall = form.elements.score;
  if (status === "unwatched") overall.value = "unwatched";
  else if (overall.value === "unwatched") overall.value = "0";
}

function renderShowDetails(show) {
  byId("anime-detail-title").textContent = show.title;
  byId("anime-detail-poster").replaceChildren(poster(show, true));
  const description = byId("anime-description");
  description.textContent = show.description ?? "";
  description.hidden = !show.description;
  const source = byId("anime-image-source");
  const sourceUrl = httpsUrl(show.poster?.source ?? show.source);
  source.hidden = !sourceUrl;
  source.textContent = show.poster?.source ? "画像の出典" : "作品情報";
  if (sourceUrl) source.href = sourceUrl;
}

function openDetails(show, trigger) {
  const entry = getEntry(show, entries);
  selected = show;
  selectedTrigger = trigger;
  renderShowDetails(show);
  editButton.hidden = sharedView;
  byId("anime-overall").replaceChildren(ratingField("総合評価", "score", entry.score));
  byId("anime-characters").replaceChildren(ratingField("キャラクターの好み", "characters", entry.characterScore));
  byId("anime-plan-fields").hidden = sharedView;
  form.querySelector(".anime-dialog-actions").hidden = sharedView;
  stateField.value = entry.status;
  dateField.value = entry.date;
  syncWatchFields();
  saveMessage.textContent = "";
  renderSeasonRatings(show, entry.seasons);
  dialog.showModal();
  byId("anime-close").focus();
}

function renderSeasonRatings(show, scores) {
  const seasons = byId("anime-seasons");
  seasons.replaceChildren();
  if (show.installments.length) {
    const details = element("details", "anime-season-details");
    details.open = true;
    details.append(element("summary", "", "シーズン・関連作の評価"));
    const ratings = [];
    for (const item of show.installments) {
      const field = ratingField(item.title, `season:${item.id}`, scores[item.id] || 0);
      ratings.push({ field, title: titleKey(item.title) });
    }
    if (ratings.length > 12) {
      const filter = element("input", "anime-season-search");
      filter.type = "search";
      filter.placeholder = "シーズン・関連作を検索";
      filter.setAttribute("aria-label", filter.placeholder);
      filter.addEventListener("input", () => {
        const query = titleKey(filter.value);
        for (const { field, title } of ratings) field.hidden = !title.includes(query);
      });
      details.append(filter);
    }
    details.append(...ratings.map(({ field }) => field));
    seasons.append(details);
  }
}

function seasonScores(show, data) {
  return Object.fromEntries(show.installments.flatMap(item => {
    const rating = Number(data.get(`season:${item.id}`));
    return rating ? [[item.id, rating]] : [];
  }));
}

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!selected || sharedView) return;
  const data = new FormData(form);
  const score = Number(data.get("score")) || 0;
  const characterScore = Number(data.get("characters"));
  const status = stateField.value || (!score && dateField.value ? "unwatched" : "");
  const date = ["unwatched", "watching", "candidate"].includes(status) ? dateField.value : "";
  const seasons = seasonScores(selected, data);
  if (!saveEntry(selected, { score, characterScore, status, statusOverride: true, date, seasons }, saveMessage)) return;
  dialog.close();
  render();
  focusCard(selected);
});
form.addEventListener("change", event => {
  if (event.target.name === "score") {
    const value = event.target.value;
    if (Number(value) > 0) stateField.value = "watched";
    else if (value === "unwatched") stateField.value = "unwatched";
    else if (value === "0" && stateField.value === "unwatched") {
      stateField.value = "";
      dateField.value = "";
    }
  }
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
  const sharedPreferences = {
    comments: preferences.comments,
    shows: preferences.shows.filter(show => getEntry(show, entries).score > 0),
    edits: Object.fromEntries(catalog.flatMap(show => {
      const edit = preferences.edits[show.id];
      if (!edit || !getEntry(show, entries).score) return [];
      const { title, posterUrl, installments } = edit;
      return title || posterUrl !== undefined || installments?.length ? [[show.id, { title, posterUrl, installments }]] : [];
    })),
  };
  const settings = Object.keys(sharedPreferences.comments).length || sharedPreferences.shows.length || Object.keys(sharedPreferences.edits).length
    ? `&settings=${encodeURIComponent(JSON.stringify(sharedPreferences))}` : "";
  url.hash = `tier=${encoded}${settings}`;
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

function downloadImage(blob) {
  const link = element("a");
  link.download = "kei-anime-tier.png";
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

async function exportImage(copy) {
  if (exporting || saveImageButton.disabled) return;
  exporting = true;
  copyImageButton.disabled = saveImageButton.disabled = true;
  feedback.textContent = "Tier表の画像を作成中…";
  const shows = catalog;
  const ratings = entries;
  const comments = { ...defaultComments, ...preferences.comments };
  const output = import("./export.mjs").then(({ renderTierPng }) => renderTierPng(shows, ratings, comments));
  const png = output.then(({ blob }) => blob);
  const displayResult = async message => {
    const { missingCovers } = await output;
    feedback.textContent = missingCovers ? `${message}${missingCovers}件のカバー画像は作品名で表示しました。` : message;
  };
  try {
    if (copy && navigator.clipboard?.write && typeof ClipboardItem === "function") {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        await displayResult("Tier表の画像をコピーしました。");
        return;
      } catch {
        // A browser that blocks image copying can still download the same PNG.
      }
    }
    downloadImage(await png);
    await displayResult(copy ? "画像をコピーできなかったため、PNGを保存しました。" : "Tier表のPNGを保存しました。");
  } catch {
    feedback.textContent = "Tier表の画像を作成できませんでした。";
  } finally {
    exporting = false;
    copyImageButton.disabled = saveImageButton.disabled = shareButton.disabled;
  }
}

copyImageButton.addEventListener("click", () => exportImage(true));
saveImageButton.addEventListener("click", () => exportImage(false));

for (const button of document.querySelectorAll("[data-anime-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}

function splitTitles(value) {
  return [...new Set(value.split(/\r?\n/).map(title => title.trim()).filter(Boolean))];
}

function renderEditCover() {
  if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
  const file = editForm.elements.image.files[0];
  editPreviewUrl = file ? URL.createObjectURL(file) : undefined;
  const src = editPreviewUrl || (useLocalCover ? coverUrl(selected.poster?.url) : httpsUrl(editForm.elements.poster.value.trim()));
  byId("anime-edit-preview").replaceChildren(poster(selected, true, src ?? ""));
}

editButton.addEventListener("click", () => {
  if (!selected || sharedView) return;
  editRevision++;
  const original = [...baseCatalog, ...preferences.shows].find(show => show.id === selected.id);
  const edit = preferences.edits[selected.id];
  editForm.reset();
  editForm.elements.title.value = selected.title;
  editForm.elements.description.value = selected.description ?? "";
  editForm.elements.poster.value = edit?.posterUrl ?? original?.poster?.url ?? "";
  useLocalCover = Boolean(edit?.localCover);
  const fields = byId("anime-edit-installments");
  fields.replaceChildren(...selected.installments.map(item => {
    const input = element("input");
    input.name = `title:${item.id}`;
    input.setAttribute("aria-label", item.title);
    input.maxLength = 120;
    input.required = true;
    input.value = item.title;
    return input;
  }));
  editForm.querySelector("details").open = false;
  byId("anime-edit-message").textContent = "";
  renderEditCover();
  editDialog.showModal();
});

editForm.elements.poster.addEventListener("input", () => {
  useLocalCover = false;
  editForm.elements.image.value = "";
  renderEditCover();
});
editForm.elements.image.addEventListener("change", renderEditCover);
byId("anime-remove-cover").addEventListener("click", () => {
  editForm.elements.poster.value = "";
  editForm.elements.image.value = "";
  useLocalCover = false;
  renderEditCover();
});
editDialog.addEventListener("close", () => {
  if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
  editPreviewUrl = undefined;
  byId("anime-edit-preview").replaceChildren();
});

async function storeCover(file) {
  if (file.size > 12 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("12 MB以下のJPEG・PNG・WebPを選んでください。");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = element("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#18181b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .82);
  } catch {
    throw new Error("画像を読み込めませんでした。別の画像を選んでください。");
  } finally {
    URL.revokeObjectURL(url);
  }
}

editForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!selected || sharedView || event.submitter?.disabled) return;
  const show = selected;
  const revision = editRevision;
  const values = new FormData(editForm);
  const title = values.get("title").trim();
  const description = values.get("description").trim();
  const cover = values.get("poster").trim();
  const posterUrl = cover ? httpsUrl(cover) : "";
  const message = byId("anime-edit-message");
  if (!title || posterUrl === undefined) {
    message.textContent = title ? "画像URLは https:// で始まるものを入力してください。" : "作品名を入力してください。";
    return;
  }
  const enableLocalCover = useLocalCover;
  const file = values.get("image");
  const submit = editForm.querySelector('button[type="submit"]');
  let image;
  if (file?.size) {
    submit.disabled = true;
    try {
      image = await storeCover(file);
    } catch (error) {
      message.textContent = error.message;
      return;
    } finally {
      submit.disabled = false;
    }
  }
  if (!editDialog.open || selected !== show || revision !== editRevision || sharedView) return;
  const current = readPreferences();
  const originals = [...baseCatalog, ...current.shows];
  const original = originals.find(item => item.id === show.id);
  const currentShows = applyShowEdits(originals, current.edits);
  if (currentShows.some(item => item.id !== show.id && titleKey(item.title) === titleKey(title))) {
    message.textContent = "同じ名前の作品がすでにあります。";
    return;
  }
  const currentShow = currentShows.find(item => item.id === show.id);
  if (!original || !currentShow) {
    message.textContent = "作品情報を読み込めませんでした。";
    return;
  }
  const installments = currentShow.installments.map(item => ({
    id: item.id, title: values.get(`title:${item.id}`)?.trim() || item.title,
  }));
  const names = new Set(installments.map(item => titleKey(item.title)));
  for (const name of splitTitles(values.get("installments"))) {
    if (names.has(titleKey(name))) continue;
    names.add(titleKey(name));
    installments.push({ id: `${show.id}-user-${crypto.randomUUID()}`, title: name.slice(0, 120) });
  }
  const originalTitles = new Map(original.installments.map(item => [item.id, item.title]));
  const installmentEdits = installments.filter(item => originalTitles.get(item.id) !== item.title);
  if (installmentEdits.length > 150) {
    message.textContent = "編集するシーズン・関連作は150件までです。";
    return;
  }
  const localCover = image ?? (enableLocalCover ? current.edits[show.id]?.localCover : undefined);
  const edit = {
    ...(title !== original.title ? { title } : {}),
    ...(description !== (original.description ?? "") ? { description } : {}),
    ...(posterUrl !== (original.poster?.url ?? "") ? { posterUrl } : {}),
    ...(localCover ? { localCover } : {}),
    ...(installmentEdits.length ? { installments: installmentEdits } : {}),
  };
  const next = { ...current, edits: { ...current.edits } };
  if (Object.keys(edit).length) next.edits[show.id] = edit;
  else delete next.edits[show.id];
  if (!savePreferences(next, message)) return;
  const scores = seasonScores(show, new FormData(form));
  selected = catalog.find(item => item.id === show.id);
  editDialog.close();
  render();
  selectedTrigger = findCard(selected);
  renderShowDetails(selected);
  renderSeasonRatings(selected, scores);
  saveMessage.textContent = "作品情報を保存しました。";
});

const commentFields = [5, 4, 3, 2, 1].map(score => {
  const label = element("label", "", `星 ${score}`);
  const input = element("input");
  input.name = String(score);
  input.maxLength = 150;
  input.placeholder = defaultComments[score];
  label.append(input);
  byId("anime-comment-fields").append(label);
  return input;
});
settingsButton.addEventListener("click", () => {
  for (const input of commentFields) input.value = preferences.comments[input.name] ?? defaultComments[input.name];
  byId("anime-settings-message").textContent = "";
  settingsForm.closest("dialog").showModal();
});
byId("anime-reset-comments").addEventListener("click", () => {
  for (const input of commentFields) input.value = defaultComments[input.name];
});
settingsForm.addEventListener("submit", event => {
  event.preventDefault();
  if (sharedView) return;
  const comments = Object.fromEntries(commentFields.map(input => [input.name, input.value]));
  const next = parsePreferences(JSON.stringify({ ...readPreferences(), comments }));
  if (!savePreferences(next, byId("anime-settings-message"))) return;
  settingsForm.closest("dialog").close();
  render();
});

addButton.addEventListener("click", () => {
  addForm.reset();
  byId("anime-add-message").textContent = "";
  addForm.closest("dialog").showModal();
});
addForm.addEventListener("submit", event => {
  event.preventDefault();
  if (sharedView) return;
  const values = new FormData(addForm);
  const title = values.get("title").trim();
  const cover = values.get("poster").trim();
  const message = byId("anime-add-message");
  if (!title) {
    message.textContent = "作品名を入力してください。";
    return;
  }
  if (cover && !httpsUrl(cover)) {
    message.textContent = "画像のURLは https:// で始まるものを入力してください。";
    return;
  }
  const current = readPreferences();
  if (applyShowEdits([...baseCatalog, ...current.shows], current.edits).some(show => titleKey(show.title) === titleKey(title))) {
    message.textContent = "同じ名前の作品がすでにあります。";
    return;
  }
  const installments = splitTitles(values.get("installments"));
  const show = customShow(`custom-${crypto.randomUUID()}`, title, cover, installments);
  if (!savePreferences({ ...current, shows: [...current.shows, show] }, message)) return;
  addForm.closest("dialog").close();
  collection.value = "";
  search.value = show.title;
  view = "tier";
  render();
  focusCard(show);
  feedback.textContent = `${show.title}を追加しました。`;
});

function loadView() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const sharedPreferences = parsePreferences(fragment.get("settings"), { shared: true });
  const sharedCatalog = applyShowEdits([...baseCatalog, ...sharedPreferences.shows], sharedPreferences.edits);
  const shared = decodeTier(sharedCatalog, fragment.get("tier"));
  sharedView = shared !== null;
  applyPreferences(sharedView ? sharedPreferences : readPreferences());
  entries = shared ?? readEntries();
  view = "tier";
  byId("anime-shared-notice").hidden = !sharedView;
  byId("anime-local-note").hidden = sharedView;
  feedback.textContent = "";
  shareOutput.hidden = true;
  render();
}

window.addEventListener("hashchange", () => { if (baseCatalog.length) loadView(); });
window.addEventListener("storage", event => {
  if (sharedView || !baseCatalog.length) return;
  if (event.key === preferencesKey || event.key === null) applyPreferences(readPreferences());
  if (event.key === storageKey || event.key === null) entries = readEntries();
  if ([preferencesKey, storageKey, null].includes(event.key)) render();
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
  baseCatalog = await response.json();
  collection.hidden = !baseCatalog.some(show => show.collection === "memo");
  byId("anime-toolbar").hidden = false;
  byId("anime-footer").hidden = false;
  loadView();
} catch {
  content.replaceChildren(element("p", "anime-empty", "作品一覧を読み込めませんでした。"));
}
