#!/usr/bin/env -S deno run -A --no-config
// The program behind W's profile cards: an extension can neither see other profiles nor open a page
// in one. `setup.js profiles` tells Helium about it, and Helium starts it anew for each message:
// - { marker }: answers [{ dir, name }], the profiles other than the sender's;
// - { dir, url }: opens url in that profile, and answers once Helium has taken it.
// It answers nothing when something fails, which rejects the sender's promise.

const [origin] = Deno.args; // chrome-extension://<id>/
// Run through the link that setup.js puts in a Helium data folder, so it can reach no other one.
const dataDir = await Deno.realPath(`${import.meta.dirname}/..`);

// Each message is JSON after its length in four bytes.
async function read() {
  const reader = Deno.stdin.readable.getReader({ mode: "byob" });
  const take = async (min) => (await reader.read(new Uint8Array(min), { min })).value;
  const size = new DataView((await take(4)).buffer).getUint32(0, true);
  return JSON.parse(new TextDecoder().decode(await take(size)));
}

function write(message) {
  const json = new TextEncoder().encode(JSON.stringify(message));
  const size = new Uint8Array(new Uint32Array([json.length]).buffer);
  return new Blob([size, json]).stream().pipeTo(Deno.stdout.writable);
}

// The sender has just stored the marker, so it is still in its storage's log.
async function isSender(dir, marker) {
  const storage = `${dataDir}/${dir}/Local Extension Settings/${new URL(origin).host}`;
  try {
    for await (const { name } of Deno.readDir(storage)) {
      if (!name.endsWith(".log")) continue;
      if ((await Deno.readTextFile(`${storage}/${name}`)).includes(marker)) return true;
    }
  } catch { /* Brovim isn't in that profile. */ }
  return false;
}

const { marker, dir, url } = await read();
const profiles = JSON.parse(await Deno.readTextFile(`${dataDir}/Local State`)).profile.info_cache;

if (marker) {
  const entries = Object.entries(profiles);
  const others = [];
  for (const [dir, { name }] of entries) {
    if (!await isSender(dir, marker)) others.push({ dir, name });
  }
  // A missing or ambiguous marker could put the sender itself in the picker.
  await write(others.length === entries.length - 1 ? others : []);
} else {
  if (!Object.hasOwn(profiles, dir)) throw new Error("No such profile");
  if (!/^(https?|file):/.test(url)) throw new Error("Not a page Helium opens from outside");
  // An update replaces the file of a running Helium, which Linux then marks as deleted.
  const program = (await Deno.readLink(`/proc/${Deno.ppid}/exe`)).replace(/ \(deleted\)$/, "");
  const { success } = await new Deno.Command(program, {
    args: [`--user-data-dir=${dataDir}`, `--profile-directory=${dir}`, "--", url],
    stdout: "null",
    stderr: "null",
  }).output();
  if (!success) throw new Error("Helium didn't take the page");
  await write(true);
}
