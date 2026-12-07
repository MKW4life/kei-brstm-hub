export const watchStates = {
  "": "未設定",
  candidate: "候補",
  planned: "見る予定",
  watching: "視聴中",
  watched: "視聴済み",
};

function validScore(value) {
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0;
}

export function getEntry(show, entries) {
  const saved = entries[show.id] ?? {};
  const date = typeof saved.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.date) &&
    new Date(saved.date).toJSON()?.slice(0, 10) === saved.date ? saved.date : "";
  return {
    score: validScore(saved.score),
    seasons: Object.fromEntries(show.installments.flatMap(({ id }) => {
      const score = validScore(saved.seasons?.[id]);
      return score ? [[id, score]] : [];
    })),
    status: Object.hasOwn(watchStates, saved.status) ? saved.status : (show.collection === "memo" ? "candidate" : ""),
    date,
  };
}

export function groupByTier(shows, entries) {
  const tiers = new Map([5, 4, 3, 2, 1, 0].map(score => [score, []]));
  for (const show of shows) tiers.get(getEntry(show, entries).score).push(show);
  return tiers;
}

export function sortSchedule(shows, entries) {
  return shows.map(show => ({ show, entry: getEntry(show, entries) }))
    .filter(({ entry }) => ["planned", "watching", "candidate"].includes(entry.status))
    .sort((a, b) => (a.entry.date || "9999").localeCompare(b.entry.date || "9999") ||
      (a.entry.status === "candidate") - (b.entry.status === "candidate"))
    .map(({ show }) => show);
}
