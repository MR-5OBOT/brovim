import * as bgUtils from "./bg_utils.js";
import { findThumbnails } from "./thumbnails.js";

// W: sends the tab to another window. With no other window it goes straight to a new one. Otherwise
// the page shows a picker (pages/send_tab_page.js), whose choice arrives in sendTabTo.

const pageMessage = (tab, message) =>
  chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).catch(() => {});

export async function sendTab(tab) {
  // W does nothing in private windows. That is the owner's choice, not a browser limit: keep it.
  if (tab.incognito) return;
  const [windows] = await Promise.all([
    chrome.windows.getAll({ populate: true, windowTypes: ["normal"] }),
    bgUtils.tabRecency.init(),
  ]);
  const isAlone = windows.find((window) => window.id === tab.windowId)?.tabs.length === 1;
  // A normal tab can't move to a private window.
  const activeTabs = windows
    .filter((window) => window.id !== tab.windowId && !window.incognito)
    .map((window) => window.tabs.find((t) => t.active)).filter(Boolean);
  if (activeTabs.length === 0) {
    if (!isAlone) return sendTabTo(tab, null);
    return pageMessage(tab, { handler: "showMessage", message: "This is the window's only tab" });
  }

  // The last used window first.
  const recency = bgUtils.tabRecency.getTabsByRecency();
  const rank = ({ id }) => recency.includes(id) ? recency.indexOf(id) : Infinity;
  activeTabs.sort((a, b) => rank(a) - rank(b) || 0);
  const previews = await findThumbnails(activeTabs.map((t) => t.url || ""), false);
  return pageMessage(tab, {
    handler: "openSendTab",
    windows: activeTabs.map((t, i) => ({
      id: t.windowId,
      title: t.title || "Untitled",
      url: t.url || "",
      tabCount: windows.find((window) => window.id === t.windowId).tabs.length,
      screenshot: previews[i],
    })),
    // On its own already, the tab would only trade one new window for another.
    canCreate: !isAlone,
  });
}

// - windowId: null for a new window.
export async function sendTabTo(tab, windowId) {
  try {
    if (windowId == null) {
      await chrome.windows.create({ tabId: tab.id, focused: true });
    } else {
      await chrome.tabs.move(tab.id, { windowId, index: -1 });
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(windowId, { focused: true });
    }
    // The browser unpins a tab that changes windows.
    if (tab.pinned) await chrome.tabs.update(tab.id, { pinned: true });
  } catch {
    // The window closed meanwhile, or the tab is being dragged.
    pageMessage(tab, { handler: "showMessage", message: "Could not send the tab" });
  }
}
