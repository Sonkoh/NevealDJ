#!/usr/bin/env node
/**
 * Bundles the Open Fixture Library (https://github.com/OpenLightingProject/open-fixture-library, MIT)
 * into public/library:
 *   public/library/index.json              LibraryEntry[] (see src/core/profile/types.ts)
 *   public/library/ofl/<man>/<key>.json    minified raw OFL fixture JSON ($schema/meta/links removed,
 *                                          "manufacturer" display name injected)
 *   public/library/LICENSE-OFL.txt         OFL license
 *
 * OFL source: `--ofl <path>` or env OFL_PATH (a checkout containing fixtures/ and LICENSE);
 * otherwise a sparse clone is made into .cache/ofl with git.
 *
 * Usage: node scripts/build-library.mjs [--ofl <path>]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "library");
const OFL_REPO = "https://github.com/OpenLightingProject/open-fixture-library.git";

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function ensureOfl() {
  const given = argValue("--ofl") ?? process.env.OFL_PATH;
  if (given) {
    const p = resolve(given);
    if (!existsSync(join(p, "fixtures"))) throw new Error(`No fixtures/ folder in ${p}`);
    return p;
  }
  const cache = join(root, ".cache", "ofl");
  if (existsSync(join(cache, "fixtures", "manufacturers.json"))) {
    console.log(`Using cached OFL clone at ${cache} (delete it to refresh)`);
    return cache;
  }
  mkdirSync(dirname(cache), { recursive: true });
  if (existsSync(cache)) rmSync(cache, { recursive: true, force: true });
  console.log(`Sparse-cloning OFL into ${cache} ...`);
  const git = (...args) => execFileSync("git", args, { stdio: "inherit", cwd: root });
  git("clone", "--depth", "1", "--filter=blob:none", "--sparse", OFL_REPO, cache);
  execFileSync("git", ["sparse-checkout", "set", "fixtures", "schemas"], { stdio: "inherit", cwd: cache });
  return cache;
}

/** number of DMX channels of a mode (matrix inserts expanded) */
function modeChannelCount(fixture, mode) {
  const matrix = fixture.matrix;
  let pixelCount = 0;
  let groupCount = 0;
  if (matrix) {
    if (Array.isArray(matrix.pixelCount)) pixelCount = matrix.pixelCount.reduce((a, b) => a * Math.max(1, b | 0), 1);
    else if (Array.isArray(matrix.pixelKeys))
      pixelCount = new Set(matrix.pixelKeys.flat(2).filter((k) => typeof k === "string")).size;
    if (matrix.pixelGroups && typeof matrix.pixelGroups === "object") groupCount = Object.keys(matrix.pixelGroups).length;
  }
  let n = 0;
  for (const ch of mode.channels ?? []) {
    if (ch && typeof ch === "object" && ch.insert === "matrixChannels") {
      const reps = Array.isArray(ch.repeatFor) ? ch.repeatFor.length : ch.repeatFor === "eachPixelGroup" ? groupCount : pixelCount;
      n += reps * (Array.isArray(ch.templateChannels) ? ch.templateChannels.length : 0);
    } else n++;
  }
  return n;
}

function main() {
  const ofl = ensureOfl();
  const fixturesDir = join(ofl, "fixtures");
  const manufacturers = JSON.parse(readFileSync(join(fixturesDir, "manufacturers.json"), "utf8"));

  rmSync(join(outDir, "ofl"), { recursive: true, force: true });
  mkdirSync(join(outDir, "ofl"), { recursive: true });

  const index = [];
  let skipped = 0;
  let bytes = 0;
  const manKeys = readdirSync(fixturesDir)
    .filter((d) => statSync(join(fixturesDir, d)).isDirectory())
    .sort();
  for (const manKey of manKeys) {
    const manName = manufacturers[manKey]?.name ?? manKey;
    const files = readdirSync(join(fixturesDir, manKey))
      .filter((f) => f.endsWith(".json"))
      .sort();
    for (const file of files) {
      const key = file.slice(0, -5);
      let json;
      try {
        json = JSON.parse(readFileSync(join(fixturesDir, manKey, file), "utf8"));
      } catch (e) {
        console.warn(`! skipping unreadable ${manKey}/${file}: ${e.message}`);
        skipped++;
        continue;
      }
      if (json.redirectTo !== undefined) {
        skipped++;
        continue;
      }
      // eslint-disable-next-line no-unused-vars
      const { $schema, meta, links, ...rest } = json;
      const out = { manufacturer: manName, ...rest };
      const text = JSON.stringify(out);
      mkdirSync(join(outDir, "ofl", manKey), { recursive: true });
      writeFileSync(join(outDir, "ofl", manKey, `${key}.json`), text);
      bytes += text.length;
      index.push({
        id: `ofl:${manKey}/${key}`,
        manufacturer: manName,
        manKey,
        key,
        name: json.name ?? key,
        categories: Array.isArray(json.categories) ? json.categories : [],
        modes: (json.modes ?? []).map((m) => ({ name: m.name, channels: modeChannelCount(json, m) })),
        path: `ofl/${manKey}/${key}.json`,
      });
    }
  }
  index.sort((a, b) => a.manufacturer.localeCompare(b.manufacturer) || a.name.localeCompare(b.name));
  writeFileSync(join(outDir, "index.json"), JSON.stringify(index));

  const licenseSrc = join(ofl, "LICENSE");
  const license = existsSync(licenseSrc)
    ? readFileSync(licenseSrc, "utf8")
    : "MIT License\n\nCopyright (c) 2017 Florian & Felix Edelmann\n\n" +
      "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\n" +
      "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\n" +
      "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n";
  writeFileSync(
    join(outDir, "LICENSE-OFL.txt"),
    "Fixture definitions in this folder come from the Open Fixture Library\n" +
      "https://github.com/OpenLightingProject/open-fixture-library\n\n" +
      license,
  );

  console.log(
    `Library: ${index.length} fixtures from ${manKeys.length} manufacturers (${skipped} redirects/skipped), ` +
      `${(bytes / 1024 / 1024).toFixed(1)} MB -> ${outDir}`,
  );
}

main();
