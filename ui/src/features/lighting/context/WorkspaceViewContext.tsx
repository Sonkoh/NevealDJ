import React, { createContext, useContext, useMemo, useRef, type ReactNode } from 'react';
import { useZoom } from '../workspace/hooks/Zoom';

type WorkspaceViewContextType = {
  stageRef: React.RefObject<HTMLElement>;
  Controls: React.FC;
  zoom: number;
  pan: { x: number; y: number };
  setZoom: (v: number) => void;
  setPan: (p: { x: number; y: number }) => void;
  zoomAtPoint: (x: number, y: number, deltaY: number, ctrl: boolean) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  interactionLocked: boolean;
  setInteractionLocked: (locked: boolean) => void;
  toggleInteractionLock: () => void;
};

const WorkspaceViewContext = createContext<WorkspaceViewContextType | null>(null);

export const WorkspaceViewProvider = ({ children }: { children: ReactNode }) => {
  const stageRef = useRef<HTMLElement>(null);
  const {
    Controls,
    zoom,
    pan,
    setZoom,
    setPan,
    zoomAtPoint,
    zoomIn,
    zoomOut,
    zoomReset,
    interactionLocked,
    setInteractionLocked,
    toggleInteractionLock,
  } = useZoom(stageRef);

  const value = useMemo(
    () => ({
      stageRef,
      Controls,
      zoom,
      pan,
      setZoom,
      setPan,
      zoomAtPoint,
      zoomIn,
      zoomOut,
      zoomReset,
      interactionLocked,
      setInteractionLocked,
      toggleInteractionLock,
    }),
    [
      Controls,
      pan,
      setPan,
      setZoom,
      zoom,
      zoomAtPoint,
      zoomIn,
      zoomOut,
      zoomReset,
      interactionLocked,
      setInteractionLocked,
      toggleInteractionLock,
    ],
  );

  return <WorkspaceViewContext.Provider value={value}>{children}</WorkspaceViewContext.Provider>;
};

export const useWorkspaceViewContext = () => {
  const ctx = useContext(WorkspaceViewContext);
  if (!ctx) {
    throw new Error('useWorkspaceViewContext must be used within WorkspaceViewProvider');
  }
  return ctx;
};

export default WorkspaceViewContext;
