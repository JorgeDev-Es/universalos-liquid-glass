.pragma library

// Damped harmonic oscillator & gel physics (ported from quickshell-demo / liquid-glass engine)
var SPRINGS = {
    press:      { omega: 16,    zeta: 0.6   },
    hoverX:     { omega: 17,    zeta: 0.42  },
    hoverY:     { omega: 12,    zeta: 0.34  },
    dropletOut: { omega: 5,     zeta: 0.72  },
    dropletIn:  { omega: 13,    zeta: 0.7   },
    budBody:    { omega: 9,     zeta: 0.6   },
    budOut:     { omega: 10.8,  zeta: 0.75  },
    budIn:      { omega: 31.46, zeta: 1.0   },
    slide:      { omega: 14,    zeta: 0.75  },
    drag:       { omega: 40,    zeta: 0.999 }
};

// Bounded tactile press glow (no harsh white flash on dark surfaces)
var GLOW = {
    amount: 1.15,
    stack: 2,
    reach: 0.48,
    spread: 0.90,
    hold: 0.08,
    riseSpeed: 60,
    fadeSpeed: 8.0,
    spreadSpeed: 6.5
};

var PULL = {
    smallUntil: 72,
    smallReach: 4,
    smallReachPerPx: 0.15,
    reach: 3,
    reachPerPx: 0.04,
    reachMax: 10,
    resistance: 0.55,
    stretch: 0.5,
    smallStretchMax: 0.2,
    stretchMax: 0.12
};

// Analytical damped harmonic oscillator step (underdamped, critically damped, overdamped)
function stepSpring(s, target, spring, dt) {
    if (dt <= 0) return false;
    if (dt > 0.05) dt = 0.05;
    var omega = Math.max(spring.omega, 1e-4);
    var zeta = Math.max(spring.zeta, 0.0);
    var d = s.x - target;
    if (zeta > 1.0005) {
        var sq = Math.sqrt(zeta * zeta - 1.0);
        var r1 = -omega * (zeta - sq);
        var r2 = -omega * (zeta + sq);
        var c2 = (s.v - r1 * d) / (r2 - r1);
        var c1 = d - c2;
        var er1 = Math.exp(r1 * dt);
        var er2 = Math.exp(r2 * dt);
        s.x = target + c1 * er1 + c2 * er2;
        s.v = c1 * r1 * er1 + c2 * r2 * er2;
    } else if (zeta > 0.9995) {
        var b = s.v + omega * d;
        var e = Math.exp(-omega * dt);
        s.x = target + (d + b * dt) * e;
        s.v = (s.v - omega * b * dt) * e;
    } else {
        var wd = omega * Math.sqrt(1 - zeta * zeta);
        var b2 = (s.v + zeta * omega * d) / wd;
        var e2 = Math.exp(-zeta * omega * dt);
        var cos = Math.cos(wd * dt);
        var sin = Math.sin(wd * dt);
        var x = (d * cos + b2 * sin) * e2;
        s.x = target + x;
        s.v = e2 * wd * (b2 * cos - d * sin) - zeta * omega * x;
    }
    var scale = Math.max(1, Math.abs(target));
    var settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale;
    if (settled) {
        s.x = target;
        s.v = 0;
    }
    return !settled;
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
}

function rubberBand(offset, limit) {
    if (limit <= 0) return 0;
    var sign = offset < 0 ? -1 : 1;
    var d = Math.abs(offset);
    return sign * (1.0 - (1.0 / ((d * PULL.resistance / limit) + 1.0))) * limit;
}
