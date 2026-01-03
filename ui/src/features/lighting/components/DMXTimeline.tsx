import React, { Suspense } from 'react';

const Timeline = React.lazy(() =>
    import('@xzdarcy/react-timeline-editor').then((mod) => ({
        default: mod.Timeline,
    }))
);

function DMXTimeline() {
    return (
        <main className="flex flex-col h-full min-h-0">
            <main className="flex flex-row module-1 justify-between min-h-[30px] h-[30px]">
                <main className="flex flex-row module-1">
                    <button type="button" className="module border-0 border-t-2 py-2 px-4 cursor-pointer border-transparent text-gray-500 hover:text-gray-300" title="Play">
                        <i className="pi pi-play text-gray-500 text-[.8em]"></i>
                    </button>
                </main>
            </main>
            <div className="module-1 flex-1 min-h-0">
                <Suspense fallback={null}>
                    <div className="h-full w-full">
                        <Timeline
                            style={{ height: '100%', width: '100%' }}
                            editorData={[]}
                            effects={{}} />
                    </div>
                </Suspense>
            </div>
        </main>
    )
}

export default DMXTimeline;
