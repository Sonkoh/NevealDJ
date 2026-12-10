/**
 * Built-in generic Neveal fixtures, written in Open Fixture Library format (so one parser handles
 * everything and they can be embedded in show files like any OFL profile).
 *
 * Neveal extensions used here (see ofl.ts): top-level `manufacturer`, `neveal.kind`, and the
 * capability types NevealMediaClip / NevealMediaSpeed / NevealMediaFx for virtual LED screens.
 *
 * Builders below only run once at module load to produce plain JSON objects.
 */

type J = Record<string, unknown>;

const SCHEMA = "https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master/schemas/fixture.json";

function fixture(name: string, shortName: string, categories: string[], physical: J, rest: J): J {
  return {
    $schema: SCHEMA,
    manufacturer: "Neveal",
    name,
    shortName,
    categories,
    meta: { authors: ["Neveal"], createDate: "2026-01-01", lastModifyDate: "2026-01-01" },
    physical,
    ...rest,
  };
}

const cap = (from: number, to: number, type: string, extra: J = {}): J => ({ dmxRange: [from, to], type, ...extra });

/**
 * Wheel slot capabilities: full slots (and optional half/split positions between consecutive
 * slots) of `width` DMX values each, starting at `start`. Returns [caps, nextFreeValue].
 */
function slotCaps(slots: number, start: number, width: number, halves: boolean, wheel?: string): [J[], number] {
  const caps: J[] = [];
  let v = start;
  for (let s = 1; s <= slots; s++) {
    caps.push(cap(v, v + width - 1, "WheelSlot", { slotNumber: s, ...(wheel ? { wheel } : {}) }));
    v += width;
    if (halves && s < slots) {
      caps.push(cap(v, v + width - 1, "WheelSlot", { slotNumber: s + 0.5, ...(wheel ? { wheel } : {}) }));
      v += width;
    }
  }
  return [caps, v];
}

const colorSlot = (name: string, hex: string): J => ({ type: "Color", name, colors: [hex] });
const gobo = (name: string): J => ({ type: "Gobo", name });

const MAINT: J = {
  capabilities: [
    cap(0, 19, "NoFunction"),
    cap(20, 39, "Maintenance", { comment: "Lamp on", hold: "3s" }),
    cap(40, 59, "Maintenance", { comment: "Lamp off", hold: "3s" }),
    cap(60, 79, "Maintenance", { comment: "Reset", hold: "3s" }),
    cap(80, 255, "NoFunction"),
  ],
};

const PT_SPEED: J = { capability: { type: "PanTiltSpeed", speedStart: "fast", speedEnd: "slow" } };

function shutter(maxHz: number): J {
  return {
    defaultValue: 8,
    capabilities: [
      cap(0, 7, "ShutterStrobe", { shutterEffect: "Closed" }),
      cap(8, 15, "ShutterStrobe", { shutterEffect: "Open" }),
      cap(16, 131, "ShutterStrobe", { shutterEffect: "Strobe", speedStart: "1Hz", speedEnd: `${maxHz}Hz` }),
      cap(132, 139, "ShutterStrobe", { shutterEffect: "Open" }),
      cap(140, 181, "ShutterStrobe", { shutterEffect: "Pulse", speedStart: "1Hz", speedEnd: "10Hz" }),
      cap(182, 189, "ShutterStrobe", { shutterEffect: "Open" }),
      cap(190, 231, "ShutterStrobe", { shutterEffect: "Strobe", speedStart: "1Hz", speedEnd: `${maxHz}Hz`, randomTiming: true }),
      cap(232, 255, "ShutterStrobe", { shutterEffect: "Open" }),
    ],
  };
}

/** Simple LED strobe channel: 0-9 open, 10-255 strobe slow -> fast. */
function ledStrobe(maxHz: number): J {
  return {
    capabilities: [
      cap(0, 9, "ShutterStrobe", { shutterEffect: "Open" }),
      cap(10, 255, "ShutterStrobe", { shutterEffect: "Strobe", speedStart: "1Hz", speedEnd: `${maxHz}Hz` }),
    ],
  };
}

const dimmer16 = (): J => ({ fineChannelAliases: ["Dimmer fine"], capability: { type: "Intensity" } });
const pan16 = (deg: number): J => ({ fineChannelAliases: ["Pan fine"], defaultValue: "50%", capability: { type: "Pan", angleStart: "0deg", angleEnd: `${deg}deg` } });
const tilt16 = (deg: number): J => ({ fineChannelAliases: ["Tilt fine"], defaultValue: "50%", capability: { type: "Tilt", angleStart: "0deg", angleEnd: `${deg}deg` } });
const emitter = (color: string): J => ({ capability: { type: "ColorIntensity", color } });

