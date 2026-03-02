import { createContext, useContext, useMemo, useState } from "react";
import type { Dispatch, SetStateAction, ReactNode } from "react";

type ContextType = null;

type LightingContextValue = {
  context: ContextType;
  setContext: Dispatch<SetStateAction<ContextType>>;
};

const LightingContext = createContext<LightingContextValue | null>(null);

export function LightingProvider({ children }: { children: ReactNode }) {
  const [context, setContext] = useState<ContextType>(null);

  const value = useMemo(
    () => ({ context, setContext }),
    [context],
  );

  return (
    <LightingContext.Provider value={value}>{children}</LightingContext.Provider>
  );
}

export function useLighting() {
  const ctx = useContext(LightingContext);
  if (!ctx) {
    throw new Error("useLighting must be used within LightingProvider");
  }
  return ctx;
}
