/**
 * Tiny i18n. Every module registers its own dictionaries:
 *   registerMessages("es", { "patch.title": "Patch" }); registerMessages("en", {...})
 * and translates with t("patch.title", { n: 3 }) -> replaces {n}.
 * React components use `useT()` so they re-render when the language changes.
 * Spanish is the primary language; English must have every key too.
 */
import { useSyncExternalStore } from "react";

export type Lang = "es" | "en";
const dicts: Record<Lang, Record<string, string>> = { es: {}, en: {} };
let lang: Lang = (globalThis.localStorage?.getItem("neveal.lang") as Lang) || "es";
const listeners = new Set<() => void>();

export function registerMessages(l: Lang, messages: Record<string, string>): void {
  Object.assign(dicts[l], messages);
}

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  if (l === lang) return;
  lang = l;
  globalThis.localStorage?.setItem("neveal.lang", l);
  listeners.forEach((fn) => fn());
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? dicts.es[key] ?? key;
  if (vars) for (const k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
  return s;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React hook: returns `t` and re-renders on language change. */
export function useT(): typeof t {
  useSyncExternalStore(subscribe, getLang);
  return t;
}