const COLOR_MACROS: J = {
  capabilities: [
    cap(0, 15, "NoFunction"),
    cap(16, 31, "ColorPreset", { comment: "Red", colors: ["#ff0000"] }),
    cap(32, 47, "ColorPreset", { comment: "Orange", colors: ["#ff8000"] }),
    cap(48, 63, "ColorPreset", { comment: "Yellow", colors: ["#ffff00"] }),
    cap(64, 79, "ColorPreset", { comment: "Green", colors: ["#00ff00"] }),
    cap(80, 95, "ColorPreset", { comment: "Cyan", colors: ["#00ffff"] }),
    cap(96, 111, "ColorPreset", { comment: "Blue", colors: ["#0000ff"] }),
    cap(112, 127, "ColorPreset", { comment: "Magenta", colors: ["#ff00ff"] }),
    cap(128, 143, "ColorPreset", { comment: "Pink", colors: ["#ff80c0"] }),
    cap(144, 159, "ColorPreset", { comment: "Lavender", colors: ["#b080ff"] }),
    cap(160, 175, "ColorPreset", { comment: "Warm white", colorTemperature: "3200K", colors: ["#ffd8a0"] }),
    cap(176, 191, "ColorPreset", { comment: "Cold white", colorTemperature: "6500K", colors: ["#f0f4ff"] }),
    cap(192, 255, "Effect", { effectPreset: "ColorFade", speedStart: "slow", speedEnd: "fast" }),
  ],
};

function programs(names: string[]): J {
  const caps: J[] = [cap(0, 9, "NoFunction")];
  const w = Math.floor((256 - 10) / names.length);
  names.forEach((n, i) => caps.push(cap(10 + i * w, i === names.length - 1 ? 255 : 10 + (i + 1) * w - 1, "Effect", { effectName: n })));
  return { capabilities: caps };
}

// ------------------------------------------------------------------------------------------------
// Beam 7R (Sharpy-like)
// ------------------------------------------------------------------------------------------------

