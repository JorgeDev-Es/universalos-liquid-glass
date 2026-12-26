#version 440

// UniversalOS Professional Liquid Glass Fragment Shader
// Dual-mode optical shader:
//   1. Backdrop Refraction Mode (uCompositor.x > 0.5):
//      True pixel-bending refraction from mipmapped uBack with 32-tap golden-angle
//      Vogel spiral frost blur, 7-tap spectral bezel chromatic dispersion, 3-tap
//      clear chromatic dispersion, Rec.709 saturation, 3D height-map Fresnel, 3-band
//      inner bevel ambient occlusion, real backdrop color bounce, warm bottom caustic,
//      luminance-preserving press glow, pointer light, metaball droplet/blob fusion,
//      and double gamma-corrected drop shadow.
//   2. Compositor Translucent Mode (uCompositor.x <= 0.5):
//      Designed for Wayland layer-shell panels over Hyprland live blur. Preserves the
//      exact same fwidth-antialiased SDF, metaball droplets/blobs, 3D Fresnel, 3-band
//      inner bevel depth, directional studio+pointer rim light, prismatic edge glints,
//      warm caustic, bezel shine, and premultiplied alpha >= minCompositorAlpha.

layout(location = 0) in vec2 qt_TexCoord0;
layout(location = 0) out vec4 fragColor;

layout(binding = 1) uniform sampler2D uBack;

layout(std140, binding = 0) uniform buf {
    mat4 qt_Matrix;
    float qt_Opacity;

    // Geometry in design units (logical px / uUnit)
    vec4 uSizeAndUnit;     // xy: effect item logical px, z: uUnit, w: uDevicePx (1 / (unit * dpr))
    vec4 uCenterAndHalf;   // xy: uCenter, zw: uHalf
    vec4 uShapeParams;     // x: uRadius, y: uBevel, z: uCssPx (1 / unit), w: uBand
    vec4 uCorners;         // tl, tr, br, bl (design units)
    vec4 uFieldCorners;    // tl, tr, br, bl (design units, bezel-clamped)
    vec4 uBodyShift;       // xy: body offset (design units), zw: unused
    vec4 uDrop;            // xy: center, z: radius, w: smooth-min k (0 = disabled)
    vec4 uDrop1;           // xy: center, z: radius, w: smooth-min k (0 = disabled)
    vec4 uBlob;            // xy: center, zw: half size
    vec4 uBlobShape;       // x: radius, y: k (0 = disabled), z: dpr, w: unused

    // Optics & refraction
    vec4 uOptics1;         // x: uTextured, y: uRefract, z: uMag, w: uDisp
    vec4 uOptics2;         // x: uBlurCenter, y: uBlurEdge, z: uBlurShift, w: uSaturation
    vec4 uFrostParams;     // x: uFrost, y: uFrostBlur, z: uFrostMix, w: uFrostEdge
    vec4 uBendParams;      // x: uBendCurve, y: uEdgeBand, z: uBackSkip, w: uBezelShine
    vec4 uBezel;           // x: depth, y: bend, z: zoom, w: split

    // Lighting & material
    vec4 uLight1;          // x: uRim, y: uCaustic, z: uInner, w: uTopRefl
    vec4 uLight2;          // x: uTopBase, y: uRimWidth, z: uFresnel, w: uLightMix
    vec4 uLightDirAndGlow; // xy: uLightDir, z: uEdgeClear, w: uGlowBlob
    vec4 uShadowParams;    // x: uShadow, y: uShadowSoft, z: uShadowOffset, w: uShadowFlush
    vec4 uSurface;         // rgb: uSurface, w: unused
    vec4 uColor;           // rgb: uColor (tint), w: unused
    vec4 uBorder;          // rgb: uBorder, w: uBorderWidth (design units)
    vec4 uOutline;         // rgb: uOutline.rgb, w: uOutline.a
    vec4 uBorderAndOut;    // x: uBorderAlpha, y: uOutlineWidth, zw: uRoom (logical px)
    vec4 uGlow;            // xy: center, z: radius, w: amount
    vec4 uLight;           // xy: center, z: radius, w: white amount

    // Bounce, edges & compositor mode
    vec4 uBounceAndEdges;  // x: bounceBackDim, y: bounceStrength, zw: unused
    vec4 uFreeEdges;       // x: left, y: top, z: right, w: bottom (1 = free, 0 = docked)
    vec4 uCompositor;      // x: hasBackdrop (1/0), y: glassAlpha, z: minAlpha, w: darkMode (1/0)
    vec4 uPrismColors;     // rgb: primary prism accent (compositor mode), w: prismStrength

    // Single optional cohesion neighbor (scalar uniforms for clean Qt QML binding)
    vec4 uNear0;           // xy: center, zw: half
    vec4 uNearShape0;      // x: radius, y: fieldRadius, z: bridgeSoftness (0 = disabled), w: bevel

    // Background mapping for uBack (full-scene texture)
    vec4 uBackRect;        // xy: effect item top-left in scene px, zw: scene logical size
};

