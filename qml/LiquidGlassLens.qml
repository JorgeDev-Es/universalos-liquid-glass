import QtQuick

/**
 * True pixel-refracting Liquid Glass Lens powered by UniversalOS's professional
 * liquid_glass.frag shader.
 *
 * Ideal for draggable lenses, switch/slider thumbs, and floating magnifying pills.
 * Backward-compatible with all previous LiquidGlassLens properties while exposing
 * the full Clear / Bezel / Frosted / Tinted mode system and gel physics.
 */
LiquidGlassSurface {
    id: lens

    // Backward-compatible source properties
    property Item sourceItem: null
    property ShaderEffectSource sourceEffect: null
    property Item sourceCoordinateItem: sourceItem ?? (sourceEffect ? sourceEffect.sourceItem : null)
    property bool live: true
    property real syncKey: 0
    property real specularWidth: 1.6

    backdropSource: sourceItem
    backdropEffect: sourceEffect
    backdropItem: sourceCoordinateItem
    backdropLive: live
    backdropSync: syncKey

    // Clear magnifying lens defaults (dynamic shadow padding inherited from LiquidGlassSurface)
    mode: "clear"
    radius: Math.min(width, height) * 0.5
    interactive: false
    shadowEnabled: true

    magnify: optics?.magnify ?? 0.16
    rimWidth: Math.max(0.5, specularWidth * 0.65)
    frost: tintColor.a > 0.001 && tintColor.a < 0.999 ? tintColor.a * 0.40 : 0.03
    shadow: shadowEnabled ? 0.14 : 0.0
    shadowSoft: 20.0
    shadowOffset: 8.0

    readonly property bool active: lens.hasBackdrop && lens.width > 1 && lens.height > 1
}
