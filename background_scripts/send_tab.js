import * as bgUtils from "./bg_utils.js";
import { findThumbnails } from "./thumbnails.js";

// W: sends the tab to another window, a new one or another profile. The page always asks which, in a
// picker (pages/send_tab_page.js), whose choice arrives in sendTabTo or sendTabToProfile.

const pageMessage = (tab, message) =>
  chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).catch(() => {});

// Only a program outside the browser can reach another profile: helium/profiles_host.js.
const askHost = (message) => chrome.runtime.sendNativeMessage("brovim.profiles", message);

async function otherProfiles(tab) {
  // The pages that can be opened from outside the browser.
  if (!/^(https?|file):/.test(tab.url)) return [];
  try {
    // Tells the host which profile is this one. Twice, as the storage's file can split one copy.
    const marker = crypto.randomUUID();
    await chrome.storage.local.set({ profileMarker: marker.repeat(2) });
    return await askHost({ marker });
  } catch {
    return []; // The host isn't set up.
  }
}

export async function sendTab(tab) {
  // W does nothing in private windows. That is the owner's choice, not a browser limit: keep it.
  if (tab.incognito) return;
  const [windows, profiles] = await Promise.all([
    chrome.windows.getAll({ populate: true, windowTypes: ["normal"] }),
    otherProfiles(tab),
    bgUtils.tabRecency.init(),
  ]);
  const isAlone = windows.find((window) => window.id === tab.windowId)?.tabs.length === 1;
  // A normal tab can't move to a private window.
  const activeTabs = windows
    .filter((window) => window.id !== tab.windowId && !window.incognito)
    .map((window) => window.tabs.find((t) => t.active)).filter(Boolean);
  if (activeTabs.length === 0 && profiles.length === 0 && isAlone) {
    return pageMessage(tab, { handler: "showMessage", message: "This is the window's only tab" });
  }

  // The last used window first.
  const recency = bgUtils.tabRecency.getTabsByRecency();
  const rank = ({ id }) => recency.includes(id) ? recency.indexOf(id) : Infinity;
  activeTabs.sort((a, b) => rank(a) - rank(b) || 0);
  const previews = await findThumbnails(activeTabs.map((t) => t.url || ""), false);
  await pageMessage(tab, {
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
    profiles,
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

// Opens the page anew there: a tab itself can't change profiles.
export async function sendTabToProfile(tab, dir) {
  try {
    await askHost({ dir, url: tab.url });
    if (tab.pinned) return;
    // The user may have pinned the tab or started another navigation while Helium was opening it.
    const current = await chrome.tabs.get(tab.id);
    if (current.pinned || current.pendingUrl || current.url !== tab.url) return;
    await chrome.tabs.remove(tab.id);
  } catch {
    pageMessage(tab, { handler: "showMessage", message: "Could not send the tab" });
  }
}
