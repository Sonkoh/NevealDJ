import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";

type LocaleStrings = Record<string, string>;

const DEFAULT_STRINGS: LocaleStrings = {
    "app.name": "NevealDJ",
    "deck.label": "Deck",
    "browser.loadingTree": "Loading tree...",
    "browser.noFiles": "No .mp3 or .wav files in this folder.",
    "browser.selectFolder": "Select a folder from the tree.",
    "browser.unknownArtist": "Unknown",
    "browser.wave": "Wave",
    "browser.title": "Title",
    "browser.artist": "Artist",
    "browser.bpm": "BPM",
    "browser.time": "Time",
    "browser.statusPrefix": "Browser:",
    "errors.loadRoot": "Failed to load root directory",
    "errors.readFolder": "Failed to read the selected folder",
    "mixer.loading": "Loading mixer...",
    "mixer.noDecks": "No decks available.",
    "mixer.load": "LOAD",
    "mixer.loadingTrack": "LOADING",
    "deck.noTrack": "No Track",
    "deck.bpmLabel": "BPM",
    "common.cancel": "Cancel",
    "common.save": "Save",
    "common.saving": "Saving...",
    "lighting.connecting": "Connecting to lighting engine...",
    "lighting.ready": "Lighting engine ready",
    "lighting.notConnected": "Could not connect to lighting engine",
    "lighting.newSceneTitle": "New scene",
    "lighting.sceneNameHint": "Type the name of the scene you want to save.",
    "lighting.sceneNameLabel": "Name",
    "lighting.scenePlaceholder": "My scene",
    "lighting.sceneSaved": "Scene saved at:",
    "lighting.sceneCreated": "Scene created",
    "lighting.sceneError": "Could not create the scene. Check the logs.",
    "lighting.none": "None",
    "lighting.addScene": "Add Scene",
    "lighting.openDir": "Open scenes folder",
    "lighting.noSceneLoaded": "No scene is loaded.",
    "lighting.devices": "Devices",
    "lighting.selectSceneForDevices": "Select or create a scene to view devices.",
    "lighting.inspectorTitle": "Inspector",
    "lighting.field.name": "Name",
    "lighting.field.enabled": "Enabled",
    "lighting.deviceType.custom": "Custom fixture definition",
    "lighting.deviceType.parLed": "Par LED with RGB/W/A/UV control and macros",
    "lighting.deviceType.washMovingHead": "Wash moving head with color, zoom and auto shows",
    "lighting.deviceType.beamMovingHead": "Beam moving head with color, gobos and prism",
    "lighting.deviceType.spotMovingHead": "Spot moving head with color, gobos, focus and zoom",
    "lighting.deviceType.strobe": "DMX strobe with speed and duration control",
    "lighting.deviceType.fogMachine": "Fog machine with fan and timer",
    "lighting.deviceType.hazer": "Hazer with output, fan and density",
    "lighting.deviceType.co2": "CO₂ jet with duration and safety lock",
    "lighting.deviceType.sparkular": "Sparkular with height, density and safety",
    "lighting.deviceType.dmxFan": "DMX fan with speed, direction and programs",
    "lighting.deviceType.pixelBar": "Pixel/LED bar with macros and per-pixel RGB",
    "lighting.deviceType.matrixPanel": "LED matrix/panel with per-cell RGB",
    "lighting.deviceType.laser": "DMX laser with color, figure, size and movement",
    "lighting.deviceType.dmxNode": "DMX/Art-Net/sACN node with mode and diagnostics",
    "lighting.deviceType.dimmerPack": "4-channel dimmer pack",
    "lighting.deviceType.relay": "4-channel DMX relay",
    "lighting.channel.ch_dimmer": "Overall intensity",
    "lighting.channel.ch_red": "Red amount",
    "lighting.channel.ch_green": "Green amount",
    "lighting.channel.ch_blue": "Blue amount",
    "lighting.channel.ch_white": "Warm/cool tint",
    "lighting.channel.ch_uv": "Ultraviolet for fluorescence",
    "lighting.channel.ch_strobe": "Strobe speed",
    "lighting.channel.ch_program": "Built-in auto macros",
    "lighting.channel.ch_pan": "Horizontal movement",
    "lighting.channel.ch_pan_fine": "Fine pan adjustment",
    "lighting.channel.ch_tilt": "Vertical movement",
    "lighting.channel.ch_tilt_fine": "Fine tilt adjustment",
    "lighting.channel.ch_zoom": "Beam spread",
    "lighting.channel.ch_color": "Preset color wheel",
    "lighting.channel.ch_gobo": "Projected pattern",
    "lighting.channel.ch_gobo_rot": "Pattern rotation",
    "lighting.channel.ch_prism": "Beam multiplication",
    "lighting.channel.ch_prism_rot": "Prism spin",
    "lighting.channel.ch_focus": "Beam sharpness",
    "lighting.channel.ch_speed": "Speed",
    "lighting.channel.ch_duration": "Duration",
    "lighting.channel.ch_fog": "Fog output",
    "lighting.channel.ch_fan": "Fog/Haze dispersion",
    "lighting.channel.ch_timer": "Auto/timer mode",
    "lighting.channel.ch_output": "Amount of haze",
    "lighting.channel.ch_density": "Haze thickness",
    "lighting.channel.ch_fire": "Trigger CO₂ jet",
    "lighting.channel.ch_lock": "Safety lock",
    "lighting.channel.ch_height": "Spark height",
    "lighting.channel.ch_enable": "Toggle output",
    "lighting.channel.ch_mode": "Mode",
    "lighting.channel.ch_direction": "Airflow direction",
    "lighting.channel.ch_macro": "Preset colors",
    "lighting.channel.ch_pixels": "RGB per pixel",
    "lighting.channel.ch_figure": "Graphic pattern",
    "lighting.channel.ch_size": "Pattern scale",
    "lighting.channel.ch_rotation": "Pattern rotation",
    "lighting.channel.ch_move_x": "Horizontal position",
    "lighting.channel.ch_move_y": "Vertical position",
    "lighting.channel.ch_address": "Universe or base channel",
    "lighting.channel.ch_test": "Test signal",
    "lighting.channel.ch_status": "Diagnostics",
    "lighting.channel.ch_dimmer_1": "Output 1 intensity",
    "lighting.channel.ch_dimmer_2": "Output 2 intensity",
    "lighting.channel.ch_dimmer_3": "Output 3 intensity",
    "lighting.channel.ch_dimmer_4": "Output 4 intensity",
    "lighting.channel.ch_relay_1": "On/Off output 1",
    "lighting.channel.ch_relay_2": "On/Off output 2",
    "lighting.channel.ch_relay_3": "On/Off output 3",
    "lighting.channel.ch_relay_4": "On/Off output 4",
};

type I18nContextValue = {
    strings: LocaleStrings;
    t: (key: string, fallback?: string) => string;
    language: string;
};

const I18nContext = createContext<I18nContextValue>({
    strings: DEFAULT_STRINGS,
    t: (key: string, fallback?: string) => DEFAULT_STRINGS[key] || fallback || key,
    language: "en",
});

export const I18nProvider = ({ children }: { children: ReactNode }) => {
    const [strings, setStrings] = useState<LocaleStrings>(DEFAULT_STRINGS);
    const [language, setLanguage] = useState<string>("en");

    useEffect(() => {
        const load = async () => {
            try {
                const locale = await (window as any).nevealdj?.getLocale?.();
                if (locale?.strings && typeof locale.strings === "object") {
                    setStrings({ ...DEFAULT_STRINGS, ...locale.strings });
                }
                if (locale?.language) {
                    setLanguage(String(locale.language));
                }
            } catch (error) {
                // fallback to defaults
                console.warn("[i18n] Failed to load locale", error);
            }
        };
        load();
    }, []);

    const value = useMemo(
        () => ({
            strings,
            language,
            t: (key: string, fallback?: string) => strings[key] || fallback || key,
        }),
        [strings, language],
    );

    return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = () => useContext(I18nContext);
