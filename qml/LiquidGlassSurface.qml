import QtQuick
import "SpringPhysics.js" as Physics

/**
 * UniversalOS Professional Liquid Glass Surface.
 *
 * Ports the full quickshell-demo optical shader & damped spring physics into a
 * layout-friendly QML component that works identically in two regimes:
 *   1. True pixel-bending backdrop refraction when `backdropSource` / `backdropEffect`
 *      is supplied (Qt apps, lock screen, sliders/switches).
 *   2. Compositor-translucent optical glass over Wayland / Hyprland live blur when
 *      no in-process backdrop is supplied (shell panels, docks, menus).
 *
 * Layout dimensions (`width` x `height`) match the exact glass body; shadows, gel
 * swell, and metaball droplets extend smoothly outward without shifting layouts.
 *
 * Default appearance: Editorial Light theme with "clear" optical mode.
 */
Item {
    id: root

    // =========================================================================
    // 1. MODE & THEME (Editorial Light + Clear by default)
    // =========================================================================
    property string mode: LiquidGlassTheme.defaultMode   // "clear" | "bezel" | "frosted" | "tinted"
    property bool darkMode: LiquidGlassTheme.darkMode
    property string themePreset: ""                      // optional: "editorial-light" | "editorial-dark" | "aurora" | "prism"

    readonly property var _palette: LiquidGlassTheme.paletteFor(root.darkMode, root.themePreset)
    readonly property var _preset: LiquidGlassTheme.modePreset(root.mode, root.darkMode)

    // Optional optics preset map (backward-compatible with existing shell callers and custom tuning)
    property var optics: null

    // =========================================================================
    // 2. BACKDROP SOURCE (optional — enables true pixel refraction)
    // =========================================================================
    property Item backdropSource: null
    property ShaderEffectSource backdropEffect: null
    property Item backdropItem: backdropSource ?? (backdropEffect ? backdropEffect.sourceItem : null)
    property bool backdropLive: true
    property real backdropSync: 0

    // Optional explicit offset in backdropItem coordinates (avoids mapToItem when already known)
    property bool useExplicitOffset: false
    property real sourceOffsetX: 0
    property real sourceOffsetY: 0

    // =========================================================================
    // 3. GEOMETRY & OVERFLOW PADDING
    // =========================================================================
    property real radius: 26
    // Per-corner radii in (topLeft, topRight, bottomRight, bottomLeft) order
    property vector4d corners: Qt.vector4d(radius, radius, radius, radius)
    // Backward-compatible alias (x: TR, y: BR, z: TL, w: BL -> mapped to TL, TR, BR, BL if customized)
    property vector4d cornerRadii: Qt.vector4d(radius, radius, radius, radius)
    property bool _useLegacyCornerRadii: false
    onCornerRadiiChanged: {
        _useLegacyCornerRadii = true;
        scheduleCompositorSync();
    }

    // Free edges: x: left, y: top, z: right, w: bottom (1 = free rim, 0 = docked flush)
    property vector4d freeEdges: Qt.vector4d(1, 1, 1, 1)

    // Outward canvas padding for drop shadow, hover wobble, and droplet budding (logical px)
    readonly property real _shadowReachX: shadowEnabled ? Math.min(64, Math.ceil(shadowSoft * 1.5 + 4)) : 4
    readonly property real _shadowReachTop: shadowEnabled ? Math.min(64, Math.ceil(shadowSoft * 1.4 + Math.max(0, -shadowOffset) + 4)) : 4
    readonly property real _shadowReachBottom: shadowEnabled ? Math.min(72, Math.ceil(shadowSoft * 1.5 + Math.max(0, shadowOffset) + 4)) : 4
    property real padX: dropletEnabled ? Math.max(54, _shadowReachX) : (shadowEnabled ? _shadowReachX : (hoverWobble ? 14 : 4))
    property real padTop: dropletEnabled ? Math.max(36, _shadowReachTop) : (shadowEnabled ? _shadowReachTop : (hoverWobble ? 12 : 4))
    property real padBottom: dropletEnabled ? Math.max(54, _shadowReachBottom) : (shadowEnabled ? _shadowReachBottom : (hoverWobble ? 14 : 4))

    // Optional explicit design unit override (0 = auto-clamped from size)
    property real designUnit: 0

    // =========================================================================
    // 4. OPTICS & REFRACTION (fully customizable like quickshell-demo)
    // =========================================================================
    property bool textured: optics?.textured !== undefined ? optics.textured : _preset.textured
    property real refract: optics?.refract ?? optics?.refraction ?? _preset.refract
    property real refraction: -1     // backward-compatible alias (>= 0 overrides refract)
    property bool invert: false      // true = concave lens bend
    property real magnify: optics?.magnify ?? _preset.magnify
    property real dispersion: optics?.dispersion ?? optics?.chroma ?? _preset.dispersion
    property real chroma: -1         // backward-compatible alias (>= 0 overrides dispersion)
    property real blurCenter: optics?.blurCenter ?? _preset.blurCenter
    property real blurEdge: optics?.blurEdge ?? _preset.blurEdge
    property real blurShift: optics?.blurShift ?? 0.0
    property real saturation: optics?.saturation ?? _preset.saturation
    property real bendCurve: optics?.bendCurve ?? 1.6
    property real edgeBand: optics?.edgeBand ?? 0.35
    property real bevel: optics?.bevel !== undefined ? (optics.bevel <= 1.0 ? 32.0 + optics.bevel * 40.0 : optics.bevel) : _preset.bevel
    property real band: optics?.band ?? 0.0

    // Frost
    property real frost: optics?.frost ?? _preset.frost
    property real frostBlur: optics?.frostBlur ?? optics?.blur ?? _preset.frostBlur
    property real blur: -1           // backward-compatible alias (>= 0 overrides frostBlur)
    property real frostMix: optics?.frostMix ?? _preset.frostMix
    property real frostEdge: optics?.frostEdge ?? 1.0

    // Bezel (Glisse 7-tap spectral optics)
    property real bezelDepth: optics?.bezelDepth ?? _preset.bezelDepth
    property real bezelBend: optics?.bezelBend ?? _preset.bezelBend
    property real bezelZoom: optics?.bezelZoom ?? _preset.bezelZoom
    property real bezelSplit: optics?.bezelSplit ?? _preset.bezelSplit
    property real bezelShine: optics?.bezelShine ?? _preset.bezelShine

    // =========================================================================
    // 5. LIGHTING, MATERIAL & SHADOWS
    // =========================================================================
    property real strength: optics?.strength ?? 1.0
    property real lensStrength: -1   // backward-compatible alias (>= 0 overrides strength)
    property real rim: optics?.rim ?? optics?.specular ?? _palette.rim
    property real specular: -1       // backward-compatible alias (>= 0 overrides rim)
    property real caustic: optics?.caustic ?? _palette.caustic
    property real inner: optics?.inner ?? _palette.inner
    property real topRefl: optics?.topRefl ?? _palette.topRefl
    property real topBase: optics?.topBase ?? (darkMode ? 0.02 : 0.0)
    property real rimWidth: optics?.rimWidth ?? (optics?.specularWidth ? optics.specularWidth * 0.55 : 1.0)
    property real fresnel: optics?.fresnel ?? 0.025
    property real lightMix: optics?.lightMix ?? 0.72
    // In radians (quickshell-demo uses -0.78 rad; values with |angle| > 6.3 are treated as degrees)
    property real lightAngle: optics?.lightAngle ?? -0.78
    property real bounceBackDim: 0.75
    property real bounceStrength: 0.85

    // Shadow
    property bool shadowEnabled: true
    property real shadow: shadowEnabled ? (optics?.shadow ?? _palette.shadow) : 0.0
    property real shadowSoft: optics?.shadowSoft ?? 18.0
    property real shadowOffset: optics?.shadowOffset ?? 8.0
    property bool shadowFlush: false
    // Backward-compatible shadow props
    property real shadowBlur: 28
    property color shadowColor: "#7a000000"

    // Colors & Compositor translucency
    property color color: Qt.rgba(Qt.color(_palette.tint).r, Qt.color(_palette.tint).g, Qt.color(_palette.tint).b, _palette.glassAlpha)
    property color surfaceColor: _palette.surface
    property color tintColor: Qt.rgba(color.r, color.g, color.b, 1.0)
    property color borderColor: _palette.borderColor
    property real borderWidth: optics?.borderWidth ?? _palette.borderWidth
    property real borderAlpha: optics?.borderAlpha ?? _palette.borderAlpha
    property color outlineColor: _palette.outlineColor
    property real outlineAlpha: optics?.outlineAlpha ?? _palette.outlineAlpha
    property real outlineWidth: optics?.outlineWidth ?? _palette.outlineWidth
    property real edgeClear: 0.22
    property color prismColor: _palette.prismColor
    property real prismStrength: _palette.prismStrength
    property real glassAlpha: color.a < 0.999 ? color.a : _palette.glassAlpha
    property real minCompositorAlpha: 0.16

    // Backward-compatible visual aliases
    property color rimColor: "transparent"
    property color chromaColor: "transparent"
    property color counterColor: "#f0abfc"
    property color depthColor: surfaceColor
    property real curvature: 4.0
    property real ior: 1.5
    property bool glassEnabled: true

    // =========================================================================
    // 5b. OPTIONAL HYPRLAND COMPOSITOR PLUGIN BRIDGE (opt-in; off by default)
    // =========================================================================
    property bool useCompositorPlugin: false
    property string compositorId: ""
    property string compositorLayer: "top"       // "top" | "bottom"
    property string compositorMonitor: ""
    property real compositorX: 0
    property real compositorY: 0
    property real compositorScale: 1.0
    property string _lastCompositorId: ""
    property bool _compositorSyncQueued: false
    readonly property bool compositorActive: root.useCompositorPlugin
        && root.glassEnabled
        && !root.hasBackdrop
        && LiquidGlassCompositor.available
        && root.compositorId.length > 0

    readonly property real _effRefract: (refraction >= 0 ? refraction : refract) * (invert ? -1.0 : 1.0)
    readonly property real _effDispersion: chroma >= 0 ? chroma : dispersion
    readonly property real _effFrostBlur: blur >= 0 ? blur : frostBlur
    readonly property real _effStrength: lensStrength >= 0 ? lensStrength : strength
    readonly property real _effRim: specular >= 0 ? specular : rim
    readonly property color _effBorderColor: rimColor.a > 0.001 ? rimColor : borderColor
    readonly property color _effPrismColor: chromaColor.a > 0.001 ? chromaColor : prismColor

    // =========================================================================
    // 6. INTERACTION, PHYSICS & DROPLET ANIMATIONS
    // =========================================================================
    property bool interactive: true          // non-blocking pointer-aimed rim light
    property bool hoverWobble: false         // spring swell on hover
    property bool pullEnabled: false         // rubber-band gel pull & stretch
    property bool dropletEnabled: false      // gooey droplet budding on hover or via dropletAmount
    property real dropletAngle: 0.0          // radians: 0=right, PI/2=down, PI=left, -PI/2=up
    property real dropletAmount: -1.0        // >= 0 overrides hover-driven droplet target (0..1)
    property real dropletSizeRatio: 0.34     // droplet radius relative to min(w,h)
    property bool draggable: false           // drag item freely inside parent
    property bool clickable: false           // accept click & emit clicked()

    // External metaball overrides (in design units)
    property vector4d extraDrop: Qt.vector4d(0, 0, 0, 0)
    property vector4d extraDrop1: Qt.vector4d(0, 0, 0, 0)
    property vector4d extraBlob: Qt.vector4d(0, 0, 0, 0)
    property vector4d extraBlobShape: Qt.vector4d(0, 0, 0, 0)
    property vector4d near0: Qt.vector4d(0, 0, 0, 0)
    property vector4d nearShape0: Qt.vector4d(0, 0, 0, 0)

    signal clicked()

    // =========================================================================
    // INTERNAL STATE & SPRING PHYSICS
    // =========================================================================
    readonly property bool hasBackdrop: root.glassEnabled && (root.backdropEffect !== null || root.backdropSource !== null)
    readonly property bool _pointerControlsActive: root.interactive && (root.clickable || root.draggable || root.pullEnabled)
    readonly property real _normLightAngle: Math.abs(root.lightAngle) > 6.3 ? (root.lightAngle * Math.PI / 180.0) : root.lightAngle
    readonly property real dpr: (Screen.devicePixelRatio && Screen.devicePixelRatio > 0) ? Screen.devicePixelRatio : 1.0
    readonly property real _minDim: Math.max(Math.min(root.width, root.height), 1.0)
    readonly property real unit: root.designUnit > 0
        ? root.designUnit
        : Math.max(0.28, Math.min(1.35, root._minDim / 120.0))

    property var _hx: ({ x: 0, v: 0 })
    property var _hy: ({ x: 0, v: 0 })
    property var _press: ({ x: 0, v: 0 })
    property var _drop: ({ x: 0, v: 0 })
    property var _pullX: ({ x: 0, v: 0 })
    property var _pullY: ({ x: 0, v: 0 })
    property var _glowAmt: ({ x: 0, v: 0 })
    property var _glowSpread: ({ x: 0, v: 0 })
    property var _lightAmt: ({ x: 0, v: 0 })

    property bool _hovered: false
    property bool _pressed: false
    property real _pressLocalX: 0
    property real _pressLocalY: 0
    property real _glowHoldTimer: 0
    property real _dropPulseTimer: 0
    property real _dragStartX: 0
    property real _dragStartY: 0
    property real _itemStartX: 0
    property real _itemStartY: 0

    property real _animSwellW: 0
    property real _animSwellH: 0
    property real _animDropT: 0
    property real _animPullX: 0
    property real _animPullY: 0
    property real _animGlowAmt: 0
    property real _animGlowR: 80
    property real _animLightAmt: 0
    property real _animLightAngle: _normLightAngle
    property real _targetLightAngle: _normLightAngle
    property real _animScaleX: 1.0
    property real _animScaleY: 1.0

    on_NormLightAngleChanged: {
        _targetLightAngle = _normLightAngle;
        if (!_hovered && Math.abs(_targetLightAngle - _animLightAngle) > 0.002)
            physicsAnim.running = true;
    }

    function triggerGlow(lx, ly) {
        _pressLocalX = (lx !== undefined) ? lx : 0;
        _pressLocalY = (ly !== undefined) ? ly : 0;
        _glowHoldTimer = Physics.GLOW.hold;
        _glowAmt.x = Math.min(Physics.GLOW.stack * Physics.GLOW.amount, _glowAmt.x + Physics.GLOW.amount);
        _glowSpread.x = 0;
        physicsAnim.running = true;
    }

    function triggerDropletPulse(durationSec) {
        _dropPulseTimer = (durationSec !== undefined) ? durationSec : 0.45;
        physicsAnim.running = true;
    }

    on_HoveredChanged: {
        if (hoverWobble || dropletEnabled) physicsAnim.running = true;
    }
    on_PressedChanged: {
        if (hoverWobble || dropletEnabled || pullEnabled || clickable) physicsAnim.running = true;
    }
    onDropletAmountChanged: {
        if (dropletEnabled || dropletAmount >= 0) physicsAnim.running = true;
    }

    FrameAnimation {
        id: physicsAnim
        running: false
        onTriggered: {
            var dt = frameTime;
            var moving = false;

            var targetW = (root.hoverWobble && root._hovered) ? 7.0 : 0.0;
            var targetH = (root.hoverWobble && root._hovered) ? 5.0 : 0.0;
            if (root._pressed) {
                targetW += 4.0;
                targetH += 3.0;
            }
            if (Physics.stepSpring(root._hx, targetW, Physics.SPRINGS.hoverX, dt)) moving = true;
            if (Physics.stepSpring(root._hy, targetH, Physics.SPRINGS.hoverY, dt)) moving = true;
            if (Physics.stepSpring(root._press, root._pressed ? 1.0 : 0.0, Physics.SPRINGS.press, dt)) moving = true;

            // Droplet separation spring (hover, explicit dropletAmount, or transient pulse)
            var dropTarget = 0.0;
            if (root._dropPulseTimer > 0) {
                root._dropPulseTimer = Math.max(0, root._dropPulseTimer - dt);
                dropTarget = 1.0;
                moving = true;
            } else if (root.dropletAmount >= 0.0) {
                dropTarget = Physics.clamp(root.dropletAmount, 0.0, 1.2);
            } else if (root.dropletEnabled && root._hovered && !root._pressed) {
                dropTarget = 1.0;
            }
            var dropSpring = dropTarget > root._drop.x ? Physics.SPRINGS.dropletOut : Physics.SPRINGS.dropletIn;
            if (Physics.stepSpring(root._drop, dropTarget, dropSpring, dt)) moving = true;

            // Rubber-band pull release spring
            if (!root._pressed || root.draggable) {
                if (Physics.stepSpring(root._pullX, 0.0, Physics.SPRINGS.press, dt)) moving = true;
                if (Physics.stepSpring(root._pullY, 0.0, Physics.SPRINGS.press, dt)) moving = true;
            } else if (root.pullEnabled) {
                moving = true;
            }

            // Glow hold & fade
            if (root._glowHoldTimer > 0) {
                root._glowHoldTimer = Math.max(0, root._glowHoldTimer - dt);
                moving = true;
            } else {
                if (Physics.stepSpring(root._glowAmt, 0.0, { omega: Physics.GLOW.fadeSpeed, zeta: 1.0 }, dt)) moving = true;
            }
            if (Physics.stepSpring(root._glowSpread, root._glowHoldTimer > 0 ? 0.0 : 1.0, { omega: Physics.GLOW.spreadSpeed, zeta: 1.0 }, dt)) moving = true;

            // Pointer white light
            if (Physics.stepSpring(root._lightAmt, root._pressed ? 0.22 : 0.0, Physics.SPRINGS.press, dt)) moving = true;

            // Smooth shortest-arc light angle interpolation (prevents abrupt rim flicker across child items)
            var da = Math.atan2(
                Math.sin(root._targetLightAngle - root._animLightAngle),
                Math.cos(root._targetLightAngle - root._animLightAngle)
            );
            if (Math.abs(da) > 0.002) {
                root._animLightAngle += da * Math.min(1.0, dt * 12.0);
                moving = true;
            } else {
                root._animLightAngle = root._targetLightAngle;
            }

            root._animSwellW = root._hx.x;
            root._animSwellH = root._hy.x;
            root._animDropT = Physics.clamp(root._drop.x, 0.0, 1.3);
            root._animPullX = root._pullX.x;
            root._animPullY = root._pullY.x;
            root._animGlowAmt = root._glowAmt.x;
            root._animGlowR = (Physics.GLOW.reach + root._glowSpread.x * Physics.GLOW.spread) * (root._minDim / root.unit);
            root._animLightAmt = root._lightAmt.x;

            // Gel stretch from pull
            var stretchX = 1.0 + Physics.clamp(Math.abs(root._animPullX) * Physics.PULL.stretch / Math.max(root.width, 1), 0, Physics.PULL.stretchMax);
            var stretchY = 1.0 + Physics.clamp(Math.abs(root._animPullY) * Physics.PULL.stretch / Math.max(root.height, 1), 0, Physics.PULL.stretchMax);
            root._animScaleX = stretchX / Math.sqrt(stretchY);
            root._animScaleY = stretchY / Math.sqrt(stretchX);

            if (root.hasBackdrop) root.updateBackRect();
            if (root.compositorActive) root.syncCompositorSurface();
            if (!moving) running = false;
        }
    }

    // =========================================================================
    // BACKDROP CAPTURE (mipmapped) & SCENE COORDINATE TRACKING
    // =========================================================================
    ShaderEffectSource {
        id: internalBackdrop
        visible: false
        sourceItem: (root.backdropEffect === null && root.hasBackdrop) ? root.backdropSource : null
        live: root.backdropLive
        mipmap: true
        smooth: true
        hideSource: false
    }

    // 1x1 transparent PNG fallback so sampler2D uBack is always valid in Qt RHI
    Image {
        id: fallbackTexture
        visible: false
        width: 1
        height: 1
        source: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    }

    readonly property var effectiveBackdrop: root.hasBackdrop
        ? (root.backdropEffect ?? internalBackdrop)
        : fallbackTexture

    property real _backX: 0
    property real _backY: 0
    property int _coordRev: 0

    function syncPosition() {
        _coordRev++;
        updateBackRect();
    }

    function updateBackRect() {
        if (!root.hasBackdrop || !root.backdropItem)
            return;
        if (root.useExplicitOffset) {
            _backX = root.sourceOffsetX - root.padX;
            _backY = root.sourceOffsetY - root.padTop;
            return;
        }
        var pt = effect.mapToItem(root.backdropItem, 0, 0);
        _backX = pt.x;
        _backY = pt.y;
    }

    function scheduleCompositorSync() {
        if (root._compositorSyncQueued || !root.compositorId || root.compositorId.length === 0)
            return;
        root._compositorSyncQueued = true;
        Qt.callLater(function() {
            root._compositorSyncQueued = false;
            root.syncCompositorSurface();
        });
    }

    function _resolvedCornersPx() {
        var hx = Math.max(root.width * 0.5, 1.0);
        var hy = Math.max(root.height * 0.5, 1.0);
        var maxR = Math.max(0, Math.min(hx, hy) - 0.5);
        if (root._useLegacyCornerRadii) {
            // Legacy order: x=TR, y=BR, z=TL, w=BL -> convert to TL, TR, BR, BL
            return Qt.vector4d(
                Math.min(root.cornerRadii.z, maxR),
                Math.min(root.cornerRadii.x, maxR),
                Math.min(root.cornerRadii.y, maxR),
                Math.min(root.cornerRadii.w, maxR)
            );
        }
        return Qt.vector4d(
            Math.min(root.corners.x, maxR),
            Math.min(root.corners.y, maxR),
            Math.min(root.corners.z, maxR),
            Math.min(root.corners.w, maxR)
        );
    }

    onCompositorIdChanged: {
        if (root._lastCompositorId.length > 0 && root._lastCompositorId !== root.compositorId && LiquidGlassCompositor.available) {
            LiquidGlassCompositor.removeSurface(root._lastCompositorId);
        }
        root._lastCompositorId = root.compositorId;
        syncCompositorSurface();
    }

    function syncCompositorSurface() {
        if (!root.compositorId || root.compositorId.length === 0)
            return;
        if (!root.compositorActive || !root.visible || root.width <= 0.5 || root.height <= 0.5) {
            LiquidGlassCompositor.removeSurface(root.compositorId);
            return;
        }
        root._lastCompositorId = root.compositorId;
        var sc = Math.max(root.compositorScale, 0.01);
        var u = root.unit;
        var cPx = root._resolvedCornersPx();
        var dropVec = root._animDropT > 0.001
            ? Qt.vector4d(
                (root._dropDirX * (root._dropExtent + 12.0) * root._animDropT) / u,
                (root._dropDirY * (root._dropExtent + 12.0) * root._animDropT) / u,
                (root._dropRadiusPx * Math.min(1.0, root._animDropT * 1.15)) / u,
                (14.0 * Math.max(0.05, 1.0 - root._animDropT * 0.65)) / u
              )
            : root.extraDrop;
        var glowVec = Qt.vector4d(root._pressLocalX, root._pressLocalY, root._animGlowR, root._animGlowAmt);
        var params = {
            refract: root._effRefract,
            magnify: root.magnify,
            dispersion: root._effDispersion,
            bevel: root.bevel,
            bendCurve: root.bendCurve,
            edgeBand: root.edgeBand,
            saturation: root.saturation,
            blurCenter: root.blurCenter,
            blurEdge: root.blurEdge,
            blurShift: root.blurShift,
            frost: root.frost,
            frostBlur: root._effFrostBlur,
            frostMix: root.frostMix,
            frostEdge: root.frostEdge,
            bezelDepth: root.bezelDepth,
            bezelBend: root.bezelBend,
            bezelZoom: root.bezelZoom,
            bezelSplit: root.bezelSplit,
            bezelShine: root.bezelShine,
            rim: root._effRim * root._effStrength,
            rimWidth: root.rimWidth,
            fresnel: root.fresnel,
            lightMix: root.lightMix,
            lightAngle: root._animLightAngle,
            caustic: root.caustic * root._effStrength,
            inner: root.inner * root._effStrength,
            topRefl: root.topRefl * root._effStrength,
            topBase: root.topBase * root._effStrength,
            shadow: root.shadow * root._effStrength,
            shadowSoft: root.shadowSoft,
            shadowOffset: root.shadowOffset,
            borderWidth: root.borderWidth,
            borderAlpha: root.borderAlpha,
            outlineWidth: root.outlineWidth,
            outlineAlpha: root.outlineAlpha
        };
        LiquidGlassCompositor.upsertSurface(
            root.compositorId,
            root.compositorMonitor,
            root.compositorLayer,
            root.compositorX,
            root.compositorY,
            (root.width + root._animSwellW) * sc,
            (root.height + root._animSwellH) * sc,
            Qt.vector4d(cPx.x * sc, cPx.y * sc, cPx.z * sc, cPx.w * sc),
            root.opacity,
            u * sc,
            root.darkMode,
            root.textured,
            params,
            dropVec,
            glowVec,
            root.tintColor,
            root.surfaceColor
        );
    }

    onXChanged: updateBackRect()
    onYChanged: updateBackRect()
    onScaleChanged: updateBackRect()
    onWidthChanged: { updateBackRect(); syncCompositorSurface(); }
    onHeightChanged: { updateBackRect(); syncCompositorSurface(); }
    onVisibleChanged: { if (visible) updateBackRect(); syncCompositorSurface(); }
    onOpacityChanged: syncCompositorSurface()
    onCompositorActiveChanged: syncCompositorSurface()
    onCompositorXChanged: syncCompositorSurface()
    onCompositorYChanged: syncCompositorSurface()
    onCompositorScaleChanged: syncCompositorSurface()
    onCompositorMonitorChanged: syncCompositorSurface()
    onCompositorLayerChanged: syncCompositorSurface()
    onGlassEnabledChanged: scheduleCompositorSync()
    onDarkModeChanged: scheduleCompositorSync()
    onModeChanged: scheduleCompositorSync()
    onOpticsChanged: scheduleCompositorSync()
    onRadiusChanged: scheduleCompositorSync()
    onCornersChanged: scheduleCompositorSync()
    onDesignUnitChanged: scheduleCompositorSync()
    onTexturedChanged: scheduleCompositorSync()
    onRefractChanged: scheduleCompositorSync()
    onRefractionChanged: scheduleCompositorSync()
    onInvertChanged: scheduleCompositorSync()
    onMagnifyChanged: scheduleCompositorSync()
    onDispersionChanged: scheduleCompositorSync()
    onChromaChanged: scheduleCompositorSync()
    onBlurCenterChanged: scheduleCompositorSync()
    onBlurEdgeChanged: scheduleCompositorSync()
    onBlurShiftChanged: scheduleCompositorSync()
    onSaturationChanged: scheduleCompositorSync()
    onBendCurveChanged: scheduleCompositorSync()
    onEdgeBandChanged: scheduleCompositorSync()
    onBevelChanged: scheduleCompositorSync()
    onFrostChanged: scheduleCompositorSync()
    onFrostBlurChanged: scheduleCompositorSync()
    onBlurChanged: scheduleCompositorSync()
    onFrostMixChanged: scheduleCompositorSync()
    onFrostEdgeChanged: scheduleCompositorSync()
    onBezelDepthChanged: scheduleCompositorSync()
    onBezelBendChanged: scheduleCompositorSync()
    onBezelZoomChanged: scheduleCompositorSync()
    onBezelSplitChanged: scheduleCompositorSync()
    onBezelShineChanged: scheduleCompositorSync()
    onStrengthChanged: scheduleCompositorSync()
    onLensStrengthChanged: scheduleCompositorSync()
    onRimChanged: scheduleCompositorSync()
    onSpecularChanged: scheduleCompositorSync()
    onRimWidthChanged: scheduleCompositorSync()
    onFresnelChanged: scheduleCompositorSync()
    onLightMixChanged: scheduleCompositorSync()
    onLightAngleChanged: scheduleCompositorSync()
    onCausticChanged: scheduleCompositorSync()
    onInnerChanged: scheduleCompositorSync()
    onTopReflChanged: scheduleCompositorSync()
    onTopBaseChanged: scheduleCompositorSync()
    onShadowEnabledChanged: scheduleCompositorSync()
    onShadowChanged: scheduleCompositorSync()
    onShadowSoftChanged: scheduleCompositorSync()
    onShadowOffsetChanged: scheduleCompositorSync()
    onTintColorChanged: scheduleCompositorSync()
    onSurfaceColorChanged: scheduleCompositorSync()
    onBorderWidthChanged: scheduleCompositorSync()
    onBorderAlphaChanged: scheduleCompositorSync()
    onOutlineWidthChanged: scheduleCompositorSync()
    onOutlineAlphaChanged: scheduleCompositorSync()
    onExtraDropChanged: scheduleCompositorSync()
    onBackdropSyncChanged: updateBackRect()
    onSourceOffsetXChanged: if (useExplicitOffset) updateBackRect()
    onSourceOffsetYChanged: if (useExplicitOffset) updateBackRect()
    onBackdropEffectChanged: updateBackRect()
    onBackdropItemChanged: updateBackRect()
    onPadXChanged: updateBackRect()
    onPadTopChanged: updateBackRect()
    Component.onCompleted: { updateBackRect(); syncCompositorSurface(); }
    Component.onDestruction: {
        if (root.compositorId && root.compositorId.length > 0 && LiquidGlassCompositor.available) {
            LiquidGlassCompositor.removeSurface(root.compositorId);
        }
    }

    Connections {
        target: root.backdropItem
        enabled: root.hasBackdrop && !root.useExplicitOffset
        function onWidthChanged() { Qt.callLater(root.updateBackRect); }
        function onHeightChanged() { Qt.callLater(root.updateBackRect); }
    }

    Connections {
        target: root.parent
        enabled: root.hasBackdrop && !root.useExplicitOffset
        function onXChanged() { Qt.callLater(root.updateBackRect); }
        function onYChanged() { Qt.callLater(root.updateBackRect); }
        function onWidthChanged() { Qt.callLater(root.updateBackRect); }
        function onHeightChanged() { Qt.callLater(root.updateBackRect); }
    }

    transform: [
        Translate { x: root._animPullX; y: root._animPullY },
        Scale {
            origin.x: root.width / 2
            origin.y: root.height / 2
            xScale: root._animScaleX
            yScale: root._animScaleY
        }
    ]

    // Resolved clamped corners in design units (tl, tr, br, bl)
    readonly property vector4d _resolvedCorners: {
        const c = root._resolvedCornersPx();
        const u = root.unit;
        return Qt.vector4d(c.x / u, c.y / u, c.z / u, c.w / u);
    }

    readonly property real _effectiveBand: root.textured
        ? (root.bezelDepth > 0 ? root.bezelDepth / root.unit : root.band)
        : 0.0

    readonly property vector4d _resolvedFieldCorners: {
        const hx = Math.max(root.width * 0.5, 1.0);
        const hy = Math.max(root.height * 0.5, 1.0);
        const maxU = Math.max(0, (Math.min(hx, hy) - 0.5) / root.unit);
        const b = root._effectiveBand;
        const c = root._resolvedCorners;
        return Qt.vector4d(
            Math.min(Math.max(c.x, b), maxU),
            Math.min(Math.max(c.y, b), maxU),
            Math.min(Math.max(c.z, b), maxU),
            Math.min(Math.max(c.w, b), maxU)
        );
    }

    readonly property real _dropDirX: Math.cos(root.dropletAngle)
    readonly property real _dropDirY: Math.sin(root.dropletAngle)
    readonly property real _dropExtent: (Math.abs(_dropDirX) * root.width + Math.abs(_dropDirY) * root.height) * 0.5
    readonly property real _dropRadiusPx: root._minDim * root.dropletSizeRatio

    ShaderEffect {
        id: effect
        x: -root.padX
        y: -root.padTop
        width: root.width + root.padX * 2
        height: root.height + root.padTop + root.padBottom
        visible: root.glassEnabled && !root.compositorActive && root.width > 0.5 && root.height > 0.5
        blending: true
        smooth: true

        property variant uBack: root.effectiveBackdrop

        // Geometry
        property vector4d uSizeAndUnit: Qt.vector4d(
            width,
            height,
            root.unit,
            1.0 / (root.unit * root.dpr)
        )
        property vector4d uCenterAndHalf: Qt.vector4d(
            (root.padX + root.width * 0.5) / root.unit,
            (root.padTop + root.height * 0.5) / root.unit,
            Math.max((root.width + root._animSwellW) * 0.5 / root.unit, 0.5),
            Math.max((root.height + root._animSwellH) * 0.5 / root.unit, 0.5)
        )
        property vector4d uShapeParams: Qt.vector4d(
            Math.min(root.radius, root._minDim * 0.5) / root.unit,
            root.bevel,
            1.0 / root.unit,
            root._effectiveBand
        )
        property vector4d uCorners: root._resolvedCorners
        property vector4d uFieldCorners: root._resolvedFieldCorners
        property vector4d uBodyShift: root._animDropT > 0.001
            ? Qt.vector4d(
                (-root._dropDirX * root._animDropT * 8.0) / root.unit,
                (-root._dropDirY * root._animDropT * 8.0) / root.unit,
                0.0,
                0.0
              )
            : Qt.vector4d(0, 0, 0, 0)
        property vector4d uDrop: root._animDropT > 0.001
            ? Qt.vector4d(
                (root._dropDirX * (root._dropExtent + 12.0) * root._animDropT) / root.unit,
                (root._dropDirY * (root._dropExtent + 12.0) * root._animDropT) / root.unit,
                (root._dropRadiusPx * Math.min(1.0, root._animDropT * 1.15)) / root.unit,
                (14.0 * Math.max(0.05, 1.0 - root._animDropT * 0.65)) / root.unit
              )
            : root.extraDrop
        property vector4d uDrop1: root.extraDrop1
        property vector4d uBlob: root.extraBlob
        property vector4d uBlobShape: Qt.vector4d(
            root.extraBlobShape.x,
            root.extraBlobShape.y,
            root.dpr,
            0.0
        )

        // Optics & refraction
        property vector4d uOptics1: Qt.vector4d(
            root.textured ? 1.0 : 0.0,
            root._effRefract,
            root.magnify,
            root._effDispersion
        )
        property vector4d uOptics2: Qt.vector4d(
            root.blurCenter,
            root.blurEdge,
            root.blurShift + Math.max(-0.75, Math.min(1.0, Math.log2(Math.max((root.unit * root.dpr) / 2.27, 1e-3)))),
            root.saturation
        )
        property vector4d uFrostParams: Qt.vector4d(
            root.frost,
            root._effFrostBlur / root.unit,
            root.frostMix,
            root.frostEdge
        )
        property vector4d uBendParams: Qt.vector4d(
            root.bendCurve,
            root.edgeBand,
            0.0,
            root.bezelShine
        )
        property vector4d uBezel: Qt.vector4d(
            root.bezelDepth / root.unit,
            root.bezelBend / root.unit,
            root.bezelZoom,
            root.bezelSplit
        )

        // Lighting & material
        property vector4d uLight1: Qt.vector4d(
            root._effRim * root._effStrength,
            root.caustic * root._effStrength,
            root.inner * root._effStrength,
            root.topRefl * root._effStrength
        )
        property vector4d uLight2: Qt.vector4d(
            root.topBase * root._effStrength,
            root.rimWidth,
            root.fresnel,
            root.lightMix
        )
        property vector4d uLightDirAndGlow: Qt.vector4d(
            Math.cos(root._animLightAngle),
            Math.sin(root._animLightAngle),
            root.edgeClear,
            0.6
        )
        property vector4d uShadowParams: Qt.vector4d(
            root.shadow * root._effStrength,
            root.shadowSoft / root.unit,
            root.shadowOffset / root.unit,
            root.shadowFlush ? 1.0 : 0.0
        )
        property vector4d uSurface: Qt.vector4d(root.surfaceColor.r, root.surfaceColor.g, root.surfaceColor.b, 1.0)
        property vector4d uColor: Qt.vector4d(root.tintColor.r, root.tintColor.g, root.tintColor.b, 1.0)
        property vector4d uBorder: Qt.vector4d(root._effBorderColor.r, root._effBorderColor.g, root._effBorderColor.b, root.borderWidth / root.unit)
        property vector4d uOutline: Qt.vector4d(root.outlineColor.r, root.outlineColor.g, root.outlineColor.b, root.outlineAlpha)
        // uRoom = (0, 0) so drop shadows render cleanly around all 4 sides without clipping
        property vector4d uBorderAndOut: Qt.vector4d(root.borderAlpha, root.outlineWidth / root.unit, 0.0, 0.0)
        property vector4d uGlow: Qt.vector4d(root._pressLocalX, root._pressLocalY, root._animGlowR, root._animGlowAmt)
        property vector4d uLight: Qt.vector4d(root._pressLocalX, root._pressLocalY, 60.0, root._animLightAmt)

        // Bounce, edges & compositor mode
        property vector4d uBounceAndEdges: Qt.vector4d(root.bounceBackDim, root.bounceStrength, 0.0, 0.0)
        property vector4d uFreeEdges: root.freeEdges
        property vector4d uCompositor: Qt.vector4d(
            root.hasBackdrop ? 1.0 : 0.0,
            root.glassAlpha,
            root.minCompositorAlpha,
            root.darkMode ? 1.0 : 0.0
        )
        property vector4d uPrismColors: Qt.vector4d(
            root._effPrismColor.r,
            root._effPrismColor.g,
            root._effPrismColor.b,
            root.prismStrength
        )

        // Optional cohesion neighbor
        property vector4d uNear0: root.near0
        property vector4d uNearShape0: root.nearShape0

        // Scene mapping
        property vector4d uBackRect: Qt.vector4d(
            root._backX,
            root._backY,
            root.backdropItem ? Math.max(root.backdropItem.width, 1.0) : Math.max(width, 1.0),
            root.backdropItem ? Math.max(root.backdropItem.height, 1.0) : Math.max(height, 1.0)
        )

        fragmentShader: "qrc:/qt/qml/UniversalOS/LiquidGlass/shaders/liquid_glass.frag.qsb"
    }

    // Fallback when glassEnabled is false
    Rectangle {
        anchors.fill: parent
        visible: !root.glassEnabled
        radius: Math.min(root.radius, root._minDim * 0.5)
        color: root.color
    }

    // Content container aligned 1:1 with root's layout box
    Item {
        id: contentHost
        anchors.fill: parent
    }
    default property alias contentData: contentHost.data

    // Non-blocking HoverHandler: aims specular rim light & triggers hover wobble / droplet
    // WITHOUT stealing clicks from child or sibling interactive controls.
    HoverHandler {
        id: hoverHandler
        enabled: root.interactive && root.glassEnabled && !root._pointerControlsActive
        onHoveredChanged: {
            root._hovered = hovered;
            if (!hovered) {
                root._targetLightAngle = root._normLightAngle;
                physicsAnim.running = true;
            }
        }
        onPointChanged: {
            if (!hovered || root.width <= 1 || root.height <= 1) return;
            var dx = point.position.x - root.width * 0.5;
            var dy = point.position.y - root.height * 0.5;
            if (dx * dx + dy * dy > 4) {
                root._targetLightAngle = Math.atan2(dy, dx);
                physicsAnim.running = true;
            }
        }
    }

    // Full interactive MouseArea only when clickable, draggable, or pullEnabled
    MouseArea {
        id: pointerArea
        anchors.fill: parent
        enabled: root._pointerControlsActive && root.glassEnabled
        hoverEnabled: true
        cursorShape: root.draggable ? Qt.OpenHandCursor : Qt.PointingHandCursor

        onEntered: root._hovered = true
        onExited: {
            root._hovered = false;
            root._targetLightAngle = root._normLightAngle;
            physicsAnim.running = true;
        }
        onPositionChanged: function(mouse) {
            var cx = width * 0.5;
            var cy = height * 0.5;
            var dx = mouse.x - cx;
            var dy = mouse.y - cy;
            if (dx * dx + dy * dy > 4) {
                root._targetLightAngle = Math.atan2(dy, dx);
                physicsAnim.running = true;
            }
            var lx = (mouse.x - cx) / root.unit;
            var ly = (mouse.y - cy) / root.unit;

            if (root._pressed) {
                if (root.draggable && root.parent) {
                    var nx = root._itemStartX + (mouse.x + root.x - root._dragStartX);
                    var ny = root._itemStartY + (mouse.y + root.y - root._dragStartY);
                    root.x = Physics.clamp(nx, 0, Math.max(0, root.parent.width - root.width));
                    root.y = Physics.clamp(ny, 0, Math.max(0, root.parent.height - root.height));
                    root.updateBackRect();
                } else if (root.pullEnabled) {
                    var rawDx = (mouse.x + root.x) - root._dragStartX;
                    var rawDy = (mouse.y + root.y) - root._dragStartY;
                    var longer = Math.max(root.width, root.height);
                    var limit = longer <= Physics.PULL.smallUntil
                        ? Physics.PULL.smallReach + Physics.PULL.smallReachPerPx * longer
                        : Math.min(Physics.PULL.reachMax, Physics.PULL.reach + Physics.PULL.reachPerPx * longer);
                    root._pullX.x = Physics.rubberBand(rawDx, limit);
                    root._pullY.x = Physics.rubberBand(rawDy, limit);
                    root._pressLocalX = lx;
                    root._pressLocalY = ly;
                }
            }
        }
        onPressed: function(mouse) {
            root._pressed = true;
            root._dragStartX = mouse.x + root.x;
            root._dragStartY = mouse.y + root.y;
            root._itemStartX = root.x;
            root._itemStartY = root.y;
            var lx = (mouse.x - width * 0.5) / root.unit;
            var ly = (mouse.y - height * 0.5) / root.unit;
            root.triggerGlow(lx, ly);
            if (root.draggable) cursorShape = Qt.ClosedHandCursor;
        }
        onReleased: function(mouse) {
            root._pressed = false;
            if (root.draggable) cursorShape = Qt.OpenHandCursor;
            if (containsMouse) root.clicked();
        }
        onCanceled: {
            root._pressed = false;
            if (root.draggable) cursorShape = Qt.OpenHandCursor;
        }
    }
}