vec2 toUv(vec2 d) {
    vec2 q = d * uSizeAndUnit.z;
    vec2 scenePx = uBackRect.xy + q;
    return clamp(scenePx / max(uBackRect.zw, vec2(1.0)), vec2(0.0005), vec2(0.9995));
}

vec3 backdrop(vec2 st, float lod) {
    vec4 c = textureLod(uBack, st, max(lod - uBendParams.z, 0.0));
    return c.rgb + (1.0 - c.a) * uSurface.rgb;
}

vec3 frosted(vec2 p, float sigma) {
    float unitPx = uSizeAndUnit.z * max(uBlobShape.z, 1.0);
    float lod = max(log2(max(sigma * 0.8 * unitPx, 1.0)) - 0.5, 0.0);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < 32; i++) {
        float f = float(i) + 0.5;
        float r = sqrt(f / 32.0) * 2.5 * sigma;
        float a = f * 2.39996323;
        float w = exp(-0.5 * r * r / max(sigma * sigma, 1e-4));
        sum += backdrop(toUv(p + r * vec2(cos(a), sin(a))), lod) * w;
        total += w;
    }
    return sum / max(total, 1e-4);
}

vec3 bent(vec2 p, vec2 bend, float split, float lod) {
    return vec3(
        backdrop(toUv(p + bend * (1.0 + split)), lod).r,
        backdrop(toUv(p + bend), lod).g,
        backdrop(toUv(p + bend * (1.0 - split)), lod).b
    );
}

float roundRect(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float bodyRect(vec2 p, vec4 r) {
    float corner = p.x < 0.0
        ? (p.y < 0.0 ? r.x : r.w)
        : (p.y < 0.0 ? r.y : r.z);
    return roundRect(p, uCenterAndHalf.zw, corner);
}

float melt(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
    return mix(a, b, h) - k * h * (1.0 - h);
}

float bodyShape(vec2 p) {
    float body = bodyRect(p - uBodyShift.xy, uCorners);
    if (uDrop.z > 0.0 && uDrop.w > 0.0) {
        body = melt(length(p - uDrop.xy) - uDrop.z, body, max(uDrop.w, 1e-3));
    }
    if (uDrop1.z > 0.0 && uDrop1.w > 0.0) {
        body = melt(length(p - uDrop1.xy) - uDrop1.z, body, max(uDrop1.w, 1e-3));
    }
    return body;
}

float selfShape(vec2 p) {
    float s = bodyShape(p);
    if (uBlobShape.y <= 0.0) return s;
    return melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), s, max(uBlobShape.y, 1e-3));
}

float shape(vec2 p) {
    float s = selfShape(p);
    if (uNearShape0.z > 0.0) {
        float nb = roundRect(p - uNear0.xy, uNear0.zw, uNearShape0.x);
        s = melt(nb, s, max(uNearShape0.z, 1e-3));
    }
    return s;
}

