/* @refresh skip */
import React, { memo } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import PaletteBar from "../workspace/PaletteBar";
import Truss from "../workspace/devices/Truss";
import Stage from "../workspace/devices/Stage";
import DMXDevicesList from "./DMXDevicesList";

type LightingSidebarProps = {
  t: (key: string, fallback?: string) => string;
  deviceTypes: any[] | null;
  canConfigureDevices: boolean;
  devicesRefresh: number;
  onSceneError: (error: Error) => void;
  onShowConfig: () => void;
  onShowAutoAssign: () => void;
  onCreateFolder: () => void;
};

const LightingSidebar = memo(function LightingSidebar({
  t,
  deviceTypes,
  canConfigureDevices,
  devicesRefresh,
  onSceneError,
  onShowConfig,
  onShowAutoAssign,
  onCreateFolder,
}: LightingSidebarProps) {
  return (
    <main className="grid grid-rows-[auto_1fr] h-full">
      <main>
        <div className="module flex justify-between items-center px-1 min-h-7">
          <p className="text-sm text-gray-400 font-bold">{t("lighting.palette.addDevice")}</p>
          {canConfigureDevices ? (
            <button
              className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer"
              onClick={onShowConfig}
            >
              <i className="pi pi-ellipsis-h text-gray-500 text-[.8em]"></i>
            </button>
          ) : null}
        </div>
        <div className="module p-1">
          {deviceTypes ? (
            <>
              <b className="text-gray-500 text-sm">{t("lighting.palette.yours")}</b>
              <PaletteBar palette={deviceTypes} />
              <b className="text-gray-500 text-sm">{t("lighting.palette.others")}</b>
            </>
          ) : null}

          <PaletteBar palette={[Truss, Stage]} />
        </div>
      </main>
      <main className="h-full">
        <main className="overflow-hidden flex flex-col h-full">
          <div className="module flex justify-between items-center px-1 min-h-7">
            <p className="text-sm text-gray-400 font-bold">{t("lighting.devices")}</p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={onShowAutoAssign}
                className="px-2 h-5 flex items-center text-[.6em] font-semibold rounded-sm border cursor-pointer border-gray-700 transition-colors bg-gray-800 hover:bg-gray-700 text-gray-400"
              >
                <span className="flex items-center gap-1">{t("lighting.devices.auto")}</span>
              </button>
              <button
                type="button"
                onClick={onCreateFolder}
                className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer"
                title={t("lighting.folders.create", "Create folder")}
              >
                <i className="pi pi-folder-plus text-gray-500 text-[.8em]"></i>
              </button>
            </div>
          </div>
          <div className="module-1 h-full">
            <DndProvider backend={HTML5Backend}>
              <DMXDevicesList refreshToken={devicesRefresh} onSceneError={onSceneError} />
            </DndProvider>
          </div>
        </main>
      </main>
    </main>
  );
});

export default LightingSidebar;
