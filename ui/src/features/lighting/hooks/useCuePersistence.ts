import { useCallback } from "react";
import type { SceneCueEntry } from "../context/LightingContext";

type UseCuePersistenceArgs = {
  cueScenePath: string | null;
  cueSmoothMs: number;
  sceneLoadedPath: string | null;
};

export const useCuePersistence = ({
  cueScenePath,
  cueSmoothMs,
  sceneLoadedPath,
}: UseCuePersistenceArgs) => {
  const normalizeCuesForSave = useCallback((items: SceneCueEntry[]) => {
    return items.map((cue) => ({
      ...cue,
      channels: Array.isArray(cue?.channels) ? cue.channels : [],
      dmx: Array.isArray(cue?.dmx) ? cue.dmx : [],
      timeline: cue?.timeline ?? undefined,
    }));
  }, []);

  const persistCues = useCallback(
    async (nextCues: SceneCueEntry[], nextSmoothMs?: number) => {
      const path = cueScenePath ?? sceneLoadedPath ?? null;
      if (!path) {
        console.warn("[LightingMode] persistCues skipped: no scene path");
        return;
      }
      const api = (window as any).nevealdj;
      if (!api?.setLightingCues) {
        console.warn("[LightingMode] setLightingCues not available");
        return;
      }
      try {
        await api.setLightingCues({
          path,
          cues: normalizeCuesForSave(nextCues),
          cueSmoothMs: nextSmoothMs ?? cueSmoothMs,
        });
      } catch (err) {
        console.warn("[LightingMode] failed to persist cues", err);
      }
    },
    [cueScenePath, cueSmoothMs, normalizeCuesForSave, sceneLoadedPath],
  );

  return { normalizeCuesForSave, persistCues };
};

