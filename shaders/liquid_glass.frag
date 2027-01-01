#version 440

// UniversalOS Professional Liquid Glass Fragment Shader
// Dual-mode optical shader (linear-light pipeline, IEC 61966-2-1 sRGB <-> Linear):
//   1. Backdrop Refraction Mode (uCompositor.x > 0.5):
//      True pixel-bending refraction from mipmapped uBack with mirror-clamped UVs,
//      32-tap golden-angle Vogel spiral frost blur (with fast 1-tap bypass), smooth
//      7-tap spectral bezel dispersion (no LOD pop), 5-tap Cauchy-like clear chromatic
//      dispersion, central-difference SDF normals, regularized analytic 3D bevel height
//      Fresnel, 3-band inner bevel AO, real scene color bounce, warm bottom caustic,
//      bounded non-flashing press glow, pointer light, metaball droplet/blob fusion,
//      Porter-Duff border/outline/bezel-shine, and monotonic sRGB-correct drop shadow.
//   2. Compositor Translucent Mode (uCompositor.x <= 0.5):
//      Designed for Wayland layer-shell panels over Hyprland live blur. Preserves the
//      exact same fwidth-antialiased SDF, central-difference normals, analytic 3D Fresnel,
//      3-band inner bevel depth, directional studio+pointer rim light, restrained warm/cool
//      spectral bevel glints, warm caustic, bounded press glow, exact Porter-Duff edge
//      highlights, and premultiplied alpha >= minCompositorAlpha.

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
    vec4 uShadowParams;    // x: uShadow, y: uShadowSoft (design units), z: uShadowOffset (design units), w: uShadowFlush
    vec4 uSurface;         // rgb: uSurface (sRGB), w: unused
    vec4 uColor;           // rgb: uColor (tint, sRGB), w: unused
    vec4 uBorder;          // rgb: uBorder (sRGB), w: uBorderWidth (design units)
    vec4 uOutline;         // rgb: uOutline.rgb (sRGB), w: uOutline.a
    vec4 uBorderAndOut;    // x: uBorderAlpha, y: uOutlineWidth (design units), zw: uRoom (logical px)
    vec4 uGlow;            // xy: center, z: radius, w: amount
    vec4 uLight;           // xy: center, z: radius, w: white amount

    // Bounce, edges & compositor mode
    vec4 uBounceAndEdges;  // x: bounceBackDim, y: bounceStrength, zw: unused
    vec4 uFreeEdges;       // x: left, y: top, z: right, w: bottom (1 = free, 0 = docked)
    vec4 uCompositor;      // x: hasBackdrop (1/0), y: glassAlpha, z: minAlpha, w: darkMode (1/0)
    vec4 uPrismColors;     // rgb: primary prism accent (compositor mode, sRGB), w: prismStrength

    // Single optional cohesion neighbor (scalar uniforms for clean Qt QML binding)
    vec4 uNear0;           // xy: center, zw: half
    vec4 uNearShape0;      // x: radius, y: fieldRadius, z: bridgeSoftness (0 = disabled), w: bevel

    // Background mapping for uBack (full-scene texture)
    vec4 uBackRect;        // xy: effect item top-left in scene px, zw: scene logical size
};

// Safe pow avoiding GLSL undefined behavior at base <= 0
float powSafe(float x, float e) {
    return x > 1e-6 ? pow(x, e) : 0.0;
}

// Exact IEC 61966-2-1 sRGB <-> Linear conversions (branchless, UB-safe)
vec3 srgbToLinear(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 lo = c / 12.92;
    vec3 hi = pow((c + vec3(0.055)) / 1.055, vec3(2.4));
    return mix(lo, hi, step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
    c = max(c, vec3(0.0));
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(1e-6)), vec3(1.0 / 2.4)) - vec3(0.055);
    return mix(lo, hi, step(vec3(0.0031308), c));
}

float lumaRec709(vec3 lin) {
    return dot(lin, vec3(0.2126, 0.7152, 0.0722));
}

