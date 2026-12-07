export const defaultComments = {
  5: "めちゃくちゃ面白いしおすすめ",
  4: "面白いけど、たぶん私情交じりの評価だなと思うもの",
  3: "普通に面白いけど、どこがおもしろかったかといわれると回答に困る微妙なライン",
  2: "微妙",
  1: "また見たいとなることはない",
};

export function httpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // A missing or invalid URL uses the default cover.
  }
}

export function titleKey(title) {
  return title.trim().normalize("NFKC").toLocaleLowerCase("ja");
}

function localCoverUrl(value) {
  return typeof value === "string" && value.length <= 450_000 &&
    /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value) ? value : undefined;
}

export function coverUrl(value) {
  return localCoverUrl(value) ?? httpsUrl(value);
}

function cleanText(value, limit) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function customShow(id, name, cover, installments) {
  const title = cleanText(name, 120);
  if (!/^custom-[a-z0-9-]{1,40}$/.test(id) || !title) return null;
  const url = httpsUrl(cover);
  return {
    id,
    title,
    ...(url ? { poster: { url } } : {}),
    installments: installments.slice(0, 100).flatMap((item, index) => {
      const title = cleanText(item, 120);
      return title ? [{ id: `${id}-${index + 1}`, title }] : [];
    }),
  };
}

function parseShowEdits(edits, shared) {
  const result = [];
  for (const [id, item] of Object.entries(edits ?? {})) {
    if (!/^[a-z0-9-]{1,100}$/.test(id) || !item || typeof item !== "object") continue;
    const title = cleanText(item.title, 120);
    const localCover = shared ? undefined : localCoverUrl(item.localCover);
    const posterUrl = item.posterUrl === "" ? "" : httpsUrl(item.posterUrl);
    const installments = Array.isArray(item.installments) ? item.installments.slice(0, 150).flatMap(entry => {
      const title = cleanText(entry?.title, 120);
      return title && typeof entry.id === "string" && /^[a-z0-9-]{1,150}$/.test(entry.id) ? [{ id: entry.id, title }] : [];
    }) : [];
    result.push([id, {
      ...(title ? { title } : {}),
      ...(!shared && typeof item.description === "string" ? { description: cleanText(item.description, 600) } : {}),
      ...(posterUrl !== undefined ? { posterUrl } : {}),
      ...(localCover ? { localCover } : {}),
      ...(installments.length ? { installments } : {}),
    }]);
  }
  return Object.fromEntries(result);
}

export function applyShowEdits(shows, edits) {
  return shows.map(show => {
    const edit = edits[show.id];
    if (!edit) return show;
    const title = edit.title ?? show.title;
    const aliases = title === show.title ? show.aliases : [...new Set([show.title, ...(show.aliases ?? [])])];
    const cover = edit.localCover ?? edit.posterUrl;
    const poster = cover === undefined || cover === show.poster?.url ? show.poster : cover ? { url: cover } : undefined;
    const installments = new Map(show.installments.map(item => [item.id, item]));
    for (const item of edit.installments ?? []) {
      if (installments.has(item.id) || item.id.startsWith(`${show.id}-user-`)) installments.set(item.id, item);
    }
    return { ...show, title, aliases, poster, description: edit.description ?? show.description, installments: [...installments.values()] };
  });
}

export function parsePreferences(serialized, { shared = false } = {}) {
  const preferences = { comments: {}, shows: [], edits: {} };
  if (!serialized) return preferences;
  try {
    const value = JSON.parse(serialized);
    for (const score of Object.keys(defaultComments)) {
      const comment = cleanText(value?.comments?.[score], 150);
      if (comment && comment !== defaultComments[score]) preferences.comments[score] = comment;
    }
    const shows = new Map();
    if (Array.isArray(value?.shows)) {
      for (const item of value.shows) {
        if (typeof item?.id !== "string" || !Array.isArray(item.installments)) continue;
        const show = customShow(item.id, item.title, item.poster?.url, []);
        if (!show || shows.has(show.id)) continue;
        const installments = new Map();
        for (const entry of item.installments.slice(0, 100)) {
          const key = typeof entry?.id === "string" && entry.id.startsWith(`${show.id}-`) && /^\d+$/.test(entry.id.slice(show.id.length + 1)) ? entry.id : "";
          const title = cleanText(entry?.title, 120);
          if (key && title && !installments.has(key)) installments.set(key, { id: key, title });
        }
        show.installments = [...installments.values()];
        shows.set(show.id, show);
      }
    }
    preferences.shows = [...shows.values()];
    preferences.edits = parseShowEdits(value?.edits, shared);
  } catch {
    // Local settings and share links can be opened even if optional settings are invalid.
  }
  return preferences;
}
