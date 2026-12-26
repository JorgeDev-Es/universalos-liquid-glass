pragma Singleton
import QtQuick

/**
 * Global theme, optical mode presets, and Light/Dark tokens for UniversalOS.LiquidGlass.
 * Default theme: Editorial Light ("Paper") from quickshell-demo, with Clear optics.
 */
QtObject {
    id: theme

    // Active global mode: "clear" (default) | "bezel" | "frosted" | "tinted"
    property string defaultMode: "clear"

    // Global Light / Dark toggle (false = Editorial Light default, true = Editorial Dark / Aurora)
    property bool darkMode: false

    // Theme preset name: "editorial-light" | "editorial-dark" | "aurora" | "prism"
    property string presetName: darkMode ? "editorial-dark" : "editorial-light"

    readonly property var themes: ({
        "editorial-light": {
            name: "Editorial Light",
            dark: false,
            bg1: "#f4f4f5",
            bg2: "#e4e4e7",
            surface: "#f2f2f3",
            tint: "#ffffff",
            text: "#141416",
            subtext: "#52525b",
            accent: "#3b82f6",
            accent2: "#ec4899",
            accent3: "#10b981",
            borderColor: "#ffffff",
            borderAlpha: 0.0,
            borderWidth: 0.0,
            outlineColor: "#141416",
            outlineAlpha: 0.07,
            outlineWidth: 0.7,
            prismColor: "#f2f2f5",
            prismStrength: 0.70,
            glassAlpha: 0.30,
            shadow: 0.10,
            inner: 0.085,
            topRefl: 0.18,
            rim: 0.64,
            caustic: 0.10
        },
        "editorial-dark": {
            name: "Editorial Dark",
            dark: true,
            bg1: "#0c0c0e",
            bg2: "#161618",
            surface: "#141416",
            tint: "#202022",
            text: "#f5f5f5",
            subtext: "#a1a1aa",
            accent: "#e4e4e7",
            accent2: "#a855f7",
            accent3: "#2dd4bf",
            borderColor: "#ffffff",
            borderAlpha: 0.0,
            borderWidth: 0.0,
            outlineColor: "#000000",
            outlineAlpha: 0.14,
            outlineWidth: 0.6,
            prismColor: "#f2f2f5",
            prismStrength: 0.75,
            glassAlpha: 0.22,
            shadow: 0.15,
            inner: 0.12,
            topRefl: 0.28,
            rim: 0.72,
            caustic: 0.11
        },
        "aurora": {
            name: "Aurora",
            dark: true,
            bg1: "#080c17",
            bg2: "#0f172a",
            surface: "#0e1320",
            tint: "#1e293b",
            text: "#f8fafc",
            subtext: "#94a3b8",
            accent: "#38bdf8",
            accent2: "#a855f7",
            accent3: "#2dd4bf",
            borderColor: "#ffffff",
            borderAlpha: 0.10,
            borderWidth: 0.75,
            outlineColor: "#000000",
            outlineAlpha: 0.12,
            outlineWidth: 0.6,
            prismColor: "#38bdf8",
            prismStrength: 1.0,
            glassAlpha: 0.22,
            shadow: 0.15,
            inner: 0.11,
            topRefl: 0.28,
            rim: 0.42,
            caustic: 0.10
        },
        "prism": {
            name: "Prism",
            dark: true,
            bg1: "#16081c",
            bg2: "#260f26",
            surface: "#1a0b20",
            tint: "#2e1036",
            text: "#fff1f2",
            subtext: "#fda4af",
            accent: "#fb7185",
            accent2: "#f59e0b",
            accent3: "#6366f1",
            borderColor: "#ffffff",
            borderAlpha: 0.12,
            borderWidth: 0.75,
            outlineColor: "#000000",
            outlineAlpha: 0.14,
            outlineWidth: 0.6,
            prismColor: "#fb7185",
            prismStrength: 1.15,
            glassAlpha: 0.24,
            shadow: 0.16,
            inner: 0.12,
            topRefl: 0.30,
            rim: 0.46,
            caustic: 0.12
        }
    })

    function paletteFor(isDark, name) {
        if (name && themes[name]) {
            const p = themes[name];
            if (p.dark === isDark)
                return p;
        }
        return isDark ? themes["editorial-dark"] : themes["editorial-light"];
    }

    readonly property var current: paletteFor(darkMode, presetName)

    /**
     * Optical parameter presets matching quickshell-demo's 4 modes:
     *   "clear"   - Crystal-clear refracting liquid glass (default)
     *   "bezel"   - Sculpted Glisse-style bezel with 7-tap spectral split & edge shine
     *   "frosted" - 32-tap Vogel spiral Gaussian frosted glass for dense content
     *   "tinted"  - Translucent brand-tinted glass with clear edge falloff
     */
    function modePreset(modeName, isDark) {
        const dark = (isDark !== undefined) ? isDark : theme.darkMode;
        switch (modeName) {
        case "bezel":
            return {
                textured: true,
                refract: 42.0,
                dispersion: 0.20,
                magnify: 0.12,
                bevel: 54.0,
                blurCenter: 0.15,
                blurEdge: 1.8,
                saturation: dark ? 1.18 : 1.14,
                frost: dark ? 0.03 : 0.08,
                frostBlur: 0.0,
                frostMix: 1.0,
                bezelDepth: 18.0,
                bezelBend: 11.0,
                bezelZoom: 1.06,
                bezelSplit: 0.25,
                bezelShine: dark ? 0.78 : 0.68
            };
        case "frosted":
            return {
                textured: true,
                refract: 34.0,
                dispersion: 0.12,
                magnify: 0.04,
                bevel: 48.0,
                blurCenter: 0.35,
                blurEdge: 2.0,
                saturation: dark ? 1.22 : 1.16,
                frost: dark ? 0.10 : 0.22,
                frostBlur: 12.0,
                frostMix: 0.94,
                bezelDepth: 0.0,
                bezelBend: 0.0,
                bezelZoom: 1.0,
                bezelSplit: 0.0,
                bezelShine: 0.0
            };
        case "tinted":
            return {
                textured: false,
                refract: 28.0,
                dispersion: 0.10,
                magnify: 0.06,
                bevel: 48.0,
                blurCenter: 0.25,
                blurEdge: 1.6,
                saturation: 1.12,
                frost: dark ? 0.28 : 0.35,
                frostBlur: 0.0,
                frostMix: 1.0,
                bezelDepth: 0.0,
                bezelBend: 0.0,
                bezelZoom: 1.0,
                bezelSplit: 0.0,
                bezelShine: 0.0
            };
        case "clear":
        default:
            return {
                textured: true,
                refract: 40.0,
                dispersion: 0.18,
                magnify: 0.12,
                bevel: 54.0,
                blurCenter: 0.25,
                blurEdge: 2.0,
                saturation: dark ? 1.18 : 1.12,
                frost: dark ? 0.02 : 0.07,
                frostBlur: 0.0,
                frostMix: 1.0,
                bezelDepth: 0.0,
                bezelBend: 0.0,
                bezelZoom: 1.0,
                bezelSplit: 0.0,
                bezelShine: 0.0
            };
        }
    }
}
