export type NotificationTone = "info" | "error" | "success" | "warning";

export type NotificationItem = {
  id: string;
  message: string;
  tone: NotificationTone;
  source?: string | null;
  createdAt: number;
};

type NotificationListener = (items: NotificationItem[]) => void;

const DEFAULT_TTL_MS = 5000;
const listeners = new Set<NotificationListener>();
let notifications: NotificationItem[] = [];
let counter = 0;

const emit = () => {
  const snapshot = notifications.slice();
  listeners.forEach((listener) => listener(snapshot));
};

export const notify = (
  message: string,
  options?: {
    tone?: NotificationTone;
    source?: string | null;
    ttlMs?: number;
    id?: string;
  },
) => {
  const text = typeof message === "string" ? message.trim() : "";
  if (!text) return null;
  const id = options?.id ?? `notice-${Date.now()}-${++counter}`;
  const tone: NotificationTone = options?.tone ?? "info";
  const item: NotificationItem = {
    id,
    message: text,
    tone,
    source: options?.source ?? null,
    createdAt: Date.now(),
  };
  notifications = [...notifications, item];
  emit();

  const ttlMs =
    typeof options?.ttlMs === "number" && options.ttlMs > 0 ? options.ttlMs : DEFAULT_TTL_MS;
  setTimeout(() => {
    removeNotification(id);
  }, ttlMs);
  return id;
};

export const notifyError = (message: string, source?: string | null, ttlMs?: number) =>
  notify(message, { tone: "error", source, ttlMs });

export const notifySuccess = (message: string, source?: string | null, ttlMs?: number) =>
  notify(message, { tone: "success", source, ttlMs });

export const notifyWarning = (message: string, source?: string | null, ttlMs?: number) =>
  notify(message, { tone: "warning", source, ttlMs });

export const removeNotification = (id: string) => {
  const next = notifications.filter((item) => item.id !== id);
  if (next.length === notifications.length) return;
  notifications = next;
  emit();
};

export const clearNotifications = () => {
  if (!notifications.length) return;
  notifications = [];
  emit();
};

export const subscribeNotifications = (listener: NotificationListener) => {
  listeners.add(listener);
  listener(notifications.slice());
  return () => {
    listeners.delete(listener);
  };
};
