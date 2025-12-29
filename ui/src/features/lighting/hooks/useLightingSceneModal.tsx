import { useState, useCallback } from "react";
import { notifyError, notifySuccess } from "../../../shared/utils/notifications";

type CreateOptions = {
  onCreated?: (path: string | null) => void;
  t: (key: string) => string;
};

const useLightingSceneModal = ({ onCreated, t }: CreateOptions) => {
  const [sceneName, setSceneName] = useState<string>("");
  const [showCreator, setShowCreator] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);

  const open = useCallback(() => setShowCreator(true), []);

  const close = useCallback(() => {
    setShowCreator(false);
    setSceneName("");
  }, []);

  const handleCreateScene = useCallback(async () => {
    const safeName = sceneName.trim();
    if (!safeName || creating) return;
    setCreating(true);
    try {
      const result = await (window as any).nevealdj?.createLightingScene?.(safeName);
      const path = result?.path ?? null;
      onCreated?.(path);
      close();
      notifySuccess(path ? `${t("lighting.sceneSaved")}\n${path}` : t("lighting.sceneCreated"));
    } catch (error) {
      console.error("No se pudo crear el escenario", error);
      notifyError(t("lighting.sceneError"));
    } finally {
      setCreating(false);
    }
  }, [sceneName, creating, onCreated, t, close]);

  return {
    sceneName,
    setSceneName,
    showCreator,
    creating,
    open,
    close,
    handleCreateScene,
  };
};

export default useLightingSceneModal;