function beam7r(): J {
  const colors = [
    { type: "Open" },
    colorSlot("Red", "#e0101a"),
    colorSlot("Orange", "#f07a1a"),
    colorSlot("Yellow", "#ffe600"),
    colorSlot("Light Green", "#9ed833"),
    colorSlot("Green", "#00a040"),
    colorSlot("Cyan", "#00b4eb"),
    colorSlot("Light Blue", "#64a8ff"),
    colorSlot("Blue", "#0040c0"),
    colorSlot("Congo Blue", "#2a0080"),
    colorSlot("Lavender", "#a080d0"),
    colorSlot("Magenta", "#e00090"),
    colorSlot("Pink", "#ff80b0"),
    colorSlot("CTO", "#ffc078"),
    colorSlot("UV", "#4a0090"),
  ];
  const [cwCaps, cwNext] = slotCaps(colors.length, 0, 4, true); // 29 positions * 4 = 116
  cwCaps.push(cap(cwNext, 127, "WheelSlot", { slotNumber: colors.length }));
  cwCaps.push(cap(128, 189, "WheelRotation", { speedStart: "fast CW", speedEnd: "slow CW" }));
  cwCaps.push(cap(190, 193, "WheelRotation", { speed: "stop" }));
  cwCaps.push(cap(194, 255, "WheelRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }));

  const goboNames = ["Dot", "Ring", "Star", "Triangle", "Bars", "Cross", "Flower", "Spiral", "Dots", "Half Moon", "Square", "Prism Star", "Fan", "Radial", "Triple Dot", "Line", "Burst"];
  const gobos = [{ type: "Open" }, ...goboNames.map(gobo)];
  const [gwCaps] = slotCaps(gobos.length, 0, 4, false); // 0..71
  let v = 72;
  for (let s = 2; s <= gobos.length; s++) {
    gwCaps.push(cap(v, v + 5, "WheelShake", { slotNumber: s, shakeSpeedStart: "slow", shakeSpeedEnd: "fast" }));
    v += 6;
  } // -> 174
  gwCaps.push(cap(174, 213, "WheelRotation", { speedStart: "fast CW", speedEnd: "slow CW" }));
  gwCaps.push(cap(214, 215, "WheelRotation", { speed: "stop" }));
  gwCaps.push(cap(216, 255, "WheelRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }));

  const ch: J = {
    "Color Wheel": { capabilities: cwCaps },
    "Shutter / Strobe": shutter(20),
    Dimmer: dimmer16(),
    "Gobo Wheel": { capabilities: gwCaps },
    Prism: { capabilities: [cap(0, 127, "NoFunction"), cap(128, 255, "Prism", { comment: "8-facet prism" })] },
    "Prism Rotation": {
      capabilities: [
        cap(0, 127, "PrismRotation", { angleStart: "0deg", angleEnd: "360deg" }),
        cap(128, 189, "PrismRotation", { speedStart: "fast CW", speedEnd: "slow CW" }),
        cap(190, 193, "PrismRotation", { speed: "stop" }),
        cap(194, 255, "PrismRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }),
      ],
    },
    Frost: { capability: { type: "Frost", frostIntensityStart: "0%", frostIntensityEnd: "100%" } },
    Focus: { defaultValue: 128, capability: { type: "Focus", distanceStart: "near", distanceEnd: "far" } },
    Pan: pan16(540),
    Tilt: tilt16(270),
    "Pan/Tilt Speed": PT_SPEED,
    Control: MAINT,
  };
  return fixture(
    "Beam 7R",
    "Beam7R",
    ["Moving Head", "Color Changer"],
    { dimensions: [350, 540, 270], weight: 16, power: 280, bulb: { type: "Platinum 7R 230W discharge", colorTemperature: 8000, lumens: 9000 }, lens: { degreesMinMax: [2, 2] } },
    {
      wheels: { "Color Wheel": { slots: colors }, "Gobo Wheel": { slots: gobos } },
      availableChannels: ch,
      modes: [
        { name: "Extended", shortName: "16ch", channels: ["Color Wheel", "Shutter / Strobe", "Dimmer", "Dimmer fine", "Gobo Wheel", "Prism", "Prism Rotation", "Frost", "Focus", "Pan", "Pan fine", "Tilt", "Tilt fine", "Pan/Tilt Speed", "Control", null] },
        { name: "Standard", shortName: "12ch", channels: ["Color Wheel", "Shutter / Strobe", "Dimmer", "Gobo Wheel", "Prism", "Prism Rotation", "Frost", "Focus", "Pan", "Tilt", "Pan/Tilt Speed", "Control"] },
      ],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// Spot (CMY + CTO + colour wheel, rotating + static gobos, prism, zoom, focus, iris, frost)
// ------------------------------------------------------------------------------------------------

function spot(): J {
  const colors = [
    { type: "Open" },
    colorSlot("Deep Red", "#c00010"),
    colorSlot("Deep Blue", "#0018b0"),
    colorSlot("Green", "#00a040"),
    colorSlot("Amber", "#ffa000"),
    colorSlot("Magenta", "#d00090"),
    colorSlot("Lavender", "#a080d0"),
    colorSlot("CTB", "#c0d8ff"),
  ];
  const [cwCaps, cwNext] = slotCaps(colors.length, 0, 8, true); // 15 * 8 = 120
  cwCaps.push(cap(cwNext, 127, "WheelSlot", { slotNumber: colors.length }));
  cwCaps.push(cap(128, 189, "WheelRotation", { speedStart: "fast CW", speedEnd: "slow CW" }));
  cwCaps.push(cap(190, 193, "WheelRotation", { speed: "stop" }));
  cwCaps.push(cap(194, 255, "WheelRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }));

  const rot = [{ type: "Open" }, gobo("Breakup"), gobo("Leaves"), gobo("Spiral"), gobo("Water"), gobo("Dots Ring"), gobo("Cone"), gobo("Bubbles")];
  const [rgCaps] = slotCaps(rot.length, 0, 8, false); // 0..63
  let v = 64;
  for (let s = 2; s <= rot.length; s++) {
    rgCaps.push(cap(v, v + 9, "WheelShake", { slotNumber: s, shakeSpeedStart: "slow", shakeSpeedEnd: "fast" }));
    v += 10;
  } // -> 134
  rgCaps.push(cap(134, 194, "WheelRotation", { speedStart: "fast CW", speedEnd: "slow CW" }));
  rgCaps.push(cap(195, 255, "WheelRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }));

  const stat = [{ type: "Open" }, gobo("Star"), gobo("Triangle"), gobo("Bars"), gobo("Cross"), gobo("Dot"), gobo("Ring"), gobo("Flower"), gobo("Window"), gobo("Tunnel")];
  const [sgCaps] = slotCaps(stat.length, 0, 6, false); // 0..59
  v = 60;
  for (let s = 2; s <= stat.length; s++) {
    sgCaps.push(cap(v, v + 9, "WheelShake", { slotNumber: s, shakeSpeedStart: "slow", shakeSpeedEnd: "fast" }));
    v += 10;
  } // -> 150
  sgCaps.push(cap(150, 202, "WheelRotation", { speedStart: "fast CW", speedEnd: "slow CW" }));
  sgCaps.push(cap(203, 255, "WheelRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }));

  const ch: J = {
    Pan: pan16(540),
    Tilt: tilt16(270),
    "Pan/Tilt Speed": PT_SPEED,
    "Shutter / Strobe": shutter(25),
    Dimmer: dimmer16(),
    Cyan: emitter("Cyan"),
    Magenta: emitter("Magenta"),
    Yellow: emitter("Yellow"),
    CTO: { capability: { type: "ColorTemperature", colorTemperatureStart: "6500K", colorTemperatureEnd: "3200K" } },
    "Color Wheel": { capabilities: cwCaps },
    "Rotating Gobo Wheel": { capabilities: rgCaps },
    "Gobo Rotation": {
      fineChannelAliases: ["Gobo Rotation fine"],
      dmxValueResolution: "8bit",
      capabilities: [
        cap(0, 127, "WheelSlotRotation", { wheel: "Rotating Gobo Wheel", angleStart: "0deg", angleEnd: "360deg" }),
        cap(128, 189, "WheelSlotRotation", { wheel: "Rotating Gobo Wheel", speedStart: "fast CW", speedEnd: "slow CW" }),
        cap(190, 193, "WheelSlotRotation", { wheel: "Rotating Gobo Wheel", speed: "stop" }),
        cap(194, 255, "WheelSlotRotation", { wheel: "Rotating Gobo Wheel", speedStart: "slow CCW", speedEnd: "fast CCW" }),
      ],
    },
    "Static Gobo Wheel": { capabilities: sgCaps },
    Prism: {
      capabilities: [
        cap(0, 19, "NoFunction"),
        cap(20, 127, "Prism", { comment: "3-facet prism" }),
        cap(128, 191, "Prism", { comment: "3-facet prism", speedStart: "fast CW", speedEnd: "slow CW" }),
        cap(192, 255, "Prism", { comment: "3-facet prism", speedStart: "slow CCW", speedEnd: "fast CCW" }),
      ],
    },
    "Prism Rotation": {
      capabilities: [
        cap(0, 127, "PrismRotation", { angleStart: "0deg", angleEnd: "360deg" }),
        cap(128, 189, "PrismRotation", { speedStart: "fast CW", speedEnd: "slow CW" }),
        cap(190, 193, "PrismRotation", { speed: "stop" }),
        cap(194, 255, "PrismRotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }),
      ],
    },
    Zoom: { fineChannelAliases: ["Zoom fine"], defaultValue: "50%", capability: { type: "Zoom", angleStart: "40deg", angleEnd: "10deg" } },
    Focus: { fineChannelAliases: ["Focus fine"], defaultValue: "50%", capability: { type: "Focus", distanceStart: "near", distanceEnd: "far" } },
    Iris: {
      capabilities: [
        cap(0, 191, "Iris", { openPercentStart: "open", openPercentEnd: "closed" }),
        cap(192, 255, "IrisEffect", { effectName: "Pulse", speedStart: "slow", speedEnd: "fast" }),
      ],
    },
    Frost: { capability: { type: "Frost", frostIntensityStart: "0%", frostIntensityEnd: "100%" } },
    Control: MAINT,
  };
  const ext = ["Pan", "Pan fine", "Tilt", "Tilt fine", "Pan/Tilt Speed", "Shutter / Strobe", "Dimmer", "Dimmer fine", "Cyan", "Magenta", "Yellow", "CTO", "Color Wheel", "Rotating Gobo Wheel", "Gobo Rotation", "Gobo Rotation fine", "Static Gobo Wheel", "Prism", "Prism Rotation", "Zoom", "Zoom fine", "Focus", "Focus fine", "Iris", "Frost", "Control"];
  const std = ext.filter((c) => !c.endsWith(" fine"));
  return fixture(
    "Profile Spot",
    "Spot",
    ["Moving Head"],
    { dimensions: [420, 700, 300], weight: 28, power: 600, bulb: { type: "LED 500W white engine", colorTemperature: 7000, lumens: 22000 }, lens: { degreesMinMax: [10, 40] } },
    {
      wheels: { "Color Wheel": { slots: colors }, "Rotating Gobo Wheel": { slots: rot }, "Static Gobo Wheel": { slots: stat } },
      availableChannels: ch,
      modes: [
        { name: "Extended", shortName: `${ext.length}ch`, channels: ext },
        { name: "Standard", shortName: `${std.length}ch`, channels: std },
      ],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// LED wash with zoom (RGBW)
// ------------------------------------------------------------------------------------------------

function washZoom(): J {
  const ch: J = {
    Pan: pan16(540),
    Tilt: tilt16(270),
    "Pan/Tilt Speed": PT_SPEED,
    Dimmer: dimmer16(),
    Shutter: shutter(25),
    Red: emitter("Red"),
    Green: emitter("Green"),
    Blue: emitter("Blue"),
    White: emitter("White"),
    "Color Temperature": {
      capabilities: [cap(0, 9, "NoFunction"), cap(10, 255, "ColorTemperature", { colorTemperatureStart: "2700K", colorTemperatureEnd: "8000K" })],
    },
    "Color Macros": COLOR_MACROS,
    Zoom: { fineChannelAliases: ["Zoom fine"], defaultValue: "50%", capability: { type: "Zoom", angleStart: "7deg", angleEnd: "50deg" } },
    Control: MAINT,
  };
  const ext = ["Pan", "Pan fine", "Tilt", "Tilt fine", "Pan/Tilt Speed", "Dimmer", "Dimmer fine", "Shutter", "Red", "Green", "Blue", "White", "Color Temperature", "Color Macros", "Zoom", "Zoom fine", "Control"];
  const std = ext.filter((c) => !c.endsWith(" fine"));
  return fixture(
    "Wash Zoom RGBW",
    "WashZoom",
    ["Moving Head", "Color Changer"],
    { dimensions: [300, 420, 220], weight: 9, power: 380, bulb: { type: "LED 19x15W RGBW" }, lens: { degreesMinMax: [7, 50] } },
    {
      availableChannels: ch,
      modes: [
        { name: "Extended", shortName: `${ext.length}ch`, channels: ext },
        { name: "Standard", shortName: `${std.length}ch`, channels: std },
      ],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// PARs
// ------------------------------------------------------------------------------------------------

function parRgbw(): J {
  return fixture(
    "LED PAR RGBW",
    "ParRGBW",
    ["Color Changer"],
    { dimensions: [200, 250, 180], weight: 2.5, power: 120, bulb: { type: "LED 12x10W RGBW" }, lens: { degreesMinMax: [25, 25] } },
    {
      availableChannels: {
        Dimmer: { capability: { type: "Intensity" } },
        Red: emitter("Red"),
        Green: emitter("Green"),
        Blue: emitter("Blue"),
        White: emitter("White"),
        Strobe: ledStrobe(20),
        "Color Macros": COLOR_MACROS,
        Programs: programs(["Jump", "Fade", "Pulse", "Sound"]),
      },
      modes: [
        { name: "8ch", channels: ["Dimmer", "Red", "Green", "Blue", "White", "Strobe", "Color Macros", "Programs"] },
        { name: "4ch", channels: ["Red", "Green", "Blue", "White"] },
      ],
    },
  );
}

function parRgbwauv(): J {
  return fixture(
    "LED PAR RGBWA+UV",
    "ParRGBWAUV",
    ["Color Changer"],
    { dimensions: [220, 270, 190], weight: 3.2, power: 180, bulb: { type: "LED 12x18W RGBWA+UV" }, lens: { degreesMinMax: [30, 30] } },
    {
      availableChannels: {
        Dimmer: { capability: { type: "Intensity" } },
        Red: emitter("Red"),
        Green: emitter("Green"),
        Blue: emitter("Blue"),
        White: emitter("White"),
        Amber: emitter("Amber"),
        UV: emitter("UV"),
        Strobe: ledStrobe(20),
        "Color Macros": COLOR_MACROS,
        Programs: programs(["Jump", "Fade", "Pulse", "Sound"]),
      },
      modes: [
        { name: "10ch", channels: ["Dimmer", "Red", "Green", "Blue", "White", "Amber", "UV", "Strobe", "Color Macros", "Programs"] },
        { name: "6ch", channels: ["Red", "Green", "Blue", "White", "Amber", "UV"] },
      ],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// Pixel bar (12 RGB) and 5x5 matrix
// ------------------------------------------------------------------------------------------------

function pixelBar12(): J {
  return fixture(
    "Pixel Bar 12",
    "PixBar12",
    ["Pixel Bar"],
    { dimensions: [1000, 90, 90], weight: 4, power: 150, bulb: { type: "LED 12x10W RGB" }, lens: { degreesMinMax: [20, 20] } },
    {
      matrix: { pixelCount: [12, 1, 1], pixelGroups: { Master: "all" } },
      availableChannels: { Dimmer: { capability: { type: "Intensity" } }, Strobe: ledStrobe(20) },
      templateChannels: {
        "Red $pixelKey": emitter("Red"),
        "Green $pixelKey": emitter("Green"),
        "Blue $pixelKey": emitter("Blue"),
      },
      modes: [
        { name: "38ch", channels: ["Dimmer", "Strobe", { insert: "matrixChannels", repeatFor: "eachPixelXYZ", channelOrder: "perPixel", templateChannels: ["Red $pixelKey", "Green $pixelKey", "Blue $pixelKey"] }] },
        { name: "36ch", channels: [{ insert: "matrixChannels", repeatFor: "eachPixelXYZ", channelOrder: "perPixel", templateChannels: ["Red $pixelKey", "Green $pixelKey", "Blue $pixelKey"] }] },
        { name: "5ch", channels: ["Dimmer", "Strobe", "Red Master", "Green Master", "Blue Master"] },
      ],
    },
  );
}

function matrix5x5(): J {
  return fixture(
    "LED Matrix 5x5",
    "Matrix5x5",
    ["Matrix", "Blinder"],
    { dimensions: [500, 500, 110], weight: 8, power: 250, bulb: { type: "LED 25x10W RGB" }, lens: { degreesMinMax: [30, 30] } },
    {
      matrix: { pixelCount: [5, 5, 1], pixelGroups: { Master: "all" } },
      availableChannels: { Dimmer: { capability: { type: "Intensity" } }, Strobe: ledStrobe(20) },
      templateChannels: {
        "Red $pixelKey": emitter("Red"),
        "Green $pixelKey": emitter("Green"),
        "Blue $pixelKey": emitter("Blue"),
      },
      modes: [
        { name: "77ch", channels: ["Dimmer", "Strobe", { insert: "matrixChannels", repeatFor: "eachPixelXYZ", channelOrder: "perPixel", templateChannels: ["Red $pixelKey", "Green $pixelKey", "Blue $pixelKey"] }] },
        { name: "5ch", channels: ["Dimmer", "Strobe", "Red Master", "Green Master", "Blue Master"] },
      ],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// Strobe, blinder, dimmer
// ------------------------------------------------------------------------------------------------

function strobe(): J {
  return fixture(
    "Xenon Strobe 3000",
    "Strobe3000",
    ["Strobe"],
    { dimensions: [520, 230, 180], weight: 6, power: 3000, bulb: { type: "Xenon flash tube 3000W" }, lens: { degreesMinMax: [90, 90] } },
    {
      availableChannels: {
        Dimmer: { capability: { type: "Intensity" } },
        Duration: { capability: { type: "StrobeDuration", durationStart: "0ms", durationEnd: "650ms" } },
        Rate: {
          capabilities: [
            cap(0, 4, "ShutterStrobe", { shutterEffect: "Open", comment: "Constant light" }),
            cap(5, 255, "ShutterStrobe", { shutterEffect: "Strobe", speedStart: "1Hz", speedEnd: "25Hz" }),
          ],
        },
        Effects: {
          capabilities: [
            cap(0, 9, "NoFunction"),
            cap(10, 59, "ShutterStrobe", { shutterEffect: "RampUp", speedStart: "slow", speedEnd: "fast" }),
            cap(60, 109, "ShutterStrobe", { shutterEffect: "RampDown", speedStart: "slow", speedEnd: "fast" }),
            cap(110, 159, "ShutterStrobe", { shutterEffect: "Lightning", speedStart: "slow", speedEnd: "fast" }),
            cap(160, 209, "ShutterStrobe", { shutterEffect: "Spikes", speedStart: "slow", speedEnd: "fast" }),
            cap(210, 255, "ShutterStrobe", { shutterEffect: "Strobe", randomTiming: true, speedStart: "slow", speedEnd: "fast" }),
          ],
        },
      },
      modes: [
        { name: "4ch", channels: ["Dimmer", "Duration", "Rate", "Effects"] },
        { name: "2ch", channels: ["Dimmer", "Rate"] },
      ],
    },
  );
}

function blinder2(): J {
  return fixture(
    "Blinder 2-Lite",
    "Blinder2",
    ["Blinder"],
    { dimensions: [520, 260, 200], weight: 7, power: 1300, bulb: { type: "Halogen DWE 650W" }, lens: { degreesMinMax: [50, 50] } },
    {
      matrix: { pixelCount: [2, 1, 1], pixelGroups: { Master: "all" } },
      templateChannels: { "Dimmer $pixelKey": { capability: { type: "Intensity" } } },
      modes: [
        { name: "2ch", channels: [{ insert: "matrixChannels", repeatFor: "eachPixelXYZ", channelOrder: "perPixel", templateChannels: ["Dimmer $pixelKey"] }] },
        { name: "1ch", channels: ["Dimmer Master"] },
      ],
    },
  );
}

function dimmerPar64(): J {
  return fixture(
    "PAR64 Halogen",
    "PAR64",
    ["Dimmer"],
    { dimensions: [260, 380, 280], weight: 3, power: 1000, bulb: { type: "Halogen CP62 1000W", colorTemperature: 3200 }, lens: { degreesMinMax: [24, 24] } },
    { availableChannels: { Dimmer: { capability: { type: "Intensity" } } }, modes: [{ name: "1ch", channels: ["Dimmer"] }] },
  );
}

// ------------------------------------------------------------------------------------------------
// Laser, smoke, hazer
// ------------------------------------------------------------------------------------------------

function laserRgb(): J {
  const patterns = ["Circle", "Line", "Wave", "Triangle", "Square", "Star", "Tunnel", "Fan", "Dots", "Spiral", "Cross", "Grid"];
  return fixture(
    "RGB Laser 2W",
    "LaserRGB",
    ["Laser"],
    { dimensions: [260, 120, 300], weight: 3.5, power: 60, bulb: { type: "RGB laser diodes 2W" }, lens: { degreesMinMax: [1, 1] } },
    {
      availableChannels: {
        Output: { capability: { type: "Intensity", comment: "Laser output" } },
        Pattern: programs(patterns),
        Size: { defaultValue: 128, capability: { type: "EffectParameter", parameterStart: "small", parameterEnd: "big", comment: "Size" } },
        Rotation: {
          capabilities: [
            cap(0, 9, "Rotation", { speed: "stop" }),
            cap(10, 127, "Rotation", { speedStart: "slow CW", speedEnd: "fast CW" }),
            cap(128, 137, "Rotation", { speed: "stop" }),
            cap(138, 255, "Rotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }),
          ],
        },
        Speed: { capability: { type: "EffectSpeed", speedStart: "slow", speedEnd: "fast" } },
        Color: {
          capabilities: [
            cap(0, 31, "ColorPreset", { comment: "White", colors: ["#ffffff"] }),
            cap(32, 63, "ColorPreset", { comment: "Red", colors: ["#ff0000"] }),
            cap(64, 95, "ColorPreset", { comment: "Green", colors: ["#00ff00"] }),
            cap(96, 127, "ColorPreset", { comment: "Blue", colors: ["#0000ff"] }),
            cap(128, 159, "ColorPreset", { comment: "Yellow", colors: ["#ffff00"] }),
            cap(160, 191, "ColorPreset", { comment: "Cyan", colors: ["#00ffff"] }),
            cap(192, 223, "ColorPreset", { comment: "Magenta", colors: ["#ff00ff"] }),
            cap(224, 255, "Effect", { effectPreset: "ColorJump", comment: "Colour cycle" }),
          ],
        },
        Strobe: ledStrobe(20),
      },
      modes: [{ name: "7ch", channels: ["Output", "Pattern", "Size", "Rotation", "Speed", "Color", "Strobe"] }],
    },
  );
}

function smoke(): J {
  return fixture(
    "Smoke Machine 1500",
    "Smoke1500",
    ["Smoke"],
    { dimensions: [300, 250, 620], weight: 10, power: 1500 },
    {
      availableChannels: {
        Fog: {
          capabilities: [cap(0, 5, "Fog", { fogType: "Fog", fogOutput: "off" }), cap(6, 255, "Fog", { fogType: "Fog", fogOutputStart: "1%", fogOutputEnd: "100%" })],
        },
      },
      modes: [{ name: "1ch", channels: ["Fog"] }],
    },
  );
}

function hazer(): J {
  return fixture(
    "Hazer 900",
    "Hazer900",
    ["Hazer"],
    { dimensions: [400, 300, 600], weight: 12, power: 900 },
    {
      availableChannels: {
        Haze: {
          capabilities: [cap(0, 5, "FogOutput", { fogOutput: "off" }), cap(6, 255, "FogOutput", { fogOutputStart: "1%", fogOutputEnd: "100%" })],
        },
        Fan: { capabilities: [cap(0, 5, "NoFunction", { comment: "Fan off" }), cap(6, 255, "Speed", { speedStart: "slow", speedEnd: "fast", comment: "Fan speed" })] },
        Type: { capability: { type: "FogType", fogType: "Haze" } },
      },
      modes: [{ name: "2ch", channels: ["Haze", "Fan"] }],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// LED screen (virtual)
// ------------------------------------------------------------------------------------------------

function ledScreen(): J {
  return fixture(
    "LED Screen",
    "Screen",
    ["Other"],
    { dimensions: [1000, 1000, 100] },
    {
      neveal: { kind: "screen" },
      availableChannels: {
        Dimmer: { defaultValue: 255, capability: { type: "Intensity" } },
        Red: { defaultValue: 255, capability: { type: "ColorIntensity", color: "Red" } },
        Green: { defaultValue: 255, capability: { type: "ColorIntensity", color: "Green" } },
        Blue: { defaultValue: 255, capability: { type: "ColorIntensity", color: "Blue" } },
        Clip: { capabilities: [cap(0, 0, "NoFunction", { comment: "No clip" }), cap(1, 255, "NevealMediaClip", { clipStart: 1, clipEnd: 255 })] },
        Speed: { defaultValue: 64, capability: { type: "NevealMediaSpeed", speedStart: "0%", speedEnd: "400%" } },
        FX: { capability: { type: "NevealMediaFx", amountStart: "0%", amountEnd: "100%" } },
      },
      modes: [{ name: "7ch", channels: ["Dimmer", "Red", "Green", "Blue", "Clip", "Speed", "FX"] }],
    },
  );
}

// ------------------------------------------------------------------------------------------------
// Flower / derby, scanner
// ------------------------------------------------------------------------------------------------

function flower(): J {
  return fixture(
    "LED Derby RGBW",
    "Derby",
    ["Flower"],
    { dimensions: [330, 260, 300], weight: 3.5, power: 60, bulb: { type: "LED 4x10W RGBW" }, lens: { degreesMinMax: [8, 8] } },
    {
      availableChannels: {
        Dimmer: { capability: { type: "Intensity" } },
        Strobe: ledStrobe(15),
        Red: emitter("Red"),
        Green: emitter("Green"),
        Blue: emitter("Blue"),
        White: emitter("White"),
        Rotation: {
          capabilities: [
            cap(0, 9, "Rotation", { speed: "stop" }),
            cap(10, 127, "Rotation", { speedStart: "slow CW", speedEnd: "fast CW" }),
            cap(128, 137, "Rotation", { speed: "stop" }),
            cap(138, 255, "Rotation", { speedStart: "slow CCW", speedEnd: "fast CCW" }),
          ],
        },
        Programs: programs(["Auto 1", "Auto 2", "Auto 3", "Sound"]),
      },
      modes: [{ name: "8ch", channels: ["Dimmer", "Strobe", "Red", "Green", "Blue", "White", "Rotation", "Programs"] }],
    },
  );
}

function scanner(): J {
  const colors = [{ type: "Open" }, colorSlot("Red", "#e01020"), colorSlot("Yellow", "#ffe000"), colorSlot("Green", "#00a040"), colorSlot("Blue", "#0030c0"), colorSlot("Magenta", "#d00090"), colorSlot("Orange", "#ff8000"), colorSlot("Cyan", "#00b0e0")];
  const [cwCaps, cwNext] = slotCaps(colors.length, 0, 8, true); // 15*8 = 120
  cwCaps.push(cap(cwNext, 127, "WheelSlot", { slotNumber: colors.length }));
  cwCaps.push(cap(128, 255, "WheelRotation", { speedStart: "slow CW", speedEnd: "fast CW" }));
  const gobos = [{ type: "Open" }, gobo("Dots"), gobo("Star"), gobo("Spiral"), gobo("Triangle"), gobo("Bars"), gobo("Flower"), gobo("Ring")];
  const [gCaps] = slotCaps(gobos.length, 0, 8, false); // 0..63
  let v = 64;
  for (let s = 2; s <= gobos.length; s++) {
    gCaps.push(cap(v, v + 9, "WheelShake", { slotNumber: s, shakeSpeedStart: "slow", shakeSpeedEnd: "fast" }));
    v += 10;
  } // -> 134
  gCaps.push(cap(134, 255, "WheelRotation", { speedStart: "slow CW", speedEnd: "fast CW" }));
  return fixture(
    "Mirror Scanner 250",
    "Scanner250",
    ["Scanner"],
    { dimensions: [300, 260, 720], weight: 14, power: 400, bulb: { type: "HTI 250W discharge" }, lens: { degreesMinMax: [14, 14] } },
    {
      wheels: { "Color Wheel": { slots: colors }, "Gobo Wheel": { slots: gobos } },
      availableChannels: {
        Pan: { defaultValue: 128, capability: { type: "Pan", angleStart: "0deg", angleEnd: "170deg" } },
        Tilt: { defaultValue: 128, capability: { type: "Tilt", angleStart: "0deg", angleEnd: "90deg" } },
        "Color Wheel": { capabilities: cwCaps },
        "Gobo Wheel": { capabilities: gCaps },
        "Gobo Rotation": {
          capabilities: [
            cap(0, 9, "WheelSlotRotation", { wheel: "Gobo Wheel", speed: "stop" }),
            cap(10, 127, "WheelSlotRotation", { wheel: "Gobo Wheel", speedStart: "slow CW", speedEnd: "fast CW" }),
            cap(128, 137, "WheelSlotRotation", { wheel: "Gobo Wheel", speed: "stop" }),
            cap(138, 255, "WheelSlotRotation", { wheel: "Gobo Wheel", speedStart: "slow CCW", speedEnd: "fast CCW" }),
          ],
        },
        "Shutter / Strobe": shutter(12),
        Dimmer: { capability: { type: "Intensity" } },
        "Pan/Tilt Speed": PT_SPEED,
      },
      modes: [{ name: "8ch", channels: ["Pan", "Tilt", "Color Wheel", "Gobo Wheel", "Gobo Rotation", "Shutter / Strobe", "Dimmer", "Pan/Tilt Speed"] }],
    },
  );
}

/** Raw OFL-format JSON of every built-in profile, by profile id. */
export const BUILTIN_PROFILES: Record<string, unknown> = {
  "neveal:beam-7r": beam7r(),
  "neveal:spot": spot(),
  "neveal:wash-zoom": washZoom(),
  "neveal:par-rgbw": parRgbw(),
  "neveal:par-rgbwauv": parRgbwauv(),
  "neveal:pixel-bar-12": pixelBar12(),
  "neveal:matrix-5x5": matrix5x5(),
  "neveal:strobe": strobe(),
  "neveal:blinder-2": blinder2(),
  "neveal:laser-rgb": laserRgb(),
  "neveal:smoke": smoke(),
  "neveal:hazer": hazer(),
  "neveal:led-screen": ledScreen(),
  "neveal:flower": flower(),
  "neveal:dimmer": dimmerPar64(),
  "neveal:scanner": scanner(),
};
