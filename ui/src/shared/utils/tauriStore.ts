import { emit, listen } from "@tauri-apps/api/event";

const STORE_FILE = "lighting_state.json";
const CHANNEL = "lighting:store-changed";

let storePromise: Promise<any> | null = null;

const getStore = async () => {
  if (!storePromise) {
    storePromise = import("@tauri-apps/plugin-store").then(({ Store }) => new Store(STORE_FILE));
  }
  return storePromise;
};

export const getStoreValue = async (key: string) => {
  try {
    const store = await getStore();
    return await store.get(key);
  } catch (err) {
    return null;
  }
};

export const setStoreValue = async (key: string, value: unknown) => {
  try {
    const store = await getStore();
    await store.set(key, value);
    await store.save();
    await emit(CHANNEL, { key, value });
  } catch (err) {
    // ignore store errors
  }
};

export const removeStoreValue = async (key: string) => {
  try {
    const store = await getStore();
    await store.delete(key);
    await store.save();
    await emit(CHANNEL, { key, value: null });
  } catch (err) {
    // ignore store errors
  }
};

export const onStoreValueChanged = (handler: (payload: { key: string; value: unknown }) => void) => {
  const unlisten = listen(CHANNEL, (event) => {
    handler(event.payload as { key: string; value: unknown });
  });
  return () => {
    unlisten.then((fn) => fn()).catch(() => undefined);
  };
};

