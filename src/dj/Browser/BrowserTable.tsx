import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from "react";
import {
    type ColumnDef,
    type SortingState,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getSortedRowModel,
    useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Input } from "@/components/ui/input";
import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";
import { type Track } from "../shared";
import { useBrowser } from "./BrowserContext";
import { useI18n } from "@/i18n";
import Waveform, { bumpWaveformQueueToken } from "../Waveform";

type Props = { path: string | null };

const MIN_COL_WIDTH = 72;
const STATIC_WIDTH_COLUMN_IDS = new Set(["preview", "bpm", "duration"]);
const BROWSER_WAVEFORM_POINTS = 120;

interface TableTrack {
    path: string,
    title: string,
    artist: string,
    bpm: number,
    duration: number,
    created_at: number
}

export default function BrowserTable({ path }: Props) {
    const [tracks, setTracks] = useState<TableTrack[]>([]);
    const [sorting, setSorting] = useState<SortingState>([]);
    const [globalFilter, setGlobalFilter] = useState("");
    const { selectedTrack, setSelectedTrack } = useBrowser();
    const notify = useNotify();
    const { t } = useI18n();

    useEffect(() => {
        if (!path) {
            setSelectedTrack(null);
            setTracks([]);
            bumpWaveformQueueToken();
            return;
        }
        bumpWaveformQueueToken();
        let cancelled = false;
        (async () => {
            try {
                const data = await invoke<Track[]>("get_browser_tracks", { path });
                const table_track = data.map(track => ({
                    path: track.path,
                    title: track.title,
                    artist: track.artist,
                    bpm: track.bpm,
                    duration: track.duration,
                    created_at: track.created_at
                } as TableTrack));
                setTracks(table_track);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [path, notify, setSelectedTrack]);

    const columns = useMemo<ColumnDef<TableTrack>[]>(
        () => [
            {
                accessorKey: "preview",
                header: t("browser.preview"),
                size: 260,
                enableSorting: false,
                enableResizing: false,
                cell: (ctx) => (
                    <div className="h-7 w-full">
                        <Waveform
                            trackPath={ctx.row.original.path}
                            maxPoints={BROWSER_WAVEFORM_POINTS}
                            detail="compact"
                        />
                    </div>
                ),
            },
            {
                accessorKey: "title",
                header: t("browser.title"),
                size: 260,
                cell: (ctx) => (ctx.getValue() as string) ?? "-",
            },
            {
                accessorKey: "artist",
                header: t("browser.artist"),
                size: 220,
                cell: (ctx) => (ctx.getValue() as string) ?? "-",
            },
            {
                accessorKey: "bpm",
                header: t("browser.bpm"),
                size: 60,
                enableResizing: false,
                cell: (ctx) => {
                    const v = ctx.getValue() as number | null | undefined;
                    return v == null ? "-" : Math.round(v);
                },
            },
            {
                accessorKey: "duration",
                header: t("browser.duration"),
                size: 80,
                enableResizing: false,
                cell: (ctx) => {
                    const s = ctx.getValue() as number | null | undefined;
                    if (s == null) return "-";
                    const mm = Math.floor(s / 60);
                    const ss = Math.floor(s % 60);
                    return `${mm}:${String(ss).padStart(2, "0")}`;
                },
            }
        ],
        [t]
    );

    const [columnSizing, setColumnSizing] = useState<Record<string, number>>({});

    const table = useReactTable({
        data: tracks,
        columns,
        state: {
            sorting,
            globalFilter,
            columnSizing,
        },
        onSortingChange: setSorting,
        onGlobalFilterChange: setGlobalFilter,
        onColumnSizingChange: setColumnSizing,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        columnResizeMode: "onChange",
        globalFilterFn: (row, _columnId, filterValue) => {
            const q = String(filterValue ?? "").toLowerCase().trim();
            if (!q) return true;
            const t = row.original;
            const hay = [
                t.title,
                t.artist,
                String(t.bpm ?? ""),
                String(t.duration ?? ""),
            ]
                .join(" ")
                .toLowerCase();
            return hay.includes(q);
        },
    });

    const rows = table.getRowModel().rows;
    const parentRef = useRef<HTMLDivElement | null>(null);
    const rowVirtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 30,
        overscan: 12,
    });

    const virtualRows = rowVirtualizer.getVirtualItems();
    const totalSize = rowVirtualizer.getTotalSize();
    const leafColumns = table.getVisibleLeafColumns();
    const fluidColumnsTotal = Math.max(
        leafColumns
            .filter((col) => !STATIC_WIDTH_COLUMN_IDS.has(col.id))
            .reduce((acc, col) => acc + col.getSize(), 0),
        1
    );
    const fixedColumnsTotal = leafColumns
        .filter((col) => STATIC_WIDTH_COLUMN_IDS.has(col.id))
        .reduce((acc, col) => acc + col.getSize(), 0);

    const getColumnStyle = (columnId: string, size: number) => {
        if (STATIC_WIDTH_COLUMN_IDS.has(columnId)) {
            return {
                width: size,
                minWidth: size,
                maxWidth: size,
                flex: "0 0 auto",
            } as const;
        }

        const ratio = size / fluidColumnsTotal;
        return {
            width: `max(0px, calc((100% - ${fixedColumnsTotal}px) * ${ratio}))`,
            minWidth: 0,
            flex: "0 0 auto",
        } as const;
    };

    const startPairResize = (
        event: ReactPointerEvent<HTMLDivElement>,
        leftColumnId: string,
        rightColumnId: string
    ) => {
        event.preventDefault();
        event.stopPropagation();

        const left = table.getColumn(leftColumnId);
        const right = table.getColumn(rightColumnId);
        if (!left || !right) return;

        const startX = event.clientX;
        const startLeft = left.getSize();
        const startRight = right.getSize();
        const pairTotal = startLeft + startRight;

        const onMove = (moveEvent: PointerEvent) => {
            const delta = moveEvent.clientX - startX;
            const nextLeft = Math.min(
                Math.max(startLeft + delta, MIN_COL_WIDTH),
                pairTotal - MIN_COL_WIDTH
            );
            const nextRight = pairTotal - nextLeft;

            setColumnSizing((prev) => ({
                ...prev,
                [leftColumnId]: nextLeft,
                [rightColumnId]: nextRight,
            }));
        };

        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-center gap-px mb-px">
                <div className="bg-muted/30">
                    <Input
                        value={globalFilter}
                        onChange={(e) => setGlobalFilter(e.target.value)}
                        placeholder={t("browser.search")}
                        className="h-8 w-[420px] border-0 ring-0! text-[.8em]"
                        maxLength={32}
                    />
                </div>
                <div className="bg-muted/30 flex-1 h-full flex items-center px-2">
                    <div className="text-xs text-muted-foreground">
                        {rows.length.toLocaleString()} / {tracks.length.toLocaleString()} {t("browser.rows")}
                    </div>
                </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
                <div className="w-full overflow-hidden border-b">
                    <div className="w-full">
                        {table.getHeaderGroups().map((hg) => (
                            <div key={hg.id} className="flex select-none bg-muted/30">
                                {hg.headers.map((header) => {
                                    const canSort = header.column.getCanSort();
                                    const sortDir = header.column.getIsSorted();
                                    const nextHeader = hg.headers[header.index + 1];
                                    const hasRightNeighbor = Boolean(nextHeader && !nextHeader.isPlaceholder);
                                    const canResizePair =
                                        hasRightNeighbor &&
                                        header.column.getCanResize() &&
                                        (nextHeader as typeof header).column.getCanResize();

                                    return (
                                        <div
                                            key={header.id}
                                            className="relative flex h-10 items-center gap-2 border-r px-2 text-xs font-semibold text-foreground"
                                            style={getColumnStyle(header.column.id, header.getSize())}
                                        >
                                            <button
                                                type="button"
                                                onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                                                className={`flex items-center gap-2 truncate ${canSort ? "cursor-pointer" : "cursor-default"
                                                    }`}
                                            >
                                                <span className="truncate">
                                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                                </span>
                                                <span className="text-[10px] opacity-70">
                                                    {sortDir ? (sortDir === "asc" ? "^" : "v") : ""}
                                                </span>
                                            </button>

                                            {canResizePair ? (
                                                <div
                                                    onPointerDown={(e) =>
                                                        startPairResize(
                                                            e,
                                                            header.column.id,
                                                            (nextHeader as typeof header).column.id
                                                        )
                                                    }
                                                    className="absolute right-0 top-0 h-full w-2 cursor-col-resize touch-none"
                                                />
                                            ) : null}
                                        </div>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                </div>

                <div
                    ref={parentRef}
                    className="relative h-full w-full min-h-0 overflow-y-auto overflow-x-hidden"
                >
                    <div style={{ height: totalSize, width: "100%", position: "relative" }}>
                        {virtualRows.map((vr) => {
                            const row = rows[vr.index];
                            const isSelected =
                                selectedTrack != null &&
                                selectedTrack.title === row.original.title &&
                                selectedTrack.artist === row.original.artist &&
                                selectedTrack.bpm === row.original.bpm &&
                                selectedTrack.duration === row.original.duration &&
                                selectedTrack.created_at === row.original.created_at;

                            return (
                                <div
                                    key={row.id}
                                    className={`absolute left-0 flex w-full border-b cursor-pointer ${isSelected ? "" : "hover:bg-muted/20"}`}
                                    onClick={() => {
                                        setSelectedTrack({
                                            path: row.original.path,
                                            title: row.original.title,
                                            artist: row.original.artist,
                                            bpm: row.original.bpm,
                                            duration: row.original.duration,
                                            created_at: row.original.created_at,
                                        })
                                    }
                                    }
                                    style={{
                                        transform: `translateY(${vr.start}px)`,
                                        height: vr.size,
                                        ...(isSelected ? { backgroundColor: "#0e1116" } : {}),
                                    }}
                                >
                                    {row.getVisibleCells().map((cell) => (
                                        <div
                                            key={cell.id}
                                            className="flex items-center overflow-hidden border-r px-2 text-sm"
                                            style={getColumnStyle(cell.column.id, cell.column.getSize())}
                                            title={
                                                typeof cell.getValue() === "string"
                                                    ? (cell.getValue() as string)
                                                    : undefined
                                            }
                                        >
                                            <div className="w-full truncate">
                                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
