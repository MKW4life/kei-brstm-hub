export const watchStates = {
  "": "未設定",
  candidate: "候補",
  unwatched: "未視聴",
  planned: "見る予定",
  watching: "視聴途中",
  watched: "視聴済み",
};

export const unwatchedStates = ["unwatched", "planned"];

function validScore(value) {
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0;
}

export function getEntry(show, entries) {
  const saved = entries[show.id] ?? {};
  const rating = validScore(saved.score);
  const fallback = show.collection === "memo" ? "candidate" : "";
  const savedStatus = Object.hasOwn(watchStates, saved.status) ? saved.status : fallback;
  const status = rating && saved.statusOverride !== true ? "watched" : savedStatus;
  const score = unwatchedStates.includes(status) ? 0 : rating;
  const date = typeof saved.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.date) &&
    new Date(saved.date).toJSON()?.slice(0, 10) === saved.date ? saved.date : "";
  return {
    score,
    characterScore: validScore(saved.characterScore),
    seasons: Object.fromEntries(show.installments.flatMap(({ id }) => {
      const score = validScore(saved.seasons?.[id]);
      return score ? [[id, score]] : [];
    })),
    status,
    ...(score && status !== "watched" ? { statusOverride: true } : {}),
    date: status === "watched" || status === "unwatched" ? "" : date,
  };
}

export function groupByTier(shows, entries) {
  const tiers = new Map([5, 4, 3, 2, 1, 0].map(score => [score, []]));
  for (const show of shows) {
    const { score, status } = getEntry(show, entries);
    if (!unwatchedStates.includes(status)) tiers.get(score).push(show);
  }
  return tiers;
}

export function sortSchedule(shows, entries, statuses = ["planned", "candidate"]) {
  return shows.map(show => ({ show, entry: getEntry(show, entries) }))
    .filter(({ entry }) => statuses.includes(entry.status))
    .sort((a, b) => (a.entry.date || "9999").localeCompare(b.entry.date || "9999") ||
      (a.entry.status === "candidate") - (b.entry.status === "candidate"))
    .map(({ show }) => show);
}

export function encodeTier(shows, entries) {
  return shows.flatMap(show => {
    const { score, characterScore, seasons } = getEntry(show, entries);
    if (!score) return [];
    const details = Object.entries(seasons).map(([id, rating]) => `${id}:${rating}`);
    return [[`${show.id}:${score}${characterScore}`, ...details].join(".")];
  }).join(",");
}

export function decodeTier(shows, encoded) {
  if (!encoded || encoded.length > 16_384) return null;
  const catalog = new Map(shows.map(show => [show.id, show]));
  const entries = new Map();
  for (const row of encoded.split(",")) {
    const [overall, ...details] = row.split(".");
    const match = /^([a-z0-9-]+):([1-5])([0-5])$/.exec(overall);
    if (!match) continue;
    const [, id, score, characterScore] = match;
    const show = catalog.get(id);
    if (!show) continue;
    const seasons = Object.fromEntries(details.map(detail => detail.split(":"))
      .filter(([key, rating]) => /^[1-5]$/.test(rating) && show.installments.some(item => item.id === key))
      .map(([key, rating]) => [key, Number(rating)]));
    entries.set(id, { score: Number(score), characterScore: Number(characterScore), seasons });
  }
  return entries.size ? Object.fromEntries(entries) : null;
}
