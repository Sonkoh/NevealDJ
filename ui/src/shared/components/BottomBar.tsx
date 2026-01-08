
import { memo, useEffect, useMemo, useState } from "react";
import {
  subscribeNotifications,
  type NotificationItem,
  type NotificationTone,
} from "../utils/notifications";

const toneClasses: Record<NotificationTone, string> = {
  info: "border-slate-700/70 bg-slate-900/60 text-slate-200",
  error: "border-red-700/60 bg-red-950/40 text-red-200",
  warning: "border-amber-700/60 bg-amber-950/40 text-amber-200",
  success: "border-emerald-700/60 bg-emerald-950/40 text-emerald-200",
};

const NotificationList = memo(function NotificationList({ items }: { items: NotificationItem[] }) {
  if (!items.length) {
    return <span className="text-xs text-gray-600"> </span>;
  }
  return (
    <>
      {items.map((item) => (
        <div
          key={item.id}
          className={`text-xs border rounded px-2 py-0.5 ${toneClasses[item.tone]}`}
        >
          {item.source ? (
            <span className="opacity-70 mr-1">{item.source}:</span>
          ) : null}
          <span className="break-all">{item.message}</span>
        </div>
      ))}
    </>
  );
});

function BottomBar() {
  const [items, setItems] = useState<NotificationItem[]>([]);

  useEffect(() => subscribeNotifications(setItems), []);

  const visible = useMemo(() => {
    if (!items.length) return [];
    const sorted = [...items].sort((a, b) => a.createdAt - b.createdAt);
    return sorted.slice(-3);
  }, [items]);

  return (
    <div className="module-1 px-2 py-1 flex items-center gap-2 overflow-x-auto h-[30px]">
      <NotificationList items={visible} />
    </div>
  );
}

export default BottomBar;
