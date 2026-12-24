/** checks of the project: types always, and the test files that are asked for, four at a time */
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const run = (root, args, ms) => new Promise((ok) => execFile(process.execPath, args, { cwd: root, timeout: ms, maxBuffer: 2 ** 26, windowsHide: true }, (e, out, err) => ok({ ok: !e, out: out + err })));
export function testFiles(root) {
  return readdirSync(join(root, "tests"), { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => f.endsWith(".test.ts"));
}
export async function check(root, names) {
  const all = testFiles(root), files = names.includes("todas") ? all : all.filter((f) => names.some((n) => f === n || f.split("/").at(-1) === n || f.split("/").at(-1) === n + ".test.ts"));
  const types = run(root, [join(root, "node_modules/typescript/bin/tsc"), "--noEmit"], 180000), lines = [];
  let bad = 0;
  const queue = [...files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const r = await run(root, ["--test", join("tests", f)], 240000);
      if (!r.ok) { bad++; lines.push(`✖ ${f}\n` + r.out.split("\n").filter((l) => /✖|Assertion|Error|\.ts:\d+/.test(l)).slice(0, 12).join("\n")); } else lines.push(`✔ ${f}`);
    }
  }));
  const t = await types;
  const lost = names.filter((n) => n !== "todas" && !all.some((f) => f === n || f.split("/").at(-1).replace(".test.ts", "") === n.replace(".test.ts", "")));
  return { ok: t.ok && !bad, text: [t.ok ? "✔ tipos" : "✖ tipos\n" + t.out.slice(0, 4000), ...lines, ...(lost.length ? [`No existen: ${lost.join(", ")}`] : [])].join("\n") };
}
