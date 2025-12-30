import Device from "./Device";

class Strobe extends Device {
    public static readonly ID = "STROBE" as const;
    public static readonly LABEL = "Strobe" as const;
    public static readonly DESCRIPTION = "lighting.deviceType.strobe" as const;
    public static readonly icon = (<svg version="1.0" xmlns="http://www.w3.org/2000/svg"
        height={20} viewBox="0 0 712.000000 495.000000"
        preserveAspectRatio="xMidYMid meet">

        <g transform="translate(0.000000,495.000000) scale(0.100000,-0.100000)"
            fill="currentColor" stroke="none">
            <path d="M135 4921 c-51 -24 -97 -74 -119 -129 -15 -39 -16 -228 -16 -2315 0
-2567 -8 -2329 81 -2412 34 -32 59 -45 98 -54 38 -8 964 -11 3385 -11 3737 0
3403 -7 3481 74 22 23 46 60 53 83 9 31 12 553 12 2324 0 2261 -1 2284 -20
2328 -24 51 -59 85 -115 112 -39 18 -130 19 -3420 19 -3272 0 -3381 -1 -3420
-19z m6265 -357 c65 -30 105 -68 134 -126 l26 -52 0 -1910 0 -1911 -24 -51
c-13 -27 -42 -66 -66 -87 -86 -73 174 -67 -2909 -67 -1859 0 -2788 3 -2813 10
-63 18 -129 70 -162 130 l-31 55 -3 1902 c-2 1878 -2 1902 18 1955 32 85 107
151 191 167 24 5 1275 8 2819 7 l2775 -1 45 -21z"/>
            <path d="M744 4396 l-34 -34 0 -1892 0 -1892 29 -29 29 -29 2786 0 2786 0 32
29 33 29 3 1869 c2 1335 0 1879 -8 1906 -7 25 -22 45 -43 57 -32 20 -74 20
-2805 20 l-2774 0 -34 -34z m849 -486 c69 -33 147 -108 180 -173 97 -193 18
-426 -178 -522 -54 -27 -70 -30 -160 -30 -88 0 -107 3 -157 27 -80 37 -152
107 -191 187 -29 59 -32 74 -32 156 0 102 16 154 69 229 42 59 123 121 184
141 72 23 224 15 285 -15z m1042 9 c68 -25 167 -113 200 -178 98 -194 22 -425
-172 -522 -64 -32 -74 -34 -168 -34 -87 0 -107 4 -156 26 -238 112 -301 414
-127 605 47 51 117 96 178 115 54 16 187 10 245 -12z m1087 -12 c77 -38 144
-107 182 -187 28 -59 31 -74 31 -160 0 -82 -4 -103 -27 -152 -94 -201 -334
-285 -532 -186 -54 27 -129 106 -160 166 -86 169 -26 396 130 493 77 47 124
59 224 56 81 -2 104 -6 152 -30z m1061 0 c71 -32 142 -104 181 -181 55 -108
46 -263 -19 -366 -146 -229 -485 -239 -636 -19 -55 78 -72 143 -67 243 9 164
106 292 261 342 70 23 210 14 280 -19z m1059 1 c79 -36 142 -98 181 -177 27
-56 32 -78 35 -156 4 -104 -15 -168 -72 -246 -99 -135 -305 -187 -459 -116
-314 143 -296 594 28 710 75 27 211 20 287 -15z m-4341 -1058 c160 -30 280
-153 310 -318 30 -159 -63 -332 -218 -405 -61 -28 -77 -32 -158 -32 -111 1
-182 26 -254 91 -148 133 -173 355 -57 512 56 77 121 120 218 146 65 18 90 19
159 6z m1060 0 c123 -23 229 -106 283 -220 26 -57 30 -76 31 -155 0 -80 -3
-97 -31 -155 -54 -116 -135 -185 -249 -215 -112 -29 -212 -13 -310 49 -245
157 -222 530 40 661 82 41 151 51 236 35z m1064 -1 c124 -23 223 -100 278
-217 29 -61 32 -76 32 -162 0 -88 -3 -100 -34 -163 -70 -140 -185 -210 -346
-211 -83 -1 -96 2 -157 32 -158 78 -245 238 -219 401 25 155 138 279 286 315
75 18 88 18 160 5z m1060 0 c123 -23 220 -95 276 -206 32 -63 34 -73 34 -168
0 -93 -2 -105 -32 -166 -41 -83 -100 -141 -183 -182 -59 -29 -74 -32 -160 -32
-88 0 -101 3 -162 33 -92 45 -169 131 -199 219 -29 89 -24 204 13 285 50 108
144 185 263 214 65 16 80 16 150 3z m1067 0 c121 -26 217 -99 274 -210 36 -71
45 -199 19 -280 -35 -109 -109 -190 -222 -242 -39 -17 -67 -22 -143 -22 -87 0
-101 3 -161 32 -211 103 -282 359 -155 558 55 85 133 138 236 161 71 16 88 16
152 3z m-4227 -1093 c153 -40 258 -156 286 -312 20 -116 -20 -239 -108 -328
-202 -204 -549 -119 -635 156 -88 283 173 560 457 484z m1129 -24 c87 -41 139
-91 180 -173 42 -83 53 -157 36 -242 -32 -166 -147 -277 -319 -309 -153 -29
-332 65 -398 209 -54 117 -53 222 1 338 43 93 106 149 218 191 88 34 191 28
282 -14z m975 28 c265 -50 395 -353 249 -582 -39 -62 -88 -104 -161 -139 -227
-107 -496 36 -537 286 -19 119 20 241 106 329 53 53 100 80 177 101 63 17 99
18 166 5z m1133 -20 c80 -30 159 -104 200 -188 31 -62 33 -74 33 -167 0 -90
-3 -106 -29 -160 -43 -87 -103 -146 -188 -186 -95 -44 -198 -47 -297 -10 -141
54 -232 182 -239 338 -6 127 33 221 127 306 104 94 253 120 393 67z m1013 14
c298 -77 388 -444 161 -652 -76 -69 -146 -95 -256 -96 -75 -1 -93 3 -152 31
-88 41 -147 98 -189 180 -32 63 -34 73 -34 167 0 88 4 108 26 156 82 174 263
262 444 214z"/>
        </g>
    </svg>
    )
    render(_dmxValues: Record<number, number>) {
        void _dmxValues;
        const ch = (name: string) =>
            (this.channels.find(c => c.name === name)?.key ?? 0) + this.assigned_channel;

        const [r, g, b, a] = ["CH_RED", "CH_GREEN", "CH_BLUE", "CH_DIMMER"].map(c => String(ch(c)));
        const color = `rgba(var(--dmx-ch-${r}), var(--dmx-ch-${g}), var(--dmx-ch-${b}), var(--dmx-ch-${a ?? "default-255"}))`;
        return <div
            key={this.id}
            data-device-id={this.id}
            className={`absolute cursor-grab active:cursor-grabbing transition-transform duration-75 ${this.selected ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : ""
                }`}
            style={{
                left: `${this.position.x}px`,
                top: `${this.position.y}px`,
                transform: "translate(-50%, -50%)",
            }}
        >
            <div className="relative flex flex-col items-center gap-1 select-none">
                {/* <div
                        className="absolute -z-10"
                        style={{
                            width: 64,
                            height: 220,
                            background: `radial-gradient(ellipse at top, ${color} 0%, ${color} 40%, transparent 70%)`,
                            filter: "blur(2px)",
                            transform: "translate(-50%, -4%)",
                            left: "50%",
                            top: "32%",
                            opacity: ".4"
                        }}
                    /> */}
                <div className="bg-gray-800 hover:bg-gray-700 rounded-full">
                    <div
                        className="relative w-[150px] h-[300px] rounded border border-gray-800 flex items-center justify-center shadow-lg"
                        style={{
                            // backgroundImage: "url('https://media.discordapp.net/attachments/1451684966596476998/1455038205341728830/image.png?ex=6953456d&is=6951f3ed&hm=dfd39faf831f757faf99b07e8b24df7d43fca61def1a7a2379a5a93956bb27a8&=&format=webp&quality=lossless&width=1124&height=1956')",
                            backgroundImage: "url('./texture.png')",
                            backgroundSize: "30px",
                            imageRendering: "pixelated"
                            // backgroundColor: color
                            
                        }}
                    >
                    </div>
                </div>
                <div className={`${this.selected ? "opacity-100" : "opacity-40"} flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200`}>
                    <span>{this.name}</span>
                </div>
            </div>
        </div>;
    }
}

export default Strobe;
