import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

type NotificationKind = "info" | "success" | "error";

export type NotifyInput =
  | string
  | {
      message: string;
      kind?: NotificationKind;
      duration?: number;
    };

export type Notification = {
  id: string;
  message: string;
  kind: NotificationKind;
  duration: number;
};

type NotificationsStore = {
  getSnapshot: () => Notification | null;
  subscribe: (listener: () => void) => () => void;
  notify: (input: NotifyInput) => void;
  dismiss: () => void;
};

const NotificationsContext = createContext<NotificationsStore | null>(null);

const DEFAULT_DURATION = 3000;

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createNotificationsStore(): NotificationsStore {
  let queue: Notification[] = [];
  const listeners = new Set<() => void>();
  let timer: number | null = null;
  let timerForId: string | null = null;

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const clearTimer = () => {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
      timerForId = null;
    }
  };

  const schedule = () => {
    const current = queue[0];
    if (!current) {
      clearTimer();
      return;
    }
    if (timerForId === current.id) return;
    clearTimer();
    if (current.duration > 0) {
      timerForId = current.id;
      timer = window.setTimeout(() => {
        store.dismiss();
      }, current.duration);
    }
  };

  const store: NotificationsStore = {
    getSnapshot: () => queue[0] ?? null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: (input) => {
      const payload = typeof input === "string" ? { message: input } : input;
      const notification: Notification = {
        id: createId(),
        message: payload.message,
        kind: payload.kind ?? "info",
        duration: payload.duration ?? DEFAULT_DURATION,
      };
      queue = [...queue, notification];
      emit();
      schedule();
    },
    dismiss: () => {
      if (queue.length === 0) return;
      queue = queue.slice(1);
      emit();
      schedule();
    },
  };

  return store;
}

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<NotificationsStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createNotificationsStore();
  }

  const value = useMemo(() => storeRef.current as NotificationsStore, []);

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotificationsState() {
  const store = useContext(NotificationsContext);
  if (!store) {
    throw new Error(
      "useNotificationsState must be used within NotificationsProvider",
    );
  }
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useNotify() {
  const store = useContext(NotificationsContext);
  if (!store) {
    throw new Error("useNotify must be used within NotificationsProvider");
  }
  return store.notify;
}

export function useDismissNotification() {
  const store = useContext(NotificationsContext);
  if (!store) {
    throw new Error(
      "useDismissNotification must be used within NotificationsProvider",
    );
  }
  return store.dismiss;
}
