type GeneratorScript = {
  id: string;
  run: (devices: unknown[], trackBytes: Uint8Array) => unknown;
};

const modules = import.meta.glob("./*.ts", { eager: true });

const scripts: GeneratorScript[] = [];

Object.entries(modules).forEach(([path, mod]) => {
  if (path.endsWith("/index.ts") || path.endsWith("/base.ts")) return;
  const fn = (mod as { default?: unknown }).default;
  if (typeof fn !== "function") return;
  const id = path.split("/").pop()?.replace(/\.ts$/, "") ?? "script";
  scripts.push({ id, run: fn as GeneratorScript["run"] });
});

scripts.sort((a, b) => a.id.localeCompare(b.id));

export { scripts as generatorScripts };
export type { GeneratorScript };
