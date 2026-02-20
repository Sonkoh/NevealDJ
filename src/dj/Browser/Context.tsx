import { createContext, useContext, useMemo, useState } from "react";
import type { Dispatch, SetStateAction, ReactNode } from "react";
import type { Track } from "../shared";

type BrowserContextValue = {
  selectedTrack: Track | null;
  setSelectedTrack: Dispatch<SetStateAction<Track | null>>;
};

const BrowserContext = createContext<BrowserContextValue | null>(null);

export function BrowserProvider({ children }: { children: ReactNode }) {
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);

  const value = useMemo(
    () => ({ selectedTrack, setSelectedTrack }),
    [selectedTrack],
  );

  return (
    <BrowserContext.Provider value={value}>{children}</BrowserContext.Provider>
  );
}

export function useBrowser() {
  const ctx = useContext(BrowserContext);
  if (!ctx) {
    throw new Error("useBrowser must be used within BrowserProvider");
  }
  return ctx;
}
