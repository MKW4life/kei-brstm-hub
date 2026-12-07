import { groupByTier } from "./model.mjs";

const tierColors = ["", "#bebab9", "#bac5da", "#a9cbd1", "#e5b0b9", "#f3ce87"];
const coverColors = ["#4b3f4c", "#334b51", "#564734", "#39465d"];
const fontFamily = '"Meiryo", "Hiragino Sans", "Yu Gothic", sans-serif';
const margin = 24;
const labelWidth = 188;
const rowPadding = 12;
const gap = 8;
const cardWidth = 106;
const cardHeight = 196;
const coverWidth = 96;
const coverHeight = 144;

function setFont(ctx, weight, size) {
  ctx.font = `${weight} ${size}px ${fontFamily}`;
}

function wrappedLines(ctx, text, width, limit) {
  const lines = [""];
  for (const char of String(text ?? "")) {
    if (char === "\r") continue;
    const index = lines.length - 1;
    if (char === "\n" || ctx.measureText(lines[index] + char).width > width) {
      if (lines.length === limit) {
        while (lines[index] && ctx.measureText(lines[index] + "…").width > width) {
          lines[index] = [...lines[index]].slice(0, -1).join("");
        }
        lines[index] = lines[index].trimEnd() + "…";
        break;
      }
      lines.push(char === "\n" ? "" : char);
    } else {
      lines[index] += char;
    }
  }
  return lines;
}

function drawLines(ctx, lines, x, y, lineHeight) {
  for (const [index, line] of lines.entries()) ctx.fillText(line, x, y + index * lineHeight);
}

function rounded(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function loadCover(url) {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const image = new Image();
    const timer = setTimeout(() => done(null), 6500);
    function done(value) {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(value);
    }
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () => done(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => done(null);
    image.src = url;
  });
}

function drawCard(ctx, show, image, x, y) {
  rounded(ctx, x + .5, y + .5, cardWidth - 1, cardHeight - 1, 7);
  ctx.fillStyle = "#18181b";
  ctx.fill();
  ctx.strokeStyle = "#39393f";
  ctx.stroke();
  const coverX = x + 5;
  const coverY = y + 5;
  ctx.save();
  rounded(ctx, coverX, coverY, coverWidth, coverHeight, 4);
  ctx.clip();
  if (image) {
    const scale = Math.max(coverWidth / image.naturalWidth, coverHeight / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.drawImage(image, coverX + (coverWidth - width) / 2, coverY + (coverHeight - height) / 2, width, height);
  } else {
    const hash = [...show.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) | 0, 0);
    const cover = ctx.createLinearGradient(coverX + coverWidth, coverY, coverX, coverY + coverHeight);
    cover.addColorStop(0, coverColors[Math.abs(hash) % coverColors.length]);
    cover.addColorStop(1, "#1b191d");
    ctx.fillStyle = cover;
    ctx.fillRect(coverX, coverY, coverWidth, coverHeight);
    setFont(ctx, 700, 13);
    ctx.fillStyle = "#f4f4f5";
    drawLines(ctx, wrappedLines(ctx, show.title, coverWidth - 14, 6), coverX + 7, coverY + 16, 17);
  }
  ctx.restore();
  setFont(ctx, 700, 12);
  ctx.fillStyle = "#f4f4f5";
  drawLines(ctx, wrappedLines(ctx, show.title, cardWidth - 14, 3), x + 7, coverY + coverHeight + 6, 14);
}

export async function renderTierPng(shows, entries, comments = {}) {
  const groups = [...groupByTier(shows, entries)].filter(([score]) => score > 0);
  const ratedShows = groups.flatMap(([, members]) => members);
  if (!ratedShows.length) throw new Error("評価済みの作品がありません。");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画像を作成できませんでした。");

  const columns = Math.min(8, Math.max(3, ...groups.map(([, members]) => members.length)));
  const gridWidth = rowPadding * 2 + columns * cardWidth + (columns - 1) * gap;
  const width = margin * 2 + labelWidth + gridWidth;
  setFont(ctx, 400, 13);
  const rows = groups.map(([score, members]) => {
    const notes = wrappedLines(ctx, comments[score], labelWidth - 30, 8);
    const cardRows = Math.ceil(members.length / columns);
    const height = Math.max(76, 54 + notes.length * 19, rowPadding * 2 + cardRows * (cardHeight + gap) - gap);
    return { score, members, notes, height };
  });
  const firstRow = margin + 60;
  const height = firstRow + rows.reduce((sum, row) => sum + row.height, 0) + 42;
  const scale = Math.min(2, 4096 / width, 4096 / height);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, width, height);
  setFont(ctx, 700, 30);
  ctx.fillStyle = "#fafafa";
  ctx.fillText("アニメ Tier表", margin, margin);
  setFont(ctx, 400, 13);
  ctx.fillStyle = "#b8b8c0";
  ctx.fillText(`${ratedShows.length}作品`, margin, margin + 39);

  const covers = new Map(await Promise.all(ratedShows.map(async show => [
    show.id,
    await loadCover(show.poster?.url),
  ])));
  const missingCovers = ratedShows.filter(show => show.poster?.url && !covers.get(show.id)).length;

  let y = firstRow;
  for (const { score, members, notes, height: rowHeight } of rows) {
    const accent = tierColors[score];
    ctx.fillStyle = "#0d0d0f";
    ctx.fillRect(margin, y, labelWidth + gridWidth, rowHeight);
    ctx.fillStyle = "#151518";
    ctx.fillRect(margin, y, labelWidth, rowHeight);
    ctx.fillStyle = accent;
    ctx.fillRect(margin, y, 3, rowHeight);
    ctx.strokeStyle = "#303036";
    ctx.strokeRect(margin + .5, y + .5, labelWidth + gridWidth - 1, rowHeight - 1);
    setFont(ctx, 700, 23);
    ctx.fillText(`★ ${score}`, margin + 15, y + 14);
    setFont(ctx, 400, 13);
    ctx.fillStyle = "#b8b8c0";
    drawLines(ctx, notes, margin + 15, y + 47, 19);
    const gridX = margin + labelWidth + rowPadding;
    if (!members.length) ctx.fillText("—", gridX, y + 17);
    for (const [index, show] of members.entries()) {
      const x = gridX + index % columns * (cardWidth + gap);
      const cardY = y + rowPadding + Math.floor(index / columns) * (cardHeight + gap);
      drawCard(ctx, show, covers.get(show.id), x, cardY);
    }
    y += rowHeight;
  }

  setFont(ctx, 400, 11);
  ctx.fillStyle = "#a1a1aa";
  ctx.fillText("Kei Projects · 画像提供 TVmaze・AniList・TheTVDB", margin, y + 13);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve({ blob, missingCovers }) : reject(new Error("PNGを作成できませんでした。")), "image/png");
  });
}
