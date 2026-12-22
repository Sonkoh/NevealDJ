/**
 * What Autoshow learned about the music, on this computer (IndexedDB): it belongs to the program, not to one show
 * file, and stays between sessions. Only numbers derived from the sound are kept, never audio. Without IndexedDB the
 * memory simply lasts until the program is closed.
 */
import type { SongMemory, Tape } from "../auto/memory.ts";

const STORE = "songs";

export function openSongs(memory: SongMemory): void {
  if (typeof indexedDB === "undefined") return;
  let db: IDBDatabase | null = null;
  const write = (fn: (s: IDBObjectStore) => void): void => {
    if (!db) return;
    try { fn(db.transaction(STORE, "readwrite").objectStore(STORE)); } catch (e) { console.warn("song memory", e); }
  };
  memory.onSave = (t) => write((s) => s.put(t));
  memory.onForget = (ids) => write((s) => { if (ids.length) for (const id of ids) s.delete(id); else s.clear(); });
  const rq = indexedDB.open("neveal-songs", 1);
  rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: "id" });
  rq.onerror = () => console.warn("song memory", rq.error);
  rq.onsuccess = () => {
    db = rq.result;
    const all = db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Tape[]>;
    all.onsuccess = () => {
      // the newest first, in case they do not all fit
      for (const t of all.result.sort((a, b) => b.at - a.at)) memory.add(t);
    };
  };
}
