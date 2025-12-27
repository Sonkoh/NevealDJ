function Background() {
    return (
        <div className="absolute inset-0 pointer-events-none">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(109,211,255,0.16),transparent_40%),radial-gradient(circle_at_70%_15%,rgba(246,211,79,0.12),transparent_45%),radial-gradient(circle_at_50%_50%,rgba(255,138,217,0.1),transparent_50%)]" />
            <div className="absolute inset-0 opacity-25 bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-size-[120px_120px]" />
            <div className="absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-black via-black/80 to-transparent" />
        </div>
    );
}

export default Background;