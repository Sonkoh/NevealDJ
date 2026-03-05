import { Tree } from "./Tree";

export function DevicesPanel() {
    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex">
                <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold">Devices</div>
                <main>
                    <button
                        type="button"
                        // onClick={handleOpenScenesFolder}
                        className="bg-module flex h-6 text-[12px] px-2 text-gray-400 font-black items-center justify-center cursor-pointer active:!bg-[#020409]"
                    >Auto</button>
                </main>
            </main>
            <div className="flex-1 module-1">
                <Tree />
            </div>
        </main>
    );
}