import { withPromise } from "./test_helper.js";
import "../../lib/settings.js";
import "../../background_scripts/tab_recency.js";
import * as bgUtils from "../../background_scripts/bg_utils.js";
import { sendTab, sendTabTo, sendTabToProfile } from "../../background_scripts/send_tab.js";

context("sending a tab to another window", () => {
  let windows, calls, messages;
  const tab = { id: 1, windowId: 10, incognito: false, pinned: false };
  const windowOf = (id, tabIds, incognito = false) => ({
    id,
    incognito,
    tabs: tabIds.map((tabId, i) => ({
      id: tabId,
      windowId: id,
      active: i === 0,
      title: `Tab ${tabId}`,
      url: `https://example.com/${tabId}`,
    })),
  });

  setup(() => {
    calls = [];
    messages = [];
    const log = (name) => withPromise((...args) => calls.push([name, ...args]));
    stub(chrome, "windows", {
      getAll: () => Promise.resolve(windows),
      create: log("create"),
      update: log("focus"),
    });
    stub(chrome.tabs, "move", log("move"));
    stub(chrome.tabs, "update", log("update"));
    stub(chrome.tabs, "sendMessage", withPromise((_id, message) => messages.push(message)));
    stub(bgUtils.tabRecency, "init", () => Promise.resolve());
    stub(bgUtils.tabRecency, "getTabsByRecency", () => [1, 30, 20]);
  });

  should("ask even when a new window is the only choice", async () => {
    windows = [windowOf(10, [1, 2])];
    await sendTab(tab);
    assert.equal([], calls);
    assert.equal([], messages[0].windows);
    assert.isTrue(messages[0].canCreate);
  });

  should("not count private windows for a normal tab", async () => {
    windows = [windowOf(10, [1, 2]), windowOf(40, [4], true)];
    await sendTab(tab);
    assert.equal([], messages[0].windows);
  });

  should("do nothing in private windows: the owner's choice", async () => {
    windows = [windowOf(10, [1, 2], true), windowOf(40, [4], true)];
    await sendTab({ ...tab, incognito: true });
    assert.equal([], calls);
    assert.equal([], messages);
  });

  should("leave the only tab of the only window alone", async () => {
    windows = [windowOf(10, [1])];
    await sendTab(tab);
    assert.equal([], calls);
    assert.equal("showMessage", messages[0].handler);
  });

  should("ask when there are other windows, the last used one first", async () => {
    windows = [windowOf(10, [1, 2]), windowOf(20, [20]), windowOf(30, [30, 31])];
    await sendTab(tab);
    assert.equal([], calls);
    assert.equal("openSendTab", messages[0].handler);
    assert.equal([[30, 2], [20, 1]], messages[0].windows.map((w) => [w.id, w.tabCount]));
    assert.isTrue(messages[0].canCreate);
  });

  should("leave the tab in place when the page can't show the picker", async () => {
    stub(chrome.tabs, "sendMessage", () => Promise.resolve(false));
    windows = [windowOf(10, [1, 2]), windowOf(20, [20]), windowOf(30, [30, 31])];
    await sendTab(tab);
    assert.equal([], calls);
  });

  context("with another profile", () => {
    const page = { ...tab, url: "https://example.com/1" };
    const vault = { dir: "Profile 1", name: "vault" };
    let asked, current;

    setup(() => {
      asked = [];
      current = page;
      windows = [windowOf(10, [1, 2])];
      stub(chrome.tabs, "get", withPromise(() => current));
      stub(chrome.tabs, "remove", withPromise((id) => calls.push(["remove", id])));
      stub(
        chrome.runtime,
        "sendNativeMessage",
        withPromise((_host, message) => {
          asked.push(message);
          return message.marker ? [vault] : true;
        }),
      );
    });

    should("offer it even when there is no other window", async () => {
      await sendTab(page);
      assert.equal([vault], messages[0].profiles);
      assert.isTrue(messages[0].canCreate);
      assert.equal([], calls);
    });

    should("not offer it for a page that can't open there", async () => {
      await sendTab({ ...tab, url: "chrome://settings/" });
      assert.equal([], asked);
      assert.equal([], messages[0].profiles);
    });

    should("never create a window when the picker is blocked", async () => {
      stub(chrome.tabs, "sendMessage", () => Promise.resolve(false));
      await sendTab(page);
      assert.equal([], calls);
    });

    should("close the tab once the page is open there", async () => {
      await sendTabToProfile(page, vault.dir);
      assert.equal([{ dir: vault.dir, url: page.url }], asked);
      assert.equal([["remove", 1]], calls);
    });

    should("leave a pinned tab open here too", async () => {
      await sendTabToProfile({ ...page, pinned: true }, vault.dir);
      assert.equal([{ dir: vault.dir, url: page.url }], asked);
      assert.equal([], calls);
    });

    const changes = [
      ["pinned it", { pinned: true }],
      ["navigated away", { url: "https://example.com/2" }],
      ["started navigating", { pendingUrl: "https://example.com/2" }],
    ];
    for (const [action, change] of changes) {
      should(`keep the tab if the user ${action} during the send`, async () => {
        const sending = sendTabToProfile(page, vault.dir);
        current = { ...page, ...change };
        await sending;
        assert.equal([], calls);
      });
    }

    should("keep the tab when the page didn't open there", async () => {
      stub(chrome.runtime, "sendNativeMessage", () => Promise.reject(new Error("exited")));
      await sendTabToProfile(page, vault.dir);
      assert.equal([], calls);
      assert.equal("Could not send the tab", messages[0].message);
    });
  });

  should("bring the tab to the front of the picked window, still pinned", async () => {
    await sendTabTo({ ...tab, pinned: true }, 20);
    assert.equal([
      ["move", 1, { windowId: 20, index: -1 }],
      ["update", 1, { active: true }],
      ["focus", 20, { focused: true }],
      ["update", 1, { pinned: true }],
    ], calls);
  });

  should("say so when the picked window has closed", async () => {
    stub(chrome.tabs, "move", () => Promise.reject(new Error("No window with id: 20.")));
    await sendTabTo(tab, 20);
    assert.equal([], calls);
    assert.equal("Could not send the tab", messages[0].message);
  });
});
