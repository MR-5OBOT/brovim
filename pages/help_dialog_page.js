import "./all_content_scripts.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";
import { allCommands } from "../background_scripts/all_commands.js";

// The ordering we show key bindings is alphanumerical, except that special keys sort to the end.
function compareKeys(a, b) {
  a = a.replace("<", "~");
  b = b.replace("<", "~");
  if (a < b) {
    return -1;
  } else if (b < a) {
    return 1;
  } else {
    return 0;
  }
}

// "<a-e>" reads as "Alt+E" and "<c-X>" as "Ctrl+Shift+X". Other keys are shown as they are mapped.
function keyLabel(key) {
  const [, modifiers, char] = /^<((?:[acms]-)+)([^<>]+)>$/.exec(key) ?? [];
  if (!char) return key;
  const names = { a: "Alt", c: "Ctrl", m: "Meta", s: "Shift" };
  const parts = modifiers.split("-").filter(Boolean).map((modifier) => names[modifier]);
  if (char.length > 1) return [...parts, char].join("+");
  if (char !== char.toLowerCase()) parts.push("Shift");
  return [...new Set(parts), char.toUpperCase()].join("+");
}

// The help's own rows, in order: commands that belong together share one. A row needs exactly one
// key for each of its commands; the commands of any other row are listed one by one.
const shortRows = {
  navigation: [
    [["scrollDown", "scrollUp"], "Scroll down, up"],
    [["scrollLeft", "scrollRight"], "Scroll left, right"],
    [["scrollToTop", "scrollToBottom"], "Go to the top, bottom"],
    [["scrollToLeft", "scrollToRight"], "Go to the far left, right"],
    [["scrollPageDown", "scrollPageUp"], "Half a page down, up"],
    [
      ["LinkHints.activateMode", "LinkHints.activateModeToOpenInNewTab"],
      "Open a link here, in a new tab",
    ],
    [["focusInput"], "Go to the first text box"],
    [["enterVisualMode", "enterVisualLineMode"], "Select text, whole lines"],
    [["enterInsertMode"], "Insert mode"],
    [["copyCurrentUrl"], "Copy the page address"],
    [["reload", "reload hard"], "Reload, without the cache"],
  ],
  vomnibar: [
    [["Vomnibar.activate", "Vomnibar.activateInNewTab"], "Open a page, in a new tab"],
    [
      ["Vomnibar.activateBookmarks", "Vomnibar.activateBookmarksInNewTab"],
      "Bookmarks, in a new tab",
    ],
    [["Vomnibar.activateEditUrl"], "Edit the address"],
    [["openBrowserPages"], "Search browser pages"],
  ],
  find: [
    [["enterFindMode"], "Find on the page"],
    [["performFind", "performBackwardsFind"], "Next, previous match"],
  ],
  history: [[["goBack", "goForward"], "Go back, forward"]],
  tabs: [
    [["TabSwitcher.activate"], "Tab switcher"],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `selectTab count=${n}`), "Go to tab 1, up to 9"],
    [["moveTabToWindow"], "Send tab to another window or profile"],
    [["removeTab"], "Close tab"],
    [["restoreTab"], "Reopen a closed tab"],
    [["moveTabLeft", "moveTabRight"], "Move tab left, right"],
    [["togglePinTab"], "Pin or unpin"],
    [["toggleMuteTab"], "Mute or unmute"],
    [["zoomIn", "zoomOut"], "Zoom in, out"],
    [["zoomReset"], "Reset zoom"],
  ],
  misc: [
    [["toggleDarkMode"], "Dark mode for this site"],
    [["focusPage"], "Back to the page"],
    [["showHelp"], "This help"],
  ],
};

const ellipsis = "...";
// Truncates `s` and appends an ellipsis if `s` is longer than maxLength.
function ellipsize(s, maxLength) {
  if (s.length <= maxLength) return s;
  return s.substring(0, Math.max(0, maxLength - ellipsis.length)) + ellipsis;
}