// Symmetric mirror-repeat UV prevents edge streaking when refraction pulls outside the backdrop
vec2 toUv(vec2 d) {
    vec2 q = d * uSizeAndUnit.z;
    vec2 uv = (uBackRect.xy + q) / max(uBackRect.zw, vec2(1.0));
    vec2 mirrored = abs(mod(uv + 1.0, 2.0) - 1.0);
    return clamp(mirrored, vec2(0.0005), vec2(0.9995));
}

// Samples uBack and returns linear RGB composited over linear surface color
vec3 backdrop(vec2 st, float lod, vec3 surfaceLin) {
    vec4 c = textureLod(uBack, st, max(lod - uBendParams.z, 0.0));
    vec3 srgb = clamp(c.rgb, 0.0, 1.0);
    vec3 lin = srgbToLinear(srgb);
    return lin + (1.0 - c.a) * surfaceLin;
}

// 32-tap golden-angle Vogel spiral Gaussian frost in linear light (fast 1-tap when crisp)
vec3 frosted(vec2 p, float sigma, vec3 surfaceLin) {
    float unitPx = uSizeAndUnit.z * max(uBlobShape.z, 1.0);
    if (sigma * unitPx < 0.35) {
        return backdrop(toUv(p), max(uOptics2.z, 0.0), surfaceLin);
    }
    float lod = max(log2(max(sigma * 0.8 * unitPx, 1.0)) - 0.5, 0.0);
    float invTwoSig2 = 0.5 / max(sigma * sigma, 1e-4);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < 32; i++) {
        float f = float(i) + 0.5;
        float r = sqrt(f / 32.0) * 2.5 * sigma;
        float a = f * 2.39996323;
        float w = exp(-r * r * invTwoSig2);
        sum += backdrop(toUv(p + r * vec2(cos(a), sin(a))), lod, surfaceLin) * w;
        total += w;
    }
    return sum / max(total, 1e-4);
}

// Smooth Cauchy-like spectral dispersion: 1-tap -> 3-tap -> 5-tap (white stays neutral)
vec3 bent(vec2 p, vec2 bend, float split, float lod, vec3 surfaceLin) {
    vec2 shift = bend * split;
    float unitPx = uSizeAndUnit.z * max(uBlobShape.z, 1.0);
    float spreadPx2 = dot(shift, shift) * unitPx * unitPx;
    if (spreadPx2 < 0.02) {
        return backdrop(toUv(p + bend), lod, surfaceLin);
    }
    float specLod = max(lod, max(log2(max(length(shift) * unitPx * 0.35, 1.0)), 0.0));
    if (spreadPx2 < 0.25) {
        return vec3(
            backdrop(toUv(p + bend + shift), specLod, surfaceLin).r,
            backdrop(toUv(p + bend), specLod, surfaceLin).g,
            backdrop(toUv(p + bend - shift), specLod, surfaceLin).b
        );
    }
    vec3 c0 = backdrop(toUv(p + bend + shift), specLod, surfaceLin);
    vec3 c1 = backdrop(toUv(p + bend + shift * 0.5), specLod, surfaceLin);
    vec3 c2 = backdrop(toUv(p + bend), specLod, surfaceLin);
    vec3 c3 = backdrop(toUv(p + bend - shift * 0.5), specLod, surfaceLin);
    vec3 c4 = backdrop(toUv(p + bend - shift), specLod, surfaceLin);
    return vec3(
        c0.r * 0.36 + c1.r * 0.42 + c2.r * 0.22,
        c1.g * 0.22 + c2.g * 0.56 + c3.g * 0.22,
        c2.b * 0.22 + c3.b * 0.42 + c4.b * 0.36
    );
}

