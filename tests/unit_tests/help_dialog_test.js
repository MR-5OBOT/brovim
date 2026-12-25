import * as testHelper from "./test_helper.js";
import { withPromise } from "./test_helper.js";
import "../../tests/unit_tests/test_chrome_stubs.js";
import "../../background_scripts/completion/completers.js";
import { allCommands } from "../../background_scripts/all_commands.js";
import { defaultKeyMappings } from "../../background_scripts/commands.js";
import { HelpDialogPage } from "../../pages/help_dialog_page.js";

context("help dialog", () => {
  setup(async () => {
    await testHelper.jsdomStub("pages/help_dialog_page.html");
    await Settings.onLoaded();
    const sessionGet = (key) => {
      if (key == "commandToOptionsToKeys") {
        const data = {
          "reload": {
            "": ["a"],
            "hard": ["b"],
          },
        };
        return { commandToOptionsToKeys: data };
      }
    };
    stub(chrome.storage.session, "get", withPromise(sessionGet));
  });

  should("getRowsForDialog includes one row per command-options pair", () => {
    const config = {
      "reload": {
        "": ["a"],
        "hard": ["b", "c"],
      },
    };
    const result = HelpDialogPage.getRowsForDialog(config);
    const rows = result["navigation"]
      .filter((row) => row[0].name == "reload");
    assert.equal(2, rows.length);
    assert.equal(["reload", "", ["a"]], [rows[0][0].name, rows[0][1], rows[0][2]]);
    assert.equal(["reload", "hard", ["b", "c"]], [rows[1][0].name, rows[1][1], rows[1][2]]);
  });

  should("list the browser's close-tab shortcut, which has no page key", async () => {
    stub(chrome, "commands", {
      getAll: () => Promise.resolve([{ name: "close_tab", shortcut: "Alt+X" }]),
    });
    HelpDialogPage.init();
    await HelpDialogPage.show();
    const rows = [...HelpDialogPage.dialogElement.querySelectorAll(".help-description")];
    const row = rows.find((el) => el.textContent === "Close tab")?.parentElement;
    assert.equal(["Alt+X"], [...(row?.querySelectorAll(".key") ?? [])].map((el) => el.textContent));
  });

  should("share a row between related commands with one key each, and only those", () => {
    const bindings = {
      scrollDown: { "": ["j"] },
      scrollUp: { "": ["k"] },
      scrollToTop: { "": ["gg", "<c-home>"] },
      scrollToBottom: { "": ["G"] },
      openBrowserPages: { "": ["<a-e>"] },
    };
    const rows = HelpDialogPage.takeShortRows(bindings);
    assert.equal([[{ desc: "Scroll down, up" }, "", ["j", "k"]]], rows.navigation);
    assert.equal([[{ desc: "Search browser pages" }, "", ["<a-e>"]]], rows.vomnibar);
    // Nothing is lost: the other commands still get their own rows.
    const others = HelpDialogPage.getRowsForDialog(bindings).navigation.map((row) => row[0].name);
    assert.equal(["scrollToTop", "scrollToBottom"], others);
  });

  should("name every command of the short rows correctly", () => {
    const bindings = { focusPage: { "": ["Alt+Z"] }, "TabSwitcher.activate": { "": ["Alt+Q"] } };
    bindings.removeTab = { "": ["Alt+X"] };
    for (const [key, mapping] of Object.entries(defaultKeyMappings)) {
      const [name, options = ""] = mapping.split(" ");
      ((bindings[name] ??= {})[options] ??= []).push(key);
    }
    HelpDialogPage.takeShortRows(bindings);
    // Each default key is in a short row, so a typo in one would leave its command behind.
    assert.equal([], Object.keys(bindings).filter((name) => Object.keys(bindings[name]).length));
  });

  should("show keys the way they are pressed", () => {
    const labels = ["<a-e>", "<c-X>", "<a-c-x>", "<c-home>", "gg", "<<", "<space>"].map((key) =>
      HelpDialogPage.getRowEl({ desc: "" }, "", [key]).querySelector(".key").textContent
    );
    assert.equal(
      ["Alt+E", "Ctrl+Shift+X", "Alt+Ctrl+X", "Ctrl+home", "gg", "<<", "<space>"],
      labels,
    );
  });

  should("have a section in the help dialog for every group", async () => {
    // This test is to prevent code editing errors, where a command is added but doesn't have a
    // corresponding group in the help dialog.
    HelpDialogPage.init();
    await HelpDialogPage.show();
    const groups = Array.from(new Set(allCommands.map((c) => c.group))).sort();
    const groupsInDialog = Array.from(
      HelpDialogPage.dialogElement.querySelectorAll("div[data-group]"),
    )
      .map((e) => e.dataset.group)
      .sort();
    assert.equal(groups, groupsInDialog);
  });
});