const HelpDialogPage = {
  dialogElement: null,

  init() {
    if (this.dialogElement != null) {
      return;
    }
    this.dialogElement = document.querySelector("#dialog");

    const closeButton = this.dialogElement.querySelector("#close");
    closeButton.addEventListener("click", (event) => {
      event.preventDefault();
      this.hide();
    }, false);

    // "auxclick" handles a click with the middle mouse button.
    const optionsLink = document.querySelector("#options-page");
    for (const eventName of ["click", "auxclick"]) {
      optionsLink.addEventListener(eventName, (event) => {
        event.preventDefault();
        chrome.runtime.sendMessage({ handler: "openOptionsPageInNewTab" });
      }, false);
    }

    document.documentElement.addEventListener("click", (event) => {
      if (!this.dialogElement.contains(event.target)) {
        this.hide();
      }
    }, false);
  },

  // Returns the short rows, grouped like getRowsForDialog's, and removes their commands from
  // `commandToOptionsToKeys`.
  takeShortRows(commandToOptionsToKeys) {
    const result = {};
    for (const [group, rows] of Object.entries(shortRows)) {
      result[group] = [];
      for (const [commands, desc] of rows) {
        const bindings = commands.map((command) => command.split(" "));
        const keys = bindings.map(([name, options = ""]) =>
          commandToOptionsToKeys[name]?.[options] ?? []
        );
        if (!keys.every((list) => list.length === 1)) continue;
        for (const [name, options = ""] of bindings) delete commandToOptionsToKeys[name][options];
        // Of the nine tab keys only the first is shown: the text says how far they go.
        result[group].push([{ desc }, "", keys.length > 3 ? keys[0] : keys.flat()]);
      }
    }
    return result;
  },

  // Returns the rows to show in the help dialog, grouped by command group.
  // Returns: { group: [[command, args, keys], ...], ... }
  getRowsForDialog(commandToOptionsToKeys) {
    const result = {};
    const byGroup = Object.groupBy(allCommands, (o) => o.group);
    for (const [group, commands] of Object.entries(byGroup)) {
      const list = [];
      for (const command of commands) {
        // Note that commands which are unbound won't be present in this data structure, and that's
        // desired; we don't want to show unbound commands in the help dialog.
        const variations = commandToOptionsToKeys[command.name] || {};
        for (const [options, keys] of Object.entries(variations)) {
          list.push([command, options, keys.sort(compareKeys)]);
        }
      }
      result[group] = list;
    }
    return result;
  },

  getRowEl(command, options, keys) {
    const rowTemplate = document.querySelector("template#row").content;
    const keysTemplate = document.querySelector("template#keys").content;

    const rowEl = rowTemplate.cloneNode(true);
    rowEl.querySelector(".help-description").textContent = command.desc;
    const keysEl = rowEl.querySelector(".key-bindings");
    for (const key of keys) {
      const node = keysTemplate.cloneNode(true);
      node.querySelector(".key").textContent = keyLabel(key);
      keysEl.appendChild(node);
    }

    const maxLength = 40;
    const descEl = rowEl.querySelector(".help-description");
    let desc = command.desc;
    if (options != "") {
      const optionsString = ellipsize(options, maxLength - command.desc.length);
      desc += ` (${optionsString})`;
      const isTruncated = optionsString != options;
      if (isTruncated) {
        // Show the full option string on hover.
        descEl.title = `${command.desc} (${options})`;
      }
    }
    descEl.textContent = desc;
    return rowEl;
  },

  async show() {
    const commandToOptionsToKeys =
      (await chrome.storage.session.get("commandToOptionsToKeys")).commandToOptionsToKeys ?? {};
    // Browser shortcuts live outside page key mappings. Include their actual assigned keys.
    const shortcuts = await chrome.commands?.getAll?.() ?? [];
    for (
      const [name, command] of [
        ["open_tab_switcher", "TabSwitcher.activate"],
        ["close_tab", "removeTab"],
      ]
    ) {
      const shortcut = shortcuts.find((browserCommand) => browserCommand.name === name)?.shortcut;
      if (!shortcut) continue;
      const variations = commandToOptionsToKeys[command] ??= {};
      variations[""] = [...(variations[""] ?? []), shortcut];
    }
    // Alt+Z is handled outside the key mappings too (see vimium_frontend.js).
    commandToOptionsToKeys.focusPage = { "": ["Alt+Z"] };
    const shortRowsByGroup = this.takeShortRows(commandToOptionsToKeys);
    const rowsByGroup = this.getRowsForDialog(commandToOptionsToKeys);

    for (const [group, rows] of Object.entries(rowsByGroup)) {
      const container = this.dialogElement.querySelector(`[data-group="${group}"]`);
      container.innerHTML = "";
      for (const [command, options, keys] of [...shortRowsByGroup[group], ...rows]) {
        const el = this.getRowEl(command, options, keys);
        container.appendChild(el);
      }
    }

    // "Click" the dialog element (so that it becomes scrollable).
    DomUtils.simulateClick(this.dialogElement);
  },

  hide() {
    UIComponentMessenger.postMessage({ name: "hide" });
  },
};

function init() {
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(async function (event) {
    await Settings.onLoaded();
    await Utils.populateBrowserInfo();
    switch (event.data.name) {
      case "hide":
        HelpDialogPage.hide();
        break;
      case "show":
        HelpDialogPage.init();
        await HelpDialogPage.show(event.data);
        // If we abandoned (see below) in a mode with a HUD indicator, then we have to reinstate it.
        Mode.setIndicator();
        break;
      case "hidden":
        // Abandon any HUD which might be showing within the help dialog.
        HUD.abandon();
        break;
      default:
        Utils.assert(false, "Unrecognized message type.", event.data);
    }
  });
}

globalThis.HelpDialogPage = HelpDialogPage;
globalThis.isVimiumHelpDialogPage = true;

const testEnv = globalThis.window == null;
if (!testEnv) {
  document.addEventListener("DOMContentLoaded", async () => {
    await Settings.onLoaded();
    DomUtils.injectUserCss(); // Manually inject custom user styles.
  });
  init();
}

export { HelpDialogPage };
