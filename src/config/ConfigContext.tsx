import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { appConfigDir, join } from "@tauri-apps/api/path";
import {
  mkdir,
  exists,
  readTextFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  DEFAULT_CONFIG,
  type AppConfig,
  applyConfigPatch,
  sanitizeConfig,
} from "./config";

const CONFIG_FILE = "neveal-config.json";

type ConfigContextValue = {
  config: AppConfig;
  ready: boolean;
  setConfig: (next: AppConfig) => void;
  updateConfig: (patch: Partial<AppConfig>) => void;
  configPath: string | null;
};

type ConfigStore = {
  getSnapshot: () => AppConfig;
  subscribe: (listener: () => void) => () => void;
  setConfig: (next: AppConfig) => void;
  updateConfig: (patch: Partial<AppConfig>) => void;
};

const ConfigContext = createContext<ConfigContextValue | null>(null);
const ConfigStoreContext = createContext<ConfigStore | null>(null);

async function resolveConfigPath() {
  const dir = await appConfigDir();
  await mkdir(dir, { recursive: true });
  return join(dir, CONFIG_FILE);
}

function normalizeConfig(raw: unknown): AppConfig {
  return sanitizeConfig(raw);
}

async function readConfigFile(): Promise<{ config: AppConfig; path: string }> {
  const path = await resolveConfigPath();
  if (await exists(path)) {
    try {
      const text = await readTextFile(path);
      const parsed = JSON.parse(text);
      const config = normalizeConfig(parsed);
      return { config, path };
    } catch {
      // Fall through to rewrite defaults.
    }
  }

  await writeTextFile(path, JSON.stringify(DEFAULT_CONFIG, null, 2));
  return { config: DEFAULT_CONFIG, path };
}

async function writeConfigFile(path: string, config: AppConfig) {
  await writeTextFile(path, JSON.stringify(config, null, 2));
}

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfigState] = useState<AppConfig>(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [configPath, setConfigPath] = useState<string | null>(null);
  const listenersRef = useRef(new Set<() => void>());

  useEffect(() => {
    let active = true;
    readConfigFile()
      .then(({ config: loaded, path }) => {
        if (!active) return;
        setConfigState(loaded);
        setConfigPath(path);
        setReady(true);
        void writeConfigFile(path, loaded);
      })
      .catch(() => {
        if (!active) return;
        setConfigState(DEFAULT_CONFIG);
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const notify = () => {
    for (const listener of listenersRef.current) {
      listener();
    }
  };

  const setConfig = (next: AppConfig) => {
    const sanitized = applyConfigPatch(DEFAULT_CONFIG, next);
    setConfigState(sanitized);
    if (configPath) {
      void writeConfigFile(configPath, sanitized);
    }
    notify();
  };

  const updateConfig = (patch: Partial<AppConfig>) => {
    setConfigState((prev) => {
      const next = applyConfigPatch(prev, patch);
      if (configPath) {
        void writeConfigFile(configPath, next);
      }
      return next;
    });
    notify();
  };

  const value = useMemo(
    () => ({ config, ready, setConfig, updateConfig, configPath }),
    [config, ready, configPath],
  );

  const store = useMemo<ConfigStore>(
    () => ({
      getSnapshot: () => config,
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      setConfig,
      updateConfig,
    }),
    [config],
  );

  return (
    <ConfigStoreContext.Provider value={store}>
      <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>
    </ConfigStoreContext.Provider>
  );
}

export function useConfig() {
  const ctx = useContext(ConfigContext);
  if (!ctx) {
    throw new Error("useConfig must be used within ConfigProvider");
  }
  return ctx;
}

export function useConfigValue<T>(selector: (config: AppConfig) => T) {
  const store = useContext(ConfigStoreContext);
  if (!store) {
    throw new Error("useConfigValue must be used within ConfigProvider");
  }
  return useSyncExternalStore(store.subscribe, () => selector(store.getSnapshot()));
}
