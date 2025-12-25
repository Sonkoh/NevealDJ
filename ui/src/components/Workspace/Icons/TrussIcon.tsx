function TrussIcon() {
    return (
        <>
            <svg
                viewBox="0 0 32 32"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="rounded"
            >
                <rect x="4" y="4" width="24" height="24" rx="2" />
                <line x1="4" y1="4" x2="28" y2="28" />
                <line x1="28" y1="4" x2="4" y2="28" />
            </svg>
        </>
    );
}

export default TrussIcon;
