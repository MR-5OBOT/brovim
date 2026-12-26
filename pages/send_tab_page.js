import "../lib/utils.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";
import { createImage, hostname, letterTile } from "./tab_preview.js";

// The picker for W: one card per window this tab can move to, one for a new window, and one per other
// profile. The focused card is the selected one. Arrows, h/j/k/l and Tab move, Enter or a card's key
// picks it, and Escape cancels.

const panel = document.getElementById("panel");
const cards = document.getElementById("cards");

function open({ windows, canCreate, profiles }) {
  // shortcut: windows past the ninth have no key; add more keys if anyone keeps that many open.
  const items = windows.map((window, i) =>
    createCard(i < 9 ? String(i + 1) : "", window.title, { windowId: window.id }, {
      count: window.tabCount === 1 ? "1 tab" : `${window.tabCount} tabs`,
      preview: window.screenshot
        ? createImage(window.screenshot)
        : letterTile(window, hostname(window.url)),
    })
  );
  if (canCreate) items.push(createCard("n", "New window", { windowId: null }));
  // shortcut: only the first profile has a key; add more keys if anyone has a third profile.
  items.push(
    ...profiles.map(({ dir, name }, i) =>
      createCard(i === 0 ? "p" : "", name, { profile: dir }, {
        count: "Profile",
        preview: letterTile({ title: name }, ""),
      })
    ),
  );
  cards.replaceChildren(...items);
  panel.style.setProperty("--count", items.length);
  panel.hidden = false;
  items[0].focus();
}

// Also drops the previews' memory, and leaves nothing for a second key press to pick.
function clear() {
  panel.hidden = true;
  cards.replaceChildren();
}

function createCard(key, title, target, { count = "", preview = "+" } = {}) {
  const card = document.createElement("button");
  card.className = "card";
  card.dataset.key = key;
  const thumb = document.createElement("span");
  thumb.className = "card-thumb";
  thumb.ariaHidden = "true";
  thumb.append(preview);
  const caption = document.createElement("span");
  caption.className = "card-caption";
  for (
    const [tag, className, text] of [
      ["kbd", "card-key", key.toUpperCase()],
      ["span", "card-title", title],
      ["span", "card-count", count],
    ]
  ) {
    if (!text) continue;
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    caption.append(element);
  }
  card.append(thumb, caption);
  card.addEventListener("click", () => {
    hide();
    UIComponentMessenger.postMessage({ name: "send", ...target });
  });
  return card;
}

function hide() {
  clear();
  UIComponentMessenger.postMessage({ name: "hide" });
}

// Sideways wraps around; up and down stop at the edge rows.
function move(delta, wrap) {
  const items = [...cards.children];
  const target = items.indexOf(document.activeElement) + delta;
  (wrap ? items.at(target % items.length) : items[target])?.focus();
}

const columns = () =>
  [...cards.children].filter((card) => card.offsetTop === cards.firstElementChild.offsetTop).length;

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || panel.hidden) return;
  const key = event.key.toLowerCase();
  if (key === "escape") hide();
  // Left to the browser, Tab would leave the last card for the page behind.
  else if (key === "tab") move(event.shiftKey ? -1 : 1, true);
  else if (key === "arrowright" || key === "l") move(1, true);
  else if (key === "arrowleft" || key === "h") move(-1, true);
  else if (key === "arrowdown" || key === "j") move(columns());
  else if (key === "arrowup" || key === "k") move(-columns());
  else {
    const card = [...cards.children].find((card) => card.dataset.key === key);
    if (!card) return; // Enter and Space do what they do on any button.
    card.click();
  }
  event.preventDefault();
});

// A press anywhere must not take the focus, which is the selection, off the cards.
document.addEventListener("mousedown", (event) => event.preventDefault());
document.addEventListener("click", (event) => {
  if (event.target === document.body) hide();
});
globalThis.addEventListener("focus", () => {
  if (!cards.contains(document.activeElement)) cards.firstElementChild?.focus();
});

UIComponentMessenger.init();
UIComponentMessenger.registerHandler(({ data }) => {
  if (data.name === "activate") open(data);
  else if (data.name === "hidden") clear();
});
