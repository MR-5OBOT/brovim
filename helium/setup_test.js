// deno test -A helium/
import assert from "node:assert/strict";
import { apply, installProfilesHost, save } from "./setup.js";

Deno.test("a missing --profile argument fails without modifying the default profile", async () => {
  const dir = await Deno.makeTempDir();
  const profile = `${dir}/net.imput.helium/Default`;
  const original = JSON.stringify({ unchanged: true });
  await Deno.mkdir(profile, { recursive: true });
  await Deno.writeTextFile(`${profile}/Preferences`, original);
  try {
    for (const args of [["--profile"], ["save", "--profile"]]) {
      const result = await new Deno.Command(Deno.execPath(), {
        args: ["run", "-A", new URL("./setup.js", import.meta.url).pathname, ...args],
        env: { XDG_CONFIG_HOME: dir },
        stdout: "piped",
        stderr: "piped",
      }).output();
      assert.equal(result.code, 1);
      assert.match(
        new TextDecoder().decode(result.stderr),
        /--profile requires a profile directory/,
      );
      assert.equal(await Deno.readTextFile(`${profile}/Preferences`), original);
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("apply sets the shortcuts and the flag once, keeps other prefs, and waits for Helium to close", async () => {
  const dir = await Deno.makeTempDir();
  const profile = `${dir}/Default`;
  const flags = `${dir}/helium-browser-flags.conf`;
  await Deno.mkdir(profile);
  await Deno.writeTextFile(
    `${profile}/Preferences`,
    JSON.stringify({ other: 1, helium: { browser: { zen_mode: true, custom_accelerators: {} } } }),
  );
  await Deno.writeTextFile(flags, "--some-flag");

  await apply(profile, flags);
  await apply(profile, flags);
  const prefs = JSON.parse(await Deno.readTextFile(`${profile}/Preferences`));
  const shortcuts = JSON.parse(
    await Deno.readTextFile(new URL("./shortcuts.json", import.meta.url)),
  );
  assert.deepEqual(prefs.helium.browser.custom_accelerators, shortcuts);
  assert.equal(prefs.other, 1);
  assert.equal(prefs.helium.browser.zen_mode, true);
  assert.equal(
    await Deno.readTextFile(flags),
    "--some-flag\n# Lets Brovim run on Helium's own pages.\n--extensions-on-chrome-urls\n",
  );

  await save(profile, `${dir}/saved.json`);
  assert.deepEqual(JSON.parse(await Deno.readTextFile(`${dir}/saved.json`)), shortcuts);

  await Deno.symlink(`host-${Deno.pid}`, `${dir}/SingletonLock`);
  await assert.rejects(() => apply(profile, flags), /Close Helium first/);
  await Deno.remove(dir, { recursive: true });
});

Deno.test("apply keeps the first backup and the profile's other shortcuts", async () => {
  const dir = await Deno.makeTempDir();
  const profile = `${dir}/Default`;
  const flags = `${dir}/helium-browser-flags.conf`;
  const original = JSON.stringify({
    helium: { browser: { custom_accelerators: { "99999": { added: ["Alt+K"] } } } },
  });
  await Deno.mkdir(profile);
  await Deno.writeTextFile(`${profile}/Preferences`, original);
  try {
    await apply(profile, flags);
    await apply(profile, flags);
    assert.equal(await Deno.readTextFile(`${profile}/Preferences.before-brovim-setup`), original);
    const prefs = JSON.parse(await Deno.readTextFile(`${profile}/Preferences`));
    assert.deepEqual(prefs.helium.browser.custom_accelerators["99999"], { added: ["Alt+K"] });
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the profiles host lists the other profiles, and opens only pages, in known ones", async () => {
  const dataDir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dataDir}/Default`);
    await installProfilesHost(`${dataDir}/Default`);
    await installProfilesHost(`${dataDir}/Default`); // Again, as after moving Brovim's folder.
    const host = JSON.parse(
      await Deno.readTextFile(`${dataDir}/NativeMessagingHosts/brovim.profiles.json`),
    );
    const [origin] = host.allowed_origins;
    assert.match(origin, /^chrome-extension:\/\/[a-p]{32}\/$/);
    await Deno.writeTextFile(
      `${dataDir}/Local State`,
      JSON.stringify({
        profile: {
          info_cache: {
            Default: { name: "me" },
            "Profile 1": { name: "vault" },
            "Profile 2": { name: "work" },
          },
        },
      }),
    );
    const writeMarker = async (dir) => {
      const storage = `${dataDir}/${dir}/Local Extension Settings/${new URL(origin).host}`;
      await Deno.mkdir(storage, { recursive: true });
      await Deno.writeTextFile(`${storage}/000003.log`, "\0\x01the-marker\0");
    };

    // As Helium does: the message's length in four bytes, then the message, with stdin left open.
    const ask = async (message) => {
      const json = new TextEncoder().encode(JSON.stringify(message));
      const child = new Deno.Command(host.path, {
        args: [origin],
        stdin: "piped",
        stdout: "piped",
        stderr: "piped",
      }).spawn();
      const writer = child.stdin.getWriter();
      await writer.write(new Uint8Array(new Uint32Array([json.length]).buffer));
      await writer.write(json);
      const { stdout, stderr } = await child.output();
      await writer.close().catch(() => {});
      return {
        answer: stdout.length > 0 && JSON.parse(new TextDecoder().decode(stdout.slice(4))),
        error: new TextDecoder().decode(stderr),
      };
    };
    const lookup = { marker: "the-marker" };
    assert.deepEqual((await ask(lookup)).answer, [], "No profile matched");
    await writeMarker("Default");
    assert.deepEqual((await ask(lookup)).answer, [
      { dir: "Profile 1", name: "vault" },
      { dir: "Profile 2", name: "work" },
    ]);
    await writeMarker("Profile 1");
    assert.deepEqual((await ask(lookup)).answer, [], "Two profiles matched");
    for (
      const [message, error] of [
        [{ dir: "../Default", url: "https://example.com/" }, /No such profile/],
        [{ dir: "Profile 1", url: "--no-sandbox" }, /Not a page/],
      ]
    ) {
      const result = await ask(message);
      assert.equal(result.answer, false);
      assert.match(result.error, error);
    }
  } finally {
    await Deno.remove(dataDir, { recursive: true });
  }
});
