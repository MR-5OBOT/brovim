// A tab's preview on a card: its screenshot, or a tile with its site's first letter. Shared by the tab
// switcher and the send-tab picker.

// Letter tile colors.
const hues = [350, 24, 40, 142, 172, 205, 235, 265];

export function createImage(src) {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  return img;
}

export function letterTile(tab, host) {
  const tile = document.createElement("div");
  tile.className = "letter-tile";
  let hash = 0;
  for (const char of host || tab.url || tab.title) hash = (hash * 31 + char.codePointAt(0)) | 0;
  tile.style.setProperty("--hue", hues[Math.abs(hash) % hues.length]);
  tile.textContent = firstLetter(host.replace(/^www\./, "")) || firstLetter(tab.title.trim()) ||
    "?";
  return tile;
}

// The first character as the reader sees it, such as a whole emoji.
const segmenter = Intl.Segmenter ? new Intl.Segmenter() : null;
function firstLetter(text) {
  const first = segmenter
    ? segmenter.segment(text)[Symbol.iterator]().next().value?.segment
    : Array.from(text)[0];
  return first?.toUpperCase() ?? "";
}

export function hostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
