type LeafSpec<T> = readonly T[];

type SpecNode = {
  [key: string]: LeafSpec<any> | SpecNode;
};

type ConfigFromSpec<S> = S extends LeafSpec<infer T>
  ? T
  : { [K in keyof S]: ConfigFromSpec<S[K]> };

export const CONFIG_SPEC = {
  language: ["en", "es"],
  mixer: {
    visibleDeckCount: [2, 4, 6],
  },
} as const;

export type AppConfig = ConfigFromSpec<typeof CONFIG_SPEC>;
export type DeckCount = AppConfig["mixer"]["visibleDeckCount"];
export const DECK_COUNTS = CONFIG_SPEC.mixer.visibleDeckCount;

function isLeafSpec(value: unknown): value is LeafSpec<unknown> {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function buildDefaults<S extends SpecNode | LeafSpec<any>>(
  spec: S,
): ConfigFromSpec<S> {
  if (isLeafSpec(spec)) {
    return spec[0] as ConfigFromSpec<S>;
  }

  const output: Record<string, unknown> = {};
  for (const key of Object.keys(spec)) {
    output[key] = buildDefaults((spec as SpecNode)[key]);
  }
  return output as ConfigFromSpec<S>;
}

export const DEFAULT_CONFIG: AppConfig = buildDefaults(CONFIG_SPEC);

function applyPatch<S extends SpecNode | LeafSpec<any>>(
  spec: S,
  base: ConfigFromSpec<S>,
  patch: unknown,
): ConfigFromSpec<S> {
  if (isLeafSpec(spec)) {
    return spec.includes(patch as ConfigFromSpec<S>)
      ? (patch as ConfigFromSpec<S>)
      : base;
  }

  const patchRecord = isRecord(patch) ? patch : {};
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(spec)) {
    output[key] = applyPatch(
      (spec as SpecNode)[key],
      (base as Record<string, unknown>)[key] as ConfigFromSpec<S>,
      patchRecord[key],
    );
  }
  return output as ConfigFromSpec<S>;
}

export function sanitizeConfig(raw: unknown): AppConfig {
  return applyPatch(CONFIG_SPEC, DEFAULT_CONFIG, raw);
}

export function applyConfigPatch(base: AppConfig, patch: unknown): AppConfig {
  return applyPatch(CONFIG_SPEC, base, patch);
}

export function isDeckCount(value: number): value is DeckCount {
  return (DECK_COUNTS as readonly number[]).includes(value);
}
