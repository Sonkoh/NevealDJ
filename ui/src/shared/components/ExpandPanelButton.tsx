import React, { useCallback } from "react";

type ExpandPanelButtonProps = {
  targetRef?: React.RefObject<HTMLElement>;
  view: string;
  title?: string;
  className?: string;
  iconClassName?: string;
  activeScenePath?: string | null;
};

const ExpandPanelButton = function ExpandPanelButton({
  targetRef,
  view,
  title,
  className,
  iconClassName,
  activeScenePath,
}: ExpandPanelButtonProps) {
  const handleClick = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (activeScenePath) {
        try {
          window.localStorage?.setItem?.("nevealdj:lighting:active-scene", activeScenePath);
        } catch (err) {
          // ignore storage errors
        }
      }
      const target = targetRef?.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const api = (window as any).nevealdj;
      api?.expandWindow?.({
        view,
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        },
        cursor: {
          x: event.nativeEvent.screenX,
          y: event.nativeEvent.screenY,
        },
      });
    },
    [activeScenePath, targetRef, view],
  );

  const buttonClassName =
    className
    ?? "border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer";
  const iconClass =
    iconClassName ?? "pi pi-window-maximize text-gray-500 text-[.8em]";

  return (
    <button type="button" onClick={handleClick} className={buttonClassName} title={title}>
      <i className={iconClass}></i>
    </button>
  );
};

export default ExpandPanelButton;
