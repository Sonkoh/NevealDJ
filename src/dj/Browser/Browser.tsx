import { useState } from "react";
import BrowserNode from "./BrowserNode";
import BrowserTable from "./BrowserTable";


function Browser() {
    const [path, setPath] = useState<string|null>(null);
    return (
        <main className="grid grid-cols-[300px_auto] flex-1">
            <div className="module-1 p-2 max-h-full overflow-y-scroll">
                <BrowserNode path={path} setPath={setPath} />
            </div>
            <div className="module-1 max-h-full overflow-y-scroll">
                <BrowserTable path={path} />
            </div>
        </main>
    );
}

export default Browser;
