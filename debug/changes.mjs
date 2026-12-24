/** what Claude changes in each turn, so that it can be seen, undone and saved in Git */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";

const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));
export class Changes {
  turns = [];
  current = null;
  /** bytes of each touched file that the running program is using */
  used = new Map();
  /** in the loop: only the brain of Autoshow, and not the music that the measures are made with */
  loop = false;
  constructor(root) { this.root = resolve(root); }
  /** files with code that the running program does not have yet */
  get waiting() { return [...this.used].filter(([r, b]) => !same(this.read(r), b)).map(([r]) => r); }
  get pending() { return this.waiting.length > 0; }
  applied() { for (const r of this.used.keys()) this.used.set(r, this.read(r)); }

  /** relative path if Claude may write there, or null */
  allowed(file) {
    const r = relative(this.root, resolve(this.root, String(file))).split(sep).join("/");
    if (!r || r.startsWith("..") || r.includes(":")) return null;
    // neither Git, nor what others wrote, nor this program itself, which holds these limits
    if (/^(\.git|\.claude|debug|dist)(\/|$)|(^|\/)node_modules(\/|$)|^src-tauri\/target(\/|$)|\.(bat|cmd|ps1|exe)$/i.test(r)) return null;
    if (this.loop && !/^src\/auto\/(?!synth\.|testTrack\.)/.test(r)) return null;
    return r;
  }
  read(r) { const f = join(this.root, r); return existsSync(f) ? readFileSync(f) : null; }

  open(text) { if (!this.current) this.current = { id: Date.now(), text: String(text).slice(0, 200), files: new Map(), pushed: false }; }
  /** before Claude writes in a file */
  before(r) { this.open(""); if (!this.used.has(r)) this.used.set(r, this.read(r)); if (!this.current.files.has(r)) this.current.files.set(r, { old: this.read(r), now: null }); }
  async close() {
    const c = this.current;
    this.current = null;
    if (!c) return false;
    for (const [r, f] of c.files) { f.now = this.read(r); if (same(f.old, f.now)) c.files.delete(r); else f.diff = null; }
    if (!c.files.size) return false;
    this.turns.push(c);
    await this.diffs(c).catch(() => {});
    return true;
  }
  async diffs(c) {
    const dir = mkdtempSync(join(tmpdir(), "neveal-debug-")), a = join(dir, "antes"), b = join(dir, "ahora");
    try {
      for (const f of c.files.values()) {
        writeFileSync(a, f.old ?? ""); writeFileSync(b, f.now ?? "");
        f.diff = (await this.git(["diff", "--no-index", "--ignore-space-at-eol", "--unified=2", a, b], true)).split("\n").slice(4).join("\n").slice(0, 20000);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  list() {
    return this.turns.map((c) => ({ id: c.id, text: c.text, pushed: c.pushed, files: [...c.files].map(([name, f]) => ({ name, diff: f.diff ?? "" })) }));
  }
  undo(id) {
    const i = this.turns.findIndex((c) => c.id === id), c = this.turns[i];
    if (!c) return { text: "Ese cambio ya no está.", bad: true };
    const later = [...c.files].filter(([r, f]) => !same(this.read(r), f.now)).map(([r]) => r);
    if (later.length) return { text: `No se puede deshacer: ${later.join(", ")} ha cambiado después. Deshaz antes los cambios más nuevos.`, bad: true };
    for (const [r, f] of c.files) if (f.old === null) unlinkSync(join(this.root, r)); else writeFileSync(join(this.root, r), f.old);
    this.turns.splice(i, 1);
    return { text: c.pushed ? "Deshecho en tu equipo. En GitHub sigue el cambio hasta que subas otro." : "Cambio deshecho." };
  }
  git(args, loose) {
    return new Promise((ok, no) => execFile("git", args, { cwd: this.root, maxBuffer: 2 ** 26, windowsHide: true }, (e, out, err) => (e && !loose ? no(new Error((err || e.message).trim())) : ok(out))));
  }
  /** only by the button of the user, and only the files that were changed from here */
  async push(text) {
    const turns = this.turns.filter((c) => !c.pushed), files = [...new Set(turns.flatMap((c) => [...c.files.keys()]))];
    if (!files.length) return { text: "No hay cambios que subir.", bad: true };
    if (existsSync(join(this.root, "LOOP.md"))) files.push("LOOP.md");
    await this.git(["add", "--", ...files]);
    await this.git(["commit", "-m", `${String(text).trim() || "Neveal Debug"}\n\nCo-Authored-By: Claude <noreply@anthropic.com>`, "--", ...files]);
    for (const c of turns) c.pushed = true;
    await this.git(["push"]);
    return { text: `Guardado y subido: ${files.length} ${files.length === 1 ? "archivo" : "archivos"}.` };
  }
}
