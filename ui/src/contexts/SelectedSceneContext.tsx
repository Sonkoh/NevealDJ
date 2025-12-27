import { createContext, useContext, useEffect, useState } from 'react';
import type { FC, ReactNode } from 'react';

type SelectedSceneContextType = {
  selectedScene: string;
  setSelectedScene: (value: string) => void;
};

const STORAGE_KEY = 'nevealdj:selectedScene';

const SelectedSceneContext = createContext<SelectedSceneContextType>({
  selectedScene: 'none',
  setSelectedScene: () => {},
});

export const SelectedSceneProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [selectedScene, setSelectedSceneState] = useState<string>(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ?? 'none';
    } catch (e) {
      return 'none';
    }
  });

  const setSelectedScene = (value: string) => {
    try {
      sessionStorage.setItem(STORAGE_KEY, value);
    } catch (e) {
      // ignore sessionStorage errors
    }
    setSelectedSceneState(value);
  };

  // Keep in-memory state lightly synced in the same tab if something else modifies sessionStorage
  useEffect(() => {
    const sync = () => {
      try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw !== null && raw !== selectedScene) setSelectedSceneState(raw);
      } catch (e) {
        // ignore
      }
    };
    const id = setInterval(sync, 1000);
    return () => clearInterval(id);
  }, [selectedScene]);

  return (
    <SelectedSceneContext.Provider value={{ selectedScene, setSelectedScene }}>
      {children}
    </SelectedSceneContext.Provider>
  );
};

export const useSelectedScene = () => useContext(SelectedSceneContext);

export default SelectedSceneContext;
