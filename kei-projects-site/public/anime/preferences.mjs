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

export function parsePreferences(serialized) {
  const preferences = { comments: {}, shows: [] };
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
  } catch {
    // Local settings and share links can be opened even if optional settings are invalid.
  }
  return preferences;
}
