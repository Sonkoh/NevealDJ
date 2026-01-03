import React, { Suspense } from 'react';

const Timeline = React.lazy(() =>
    import('@xzdarcy/react-timeline-editor').then((mod) => ({
        default: mod.Timeline,
    }))
);

function DMXTimeline() {
    return (
        // <Suspense fallback={null}>
        //     <Timeline 
        //         editorData={[]}
        //         effects={{}} />
        // </Suspense>
        <main>
            <main className="flex flex-row module-1 justify-between min-h-[30px] h-[30px]"><main className="flex flex-row module-1"><button type="button" className="module border-0 border-t-2 py-2 px-4 cursor-pointer border-emerald-400 text-emerald-200">DMX</button><button type="button" className="module border-0 border-t-2 py-2 px-4 cursor-pointer border-transparent text-gray-500 hover:text-gray-300"><i className="pi pi-sliders-v"></i></button></main><main className="flex flex-row module-1"><button type="button" disabled="" className="module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed" title="Prev"><i className="pi pi-angle-left"></i></button><button type="button" className="module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed" title="Next"><i className="pi pi-angle-right"></i></button><button type="button" className="module border-0 border-t-2 py-2 px-4 cursor-pointer border-transparent text-gray-500 hover:text-gray-300" title="Record"><i className="pi pi-circle-fill text-red-400"></i></button></main></main>
            <div>
                ...
            </div>
        </main>
    )
}

export default DMXTimeline;