float field(vec2 p) {
    float f = bodyRect(p - uBodyShift.xy, uFieldCorners);
    if (uBlobShape.y > 0.0) {
        f = melt(roundRect(p - uBlob.xy, uBlob.zw, uBlobShape.x), f, max(uBlobShape.y, 1e-3));
    }
    if (uNearShape0.z > 0.0) {
        float nb = roundRect(p - uNear0.xy, uNear0.zw, uNearShape0.y);
        f = melt(nb, f, max(uNearShape0.z, 1e-3));
    }
    return f;
}

float dim(float k) { return pow(clamp(k, 0.0, 1.0), 1.0 / 2.2); }
vec3 dim3(vec3 k) { return pow(clamp(k, 0.0, 1.0), vec3(1.0 / 2.2)); }

float height(vec2 p, float bevel) {
    float t = pow(clamp(-shape(p) / max(bevel, 1e-3), 0.0, 1.0), 1.0 / 1.4);
    return sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
}

void main() {
    vec2 uSize = uSizeAndUnit.xy;
    float uUnit = max(uSizeAndUnit.z, 1e-4);
    float uDevicePx = uSizeAndUnit.w;
    vec2 uCenter = uCenterAndHalf.xy;
    vec2 uHalf = max(uCenterAndHalf.zw, vec2(0.5));
    float uBevel = max(uShapeParams.y, 2.0);
    float uCssPx = max(uShapeParams.z, 1e-4);
    float uBand = uShapeParams.w;
    float dpr = max(uBlobShape.z, 1.0);

    bool hasBackdrop = uCompositor.x > 0.5;
    float glassAlphaCfg = uCompositor.y;
    float minCompAlpha = uCompositor.z;
    bool isDark = uCompositor.w > 0.5;

    vec2 px = qt_TexCoord0 * uSize;
    vec2 local = px / uUnit - uCenter;
    float dist = shape(local);

    float ny = local.y / uHalf.y;
    float nx = (local.x - uBodyShift.x) / uHalf.x;
    float ly = local.y;

    // Free-edge mask (suppresses rim/border on docked edges)
    float edgeMask = 1.0;
    float dockFade = 4.0 * uCssPx;
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.x + local.x), 1.0, uFreeEdges.x);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.y + local.y), 1.0, uFreeEdges.y);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.x - local.x), 1.0, uFreeEdges.z);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.y - local.y), 1.0, uFreeEdges.w);

    // Double drop shadow (gamma-corrected, smooth fade to effect canvas boundary)
    vec4 outsideCol = vec4(0.0);
    if (uShadowParams.x > 0.001) {
        float shadowSoft = max(uShadowParams.y, 1.0);
        float shadowOffset = uShadowParams.z;
        float vFade = smoothstep(-0.15, 0.9, ny) * 0.90 + 0.10;
        float outside = mix(smoothstep(-4.0, 14.0, dist), 1.0, uShadowParams.w);
        float nearSh = 1.0 - smoothstep(-6.0, shadowSoft, shape(local - vec2(0.0, shadowOffset)));
        float farSh = 1.0 - smoothstep(-10.0, shadowSoft * 1.5, shape(local - vec2(0.0, shadowOffset * 1.6)));
        vec2 uRoom = uBorderAndOut.zw;
        float border = min(
            min(px.x - uRoom.x, px.y - uRoom.y),
            min(uSize.x - px.x - uRoom.x, uSize.y - px.y - uRoom.y)
        );
        float sh = clamp((nearSh + farSh) * uShadowParams.x * vFade * outside, 0.0, 0.85)
                 * smoothstep(0.0, 14.0, border);
        outsideCol = vec4(0.0, 0.0, 0.0, 1.0 - dim(1.0 - sh));
    }

    float aa = max(fwidth(dist), 0.75 * uDevicePx);
    float mask = 1.0 - smoothstep(-aa, aa, dist);
    if (mask <= 0.0) {
        fragColor = outsideCol * qt_Opacity;
        return;
    }

    float lit = 1.0;
    if (uBlobShape.y > 0.0) {
        lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(local - uBodyShift.xy, uCorners));
    }

    // 3D height-map curvature & outward SDF normal
    float e = 1.25;
    float h = height(local, uBevel);
    vec2 grad = vec2(
        height(local + vec2(e, 0.0), uBevel) - h,
        height(local + vec2(0.0, e), uBevel) - h
    ) / e;
    vec3 normal = normalize(vec3(-grad * 42.0, 1.0));
    float depth = clamp(1.0 - h, 0.0, 1.0);
    float edge = 1.0 - smoothstep(0.0, uBevel * uBendParams.y, -dist);
    vec2 rawGrad = vec2(shape(local + vec2(e, 0.0)) - dist, shape(local + vec2(0.0, e)) - dist);
    float gradLen = length(rawGrad);
    vec2 dir = gradLen > 1e-5 ? rawGrad / gradLen : vec2(0.0, -1.0);

    float uTextured = uOptics1.x;
    float refractAmt = uOptics1.y;
    float uMag = uOptics1.z;
    float uDisp = uOptics1.w;
    float uBlurCenter = uOptics2.x;
    float uBlurEdge = uOptics2.y;
    float uBlurShift = uOptics2.z;
    float uSaturation = uOptics2.w;
    float uFrost = uFrostParams.x;
    float uFrostBlur = uFrostParams.y;
    float uFrostMix = uFrostParams.z;
    float uFrostEdge = uFrostParams.w;
    float uBendCurve = max(uBendParams.x, 0.05);

    vec3 glass;
    float outAlpha = 1.0;

    if (hasBackdrop) {
        // =================================================================
        // MODE 1: TRUE PIXEL-REFRACTING BACKDROP (Clear / Bezel / Frosted / Tinted)
        // =================================================================
        if (uTextured > 0.5 && uBezel.x > 0.0) {
            float fd = field(local);
            vec2 fGrad = vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd);
            float fLen = length(fGrad);
            vec2 way = fLen > 1e-5 ? fGrad / fLen : dir;
            float x = clamp(-dist / max(uBezel.x, 1e-3), 0.0, 1.0);
            float pull = uBezel.y * (1.0 - sqrt(max(0.0, (2.0 - x) * x)));
            vec2 middle = uCenter + uBodyShift.xy;
            vec2 base = middle + (local - uBodyShift.xy) / max(uBezel.z, 0.25) - way * pull;
            vec2 spread = way * pull * uBezel.w;
            float unitPx = uUnit * dpr;
            bool split = dot(spread, spread) * unitPx * unitPx >= 0.04;
            if (uFrostBlur > 0.0) {
                glass = split
                    ? vec3(
                        frosted(base + spread * 0.7778, uFrostBlur).r,
                        frosted(base, uFrostBlur).g,
                        frosted(base - spread * 0.7778, uFrostBlur).b
                      )
                    : frosted(base, uFrostBlur);
            } else if (split) {
                float wide = max(log2(max(length(spread) * unitPx / 3.0, 1.0)), 0.0);
                vec3 a = backdrop(toUv(base + spread), wide);
                vec3 b = backdrop(toUv(base + spread * 0.6667), wide);
                vec3 c = backdrop(toUv(base + spread * 0.3333), wide);
                vec3 d = backdrop(toUv(base), wide);
                vec3 f = backdrop(toUv(base - spread * 0.3333), wide);
                vec3 g = backdrop(toUv(base - spread * 0.6667), wide);
                vec3 k = backdrop(toUv(base - spread), wide);
                glass = vec3(
                    (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
                    (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
                    (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5
                );
            } else {
                glass = backdrop(toUv(base), 0.0);
            }
            if (uSaturation != 1.0) {
                glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
            }
        } else if (uTextured > 0.5) {
            float bendEdge = edge;
            vec2 bendDir = dir;
            if (uBand > 0.0) {
                float fd = field(local);
                vec2 fGrad = vec2(field(local + vec2(e, 0.0)) - fd, field(local + vec2(0.0, e)) - fd);
                float fLen = length(fGrad);
                bendDir = fLen > 1e-5 ? fGrad / fLen : dir;
                bendEdge = 1.0 - smoothstep(0.0, uBand, -fd);
            }
            vec2 magnified = local / (uMag * h + 1.0);
            vec2 bend = -bendDir * refractAmt * pow(bendEdge, uBendCurve);
            float split = uDisp * 0.35;
            float lod = max(mix(uBlurCenter, uBlurEdge, pow(bendEdge, 1.3)) + uBlurShift, 0.0);
            vec2 at = uCenter + magnified;
            if (uFrostBlur > 0.0) {
                vec3 frostCol = frosted(at + bend, uFrostBlur * mix(1.0, uFrostEdge, pow(bendEdge, 1.3)));
                glass = uFrostMix < 1.0 ? mix(bent(at, bend, split, lod), frostCol, uFrostMix) : frostCol;
            } else {
                glass = bent(at, bend, split, lod);
            }
            if (uSaturation != 1.0) {
                glass = max(mix(vec3(dot(glass, vec3(0.2126, 0.7152, 0.0722))), glass, uSaturation), 0.0);
            }
        } else {
            glass = mix(uSurface.rgb, uColor.rgb, 1.0 - edge * uLightDirAndGlow.z);
        }

        // Top studio reflection
        float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uLight1.w * 0.6 + uLight2.x) * lit;
        vec3 topDim = dim3(1.0 - vec3(1.0, 1.0, 0.72) * top);
        glass *= topDim;

        // Resting frost tint
        glass = mix(glass, uColor.rgb, uFrost * step(0.5, uTextured));

        // 3-band inner bevel ambient occlusion (physical glass thickness)
        float up = clamp(-dir.y, 0.0, 1.0);
        float right = clamp(dir.x, 0.0, 1.0);
        float left = clamp(-dir.x, 0.0, 1.0);
        float down = clamp(dir.y, 0.0, 1.0);
        float inner = uLight1.z * lit * edgeMask;
        float innerBand = smoothstep(uBevel * -0.19, uBevel * -0.024, dist);
        glass *= dim3(vec3(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2));
        float deepBand = smoothstep(uBevel * -0.73, uBevel * -0.13, dist);
        glass *= dim3(vec3(1.0 - deepBand * left * inner * 2.0));
        float hx = (dist + uBevel * 0.45) / max(uBevel * 0.26, 1e-3);
        float ring = exp(-hx * hx);
        glass *= dim3(vec3(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5));

        // Rim light + 3D Fresnel + real scene color bounce
        float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 6.0);
        float rimW = max(uDevicePx * 1.1, 1.0) * uLight2.y;
        float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.8));
        float fall = exp(-(ly / 30.0) * (ly / 30.0));
        float studio = right * right * fall * 0.9 + down * down * 0.2 + left * left * 0.55;
        vec2 lightDir = uLightDirAndGlow.xy;
        float lightCos = dot(dir, lightDir);
        float facing = clamp(lightCos, 0.0, 1.0);
        float away = clamp(-lightCos, 0.0, 1.0);
        float aimed = facing * facing * 0.9 + away * away * 0.55;
        float lean = uLight2.w * 0.4;
        float rimDir = mix(studio, aimed, lean);
        float front = mix(right, facing, lean);
        float back = mix(left, away, lean);

        vec2 rimAt = uCenter + local - dir * dist;
        vec3 seen = backdrop(toUv(rimAt + dir * 18.0), 2.5);
        float seenMax = max(max(seen.r, seen.g), seen.b);
        vec3 bounce = mix(vec3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.08, 0.5, seenMax) * uBounceAndEdges.y);
        vec3 rimCol = mix(vec3(1.0), bounce, down * 0.6);
        rimCol = mix(rimCol, bounce * uBounceAndEdges.x, back * 0.85);
        glass += rimCol * (rimLine * rimDir * uLight1.x + fresnel * front * uLight2.z * step(0.001, uLight1.x)) * lit * edgeMask;

        // Luminance-preserving Press Glow
        if (uGlow.w > 0.0) {
            vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
            float glowHere = uGlow.w * exp(-dot(gd, gd)) * mix(uLightDirAndGlow.w, 1.0, lit);
            float glassL = max(dot(glass, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
            glass *= pow(glassL, 1.0 / (1.0 + glowHere)) / glassL;
        }

        // Pointer light
        if (uLight.w > 0.0) {
            float white = uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0);
            if (white > 0.0) glass = mix(glass, vec3(1.0), min(white, 1.0));
        }

        // Warm caustic inside bottom edge
        glass += vec3(1.0, 0.92, 0.86) * smoothstep(0.72, 0.98, depth) * down * uLight1.y * lit * edgeMask;
    } else {
        // =================================================================
        // MODE 2: COMPOSITOR-TRANSLUCENT LIQUID GLASS (Wayland / Hyprland Blur)
        // =================================================================
        float up = clamp(-dir.y, 0.0, 1.0);
        float right = clamp(dir.x, 0.0, 1.0);
        float left = clamp(-dir.x, 0.0, 1.0);
        float down = clamp(dir.y, 0.0, 1.0);

        // Luminous neutral base glass tint with curved 3D vertical studio dome
        vec3 baseTint = uTextured > 0.5
            ? mix(uSurface.rgb, uColor.rgb, isDark ? 0.55 : 0.78)
            : uColor.rgb;
        float topDome = (1.0 - smoothstep(-0.25, 0.78, ny)) * (1.0 - nx * 0.10);
        vec3 domeTint = isDark
            ? mix(baseTint, vec3(1.0, 1.0, 1.0), topDome * uLight1.w * 0.42)
            : mix(baseTint, vec3(1.0, 1.0, 1.0), topDome * 0.58);
        glass = domeTint;

        // 3-band inner bevel ambient occlusion & physical curved-glass thickness
        float inner = uLight1.z * lit * edgeMask;
        float innerBand = smoothstep(uBevel * -0.24, uBevel * -0.02, dist);
        float deepBand = smoothstep(uBevel * -0.78, uBevel * -0.12, dist);
        float hx = (dist + uBevel * 0.45) / max(uBevel * 0.26, 1e-3);
        float ring = exp(-hx * hx);
        float innerShade = innerBand * (up * 0.95 + left * 0.58 + right * 0.28 + down * 0.18) * inner * 1.55
                         + deepBand * left * inner * 0.95
                         + ring * (right * 0.75 + up * 0.45 + left * 0.38 + down * 0.28) * inner * 1.15;
        vec3 depthTint = isDark ? vec3(0.03, 0.03, 0.035) : vec3(0.66, 0.66, 0.69);
        glass = mix(glass, depthTint, clamp(innerShade, 0.0, 0.46));

        // Snell-curved optical bezel dispersion (neutral pearlescent sheen + crisp prism micro-glint)
        float prismBand = pow(edge, max(uBendCurve * 0.80, 1.0)) * smoothstep(0.0, 2.2 * uCssPx, -dist);
        float dispEnergy = (uDisp + uBezel.w * 0.85) * prismBand * edgeMask * uPrismColors.w;
        vec3 warmPrism = isDark ? vec3(0.97, 0.95, 0.94) : vec3(0.96, 0.94, 0.93);
        vec3 coolPrism = uPrismColors.rgb;
        float prismSplit = clamp(0.5 + 0.5 * (dir.x - dir.y), 0.0, 1.0);
        vec3 prismCol = mix(coolPrism, warmPrism, prismSplit);
        float prismMask = dispEnergy * (0.42 + 0.58 * abs(dir.x + dir.y));
        glass = mix(glass, prismCol, clamp(prismMask * (isDark ? 0.46 : 0.34), 0.0, 0.58));

        // 3D Fresnel + two-tier directional studio & cursor-aimed Liquid Glass rim
        // Gives smooth curved glass edge depth WITHOUT a static opaque CSS border stroke.
        float fresnel = pow(clamp(1.0 - normal.z, 0.0, 1.0), 4.0);
        float rimW = max(uDevicePx * 1.15, 0.95 * uCssPx) * uLight2.y;
        float rimLine = 1.0 - smoothstep(0.0, rimW * 1.45, abs(dist + rimW * 0.95));
        float rimGlow = 1.0 - smoothstep(0.0, rimW * 4.2, -dist);
        float fall = exp(-(ly / max(uHalf.y * 0.85, 30.0)) * (ly / max(uHalf.y * 0.85, 30.0)));
        float studio = max(up * up * 0.82 + left * left * 0.62 + right * right * fall * 0.54 + down * down * 0.24, 0.14);
        vec2 lightDir = uLightDirAndGlow.xy;
        float lightCos = dot(dir, lightDir);
        float facing = clamp(lightCos, 0.0, 1.0);
        float away = clamp(-lightCos, 0.0, 1.0);
        float aimed = max(facing * facing * 0.92 + away * away * 0.40, 0.14);
        float lean = uLight2.w * 0.55;
        float rimDir = mix(studio, aimed, lean);
        float front = mix(max(up, right), facing, lean);

        float fresnelWeight = isDark ? 1.0 : 0.62;
        float rimTotal = (rimLine * rimDir * uLight1.x * 0.84
                        + rimGlow * rimDir * uLight1.x * 0.14
                        + fresnel * (0.28 + 0.72 * front) * (uLight2.z * 3.6 + 0.05) * fresnelWeight * step(0.001, uLight1.x)) * lit * edgeMask;
        glass += vec3(1.0) * rimTotal;

        // Warm internal caustic inside bottom curved edge
        float causticAmt = smoothstep(0.68, 0.98, depth) * down * uLight1.y * lit * edgeMask;
        glass += vec3(1.0, 0.95, 0.88) * causticAmt * 1.15;

        // Interactive Press Glow & Pointer Light
        float extraLightAlpha = 0.0;
        if (uGlow.w > 0.0) {
            vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
            float gAmt = clamp(uGlow.w * 0.22 * exp(-dot(gd, gd)), 0.0, 0.55);
            glass = mix(glass, vec3(1.0), gAmt);
            extraLightAlpha += gAmt * 0.45;
        }
        if (uLight.w > 0.0) {
            float white = uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0);
            glass = mix(glass, vec3(1.0), clamp(white * 0.85, 0.0, 0.85));
            extraLightAlpha += white * 0.35;
        }

        // Base translucent alpha + grazing-angle glass edge thickness (real lens silhouette)
        float frostBoost = uFrost * 0.25 + clamp(uFrostBlur * 0.015, 0.0, 0.22);
        float baseA = max(glassAlphaCfg + frostBoost, minCompAlpha);
        float edgeThick = edge * edge * (isDark ? 0.10 : 0.09) * edgeMask;
        outAlpha = clamp(baseA + edgeThick + rimTotal * 0.42 + prismMask * 0.22 + innerShade * 0.20 + extraLightAlpha, minCompAlpha, 1.0);
    }

    // Crisp anti-aliased Border, Outline & Bezel Shine (shared across both modes)
    float lineWidth = uBorder.w;
    float lineAlpha = step(1e-4, lineWidth) * uBorderAndOut.x * edgeMask;
    if (lineAlpha > 0.0) {
        float borderMix = smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha;
        glass = mix(glass, uBorder.rgb, borderMix);
        if (!hasBackdrop) outAlpha = max(outAlpha, borderMix * (isDark ? 0.42 : 0.58));
    }

    float uOutlineWidth = uBorderAndOut.y;
    if (uOutlineWidth > 0.0 && uOutline.w > 0.0) {
        float outMix = smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.w * edgeMask;
        glass = mix(glass, uOutline.rgb, outMix);
        if (!hasBackdrop) outAlpha = max(outAlpha, outMix * 0.52);
    }

    float uBezelShine = uBendParams.w;
    if (uBezelShine > 0.0) {
        float toLight = abs(dir.x + dir.y);
        float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
        if (along < 1.0) {
            float shineAmt = uBezelShine * pow(min(1.0, toLight), 1.5) * (1.0 - pow(along, 1.5)) * edgeMask;
            glass = mix(glass, vec3(1.0), shineAmt);
            if (!hasBackdrop) outAlpha = max(outAlpha, shineAmt * 0.62);
        }
    }

    vec3 finalRgb = clamp(glass, 0.0, 1.0);
    vec4 glassCol = vec4(finalRgb * outAlpha, outAlpha);
    vec4 col = mix(outsideCol, glassCol, mask);
    fragColor = col * qt_Opacity;
}
