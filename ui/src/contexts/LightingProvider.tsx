import type { ReactNode } from 'react';
import { SelectedSceneProvider } from './SelectedSceneContext';
import { DevicesScenesProvider } from './DevicesScenesContext';
import { ZoomProvider } from './ZoomContext';

const LightingProvider = ({ children }: { children: ReactNode }) => (
  <SelectedSceneProvider>
    <DevicesScenesProvider>
      <ZoomProvider>{children}</ZoomProvider>
    </DevicesScenesProvider>
  </SelectedSceneProvider>
);

export default LightingProvider;
export { LightingProvider };
