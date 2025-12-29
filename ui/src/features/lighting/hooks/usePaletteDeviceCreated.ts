import { useEffect } from 'react';

type PaletteEventDetail = {
  device?: any;
  node?: any;
};

export default function usePaletteDeviceCreated(
  handler: (detail: PaletteEventDetail) => void,
  deps: any[] = [],
) {
  useEffect(() => {
    const fn = (ev: Event) => {
      try {
        const custom = ev as CustomEvent<PaletteEventDetail>;
        handler(custom.detail ?? {});
      } catch (e) {
        // ignore
      }
    };
    window.addEventListener('nevealdj:palette-device-created', fn as EventListener);
    return () => window.removeEventListener('nevealdj:palette-device-created', fn as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
