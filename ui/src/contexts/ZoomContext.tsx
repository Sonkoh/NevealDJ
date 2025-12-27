import React, { createContext, useContext, type ReactNode, useRef } from 'react';
import { useZoom } from '../components/Workspace/Hooks/Zoom';

type ZoomContextType = {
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
};

const ZoomContext = createContext<ZoomContextType | null>(null);

export const ZoomProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const stageRef = useRef<HTMLElement>(null);
  const { Controls, zoom, pan, setZoom, setPan, zoomAtPoint, zoomIn, zoomOut, zoomReset } = useZoom(stageRef);

  return (
    <ZoomContext.Provider
      value={{ stageRef, Controls, zoom, pan, setZoom, setPan, zoomAtPoint, zoomIn, zoomOut, zoomReset }}
    >
      {children}
    </ZoomContext.Provider>
  );
};

export const useZoomContext = () => {
  const ctx = useContext(ZoomContext);
  if (!ctx) throw new Error('useZoomContext must be used within ZoomProvider');
  return ctx;
};

export default ZoomContext;
