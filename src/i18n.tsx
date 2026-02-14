import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import { DEFAULT_CONFIG } from "./config/config";
import { useConfigValue } from "./config/ConfigContext";

type LocaleStrings = Record<string, string>;

type LocaleModule = {
  default?: LocaleStrings;
} & LocaleStrings;

const localeModules = import.meta.glob("./locales/*.json", { eager: true });

function buildLocaleMap() {
  const map: Record<string, LocaleStrings> = {};
  for (const [path, mod] of Object.entries(localeModules)) {
    const filename = path.split("/").pop();
    const lang = filename ? filename.replace(".json", "") : "";
    const data = (mod as LocaleModule).default ?? (mod as LocaleStrings);
    if (lang && data && typeof data === "object") {
      map[lang] = data as LocaleStrings;
    }
  }
  return map;
}

const LOCALES = buildLocaleMap();
const FALLBACK_LANGUAGE =
  LOCALES[DEFAULT_CONFIG.language]
    ? DEFAULT_CONFIG.language
    : Object.keys(LOCALES)[0] ?? DEFAULT_CONFIG.language;
const FALLBACK_STRINGS = LOCALES[FALLBACK_LANGUAGE] ?? {};

function resolveLanguage(language: string) {
  return LOCALES[language] ? language : FALLBACK_LANGUAGE;
}

function getLocaleStrings(language: string) {
  return LOCALES[resolveLanguage(language)] ?? FALLBACK_STRINGS;
}

type I18nContextValue = {
  strings: LocaleStrings;
  t: (key: string, fallback?: string) => string;
  language: string;
};

export const I18nContext = createContext<I18nContextValue>({
  strings: FALLBACK_STRINGS,
  t: (key: string, fallback?: string) =>
    FALLBACK_STRINGS[key] || fallback || key,
  language: FALLBACK_LANGUAGE,
});

export const I18nProvider = ({ children }: { children: ReactNode }) => {
  const configLanguage = useConfigValue((config) => config.language);
  const language = resolveLanguage(configLanguage);
  const strings = useMemo(() => getLocaleStrings(configLanguage), [configLanguage]);

  const value = useMemo(
    () => ({
      strings,
      language,
      t: (key: string, fallback?: string) => strings[key] || fallback || key,
    }),
    [strings, language],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = () => useContext(I18nContext);