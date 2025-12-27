import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import usePaletteDeviceCreated from '../hooks/usePaletteDeviceCreated';
import { PALETTE } from '../components/Workspace/constants';
import type Device from '../components/Workspace/Devices/Device';

type DevicesScenesContextType = {
  devices: any[];
  setDevices: (d: any[]) => void;
  addDevice: (d: any) => void;
  scenes: Array<{ path: string; name: string; fileName: string }>;
  setScenes: (s: Array<{ path: string; name: string; fileName: string }>) => void;
  scenesDir: string | null;
  setScenesDir: (d: string | null) => void;
};

const DevicesScenesContext = createContext<DevicesScenesContextType | null>(null);

export const DevicesScenesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [devices, _setDevices] = useState<any[]>([]);
  const [scenes, setScenes] = useState<Array<{ path: string; name: string; fileName: string }>>([]);
  const [scenesDir, setScenesDir] = useState<string | null>(null);

  const addDevice = (d: any) => {
    const revived = reviveDeviceIfNeeded(d);
    _setDevices((prev) => [...prev, revived]);
  };

  const reviveDeviceIfNeeded = (item: any): any => {
    if (!item) return item;
    // If this is already a Device instance created by the UI, preserve it (Device sets `device = true`)
    if (item.device === true) return item;
    // If it's a React-like object with render, return as-is
    if (typeof item.render === 'function') return item;

    // item may contain device_type or type or ID
    const typeId = (item.device_type ?? item.deviceType ?? item.type ?? item.ID ?? item.kind) as string | undefined;
    const normalized = typeof typeId === 'string' ? String(typeId).toUpperCase() : undefined;

    // Find constructor in PALETTE by matching static ID
    if (normalized) {
      for (const C of PALETTE) {
        try {
          if ((C as any).ID === normalized || String((C as any).ID) === String(typeId)) {
            // construct new instance with expected constructor signature (id, name, channels, position)
            const id = item.id ?? item.deviceId ?? item.uid ?? `${Date.now()}`;
            const name = item.name ?? item.label ?? "";
            const channels = item.channels ?? item.channelMap ?? [];
            const position = (item && typeof item.position === 'object' && item.position !== null)
              ? item.position
              : { x: item.x ?? 50, y: item.y ?? 50 };
            return new (C as any)(id, name, channels, position);
          }
        } catch (e) {
          // ignore ctor errors and continue
        }
      }
    }

    // fallback: return original item
    return item;
  };

  const setDevicesWrapper = (listOrFn: any[] | ((prev: any[]) => any[])) => {
    if (typeof listOrFn === 'function') {
      _setDevices((prev) => {
        try {
          const result = (listOrFn as (p: any[]) => any[])(prev);
          return Array.isArray(result) ? result.map((i) => reviveDeviceIfNeeded(i)) : prev;
        } catch (e) {
          return prev;
        }
      });
    } else {
      const revived = Array.isArray(listOrFn) ? listOrFn.map((i) => reviveDeviceIfNeeded(i)) : [];
      _setDevices(revived);
    }
  };

  // Listen to palette-created events globally and append created devices
  usePaletteDeviceCreated(({ device }) => {
    if (!device) return;
    addDevice(device);
  }, []);

  // Also listen to when devices are added via other window events
  useEffect(() => {
    const handler = (ev: Event) => {
      try {
        const c = (ev as CustomEvent).detail;
        if (c && c.device) addDevice(c.device);
      } catch (e) {
        // ignore
      }
    };
    window.addEventListener('nevealdj:device-added', handler as EventListener);
    return () => window.removeEventListener('nevealdj:device-added', handler as EventListener);
  }, []);

  return (
    <DevicesScenesContext.Provider value={{ devices, setDevices: setDevicesWrapper, addDevice, scenes, setScenes, scenesDir, setScenesDir }}>
      {children}
    </DevicesScenesContext.Provider>
  );
};

export const useDevicesScenes = () => {
  const ctx = useContext(DevicesScenesContext);
  if (!ctx) throw new Error('useDevicesScenes must be used within DevicesScenesProvider');
  return ctx;
};

export default DevicesScenesContext;
