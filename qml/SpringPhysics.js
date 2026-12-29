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

var GLOW = {
    amount: 3.55,
    stack: 3,
    reach: 1.65,
    spread: 3.0,
    hold: 0.06,
    riseSpeed: 60,
    fadeSpeed: 12.0,
    spreadSpeed: 10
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

// Analytical damped harmonic oscillator step
function stepSpring(s, target, spring, dt) {
    if (dt <= 0) return false;
    if (dt > 0.05) dt = 0.05;
    var omega = spring.omega;
    var zeta = spring.zeta;
    var d = s.x - target;
    if (zeta > 0.9995) {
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