vec3 bezelSpectral7(vec2 base, vec2 spread, float lod, vec3 surfaceLin) {
    vec3 a = backdrop(toUv(base + spread), lod, surfaceLin);
    vec3 b = backdrop(toUv(base + spread * 0.6667), lod, surfaceLin);
    vec3 c = backdrop(toUv(base + spread * 0.3333), lod, surfaceLin);
    vec3 d = backdrop(toUv(base), lod, surfaceLin);
    vec3 f = backdrop(toUv(base - spread * 0.3333), lod, surfaceLin);
    vec3 g = backdrop(toUv(base - spread * 0.6667), lod, surfaceLin);
    vec3 k = backdrop(toUv(base - spread), lod, surfaceLin);
    return vec3(
        (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
        (b.g * 0.3333 + c.g * 0.6667 + d.g + f.g * 0.6667 + g.g * 0.3333) / 3.0,
        (f.b * 0.3333 + g.b * 0.6667 + k.b) * 0.5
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

// Analytic bevel height profile and regularized slope magnitude (no finite-diff bias or edge spike)
float heightFromDist(float d, float bevel) {
    float u = clamp(-d / max(bevel, 1e-3), 0.0, 1.0);
    if (u <= 0.0) return 0.0;
    if (u >= 1.0) return 1.0;
    float t = pow(u, 0.71428571); // 1.0 / 1.4
    return sqrt(max(0.0, t * (2.0 - t)));
}

float heightSlopeFromDist(float d, float bevel) {
    float b = max(bevel, 1e-3);
    float u = clamp(-d / b, 0.0, 1.0);
    if (u >= 0.999) return 0.0;
    float uReg = max(u, 0.025);
    float p = 0.71428571; // 1.0 / 1.4
    float t = pow(uReg, p);
    float h = max(sqrt(max(0.0, t * (2.0 - t))), 0.08);
    float dtdu = p * pow(uReg, p - 1.0);
    float dhdt = max(1.0 - t, 0.0) / h;
    return (dtdu * dhdt) / b;
}

// Exact Porter-Duff source-over composite for translucent border/outline/bezel-shine overlays
void overLayer(inout vec3 baseLin, inout float baseA, vec3 srcLin, float srcA, bool hasBackdrop) {
    float a = clamp(srcA, 0.0, 1.0);
    if (a <= 0.0) return;
    if (hasBackdrop) {
        baseLin = mix(baseLin, srcLin, a);
    } else {
        float outA = a + baseA * (1.0 - a);
        baseLin = (srcLin * a + baseLin * baseA * (1.0 - a)) / max(outA, 1e-4);
        baseA = outA;
    }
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
    float unitPx = uUnit * dpr;

    bool hasBackdrop = uCompositor.x > 0.5;
    float glassAlphaCfg = uCompositor.y;
    float minCompAlpha = uCompositor.z;
    bool isDark = uCompositor.w > 0.5;

    vec2 px = qt_TexCoord0 * uSize;
    vec2 local = px / uUnit - uCenter;
    float dist = shape(local);

    vec2 shiftedLocal = local - uBodyShift.xy;
    float ny = shiftedLocal.y / uHalf.y;
    float nx = shiftedLocal.x / uHalf.x;
    float ly = shiftedLocal.y;

    // Free-edge mask (suppresses rim/border on docked edges, body-shift aware)
    float edgeMask = 1.0;
    float dockFade = 4.0 * uCssPx;
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.x + shiftedLocal.x), 1.0, uFreeEdges.x);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.y + shiftedLocal.y), 1.0, uFreeEdges.y);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.x - shiftedLocal.x), 1.0, uFreeEdges.z);
    edgeMask *= mix(smoothstep(0.0, dockFade, uHalf.y - shiftedLocal.y), 1.0, uFreeEdges.w);

    // Clean, monotonic soft drop shadow (alpha matches linear light attenuation on sRGB target)
    vec4 outsideCol = vec4(0.0);
    if (uShadowParams.x > 0.001) {
        float shadowSoft = max(uShadowParams.y, 1.0);
        float shadowOffset = uShadowParams.z;
        float nearSh = 1.0 - smoothstep(0.0, shadowSoft, max(shape(local - vec2(0.0, shadowOffset * 0.55)), 0.0));
        float farSh  = 1.0 - smoothstep(0.0, shadowSoft * 1.45, max(shape(local - vec2(0.0, shadowOffset)), 0.0));
        vec2 uRoom = uBorderAndOut.zw;
        float border = min(
            min(px.x - uRoom.x, px.y - uRoom.y),
            min(uSize.x - px.x - uRoom.x, uSize.y - px.y - uRoom.y)
        );
        float sh = clamp((nearSh * 0.65 + farSh * 0.35) * uShadowParams.x, 0.0, 0.60)
                 * smoothstep(0.0, 12.0, border);
        float rem = max(1.0 - sh, 0.0);
        float shAlpha = 1.0 - powSafe(rem, 1.0 / 2.2);
        outsideCol = vec4(0.0, 0.0, 0.0, shAlpha);
    }

    float aa = max(fwidth(dist), 0.75 * uDevicePx);
    float mask = 1.0 - smoothstep(-aa, aa, dist);
    if (mask <= 0.0) {
        fragColor = outsideCol * qt_Opacity;
        return;
    }

    // Convert material colors to linear RGB once
    vec3 surfaceLin = srgbToLinear(uSurface.rgb);
    vec3 colorLin = srgbToLinear(uColor.rgb);

    float lit = 1.0;
    if (uBlobShape.y > 0.0) {
        lit = 1.0 - smoothstep(-2.0, 8.0, bodyRect(shiftedLocal, uCorners));
    }

    // Unbiased central-difference outward SDF normal & analytic regularized 3D height-map normal
    float e = 1.0;
    vec2 rawGrad = vec2(
        shape(local + vec2(e, 0.0)) - shape(local - vec2(e, 0.0)),
        shape(local + vec2(0.0, e)) - shape(local - vec2(0.0, e))
    ) / (2.0 * e);
    float gradLen = length(rawGrad);
    vec2 dir = gradLen > 1e-5 ? rawGrad / gradLen : vec2(0.0, -1.0);

    float h = heightFromDist(dist, uBevel);
    float slope = min(heightSlopeFromDist(dist, uBevel) * 42.0, 4.2);
    vec3 normal = normalize(vec3(dir * slope, 1.0));
    float depth = clamp(1.0 - h, 0.0, 1.0);
    float edge = 1.0 - smoothstep(0.0, uBevel * uBendParams.y, -dist);

    float up = clamp(-dir.y, 0.0, 1.0);
    float right = clamp(dir.x, 0.0, 1.0);
    float left = clamp(-dir.x, 0.0, 1.0);
    float down = clamp(dir.y, 0.0, 1.0);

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

    vec3 glassLin;
    float outAlpha = 1.0;

    if (hasBackdrop) {
        // =================================================================
        // MODE 1: TRUE PIXEL-REFRACTING BACKDROP (Clear / Bezel / Frosted / Tinted)
        // =================================================================
        if (uTextured > 0.5 && uBezel.x > 0.0) {
            vec2 fGrad = vec2(
                field(local + vec2(e, 0.0)) - field(local - vec2(e, 0.0)),
                field(local + vec2(0.0, e)) - field(local - vec2(0.0, e))
            ) / (2.0 * e);
            float fLen = length(fGrad);
            vec2 way = fLen > 1e-5 ? fGrad / fLen : dir;
            float x = clamp(-dist / max(uBezel.x, 1e-3), 0.0, 1.0);
            float pull = uBezel.y * (1.0 - sqrt(max(0.0, (2.0 - x) * x)));
            vec2 middle = uCenter + uBodyShift.xy;
            vec2 base = middle + shiftedLocal / max(uBezel.z, 0.25) - way * pull;
            vec2 spread = way * pull * uBezel.w;
            float spreadPx2 = dot(spread, spread) * unitPx * unitPx;
            float splitBlend = smoothstep(0.01, 0.16, spreadPx2);
            if (uFrostBlur > 0.0) {
                float frostSigma = uFrostBlur * mix(1.0, uFrostEdge, powSafe(edge, 1.3));
                vec3 fBase = frosted(base, frostSigma, surfaceLin);
                if (splitBlend > 0.001) {
                    vec3 fSplit = vec3(
                        frosted(base + spread * 0.7778, frostSigma, surfaceLin).r,
                        fBase.g,
                        frosted(base - spread * 0.7778, frostSigma, surfaceLin).b
                    );
                    glassLin = mix(fBase, fSplit, splitBlend);
                } else {
                    glassLin = fBase;
                }
            } else {
                float baseLod = max(uBlurShift, 0.0);
                if (splitBlend > 0.001) {
                    float wide = max(log2(max(length(spread) * unitPx / 3.0, 1.0)) + uBlurShift, 0.0);
                    vec3 specCol = bezelSpectral7(base, spread, wide, surfaceLin);
                    glassLin = splitBlend < 0.999
                        ? mix(backdrop(toUv(base), baseLod, surfaceLin), specCol, splitBlend)
                        : specCol;
                } else {
                    glassLin = backdrop(toUv(base), baseLod, surfaceLin);
                }
            }
            if (uSaturation != 1.0) {
                glassLin = max(mix(vec3(lumaRec709(glassLin)), glassLin, uSaturation), 0.0);
            }
        } else if (uTextured > 0.5) {
            float bendEdge = edge;
            vec2 bendDir = dir;
            if (uBand > 0.0) {
                vec2 fGrad = vec2(
                    field(local + vec2(e, 0.0)) - field(local - vec2(e, 0.0)),
                    field(local + vec2(0.0, e)) - field(local - vec2(0.0, e))
                ) / (2.0 * e);
                float fLen = length(fGrad);
                bendDir = fLen > 1e-5 ? fGrad / fLen : dir;
                bendEdge = 1.0 - smoothstep(0.0, uBand, -field(local));
            }
            vec2 magnified = shiftedLocal / (uMag * h + 1.0);
            vec2 bend = -bendDir * refractAmt * powSafe(bendEdge, uBendCurve);
            float split = uDisp * 0.35;
            float edgeCurve = powSafe(bendEdge, 1.3);
            float lod = max(mix(uBlurCenter, uBlurEdge, edgeCurve) + uBlurShift, 0.0);
            vec2 at = uCenter + uBodyShift.xy + magnified;
            if (uFrostBlur > 0.0) {
                float frostSigma = uFrostBlur * mix(1.0, uFrostEdge, edgeCurve);
                vec3 frostCol = frosted(at + bend, frostSigma, surfaceLin);
                // Keep crisp chromatic refraction along the polished outer lip when frostEdge < 1
                float edgeClearMix = (1.0 - clamp(uFrostEdge, 0.0, 1.0)) * powSafe(bendEdge, 2.0) * 0.55;
                float effFrostMix = clamp(uFrostMix * (1.0 - edgeClearMix), 0.0, 1.0);
                glassLin = effFrostMix < 0.999
                    ? mix(bent(at, bend, split, lod, surfaceLin), frostCol, effFrostMix)
                    : frostCol;
            } else {
                glassLin = bent(at, bend, split, lod, surfaceLin);
            }
            if (uSaturation != 1.0) {
                glassLin = max(mix(vec3(lumaRec709(glassLin)), glassLin, uSaturation), 0.0);
            }
        } else {
            glassLin = mix(surfaceLin, colorLin, 1.0 - edge * uLightDirAndGlow.z);
        }

        // Top studio reflection attenuation (direct linear multiplication)
        float top = ((1.0 - smoothstep(-0.05, 0.75, ny)) * (1.0 - nx * 0.12) * uLight1.w * 0.6 + uLight2.x) * lit;
        glassLin *= clamp(vec3(1.0) - vec3(1.0, 1.0, 0.72) * top, 0.0, 1.0);

        // Resting frost tint
        glassLin = mix(glassLin, colorLin, uFrost * step(0.5, uTextured));

        // 3-band inner bevel ambient occlusion (physical glass thickness in linear light)
        float inner = uLight1.z * lit * edgeMask;
        float innerBand = smoothstep(uBevel * -0.19, uBevel * -0.024, dist);
        glassLin *= clamp(1.0 - innerBand * (up + left * 0.6 + right * 0.3 + down * 0.15) * inner * 2.2, 0.0, 1.0);
        float deepBand = smoothstep(uBevel * -0.73, uBevel * -0.13, dist);
        glassLin *= clamp(1.0 - deepBand * left * inner * 2.0, 0.0, 1.0);
        float hx = (dist + uBevel * 0.45) / max(uBevel * 0.26, 1e-3);
        float ring = exp(-hx * hx);
        glassLin *= clamp(1.0 - ring * (right * 0.9 + up * 0.5 + left * 0.4 + down * 0.3) * inner * 1.5, 0.0, 1.0);

        // Rim light + 3D Fresnel + real scene color bounce
        float fresnel = powSafe(clamp(1.0 - normal.z, 0.0, 1.0), 5.0);
        float rimW = max(uDevicePx * 1.1, 1.0) * uLight2.y;
        float rimLine = 1.0 - smoothstep(0.0, rimW * 1.6, abs(dist + rimW * 1.6));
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
        vec3 seen = backdrop(toUv(rimAt + dir * 18.0), 2.5, surfaceLin);
        float seenMax = max(max(seen.r, seen.g), seen.b);
        vec3 bounce = mix(vec3(1.0), seen / max(seenMax, 1e-3), smoothstep(0.02, 0.28, seenMax) * uBounceAndEdges.y);
        vec3 rimCol = mix(vec3(1.0), bounce, down * 0.6);
        rimCol = mix(rimCol, bounce * uBounceAndEdges.x, back * 0.85);

        vec3 specAdd = rimCol * (rimLine * rimDir * uLight1.x + fresnel * front * uLight2.z * step(0.001, uLight1.x)) * lit * edgeMask;
        specAdd *= isDark ? 0.82 : 0.70;
        // Warm caustic inside bottom curved edge
        specAdd += vec3(1.0, 0.84, 0.73) * smoothstep(0.72, 0.98, depth) * down * uLight1.y * lit * edgeMask * 0.78;
        // Soft highlight shoulder prevents flat clipping on bright wallpapers
        glassLin += specAdd * (vec3(1.0) - clamp(glassLin, 0.0, 1.0) * 0.35);

        // Bounded, non-flashing Press Glow (zero division near black)
        if (uGlow.w > 0.0) {
            vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
            float glowHere = uGlow.w * exp(-dot(gd, gd)) * mix(uLightDirAndGlow.w, 1.0, lit);
            float g = (1.0 - exp(-glowHere * 0.38)) * (isDark ? 0.30 : 0.22);
            glassLin += (vec3(1.0) - clamp(glassLin, 0.0, 1.0)) * g;
        }

        // Pointer light
        if (uLight.w > 0.0) {
            float white = uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0);
            if (white > 0.0) glassLin = mix(glassLin, vec3(1.0), min(white * 0.75, 0.75));
        }
    } else {
        // =================================================================
        // MODE 2: COMPOSITOR-TRANSLUCENT LIQUID GLASS (Wayland / Hyprland Blur)
        // =================================================================
        vec3 baseTint = uTextured > 0.5
            ? mix(surfaceLin, colorLin, isDark ? 0.65 : 0.85)
            : colorLin;
        float topDome = (1.0 - smoothstep(-0.35, 0.55, ny)) * (1.0 - nx * 0.10);
        glassLin = isDark
            ? mix(baseTint, vec3(1.0), topDome * uLight1.w * 0.38)
            : mix(baseTint, vec3(1.0), topDome * 0.22);

        // Subtle inner bevel refraction shading (keeps glass center crystal clear)
        float inner = uLight1.z * lit * edgeMask;
        float innerBand = smoothstep(uBevel * -0.22, uBevel * -0.02, dist);
        float deepBand = smoothstep(uBevel * -0.68, uBevel * -0.10, dist);
        float hx = (dist + uBevel * 0.42) / max(uBevel * 0.24, 1e-3);
        float ring = exp(-hx * hx);
        float innerShade = innerBand * (up * 0.85 + left * 0.55 + right * 0.25 + down * 0.15) * inner * 1.15
                         + deepBand * left * inner * 0.65
                         + ring * (right * 0.65 + up * 0.40 + left * 0.30 + down * 0.22) * inner * 0.80;
        vec3 depthTint = isDark ? vec3(0.0) : vec3(0.62, 0.64, 0.68);
        glassLin = mix(glassLin, depthTint, clamp(innerShade, 0.0, 0.28));

        // Restrained cool/warm spectral dispersion strictly along the curved bevel lip
        float prismBand = powSafe(edge, max(uBendCurve * 1.15, 1.3)) * smoothstep(0.0, 1.8 * uCssPx, -dist);
        float dispEnergy = (uDisp + uBezel.w * 0.85) * prismBand * edgeMask * uPrismColors.w;
        vec3 prismAccentLin = srgbToLinear(uPrismColors.rgb);
        vec3 coolPrism = mix(prismAccentLin, vec3(0.36, 0.64, 1.0), 0.32);
        vec3 warmPrism = isDark ? vec3(1.0, 0.72, 0.50) : vec3(1.0, 0.80, 0.62);
        vec2 lightDir = uLightDirAndGlow.xy;
        float prismSplit = clamp(0.5 + 0.5 * dot(dir, vec2(-lightDir.y, lightDir.x)), 0.0, 1.0);
        vec3 prismCol = mix(coolPrism, warmPrism, prismSplit);
        float prismMask = dispEnergy * (0.35 + 0.65 * abs(dot(dir, lightDir)));
        glassLin = mix(glassLin, prismCol, clamp(prismMask * (isDark ? 0.34 : 0.22), 0.0, 0.42));

        // 3D Fresnel + two-tier directional studio & cursor-aimed Liquid Glass rim
        float fresnel = powSafe(clamp(1.0 - normal.z, 0.0, 1.0), 4.2);
        float rimW = max(uDevicePx * 1.15, 0.95 * uCssPx) * uLight2.y;
        float rimLine = 1.0 - smoothstep(0.0, rimW * 1.35, abs(dist + rimW * 0.90));
        float rimGlow = 1.0 - smoothstep(0.0, rimW * 3.8, -dist);
        float fall = exp(-(ly / max(uHalf.y * 0.85, 30.0)) * (ly / max(uHalf.y * 0.85, 30.0)));
        float studio = max(up * up * 0.88 + left * left * 0.64 + right * right * fall * 0.56 + down * down * 0.26, 0.14);
        float lightCos = dot(dir, lightDir);
        float facing = clamp(lightCos, 0.0, 1.0);
        float away = clamp(-lightCos, 0.0, 1.0);
        float aimed = max(facing * facing * 0.94 + away * away * 0.42, 0.14);
        float lean = uLight2.w * 0.55;
        float rimDir = mix(studio, aimed, lean);
        float front = mix(max(up, right), facing, lean);

        float fresnelWeight = isDark ? 1.0 : 0.72;
        float rimTotal = (rimLine * rimDir * uLight1.x * 0.82
                        + rimGlow * rimDir * uLight1.x * 0.12
                        + fresnel * (0.28 + 0.72 * front) * (uLight2.z * 2.8 + 0.03) * fresnelWeight * step(0.001, uLight1.x)) * lit * edgeMask;
        float causticAmt = smoothstep(0.72, 0.98, depth) * down * uLight1.y * lit * edgeMask;
        vec3 specAdd = vec3(1.0) * rimTotal + vec3(1.0, 0.88, 0.78) * causticAmt * 0.90;
        glassLin += specAdd * (vec3(1.0) - clamp(glassLin, 0.0, 1.0) * 0.30);

        // Interactive bounded Press Glow & Pointer Light (parity with Mode 1)
        float extraLightAlpha = 0.0;
        if (uGlow.w > 0.0) {
            vec2 gd = (local - uGlow.xy) / max(uGlow.z, 1.0);
            float glowHere = uGlow.w * exp(-dot(gd, gd)) * mix(uLightDirAndGlow.w, 1.0, lit);
            float g = (1.0 - exp(-glowHere * 0.38)) * (isDark ? 0.30 : 0.22);
            glassLin += (vec3(1.0) - clamp(glassLin, 0.0, 1.0)) * g;
            extraLightAlpha += g * 0.38;
        }
        if (uLight.w > 0.0) {
            float white = uLight.w * max(1.0 - length(local - uLight.xy) / max(uLight.z, 1e-3), 0.0);
            float wAmt = clamp(white * 0.75, 0.0, 0.75);
            glassLin = mix(glassLin, vec3(1.0), wAmt);
            extraLightAlpha += wAmt * 0.28;
        }

        // True crystal transparency: interior stays ultra-clear (>= minCompAlpha for Hyprland blur)
        float frostBoost = clamp(uFrostBlur * 0.012, 0.0, 0.18);
        float baseA = max(glassAlphaCfg + frostBoost, minCompAlpha);
        float edgeThick = edge * edge * edge * (isDark ? 0.05 : 0.04) * edgeMask;
        float topSheen = topDome * (isDark ? 0.025 : 0.04) * edgeMask;
        outAlpha = clamp(baseA + topSheen + edgeThick + rimTotal * 0.32 + prismMask * 0.10 + innerShade * 0.08 + extraLightAlpha, minCompAlpha, 1.0);
    }

    // Crisp anti-aliased Border, Outline & Bezel Shine via exact Porter-Duff source-over
    float lineWidth = uBorder.w;
    float lineAlpha = step(1e-4, lineWidth) * uBorderAndOut.x * edgeMask;
    if (lineAlpha > 0.0) {
        float borderMix = smoothstep(-lineWidth - aa, -lineWidth + aa, dist) * lineAlpha;
        overLayer(glassLin, outAlpha, srgbToLinear(uBorder.rgb), borderMix, hasBackdrop);
    }

    float uOutlineWidth = uBorderAndOut.y;
    if (uOutlineWidth > 0.0 && uOutline.w > 0.0) {
        float outMix = smoothstep(-uOutlineWidth - aa, -uOutlineWidth + aa, dist) * uOutline.w * edgeMask;
        overLayer(glassLin, outAlpha, srgbToLinear(uOutline.rgb), outMix, hasBackdrop);
    }

    float uBezelShine = uBendParams.w;
    if (uBezelShine > 0.0) {
        float toLight = abs(dir.x + dir.y);
        float along = max(-dist, 0.0) / (1.22 * uCssPx * sqrt(max(1.0, toLight)));
        if (along < 1.0) {
            float shineAmt = uBezelShine * powSafe(min(1.0, toLight), 1.5) * (1.0 - powSafe(along, 1.5)) * edgeMask;
            overLayer(glassLin, outAlpha, vec3(1.0), shineAmt, hasBackdrop);
        }
    }

    vec3 finalSrgb = clamp(linearToSrgb(clamp(glassLin, 0.0, 1.0)), 0.0, 1.0);
    vec4 glassCol = vec4(finalSrgb * outAlpha, outAlpha);
    vec4 col = mix(outsideCol, glassCol, mask);
    fragColor = col * qt_Opacity;
}
