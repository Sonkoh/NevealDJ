import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Changes } from "../changes.mjs";

test("only the code of the project can be written", () => {
  const c = new Changes("C:/p/Neveal2");
  for (const f of ["src/auto/drops.ts", "C:/p/Neveal2/src/App.tsx", "C:\\p\\Neveal2\\README.md", "src-tauri/src/main.rs"]) assert.ok(c.allowed(f), f);
  for (const f of ["", ".", "../otro/a.ts", "C:/Windows/a.ini", "D:/a.ts", ".git/config", ".GIT/hooks/pre-commit", "src/../.git/config", "debug/server.mjs", "Debug/brain.mjs", "node_modules/x/i.js", "abrir.bat", "src-tauri/target/a.txt", "src/a.ts:oculto", "C:/p/Neveal2-otro/a.ts"]) assert.equal(c.allowed(f), null, f);
});

test("undo returns the exact file, removes the new ones and refuses to lose later work", async () => {
  const dir = mkdtempSync(join(tmpdir(), "neveal-debug-test-"));
  try {
    mkdirSync(join(dir, "src"));
    const a = join(dir, "src/a.ts"), b = join(dir, "src/b.ts"), old = "uno\r\ndos\r\n";
    writeFileSync(a, old);
    const c = new Changes(dir);
    c.open("primero"); c.before("src/a.ts"); c.before("src/b.ts");
    writeFileSync(a, "uno\r\ntres\r\n"); writeFileSync(b, "nuevo");
    assert.equal(await c.close(), true);
    c.open("segundo"); c.before("src/a.ts"); writeFileSync(a, "cuatro"); await c.close();
    const [one, two] = c.turns;
    assert.equal(c.undo(one.id).bad, true);
    assert.equal(readFileSync(a, "utf8"), "cuatro");
    c.undo(two.id); c.undo(one.id);
    assert.equal(readFileSync(a, "utf8"), old);
    assert.equal(existsSync(b), false);
    c.open("nada"); c.before("src/a.ts");
    assert.equal(await c.close(), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("knows what the running program does not have yet, and in the loop only Autoshow can be written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "neveal-debug-test-"));
  try {
    mkdirSync(join(dir, "src/auto"), { recursive: true });
    const f = join(dir, "src/auto/a.ts"), c = new Changes(dir);
    writeFileSync(f, "1");
    c.before("src/auto/a.ts"); assert.equal(c.pending, false);
    writeFileSync(f, "2"); assert.deepEqual(c.waiting, ["src/auto/a.ts"]);
    c.applied(); assert.equal(c.pending, false);
    await c.close(); assert.equal(c.pending, false);
    c.undo(c.turns[0].id); assert.equal(c.pending, true);
    c.loop = true;
    assert.ok(c.allowed("src/auto/a.ts"));
    for (const x of ["src/App.tsx", "tests/auto/a.test.ts", "src/auto/synth.ts", "src/auto/testTrack.ts", "LOOP.md", "src/automatic.ts"]) assert.equal(c.allowed(x), null, x);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
