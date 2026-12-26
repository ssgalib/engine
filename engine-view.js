// Ported with permission from keir.is/revving by @probabletrain (https://x.com/probabletrain).
import { firingOrder } from "./cars.js";

let FACE_LIT = "#24272a";

let FACE_MID = "#1a1c1f";

let FACE_DARK = "#121416";

let INK = "#e6e3da";

let INK_DIM = "rgba(230,227,218,0.58)";

let INK_GHOST = "rgba(230,227,218,0.22)";

let INK_FAINT = "rgba(230,227,218,0.08)";

let STEEL = "#6b7076";

let STEEL_DARK = "#45494e";

let HOT = "#ff5a1f";

let AMBER = "#ffb21a";

let FLASH = "#fff1c9";

let DEEP_RED = "#c2160a";

let DEG = Math.PI / 180;

let clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

let lerp = (from, to, amount) => from + (to - from) * amount;

function mixHex(fromHex, toHex, amount) {
  let fromRgb = parseInt(fromHex.slice(1), 16);
  let toRgb = parseInt(toHex.slice(1), 16);
  let channel = (shift) =>
    Math.round(lerp((fromRgb >> shift) & 255, (toRgb >> shift) & 255, clamp01(amount)));
  return "rgb(".concat(channel(16), ",").concat(channel(8), ",").concat(channel(0), ")");
}

class Projection {
  setAngles(yawDeg, pitchDeg) {
    this.cy = Math.cos(yawDeg * DEG);
    this.sy = Math.sin(yawDeg * DEG);
    this.cp = Math.cos(pitchDeg * DEG);
    this.sp = Math.sin(pitchDeg * DEG);
  }
  setRock(roll, tilt = 0, twist = 0) {
    this.cw = Math.cos(twist);
    this.sw = Math.sin(twist);
    this.cr = Math.cos(roll);
    this.sr = Math.sin(roll);
    this.cn = Math.cos(tilt);
    this.sn = Math.sin(tilt);
  }
  get view() {
    return [this.sy * this.cp, this.cy * this.cp, this.sp];
  }
  px(x, y, z) {
    let twistedX = x * this.cw - y * this.sw;
    let twistedY = x * this.sw + y * this.cw;
    let tiltedX = twistedX * this.cn - z * this.sn;
    let tiltedZ = twistedX * this.sn + z * this.cn;
    let rolledY = twistedY * this.cr - tiltedZ * this.sr;
    return this.ox + this.scale * (tiltedX * this.cy - rolledY * this.sy);
  }
  py(x, y, z) {
    let twistedX = x * this.cw - y * this.sw;
    let twistedY = x * this.sw + y * this.cw;
    let tiltedX = twistedX * this.cn - z * this.sn;
    let tiltedZ = twistedX * this.sn + z * this.cn;
    let rolledY = twistedY * this.cr - tiltedZ * this.sr;
    let rolledZ = twistedY * this.sr + tiltedZ * this.cr;
    return (
      this.oy +
      this.scale * (-rolledZ * this.cp + (tiltedX * this.sy + rolledY * this.cy) * this.sp)
    );
  }
  depth(point) {
    return (point[0] * this.sy + point[1] * this.cy) * this.cp + point[2] * this.sp;
  }
  constructor(yawDeg, pitchDeg) {
    this.cy = 1;
    this.sy = 0;
    this.cp = 1;
    this.sp = 0;
    this.scale = 30;
    this.ox = 960;
    this.oy = 540;
    this.cr = 1;
    this.sr = 0;
    this.cn = 1;
    this.sn = 0;
    this.cw = 1;
    this.sw = 0;
    this.setAngles(yawDeg, pitchDeg);
  }
}

let addScaled = function (base, offset, factor = 1) {
  return [base[0] + offset[0] * factor, base[1] + offset[1] * factor, base[2] + offset[2] * factor];
};

let dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

let hullOrder = [];

function convexHull(coords) {
  let pointCount = coords.length / 2;
  hullOrder.length = 0;
  for (let i = 0; i < pointCount; i++) {
    hullOrder.push(i);
  }
  hullOrder.sort((a, b) => coords[2 * a] - coords[2 * b] || coords[2 * a + 1] - coords[2 * b + 1]);
  let cross = (origin, a, b) =>
    (coords[2 * a] - coords[2 * origin]) * (coords[2 * b + 1] - coords[2 * origin + 1]) -
    (coords[2 * a + 1] - coords[2 * origin + 1]) * (coords[2 * b] - coords[2 * origin]);
  let lower = [];
  for (let index of hullOrder) {
    for (
      ;
      lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], index) <= 0;
    ) {
      lower.pop();
    }
    lower.push(index);
  }
  let upper = [];
  for (let i = hullOrder.length - 1; i >= 0; i--) {
    let index = hullOrder[i];
    for (
      ;
      upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], index) <= 0;
    ) {
      upper.pop();
    }
    upper.push(index);
  }
  lower.pop();
  upper.pop();
  let hull = [];
  for (let index of lower.concat(upper)) {
    hull.push(coords[2 * index], coords[2 * index + 1]);
  }
  return hull;
}

let CIRCLE_COS = [];

let CIRCLE_SIN = [];

for (let i = 0; i < 22; i++) {
  CIRCLE_COS.push(Math.cos((i / 22) * Math.PI * 2));
  CIRCLE_SIN.push(Math.sin((i / 22) * Math.PI * 2));
}

function circlePoints(projection, center, axisU, axisV, radius, out = []) {
  for (let i = 0; i < 22; i++) {
    let x = center[0] + radius * (CIRCLE_COS[i] * axisU[0] + CIRCLE_SIN[i] * axisV[0]);
    let y = center[1] + radius * (CIRCLE_COS[i] * axisU[1] + CIRCLE_SIN[i] * axisV[1]);
    let z = center[2] + radius * (CIRCLE_COS[i] * axisU[2] + CIRCLE_SIN[i] * axisV[2]);
    out.push(projection.px(x, y, z), projection.py(x, y, z));
  }
  return out;
}

function tracePolygon(ctx, coords) {
  ctx.beginPath();
  ctx.moveTo(coords[0], coords[1]);
  for (let i = 2; i < coords.length; i += 2) {
    ctx.lineTo(coords[i], coords[i + 1]);
  }
  ctx.closePath();
}

function drawCylinder(
  ctx,
  projection,
  start,
  end,
  axisU,
  axisV,
  radius,
  fill,
  stroke,
  capFill,
  lineWidth = 1.4,
) {
  let axis = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
  let startRing = circlePoints(projection, start, axisU, axisV, radius);
  let endRing = circlePoints(projection, end, axisU, axisV, radius);
  tracePolygon(ctx, convexHull(startRing.concat(endRing)));
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  if (capFill) {
    tracePolygon(ctx, dot(axis, projection.view) > 0 ? endRing : startRing);
    ctx.fillStyle = capFill;
    ctx.fill();
    if (stroke) {
      ctx.stroke();
    }
  }
}

let LIGHT_DIR = [-0.35, 0.45, 0.82];

function drawBox(ctx, projection, origin, edgeA, edgeB, edgeC, fill, stroke, lineWidth = 1.4) {
  let view = projection.view;
  let visibleFaces = [];
  let unitCross = (a, b) => {
    let cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let length = Math.hypot(cross[0], cross[1], cross[2]) || 1;
    return [cross[0] / length, cross[1] / length, cross[2] / length];
  };
  let normalA = unitCross(edgeB, edgeC);
  let normalB = unitCross(edgeC, edgeA);
  let normalC = unitCross(edgeA, edgeB);
  for (let [corner, sideU, sideV, normal] of [
    [addScaled(origin, edgeA), edgeB, edgeC, normalA],
    [origin, edgeB, edgeC, [-normalA[0], -normalA[1], -normalA[2]]],
    [addScaled(origin, edgeB), edgeA, edgeC, normalB],
    [origin, edgeA, edgeC, [-normalB[0], -normalB[1], -normalB[2]]],
    [addScaled(origin, edgeC), edgeA, edgeB, normalC],
    [origin, edgeA, edgeB, [-normalC[0], -normalC[1], -normalC[2]]],
  ]) {
    if (!(dot(normal, view) <= 0.001)) {
      visibleFaces.push([corner, sideU, sideV, dot(normal, LIGHT_DIR)]);
    }
  }
  for (let [corner, sideU, sideV, light] of visibleFaces) {
    let cornerU = addScaled(corner, sideU);
    let cornerUV = addScaled(addScaled(corner, sideU), sideV);
    let cornerV = addScaled(corner, sideV);
    ctx.beginPath();
    ctx.moveTo(projection.px(...corner), projection.py(...corner));
    ctx.lineTo(projection.px(...cornerU), projection.py(...cornerU));
    ctx.lineTo(projection.px(...cornerUV), projection.py(...cornerUV));
    ctx.lineTo(projection.px(...cornerV), projection.py(...cornerV));
    ctx.closePath();
    ctx.fillStyle =
      typeof fill == "string" ? fill : light > 0.55 ? fill[0] : light > 0.1 ? fill[1] : fill[2];
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }
}

function bezier(p0, p1, p2, p3, segments, out = []) {
  for (let i = 0; i <= segments; i++) {
    let t = i / segments;
    let u = 1 - t;
    let w0 = u * u * u;
    let w1 = 3 * u * u * t;
    let w2 = 3 * u * t * t;
    let w3 = t * t * t;
    out.push([
      w0 * p0[0] + w1 * p1[0] + w2 * p2[0] + w3 * p3[0],
      w0 * p0[1] + w1 * p1[1] + w2 * p2[1] + w3 * p3[1],
      w0 * p0[2] + w1 * p1[2] + w2 * p2[2] + w3 * p3[2],
    ]);
  }
  return out;
}

let spriteCache = new Map();

function radialSprite(key, stops) {
  let sprite = spriteCache.get(key);
  if (sprite) {
    return sprite;
  }
  (sprite = document.createElement("canvas")).width = sprite.height = 128;
  let spriteCtx = sprite.getContext("2d");
  let gradient = spriteCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let [offset, color] of stops) {
    gradient.addColorStop(offset, color);
  }
  spriteCtx.fillStyle = gradient;
  spriteCtx.fillRect(0, 0, 128, 128);
  spriteCache.set(key, sprite);
  return sprite;
}

let glowSprite = () =>
  radialSprite("glow", [
    [0, "rgba(255,180,70,1)"],
    [1, "rgba(255,180,70,0)"],
  ]);

let pulseSprite = () =>
  radialSprite("pulse", [
    [0, "rgba(255,240,200,1)"],
    [0.35, "rgba(255,150,60,0.55)"],
    [1, "rgba(255,80,20,0)"],
  ]);

let hotFlameSprite = () =>
  radialSprite("flamehot", [
    [0, "rgba(255,250,225,1)"],
    [0.5, "rgba(255,180,50,0.45)"],
    [1, "rgba(200,30,10,0)"],
  ]);

let coolFlameSprite = () =>
  radialSprite("flamecool", [
    [0, "rgba(255,150,40,0.9)"],
    [0.5, "rgba(255,70,10,0.4)"],
    [1, "rgba(255,70,10,0)"],
  ]);

let HEAT_STOPS = [
  [0, 63, 64, 68],
  [0.35, 125, 38, 30],
  [0.7, 230, 76, 24],
  [1, 255, 196, 120],
];

function heatColor(heat, alpha = 1) {
  heat = heat < 0 ? 0 : heat > 1 ? 1 : heat;
  let stop = 1;
  for (; stop < HEAT_STOPS.length - 1 && HEAT_STOPS[stop][0] < heat;) {
    stop++;
  }
  let [lowPos, lowR, lowG, lowB] = HEAT_STOPS[stop - 1];
  let [highPos, highR, highG, highB] = HEAT_STOPS[stop];
  let mix = (heat - lowPos) / (highPos - lowPos);
  return "rgba("
    .concat(Math.round(lowR + (highR - lowR) * mix), ",")
    .concat(Math.round(lowG + (highG - lowG) * mix), ",")
    .concat(Math.round(lowB + (highB - lowB) * mix), ",")
    .concat(alpha, ")");
}

class Particles {
  get count() {
    return this.x.length;
  }
  spawn(x, y, vx, vy, life, size, grav, shrink) {
    if (!(this.x.length >= this.cap)) {
      this.x.push(x);
      this.y.push(y);
      this.vx.push(vx);
      this.vy.push(vy);
      this.age.push(0);
      this.life.push(life);
      this.size.push(size);
      this.grav.push(grav);
      this.shrink.push(shrink);
    }
  }
  clear() {
    for (let list of [
      this.x,
      this.y,
      this.vx,
      this.vy,
      this.age,
      this.life,
      this.size,
      this.grav,
      this.shrink,
    ]) {
      list.length = 0;
    }
  }
  step(dt) {
    let alive = 0;
    for (let i = 0; i < this.x.length; i++) {
      let age = this.age[i] + dt;
      if (!(age >= this.life[i])) {
        this.vy[i] += this.grav[i] * dt;
        this.vx[i] *= 1 - 2 * dt;
        this.x[alive] = this.x[i] + this.vx[i] * dt;
        this.y[alive] = this.y[i] + this.vy[i] * dt;
        this.vx[alive] = this.vx[i];
        this.vy[alive] = this.vy[i];
        this.age[alive] = age;
        this.life[alive] = this.life[i];
        this.size[alive] = this.size[i];
        this.grav[alive] = this.grav[i];
        this.shrink[alive] = this.shrink[i];
        alive++;
      }
    }
    for (let list of [
      this.x,
      this.y,
      this.vx,
      this.vy,
      this.age,
      this.life,
      this.size,
      this.grav,
      this.shrink,
    ]) {
      list.length = alive;
    }
  }
  draw(ctx) {
    if (this.x.length) {
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < this.x.length; i++) {
        let progress = this.age[i] / this.life[i];
        ctx.fillStyle = "rgba(255,"
          .concat(Math.round(210 - 150 * progress), ",")
          .concat(Math.round(110 - 100 * progress), ",")
          .concat((0.95 * (1 - progress)).toFixed(3), ")");
        ctx.beginPath();
        ctx.arc(
          this.x[i],
          this.y[i],
          Math.max(0.5, this.size[i] * (1 - this.shrink[i] * progress)),
          0,
          2 * Math.PI,
        );
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    }
  }
  constructor(cap) {
    this.cap = cap;
    this.x = [];
    this.y = [];
    this.vx = [];
    this.vy = [];
    this.age = [];
    this.life = [];
    this.size = [];
    this.grav = [];
    this.shrink = [];
  }
}

let X_AXIS = [1, 0, 0];

let cumulativeLength = (points) => {
  let lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(
      lengths[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
          points[i][2] - points[i - 1][2],
        ),
    );
  }
  let total = lengths[lengths.length - 1] || 1;
  return lengths.map((length) => length / total);
};

let complexMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];

let compress = (vector) => {
  let magnitude = Math.hypot(vector[0], vector[1]);
  if (magnitude < 1e-6) {
    return [0, 0];
  }
  let factor = Math.pow(magnitude, 0.6) / magnitude;
  return [vector[0] * factor, vector[1] * factor];
};

function balancePhases(positions, phases) {
  let count = phases.length;
  if (count < 3 || count > 8) {
    return phases;
  }
  let imbalance = (order) => {
    let firstCos = 0;
    let firstSin = 0;
    let secondCos = 0;
    let secondSin = 0;
    for (let i = 0; i < count; i++) {
      firstCos += positions[i] * Math.cos(order[i]);
      firstSin += positions[i] * Math.sin(order[i]);
      secondCos += positions[i] * Math.cos(2 * order[i]);
      secondSin += positions[i] * Math.sin(2 * order[i]);
    }
    return (
      firstCos * firstCos + firstSin * firstSin + secondCos * secondCos + secondSin * secondSin
    );
  };
  let current = phases.slice();
  let best = current.slice();
  let bestScore = imbalance(current);
  let counters = Array(count).fill(0);
  let level = 0;
  for (; level < count;) {
    if (counters[level] < level) {
      let swapIndex = level % 2 ? counters[level] : 0;
      [current[swapIndex], current[level]] = [current[level], current[swapIndex]];
      let score = imbalance(current);
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = current.slice();
      }
      counters[level]++;
      level = 0;
    } else {
      counters[level] = 0;
      level++;
    }
  }
  return best;
}

let SHAKE = Math.sqrt(0.6);

class EngineView {
  build(car, order) {
    let key = [
      car.name,
      car.cylinders,
      car.layout,
      car.bankAngle,
      car.tailLength,
      car.chamber,
      car.headerLength,
      order.map((entry) => entry.angle).join(","),
    ].join("|");
    if (key === this.key) {
      return;
    }
    this.key = key;
    this.pulses = [];
    this.code = car.name.match(/\(([^)]*)\)/)?.[1]?.split(",")[0] ?? "";
    if (this.code.length > 14) {
      this.code = "";
    }
    let cylinders = car.cylinders;
    this.rotary = car.layout === "rotary";
    let isInline = car.layout === "inline" || cylinders === 1 || this.rotary;
    this.inline = isInline;
    this.flat = !isInline && car.layout === "flat";
    let halfAngle = isInline ? 0 : this.flat ? 90 : Math.max(8, car.bankAngle / 2);
    this.half = halfAngle;
    let halfSin = Math.sin(halfAngle * DEG);
    let halfCos = Math.cos(halfAngle * DEG);
    let firingFor = (cyl) => order.find((entry) => entry.cyl === cyl);
    let banks = [];
    let makeBank = (axis, out, near) => ({
      a: axis,
      out: out,
      near: near,
      cyls: [],
      route: [],
      can: [
        [0, 0, 0],
        [0, 0, 0],
      ],
      headers: [],
      C: [0, 0, 0],
      tip: [0, 0, 0],
    });
    if (this.rotary) {
      banks.push(makeBank([0, 0, 1], [1, 0, 0], true));
      for (let i = 0; i < cylinders; i++) {
        banks[0].cyls.push({
          cyl: 3 * i,
          x: 0,
          y: (i - (cylinders - 1) / 2) * 3.1,
          fire: firingFor(3 * i)?.angle ?? 0,
        });
      }
    } else if (isInline) {
      banks.push(makeBank([0, 0, 1], [0, 1, 0], true));
      for (let i = 0; i < cylinders; i++) {
        banks[0].cyls.push({
          cyl: i,
          x: (i - (cylinders - 1) / 2) * 2.5,
          fire: firingFor(i)?.angle ?? 0,
        });
      }
    } else {
      banks.push(makeBank([0, -halfSin, halfCos], [0, -halfCos, -halfSin], false));
      banks.push(makeBank([0, halfSin, halfCos], [0, halfCos, -halfSin], true));
      let perBank = Math.ceil(cylinders / 2);
      for (let cyl = 0; cyl < cylinders; cyl++) {
        let firing = firingFor(cyl);
        let bankIndex = firing?.bank ?? cyl % 2;
        let slot = Math.floor(cyl / 2);
        banks[bankIndex].cyls.push({
          cyl: cyl,
          x: (slot - (perBank - 1) / 2) * 2.5 + (bankIndex ? 0.4 : -0.4),
          fire: firing?.angle ?? 0,
        });
      }
    }
    this.banks = banks.filter((bank) => bank.cyls.length);
    let cylXs = this.banks.flatMap((bank) => bank.cyls.map((cyl) => cyl.x));
    this.xMin = this.rotary ? -2.01 : Math.min(...cylXs);
    this.xMax = this.rotary ? 2.01 : Math.max(...cylXs);
    this.vib = this.vibration(car);
    let tailLength = 0.7 + 0.7 * car.tailLength;
    let canLength = 1.5 + 2.4 * car.chamber;
    let headerLength = 1.2 + 0.9 * car.headerLength;
    for (let bank of this.banks) {
      let bankPoint = (x, alongBore, alongOut) => [
        x + bank.a[0] * alongBore + bank.out[0] * alongOut,
        bank.a[1] * alongBore + bank.out[1] * alongOut,
        bank.a[2] * alongBore + bank.out[2] * alongOut,
      ];
      let collectorZ = this.rotary ? -0.55 : this.flat ? -1.35 - headerLength : -2.2;
      let collectorY = this.rotary
        ? 0
        : isInline
          ? 2.5 + 0.4 * headerLength
          : Math.sign(bank.a[1]) *
            (this.flat
              ? 4.5
              : Math.max(2.9, Math.abs(bankPoint(0, 2.2, 2.4 + 0.3 * headerLength)[1])));
      let collector = [
        this.xMax + (this.rotary ? 1.6 + 0.5 * headerLength : 1.7),
        collectorY,
        collectorZ,
      ];
      bank.C = collector;
      let canStart = addScaled(collector, X_AXIS, 2);
      let canEnd = addScaled(canStart, X_AXIS, canLength);
      bank.can = [canStart, canEnd];
      bank.tip = addScaled(canEnd, X_AXIS, tailLength);
      let cylCount = bank.cyls.length;
      bank.cyls.forEach((cyl, index) => {
        let port = this.rotary ? [1.59, cyl.y ?? 0, collectorZ] : bankPoint(cyl.x, 5.3, 1.35);
        let perColumn = cylCount > 3 ? 2 : 1;
        let row = Math.floor(index / perColumn) - (Math.ceil(cylCount / perColumn) - 1) / 2;
        let column = (index % perColumn) - (perColumn - 1) / 2;
        let mergePoint = this.rotary
          ? addScaled(collector, [0, 1, 0], (index - (cylCount - 1) / 2) * 0.4)
          : addScaled(collector, [0, 0.36 * row, 0.4 * column]);
        let header = (function (points, cornerRadius) {
          let smoothed = [points[0]];
          let trimToward = (corner, neighbor) => {
            let toNeighbor = addScaled(neighbor, corner, -1);
            let distance = Math.hypot(...toNeighbor) || 1;
            return addScaled(corner, toNeighbor, Math.min(cornerRadius, distance / 2) / distance);
          };
          for (let i = 1; i < points.length - 1; i++) {
            let corner = points[i];
            let entry = trimToward(corner, points[i - 1]);
            let exit = trimToward(corner, points[i + 1]);
            smoothed.push(
              ...bezier(
                entry,
                addScaled(entry, addScaled(corner, entry, -1), 2 / 3),
                addScaled(exit, addScaled(corner, exit, -1), 2 / 3),
                exit,
                6,
              ),
            );
          }
          smoothed.push(points[points.length - 1]);
          return smoothed;
        })(
          [
            port,
            addScaled(
              port,
              bank.out,
              this.rotary ? 0.45 : this.flat ? headerLength : 0.6 * headerLength,
            ),
            addScaled(mergePoint, X_AXIS, this.rotary || this.flat ? -0.5 : -0.8),
            mergePoint,
          ],
          this.rotary ? 0.35 : 0.55,
        );
        bank.headers.push(header);
        let routePoints = header.concat([
          addScaled(collector, X_AXIS, 1.1),
          canStart,
          canEnd,
          bank.tip,
        ]);
        bank.route.push({ pts: routePoints, cum: cumulativeLength(routePoints) });
      });
    }
  }
  vibration(car) {
    if (this.rotary) {
      return { p1: [0, 0], f2y: [0, 0], f2z: [0, 0], c1: [0, 0], c2y: [0, 0], c2z: [0, 0] };
    }
    let crossOrder =
      car.layout === "flat" && car.cylinders > 1 ? firingOrder({ ...car, crank: "cross" }) : null;
    let phaseOf = (cyl) => {
      return (
        ((((crossOrder?.find((entry) => entry.cyl === cyl.cyl)?.angle ?? cyl.fire) % 360) + 360) %
          360) *
        DEG
      );
    };
    let xCenter = (this.xMin + this.xMax) / 2;
    let xHalfSpan = Math.max(1, (this.xMax - this.xMin) / 2 + 0.4);
    let throws = [];
    if (this.flat) {
      let pinsByX = new Map();
      for (let bank of this.banks) {
        for (let cyl of bank.cyls) {
          let pinKey = Math.round((cyl.x + (bank.a[1] > 0 ? -0.4 : 0.4)) * 100);
          if (!pinsByX.has(pinKey)) {
            pinsByX.set(pinKey, { x: pinKey / 100, phi: phaseOf(cyl), cyls: [] });
          }
          pinsByX.get(pinKey).cyls.push({ b: bank, q: cyl });
        }
      }
      let pins = Array.from(pinsByX.values()).sort((a, b) => a.x - b.x);
      let phases = balancePhases(
        pins.map((pin) => (pin.x - xCenter) / xHalfSpan),
        pins.map((pin) => pin.phi),
      );
      pins.forEach((pin, pinIndex) => {
        for (let { b: bank, q: cyl } of pin.cyls) {
          throws.push({
            bore: [bank.a[1], bank.a[2]],
            dx: (cyl.x - xCenter) / xHalfSpan,
            phi: phases[pinIndex],
          });
        }
      });
    } else {
      for (let bank of this.banks) {
        let sorted = bank.cyls.slice().sort((a, b) => a.x - b.x);
        let phases = balancePhases(
          sorted.map((cyl) => (cyl.x - xCenter) / xHalfSpan),
          sorted.map(phaseOf),
        );
        sorted.forEach((cyl, i) =>
          throws.push({
            bore: [bank.a[1], bank.a[2]],
            dx: (cyl.x - xCenter) / xHalfSpan,
            phi: phases[i],
          }),
        );
      }
    }
    let primaryY = [0, 0];
    let primaryZ = [0, 0];
    let secondaryY = [0, 0];
    let secondaryZ = [0, 0];
    let coupleY = [0, 0];
    let coupleZ = [0, 0];
    let secondaryCoupleY = [0, 0];
    let secondaryCoupleZ = [0, 0];
    for (let { bore: bore, dx: dx, phi: phi } of throws) {
      let firstOrder = [Math.cos(-phi), Math.sin(-phi)];
      let secondOrder = [Math.cos(-2 * phi), Math.sin(-2 * phi)];
      for (let i = 0; i < 2; i++) {
        primaryY[i] += bore[0] * firstOrder[i];
        primaryZ[i] += bore[1] * firstOrder[i];
        secondaryY[i] += 0.3 * bore[0] * secondOrder[i];
        secondaryZ[i] += 0.3 * bore[1] * secondOrder[i];
        coupleY[i] += dx * bore[0] * firstOrder[i];
        coupleZ[i] += dx * bore[1] * firstOrder[i];
        secondaryCoupleY[i] += 0.3 * dx * bore[0] * secondOrder[i];
        secondaryCoupleZ[i] += 0.3 * dx * bore[1] * secondOrder[i];
      }
    }
    let throwCount = Math.max(1, throws.length);
    let rotating = (yPart, zPart) => [
      (yPart[0] - zPart[1]) / 2 / throwCount,
      (yPart[1] + zPart[0]) / 2 / throwCount,
    ];
    let average = (sum) => [sum[0] / throwCount, sum[1] / throwCount];
    let dropTiny = (vector) => (Math.hypot(vector[0], vector[1]) < 0.001 ? [0, 0] : vector);
    return {
      p1: compress(dropTiny(rotating(primaryY, primaryZ))),
      f2y: compress(dropTiny(average(secondaryY))),
      f2z: compress(dropTiny(average(secondaryZ))),
      c1: compress(dropTiny(rotating(coupleY, coupleZ))),
      c2y: compress(dropTiny(average(secondaryCoupleY))),
      c2z: compress(dropTiny(average(secondaryCoupleZ))),
    };
  }
  fit(centerX, centerY, width, height, maxScale) {
    let projection = this.P;
    projection.setRock(0);
    projection.scale = 1;
    projection.ox = 0;
    projection.oy = 0;
    let points = [];
    for (let bank of this.banks) {
      for (let cyl of bank.cyls) {
        if (this.rotary) {
          let y = cyl.y ?? 0;
          points.push([-1.75, y, 3.71], [1.75, y, 3.71]);
          points.push([-2.01 - 0.9, y, -2.05], [2.01, y, -2.05]);
          points.push([0, y - 0.6 - 1.4, 0], [0, y + 0.6 + 1.2, 0]);
        } else {
          points.push(addScaled([cyl.x, 0, 0], bank.a, 6.57));
          points.push(addScaled(addScaled([cyl.x, 0, 0], bank.a, 5.95), bank.out, 1.4));
        }
      }
      points.push(bank.tip, addScaled(bank.C, [0, 0, 1], 0.6));
    }
    points.push([this.xMin - 2.2, 0, -2.2], [this.xMin - 2.2, 0, 2.2], [0, 0, -3.3]);
    let minX = 1 / 0;
    let maxX = -1 / 0;
    let minY = 1 / 0;
    let maxY = -1 / 0;
    for (let point of points) {
      let x = projection.px(...point);
      let y = projection.py(...point);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    let scale = Math.min(maxScale, width / (maxX - minX), height / (maxY - minY));
    projection.scale = scale;
    projection.ox = centerX - scale * (minX + maxX) * 0.5;
    projection.oy = centerY - scale * (minY + maxY) * 0.5;
  }
  fire(cyl, load, delay) {
    let xHalfSpan = Math.max(1, (this.xMax - this.xMin) / 2);
    let rotorCyl = this.rotary ? 3 * Math.floor(cyl / 3) : cyl;
    for (let bankIndex = 0; bankIndex < this.banks.length; bankIndex++) {
      let bank = this.banks[bankIndex];
      let cylIndex = bank.cyls.findIndex((entry) => entry.cyl === rotorCyl);
      if (cylIndex < 0) {
        continue;
      }
      if (this.pulses.length < 160) {
        this.pulses.push({
          bank: bankIndex,
          k: cylIndex,
          u: delay / PULSE_TIME,
          hot: 0.3 + 0.7 * load,
        });
      }
      this.cylFlash[cyl] = 1;
      this.cylRing[cyl] = 1;
      let projection = this.P;
      let cylinder = bank.cyls[cylIndex];
      let plugTop = this.rotary ? [-1.69, cylinder.y ?? 0, 0] : this.pt(bank, cylinder.x, 4.5, 0);
      let plugInner = this.rotary ? [-0.69, cylinder.y ?? 0, 0] : this.pt(bank, cylinder.x, 3.5, 0);
      let originX = projection.px(...plugTop);
      let originY = projection.py(...plugTop);
      let dirX = projection.px(...plugInner) - originX;
      let dirY = projection.py(...plugInner) - originY;
      let dirLength = Math.hypot(dirX, dirY) || 1;
      dirX /= dirLength;
      dirY /= dirLength;
      let unit = projection.scale / 50;
      let spread = 0.9 * projection.scale;
      let sparkCount = 3 + Math.round(6 * load);
      for (let n = 0; n < sparkCount; n++) {
        let offset = (Math.random() - 0.5) * 0.6 * spread;
        let speed = (120 + 260 * Math.random()) * unit;
        let sideways = (Math.random() - 0.5) * 120 * unit;
        this.sparks.spawn(
          originX - dirY * offset,
          originY + dirX * offset,
          dirX * speed - dirY * sideways,
          dirY * speed + dirX * sideways,
          0.15 + 0.2 * Math.random(),
          (1.5 + 2 * Math.random()) * unit,
          300 * unit,
          0.6,
        );
      }
      return {
        xn: this.rotary ? 0 : (bank.cyls[cylIndex].x - (this.xMin + this.xMax) / 2) / xHalfSpan,
        side: Math.sign(bank.a[1]),
      };
    }
    return { xn: 0, side: 0 };
  }
  pop(size) {
    let bankIndex = this.banks.length > 1 ? (this.flameBank = 1 - this.flameBank) : 0;
    this.flames[bankIndex] = Math.min(1, Math.max(this.flames[bankIndex], 0.55 + 0.9 * size));
    this.seed[bankIndex] = 100 * Math.random();
    this.popQueue[bankIndex] = Math.max(this.popQueue[bankIndex], 0.001 + size);
  }
  draw(ctx, frame) {
    let projection = this.P;
    let { dt: dt } = frame;
    for (let pulse of this.pulses) {
      pulse.u += dt / PULSE_TIME;
      pulse.hot *= 1 - 1.2 * dt;
    }
    this.pulses = this.pulses.filter((pulse) => pulse.u < 1);
    for (let i = 0; i < 2; i++) {
      this.flames[i] = Math.max(0, this.flames[i] - dt / 0.19);
    }
    for (let i = 0; i < 16; i++) {
      this.cylFlash[i] = Math.max(0, this.cylFlash[i] - dt / 0.22);
      this.cylRing[i] = Math.max(0, this.cylRing[i] - dt / 0.3);
    }
    this.tau += dt;
    this.sparks.step(dt);
    this.embers.step(dt);
    this.turboAngle += 70 * frame.turbo * dt;
    this.labels.length = 0;
    let nearBanks = this.banks.filter((bank) => bank.near);
    let farBanks = this.banks.filter((bank) => !bank.near);
    projection.scale;
    {
      let shadow = [];
      let halfWidth = this.inline ? 3.2 : 4.4;
      for (let [x, y] of [
        [this.xMin - 2.4, -halfWidth],
        [this.xMin - 2.4, halfWidth],
        [Math.max(...this.banks.map((bank) => bank.tip[0])), halfWidth],
        [Math.max(...this.banks.map((bank) => bank.tip[0])), -halfWidth],
      ]) {
        shadow.push(projection.px(x, y, -3.3), projection.py(x, y, -3.3));
      }
      tracePolygon(ctx, convexHull(shadow));
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fill();
    }
    if (this.rotary) {
      this.drawRotaryIntake(ctx);
      this.drawRotors(ctx, frame);
    } else {
      this.drawFlywheel(ctx, frame);
      if (this.inline) {
        this.drawIntakeInline(ctx, frame);
      }
      for (let bank of farBanks) {
        this.drawExhaust(ctx, bank, frame);
      }
      this.drawCrankcase(ctx);
      this.drawCrank(ctx, frame);
      for (let bank of farBanks) {
        this.drawBank(ctx, bank, frame);
      }
      if (!this.inline) {
        this.drawVee(ctx, frame);
      }
      for (let bank of nearBanks) {
        this.drawBank(ctx, bank, frame);
      }
    }
    if (this.inline && frame.induction === "super") {
      this.drawBlower(ctx, frame, [this.xMin, -3.4, 5.55]);
    }
    this.sparks.draw(ctx);
    for (let bank of nearBanks) {
      this.drawExhaust(ctx, bank, frame);
    }
    if (!this.rotary) {
      this.drawPulley(ctx, frame);
    }
    this.embers.draw(ctx);
    let frontBank = nearBanks[0] ?? this.banks[0];
    let midHeader = frontBank.headers[Math.floor(frontBank.headers.length / 2)];
    let headerPoint = midHeader[Math.floor(0.45 * midHeader.length)];
    this.anchors.header = [projection.px(...headerPoint), projection.py(...headerPoint)];
    this.anchors.tip = [projection.px(...frontBank.tip), projection.py(...frontBank.tip)];
    this.anchors.crank = this.rotary
      ? [projection.px(0, -3.1, 0), projection.py(0, -3.1, 0)]
      : [projection.px(this.xMin - 1.2, 0, 0), projection.py(this.xMin - 1.2, 0, 0)];
    let firstCyl = frontBank.cyls[0];
    let headPoint = this.rotary
      ? [-0.6, firstCyl.y ?? 0, 2.01 + 0.3]
      : addScaled(addScaled([firstCyl.x, 0, 0], frontBank.a, 6.57), frontBank.out, -0.6);
    this.anchors.head = [projection.px(...headPoint), projection.py(...headPoint)];
  }
  pt(bank, x, alongBore, alongOut) {
    return [
      x + bank.a[0] * alongBore + bank.out[0] * alongOut,
      bank.a[1] * alongBore + bank.out[1] * alongOut,
      bank.a[2] * alongBore + bank.out[2] * alongOut,
    ];
  }
  trochoid(y, angle) {
    return [
      0.26 * Math.sin(3 * angle) + 1.75 * Math.sin(angle),
      y,
      0.26 * Math.cos(3 * angle) + 1.75 * Math.cos(angle),
    ];
  }
  drawRotors(ctx, frame) {
    let projection = this.P;
    let scale = projection.scale;
    let bank = this.banks[0];
    let rotorCount = bank.cyls.length;
    let rotors = bank.cyls.slice().sort((a, b) => {
      return (a.y ?? 0) - (b.y ?? 0);
    });
    let crankAngle = frame.crankDeg * DEG;
    let axisX = [1, 0, 0];
    let axisZ = [0, 0, 1];
    let housingOutline = (y) => {
      let outline = [];
      for (let i = 0; i < 60; i++) {
        let point = this.trochoid(y, (i / 60) * Math.PI * 2);
        outline.push(projection.px(...point), projection.py(...point));
      }
      return outline;
    };
    let frontY = (rotors[0].y ?? 0) - 0.6;
    let backY = (rotors[rotors.length - 1].y ?? 0) + 0.6;
    {
      let clutchGap = (1 - frame.clutch) * 0.55;
      drawCylinder(
        ctx,
        projection,
        [0, frontY - 1.9 - clutchGap, 0],
        [0, frontY - 1.6 - clutchGap, 0],
        axisX,
        axisZ,
        1.6,
        STEEL_DARK,
        INK,
        STEEL,
        1.4,
      );
      drawCylinder(
        ctx,
        projection,
        [0, frontY - 1.5, 0],
        [0, frontY - 1.1, 0],
        axisX,
        axisZ,
        1.95,
        FACE_MID,
        INK,
        FACE_LIT,
        1.5,
      );
      let steps = blurSteps(frame.sweepDeg);
      for (let i = 0; i < steps; i++) {
        ctx.globalAlpha = Math.min(1, 1.4 / steps);
        for (let j = 0; j < 6; j++) {
          let boltAngle = crankAngle - (frame.sweepDeg * DEG * i) / steps + (j / 6) * Math.PI * 2;
          tracePolygon(
            ctx,
            circlePoints(
              projection,
              [1.25 * Math.sin(boltAngle), frontY - 1.09, 1.25 * Math.cos(boltAngle)],
              axisX,
              axisZ,
              0.26,
            ),
          );
          ctx.fillStyle = INK_DIM;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      this.anchors.flywheel = [
        projection.px(0, frontY - 1.3, -1.95),
        projection.py(0, frontY - 1.3, -1.95),
      ];
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.5 * scale;
    ctx.beginPath();
    ctx.moveTo(projection.px(0, frontY - 1.1, 0), projection.py(0, frontY - 1.1, 0));
    ctx.lineTo(projection.px(0, backY + 0.9, 0), projection.py(0, backY + 0.9, 0));
    ctx.stroke();
    ctx.strokeStyle = STEEL;
    ctx.lineWidth = 0.32 * scale;
    ctx.stroke();
    let glow = glowSprite();
    let unit = scale / 50;
    rotors.forEach((rotor) => {
      let rotorIndex = Math.floor(rotor.cyl / 3);
      let y = rotor.y ?? 0;
      let frontFace = y - 0.6;
      let backFace = y + 0.6;
      let rotorAngle = crankAngle / 3 + (210 - (360 * rotorIndex) / rotorCount / 3) * DEG;
      let center = [0.26 * Math.sin(crankAngle), y, 0.26 * Math.cos(crankAngle)];
      let apex = (apexIndex, apexY) => {
        let angle = rotorAngle + (2 * apexIndex * Math.PI) / 3;
        return [center[0] + 1.75 * Math.sin(angle), apexY, center[2] + 1.75 * Math.cos(angle)];
      };
      let frontOutline = housingOutline(frontFace);
      let backOutline = housingOutline(backFace);
      tracePolygon(ctx, frontOutline);
      ctx.fillStyle = "rgba(18,20,22,0.82)";
      ctx.fill();
      ctx.strokeStyle = INK_GHOST;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      tracePolygon(ctx, convexHull(frontOutline.concat(backOutline)));
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        let chamberOffset = (3 - i) % 3;
        let flash = this.cylFlash[3 * rotorIndex + chamberOffset] * (0.45 + 0.55 * frame.load);
        if (flash < 0.02) {
          continue;
        }
        let startAngle = rotorAngle + (2 * i * Math.PI) / 3;
        let endAngle = startAngle + (2 * Math.PI) / 3;
        let chamber = [];
        let apexA = apex(i, y);
        let apexB = apex(i + 1, y);
        chamber.push(projection.px(...apexA), projection.py(...apexA));
        for (let k = 0; k <= 10; k++) {
          let point = this.trochoid(y, startAngle + ((endAngle - startAngle) * k) / 10);
          chamber.push(projection.px(...point), projection.py(...point));
        }
        chamber.push(projection.px(...apexB), projection.py(...apexB));
        let chamberMid = this.trochoid(y, (startAngle + endAngle) / 2);
        let gradient = ctx.createRadialGradient(
          projection.px(...chamberMid),
          projection.py(...chamberMid),
          0,
          projection.px(...chamberMid),
          projection.py(...chamberMid),
          1.3 * scale,
        );
        gradient.addColorStop(0, "rgba(255,250,230,".concat((0.98 * flash).toFixed(3), ")"));
        gradient.addColorStop(0.45, "rgba(255,190,80,".concat((0.8 * flash).toFixed(3), ")"));
        gradient.addColorStop(1, "rgba(220,60,20,".concat((0.25 * flash).toFixed(3), ")"));
        tracePolygon(ctx, chamber);
        ctx.fillStyle = gradient;
        ctx.fill();
      }
      let rotorOutline = (faceY) => {
        let outline = [];
        for (let i = 0; i < 3; i++) {
          let from = apex(i, faceY);
          let to = apex(i + 1, faceY);
          for (let j = 0; j < 8; j++) {
            let fraction = j / 8;
            let bulge = 0.2 * Math.sin(Math.PI * fraction);
            let edgeX = from[0] + (to[0] - from[0]) * fraction;
            let edgeZ = from[2] + (to[2] - from[2]) * fraction;
            let dx = edgeX - center[0];
            let dz = edgeZ - center[2];
            let distance = Math.hypot(dx, dz) || 1;
            let x = edgeX + (dx / distance) * bulge;
            let z = edgeZ + (dz / distance) * bulge;
            outline.push(projection.px(x, faceY, z), projection.py(x, faceY, z));
          }
        }
        return outline;
      };
      let rotorFront = rotorOutline(frontFace + 0.08);
      let rotorBack = rotorOutline(backFace - 0.08);
      tracePolygon(ctx, convexHull(rotorFront.concat(rotorBack)));
      ctx.fillStyle = STEEL_DARK;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      tracePolygon(ctx, rotorBack);
      ctx.fillStyle = FACE_MID;
      ctx.fill();
      ctx.stroke();
      tracePolygon(
        ctx,
        circlePoints(projection, [center[0], backFace - 0.08, center[2]], axisX, axisZ, 0.62),
      );
      ctx.fillStyle = FACE_DARK;
      ctx.fill();
      ctx.strokeStyle = INK_DIM;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
      tracePolygon(ctx, circlePoints(projection, [0, backFace - 0.07, 0], axisX, axisZ, 0.3));
      ctx.fillStyle = STEEL;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.stroke();
      tracePolygon(ctx, backOutline);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      for (let side of [-1, 1]) {
        tracePolygon(
          ctx,
          circlePoints(projection, [0.55 * side, backFace, 0.74], axisX, axisZ, 0.22),
        );
        ctx.fillStyle = FACE_LIT;
        ctx.fill();
        ctx.strokeStyle = INK_DIM;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      let rotorFlash = Math.max(
        this.cylFlash[3 * rotorIndex],
        this.cylFlash[3 * rotorIndex + 1],
        this.cylFlash[3 * rotorIndex + 2],
      );
      for (let plugZ of [0.33, -0.33]) {
        let plugBase = [-1.54, y, plugZ];
        let plugTip = [-2.04, y, plugZ];
        ctx.beginPath();
        ctx.moveTo(projection.px(...plugBase), projection.py(...plugBase));
        ctx.lineTo(projection.px(...plugTip), projection.py(...plugTip));
        ctx.strokeStyle = INK_DIM;
        ctx.lineWidth = 0.14 * scale + 1;
        ctx.lineCap = "round";
        ctx.stroke();
        tracePolygon(
          ctx,
          circlePoints(projection, addScaled(plugTip, [-0.12, 0, 0]), [0, 1, 0], axisZ, 0.12),
        );
        ctx.fillStyle = rotorFlash > 0.6 ? AMBER : FACE_LIT;
        ctx.fill();
      }
      let glowStrength = rotorFlash * (0.45 + 0.55 * frame.load);
      if (glowStrength > 0.02) {
        let glowPoint = [-0.99, y, 0];
        let glowX = projection.px(...glowPoint);
        let glowY = projection.py(...glowPoint);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.55 * glowStrength;
        let glowSize = 300 * unit;
        ctx.drawImage(glow, glowX - glowSize / 2, glowY - glowSize / 2, glowSize, glowSize);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
      let labelPoint = [0, y, 2.01 + 0.9];
      this.labels.push({
        x: projection.px(...labelPoint),
        y: projection.py(...labelPoint),
        cyl: rotorIndex,
      });
    });
  }
  drawRotaryIntake(ctx) {
    let projection = this.P;
    let bank = this.banks[0];
    let scale = projection.scale;
    let plenumX = -(2.01 + 0.9);
    let rotorYs = bank.cyls.map((cyl) => {
      return cyl.y ?? 0;
    });
    for (let cyl of bank.cyls) {
      let y = cyl.y ?? 0;
      let runner = bezier(
        [-0.55, y + 0.6, 0.74],
        [-1.3, y + 0.6 + 0.4, 0.99],
        [plenumX + 0.3, y + 0.3, 1.55],
        [plenumX, y, 1.25],
        6,
      );
      ctx.beginPath();
      ctx.moveTo(projection.px(...runner[0]), projection.py(...runner[0]));
      for (let point of runner) {
        ctx.lineTo(projection.px(...point), projection.py(...point));
      }
      ctx.strokeStyle = INK_DIM;
      ctx.lineWidth = 0.42 * scale + 2.5;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.strokeStyle = FACE_LIT;
      ctx.lineWidth = 0.42 * scale;
      ctx.stroke();
    }
    let plenumStart = Math.min(...rotorYs) - 1;
    let plenumEnd = Math.max(...rotorYs) + 1.1;
    drawCylinder(
      ctx,
      projection,
      [plenumX, plenumStart, 1.25],
      [plenumX, plenumEnd, 1.25],
      [1, 0, 0],
      [0, 0, 1],
      0.5,
      FACE_MID,
      INK_DIM,
      FACE_LIT,
      1.3,
    );
    this.anchors.intake = [
      projection.px(plenumX, plenumEnd, 1.25),
      projection.py(plenumX, plenumEnd, 1.25),
    ];
  }
  drawCrankcase(ctx) {
    let projection = this.P;
    let startX = this.xMin - 1.4;
    let length = this.xMax - this.xMin + 2.8;
    let halfWidth = this.inline ? 1.5 : this.flat ? 2 : 2.1;
    drawBox(
      ctx,
      projection,
      [startX, -halfWidth, -1.9],
      [length, 0, 0],
      [0, 2 * halfWidth, 0],
      [0, 0, this.flat ? 3.8 : 3.4],
      "rgba(255,255,255,0.02)",
      INK_GHOST,
      1.2,
    );
    drawBox(
      ctx,
      projection,
      [startX + 0.5, -halfWidth + 0.4, -3],
      [length - 1, 0, 0],
      [0, 2 * halfWidth - 0.8, 0],
      [0, 0, 1.1],
      [FACE_LIT, FACE_MID, FACE_DARK],
      INK_DIM,
      1.2,
    );
  }
  drawCrank(ctx, frame) {
    let projection = this.P;
    let scale = projection.scale;
    let startX = this.xMin - 1.9;
    let endX = this.xMax + 1.4;
    ctx.lineCap = "round";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.62 * scale;
    ctx.beginPath();
    ctx.moveTo(projection.px(startX, 0, 0), projection.py(startX, 0, 0));
    ctx.lineTo(projection.px(endX, 0, 0), projection.py(endX, 0, 0));
    ctx.stroke();
    ctx.strokeStyle = STEEL;
    ctx.lineWidth = 0.42 * scale;
    ctx.stroke();
    let steps = blurSteps(frame.sweepDeg);
    let stepAlpha = Math.min(1, 1.5 / steps);
    let drawnThrows = new Set();
    for (let bank of this.banks) {
      for (let cyl of bank.cyls) {
        let throwIndex = Math.round(cyl.x / 2.5);
        if (!drawnThrows.has(throwIndex)) {
          drawnThrows.add(throwIndex);
          for (let step = 0; step < steps; step++) {
            let angle = (frame.crankDeg - cyl.fire - (frame.sweepDeg * step) / steps) * DEG;
            let pinY = 0.85 * (Math.cos(angle) * bank.a[1] + Math.sin(angle) * bank.out[1]);
            let pinZ = 0.85 * (Math.cos(angle) * bank.a[2] + Math.sin(angle) * bank.out[2]);
            let counterAngle = Math.atan2(pinZ, pinY) + Math.PI;
            let web = [];
            let webX = 2.5 * throwIndex - 0.75;
            for (let offset = -1.15; offset <= 1.151; offset += 0.23) {
              let y = 1.3 * Math.cos(counterAngle + offset);
              let z = 1.3 * Math.sin(counterAngle + offset);
              web.push(projection.px(webX, y, z), projection.py(webX, y, z));
            }
            web.push(
              projection.px(webX, 0.9 * pinY, 0.9 * pinZ),
              projection.py(webX, 0.9 * pinY, 0.9 * pinZ),
            );
            ctx.globalAlpha = stepAlpha;
            tracePolygon(ctx, web);
            ctx.fillStyle = STEEL_DARK;
            ctx.fill();
            ctx.strokeStyle = INK;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }
    }
  }
  drawBank(ctx, bank, frame) {
    let projection = this.P;
    let scale = projection.scale;
    let blockX = this.xMin - 1.35;
    let blockLength = this.xMax - this.xMin + 2.7;
    drawBox(
      ctx,
      projection,
      this.pt(bank, blockX, 1.6, -1.3),
      [blockLength, 0, 0],
      scaleVec(bank.a, 3.15),
      scaleVec(bank.out, 2.6),
      "rgba(255,255,255,0.025)",
      INK_GHOST,
      1.2,
    );
    let steps = blurSteps(frame.sweepDeg);
    let stepAlpha = Math.min(1, 1.6 / steps);
    let cyls = bank.cyls.slice().sort((a, b) => a.x - b.x);
    for (let cyl of cyls) {
      let base = [cyl.x, 0, 0];
      let boreStart = addScaled(base, bank.a, 1.9);
      let boreEnd = addScaled(base, bank.a, 4.75);
      drawCylinder(
        ctx,
        projection,
        boreStart,
        boreEnd,
        X_AXIS,
        bank.out,
        1,
        "rgba(8,9,10,0.85)",
        null,
        null,
      );
      let pistonTop = 4.45;
      let flash = this.cylFlash[cyl.cyl] * (0.45 + 0.55 * frame.load);
      for (let step = steps - 1; step >= 0; step--) {
        let angle = (frame.crankDeg - cyl.fire - (frame.sweepDeg * step) / steps) * DEG;
        let sinAngle = Math.sin(angle);
        let pistonPos =
          0.85 * Math.cos(angle) + Math.sqrt(2.7 * 2.7 - 0.85 * 0.85 * sinAngle * sinAngle);
        if (step === 0) {
          pistonTop = pistonPos + 0.95;
        }
        let crankPin = addScaled(
          base,
          addScaled(scaleVec(bank.a, 0.85 * Math.cos(angle)), bank.out, 0.85 * sinAngle),
        );
        let wristPin = addScaled(base, bank.a, pistonPos + 0.3);
        ctx.globalAlpha = stepAlpha;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(projection.px(...crankPin), projection.py(...crankPin));
        ctx.lineTo(projection.px(...wristPin), projection.py(...wristPin));
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.4 * scale + 2.4;
        ctx.stroke();
        ctx.strokeStyle = STEEL;
        ctx.lineWidth = 0.4 * scale;
        ctx.stroke();
        drawCylinder(
          ctx,
          projection,
          addScaled(base, bank.a, pistonPos),
          addScaled(base, bank.a, pistonPos + 0.95),
          X_AXIS,
          bank.out,
          0.92,
          STEEL,
          INK,
          step === 0 && flash > 0.3 ? "#a8a197" : FACE_MID,
          1.2,
        );
      }
      ctx.globalAlpha = 1;
      if (flash > 0.02) {
        let flameBottom = Math.min(pistonTop, 4.6);
        let headPoint = addScaled(base, bank.a, 4.75);
        let flamePoint = addScaled(base, bank.a, flameBottom);
        let gradient = ctx.createLinearGradient(
          projection.px(...headPoint),
          projection.py(...headPoint),
          projection.px(...flamePoint),
          projection.py(...flamePoint),
        );
        gradient.addColorStop(0, "rgba(255,250,230,".concat((0.98 * flash).toFixed(3), ")"));
        gradient.addColorStop(0.3, "rgba(255,190,80,".concat((0.85 * flash).toFixed(3), ")"));
        gradient.addColorStop(1, "rgba(220,60,20,".concat((0.35 * flash).toFixed(3), ")"));
        drawCylinder(
          ctx,
          projection,
          flamePoint,
          headPoint,
          X_AXIS,
          bank.out,
          0.9,
          gradient,
          null,
          null,
        );
      }
      let startRing = circlePoints(projection, boreStart, X_AXIS, bank.out, 1);
      let endRing = circlePoints(projection, boreEnd, X_AXIS, bank.out, 1);
      tracePolygon(ctx, convexHull(startRing.concat(endRing)));
      ctx.strokeStyle = INK_DIM;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    if (bank.near && !this.inline) {
      ctx.globalAlpha = 0.55;
    }
    drawBox(
      ctx,
      projection,
      this.pt(bank, blockX, 4.75, -1.35),
      [blockLength, 0, 0],
      scaleVec(bank.a, 1.2),
      scaleVec(bank.out, 2.7),
      [FACE_LIT, FACE_MID, FACE_DARK],
      INK,
      1.5,
    );
    let camActive = frame.cam > 0.5;
    drawBox(
      ctx,
      projection,
      this.pt(bank, blockX + 0.25, 5.95, -1.05),
      [blockLength - 0.5, 0, 0],
      scaleVec(bank.a, 0.62),
      scaleVec(bank.out, 2.1),
      camActive ? ["#6a4a14", "#4f370f", "#36260b"] : ["#3b3f44", "#2b2e32", "#1e2023"],
      camActive ? AMBER : INK,
      camActive ? 2 : 1.5,
    );
    if (frame.camFlash > 0.02) {
      let camCenter = this.pt(bank, blockX + blockLength / 2, 6.57, 0);
      let glowSize = (blockLength + 4) * scale * (1.2 + 0.6 * (1 - frame.camFlash));
      let prevAlpha = ctx.globalAlpha;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.7 * frame.camFlash;
      ctx.drawImage(
        glowSprite(),
        projection.px(...camCenter) - glowSize / 2,
        projection.py(...camCenter) - glowSize / 2,
        glowSize,
        glowSize,
      );
      ctx.globalAlpha = prevAlpha;
      ctx.globalCompositeOperation = "source-over";
    }
    for (let cyl of cyls) {
      let lit = this.cylFlash[cyl.cyl] > 0.45 ? 1 : 0;
      drawBox(
        ctx,
        projection,
        this.pt(bank, cyl.x - 0.38, 6.57, -0.38),
        [0.76, 0, 0],
        scaleVec(bank.a, 0.32),
        scaleVec(bank.out, 0.76),
        lit > 0.15 ? [AMBER, HOT, DEEP_RED] : ["#5c6066", "#484c51", "#36393d"],
        INK,
        1,
      );
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "lighter";
    let glow = glowSprite();
    let unit = scale / 50;
    for (let cyl of cyls) {
      let flash = this.cylFlash[cyl.cyl] * (0.45 + 0.55 * frame.load);
      let ring = this.cylRing[cyl.cyl];
      if (flash < 0.02 && ring < 0.02) {
        continue;
      }
      let plugPoint = this.pt(bank, cyl.x, 5.35, 0);
      let plugX = projection.px(...plugPoint);
      let plugY = projection.py(...plugPoint);
      if (flash > 0.02) {
        ctx.globalAlpha = 0.6 * flash;
        let glowSize = 280 * unit;
        ctx.drawImage(glow, plugX - glowSize / 2, plugY - glowSize / 2, glowSize, glowSize);
      }
      if (ring > 0.02) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "rgba(255,230,180,".concat((0.7 * ring).toFixed(3), ")");
        ctx.lineWidth = 2 + 2 * ring;
        ctx.beginPath();
        ctx.arc(plugX, plugY, 6 + (1 - ring) * 0.9 * scale * 1.8, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    for (let cyl of cyls) {
      let labelPoint = this.pt(bank, cyl.x, 7.5200000000000005, bank.near ? 0.3 : -0.3);
      this.labels.push({
        x: projection.px(...labelPoint),
        y: projection.py(...labelPoint),
        cyl: cyl.cyl,
      });
    }
  }
  drawExhaust(ctx, bank, frame) {
    let projection = this.P;
    let scale = projection.scale;
    let heat = frame.heat * (bank.near || this.inline ? 1 : 0.85);
    let strokePipe = function (points, radius, pipeHeat, withGlow = false) {
      ctx.beginPath();
      ctx.moveTo(projection.px(...points[0]), projection.py(...points[0]));
      for (let point of points) {
        ctx.lineTo(projection.px(...point), projection.py(...point));
      }
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
      let width = 2 * radius * scale;
      if (withGlow && pipeHeat > 0.05) {
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = heatColor(pipeHeat, 0.25 * pipeHeat);
        ctx.lineWidth = 2.9 * width;
        ctx.stroke();
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = width + 3;
      ctx.stroke();
      ctx.strokeStyle = heatColor(pipeHeat);
      ctx.lineWidth = width;
      ctx.stroke();
      if (pipeHeat > 0.05) {
        ctx.strokeStyle = heatColor(Math.min(1, pipeHeat + 0.15), 0.6);
        ctx.lineWidth = 0.33 * width;
        ctx.stroke();
      }
    };
    let drawFlange = (center, axis, axisU, axisV, radius, flangeHeat) =>
      drawCylinder(
        ctx,
        projection,
        addScaled(center, axis, -0.09),
        addScaled(center, axis, 0.09),
        axisU,
        axisV,
        radius,
        heatColor(0.5 * flangeHeat),
        INK,
        heatColor(0.35 * flangeHeat),
        1.3,
      );
    let axisY = [0, 1, 0];
    let axisZ = [0, 0, 1];
    for (let headerIndex of bank.headers
      .map((header, index) => index)
      .sort(
        (a, b) =>
          projection.depth(bank.headers[a][0]) - projection.depth(bank.headers[b][0]) || a - b,
      )) {
      let header = bank.headers[headerIndex];
      if (this.rotary) {
        drawFlange(header[0], X_AXIS, axisY, axisZ, 0.46, heat);
      } else {
        drawFlange(header[0], bank.out, X_AXIS, bank.a, 0.46, heat);
      }
      strokePipe(header, 0.27, heat, true);
    }
    let collectorRadius = bank.headers.length > 1 ? 0.74 : 0.5;
    let collectorOut = addScaled(bank.C, X_AXIS, 1.1);
    let [canStart, canEnd] = bank.can;
    drawFlange(bank.C, X_AXIS, axisY, axisZ, collectorRadius + 0.1, heat);
    tracePolygon(
      ctx,
      convexHull(
        circlePoints(
          projection,
          addScaled(bank.C, X_AXIS, 0.09),
          axisY,
          axisZ,
          collectorRadius,
        ).concat(circlePoints(projection, collectorOut, axisY, axisZ, 0.4)),
      ),
    );
    ctx.fillStyle = heatColor(0.8 * heat);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    strokePipe([collectorOut, canStart], 0.38, 0.65 * heat);
    drawFlange(addScaled(collectorOut, X_AXIS, 0.35), X_AXIS, axisY, axisZ, 0.6, 0.65 * heat);
    let canLength = canEnd[0] - canStart[0];
    let drawCanBox = (x, length, inset, glow) =>
      drawBox(
        ctx,
        projection,
        [x, canStart[1] - 0.95 - inset, canStart[2] - 0.5 - inset],
        [length, 0, 0],
        [0, 2 * (0.95 + inset), 0],
        [0, 0, 2 * (0.5 + inset)],
        [
          mixHex("#4a4e53", "#7a2a12", glow),
          mixHex("#33373b", "#5c1d0c", glow),
          mixHex("#24272a", "#431407", glow),
        ],
        INK,
        1.4,
      );
    drawCanBox(canStart[0], canLength, 0, 0.15 * heat);
    drawCanBox(canStart[0] + 0.3, 0.1, 0.03, 0.15 * heat);
    drawCanBox(canEnd[0] - 0.4, 0.1, 0.03, 0.15 * heat);
    strokePipe([canEnd, bank.tip], 0.34, 0.32 * heat);
    drawFlange(addScaled(canEnd, X_AXIS, 0.09), X_AXIS, axisY, axisZ, 0.5, 0.32 * heat);
    tracePolygon(ctx, circlePoints(projection, bank.tip, axisY, axisZ, 0.36));
    ctx.fillStyle = "#000000";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    let pointAlong = (route, progress) => {
      progress = Math.max(0, Math.min(1, progress));
      let segment = 1;
      for (; segment < route.cum.length - 1 && route.cum[segment] < progress;) {
        segment++;
      }
      let fraction =
        (progress - route.cum[segment - 1]) / (route.cum[segment] - route.cum[segment - 1] || 1);
      let from = route.pts[segment - 1];
      let to = route.pts[segment];
      let point = [
        from[0] + (to[0] - from[0]) * fraction,
        from[1] + (to[1] - from[1]) * fraction,
        from[2] + (to[2] - from[2]) * fraction,
      ];
      return [projection.px(...point), projection.py(...point)];
    };
    ctx.globalCompositeOperation = "lighter";
    let sprite = pulseSprite();
    let pulseCount = 0;
    for (let pulse of this.pulses) {
      if (this.banks[pulse.bank] === bank) {
        pulseCount++;
      }
    }
    let crowdFade = Math.sqrt(Math.min(1, 6 / Math.max(1, pulseCount)));
    let transform = ctx.getTransform();
    let unit = scale / 50;
    for (let pulse of this.pulses) {
      if (this.banks[pulse.bank] !== bank) {
        continue;
      }
      let route = bank.route[pulse.k];
      if (!route) {
        continue;
      }
      let [headX, headY] = pointAlong(route, pulse.u);
      let [tailX, tailY] = pointAlong(route, pulse.u - 0.02);
      let dirX = headX - tailX;
      let dirY = headY - tailY;
      let dirLength = Math.hypot(dirX, dirY) || 1;
      dirX /= dirLength;
      dirY /= dirLength;
      let size = (7 + 8 * pulse.hot) * 2 * unit;
      ctx.globalAlpha = (0.35 + 0.65 * pulse.hot) * crowdFade;
      ctx.setTransform(
        transform.a * dirX,
        transform.a * dirY,
        -transform.a * dirY,
        transform.a * dirX,
        transform.e + transform.a * headX,
        transform.f + transform.a * headY,
      );
      ctx.drawImage(sprite, -(2.2 * size), -size, 4.4 * size, 2 * size);
    }
    ctx.setTransform(transform);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (frame.induction === "turbo") {
      this.drawTurbo(ctx, bank, frame);
    }
    this.drawFlame(ctx, bank, frame);
  }
  drawTurbo(ctx, bank, frame) {
    let projection = this.P;
    let hub = addScaled(bank.C, [0.5, 0, 0.9]);
    let shaftDir = bank.out[1] >= 0 || this.inline ? [0, 1, 0] : [0, -1, 0];
    let axisX = [1, 0, 0];
    let axisZ = [0, 0, 1];
    drawCylinder(
      ctx,
      projection,
      addScaled(hub, shaftDir, -0.5),
      addScaled(hub, shaftDir, 0.15),
      axisX,
      axisZ,
      1.05,
      STEEL_DARK,
      INK,
      STEEL,
      1.5,
    );
    drawCylinder(
      ctx,
      projection,
      addScaled(hub, shaftDir, 0.15),
      addScaled(hub, shaftDir, 0.75),
      axisX,
      axisZ,
      0.95,
      FACE_MID,
      INK,
      FACE_LIT,
      1.5,
    );
    let wheelCenter = addScaled(hub, shaftDir, 0.76);
    let blurCopies = frame.turbo > 0.25 ? 3 : 1;
    for (let copy = 0; copy < blurCopies; copy++) {
      ctx.globalAlpha = 1 / blurCopies + 0.15;
      for (let blade = 0; blade < 8; blade++) {
        let bladeAngle = this.turboAngle + (blade / 8) * Math.PI * 2 - 0.12 * copy;
        ctx.beginPath();
        let bladeRoot = addScaled(
          wheelCenter,
          addScaled(
            scaleVec(axisX, 0.18 * Math.cos(bladeAngle)),
            axisZ,
            0.18 * Math.sin(bladeAngle),
          ),
        );
        let bladeTip = addScaled(
          wheelCenter,
          addScaled(
            scaleVec(axisX, 0.78 * Math.cos(bladeAngle + 0.6)),
            axisZ,
            0.78 * Math.sin(bladeAngle + 0.6),
          ),
        );
        ctx.moveTo(projection.px(...bladeRoot), projection.py(...bladeRoot));
        ctx.lineTo(projection.px(...bladeTip), projection.py(...bladeTip));
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (bank.near || this.banks.length === 1) {
      this.anchors.turbo = [projection.px(...wheelCenter), projection.py(...wheelCenter)];
    }
  }
  tailAxis(bank) {
    let projection = this.P;
    let savedRock = [
      projection.cr,
      projection.sr,
      projection.cn,
      projection.sn,
      projection.cw,
      projection.sw,
    ];
    projection.setRock(0, 0, 0);
    let dx = projection.px(bank.tip[0] + 1, bank.tip[1], bank.tip[2]) - projection.px(...bank.tip);
    let dy = projection.py(bank.tip[0] + 1, bank.tip[1], bank.tip[2]) - projection.py(...bank.tip);
    [projection.cr, projection.sr, projection.cn, projection.sn, projection.cw, projection.sw] =
      savedRock;
    let length = Math.hypot(dx, dy) || 1;
    return [dx / length, dy / length];
  }
  drawFlame(ctx, bank, frame) {
    let projection = this.P;
    let bankIndex = this.banks.indexOf(bank);
    let flame = this.flames[bankIndex] ?? 0;
    let tipX = projection.px(...bank.tip);
    let tipY = projection.py(...bank.tip);
    let [dirX, dirY] = this.tailAxis(bank);
    let normalX = -dirY;
    let unit = projection.scale / 50;
    let glow = glowSprite();
    ctx.globalCompositeOperation = "lighter";
    let throttleGlow = frame.load * Math.min(1, frame.rpm / frame.cfg.redline + 0.2);
    if (throttleGlow > 0.03) {
      ctx.globalAlpha = 0.3 * throttleGlow;
      let glowSize = 200 * unit;
      ctx.drawImage(glow, tipX - glowSize / 2, tipY - glowSize / 2, glowSize, glowSize);
    }
    if (this.popQueue[bankIndex] > 0) {
      let popSize = this.popQueue[bankIndex];
      this.popQueue[bankIndex] = 0;
      let emberCount = 6 + Math.round(14 * popSize);
      for (let k = 0; k < emberCount; k++) {
        let speed = (500 + 700 * Math.random()) * unit;
        let sideways = (Math.random() - 0.5) * 260 * unit;
        this.embers.spawn(
          tipX,
          tipY,
          dirX * speed + normalX * sideways,
          dirY * speed + dirX * sideways,
          0.35 + 0.6 * Math.random(),
          (2 + 5 * Math.random()) * unit,
          120 * unit,
          0.5,
        );
      }
    }
    if (flame > 0.02) {
      let flameLength = (180 + 500 * flame) * unit;
      let flameWidth = (28 + 48 * flame) * unit;
      let seed = this.seed[bankIndex];
      let time = this.tau;
      let hotSprite = hotFlameSprite();
      let coolSprite = coolFlameSprite();
      for (let i = 0; i < 34; i++) {
        let along = i / 33;
        let flicker =
          Math.sin(Math.PI * Math.sqrt(along)) *
          (0.75 + 0.25 * Math.sin(seed + 43 * time + 2.3 * i));
        let radius = Math.max(2, flameWidth * (0.45 + 1.3 * along) * flicker + 8 * unit);
        let forward =
          10 * unit + flameLength * along + 8 * unit * Math.cos(0.7 * seed + 31 * time + 1.3 * i);
        let lateral = 0.5 * flameWidth * along * Math.sin(1.3 * seed + 27 * time + 1.7 * i);
        let puffX = tipX + dirX * forward + normalX * lateral;
        let puffY = tipY + dirY * forward + dirX * lateral;
        let remaining = 1 - along;
        ctx.globalAlpha = Math.min(1, 0.9 * flame * (0.4 + 0.6 * remaining) * remaining);
        ctx.drawImage(hotSprite, puffX - radius, puffY - radius, 2 * radius, 2 * radius);
        ctx.globalAlpha = Math.min(1, 0.9 * flame * (0.3 + 0.7 * (1 - remaining)));
        ctx.drawImage(coolSprite, puffX - radius, puffY - radius, 2 * radius, 2 * radius);
      }
      ctx.globalAlpha = 0.3 * flame;
      let haloSize = 720 * flame * unit;
      ctx.drawImage(
        glow,
        tipX + dirX * flameLength * 0.3 - haloSize / 2,
        tipY + dirY * flameLength * 0.3 - haloSize / 2,
        haloSize,
        haloSize,
      );
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  drawIntakeInline(ctx, frame) {
    let projection = this.P;
    let bank = this.banks[0];
    let scale = projection.scale;
    for (let cyl of bank.cyls) {
      let port = this.pt(bank, cyl.x, 5.25, -1.35);
      let runner = bezier(
        port,
        addScaled(port, [0, -1, 0], 1),
        [cyl.x, -3.2, 5.35],
        [cyl.x, -3.3, 4.35],
        8,
      );
      ctx.beginPath();
      ctx.moveTo(projection.px(...runner[0]), projection.py(...runner[0]));
      for (let point of runner) {
        ctx.lineTo(projection.px(...point), projection.py(...point));
      }
      ctx.strokeStyle = INK_DIM;
      ctx.lineWidth = 0.6 * scale + 2.5;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.strokeStyle = FACE_LIT;
      ctx.lineWidth = 0.6 * scale;
      ctx.stroke();
    }
    drawCylinder(
      ctx,
      projection,
      [this.xMin - 1.4, -3.3, 4.35],
      [this.xMax + 1.3, -3.3, 4.35],
      [0, 1, 0],
      [0, 0, 1],
      0.95,
      FACE_MID,
      INK_DIM,
      FACE_LIT,
      1.3,
    );
    this.anchors.intake = [
      projection.px(this.xMax + 1.3, -3.3, 4.35),
      projection.py(this.xMax + 1.3, -3.3, 4.35),
    ];
  }
  drawVee(ctx, frame) {
    let projection = this.P;
    let halfAngle = this.half * DEG;
    let plenumZ = this.flat
      ? 2
      : Math.max(2.2, 4.75 * Math.cos(halfAngle) - 0.9 * Math.sin(halfAngle));
    let halfWidth = this.flat
      ? 1.4
      : Math.min(1.3, Math.max(0.6, 4.75 * Math.sin(halfAngle) - 1.6));
    let startX = this.xMin - 1.2;
    let length = this.xMax - this.xMin + 2.4;
    drawBox(
      ctx,
      projection,
      [startX, -halfWidth, plenumZ],
      [length, 0, 0],
      [0, 2 * halfWidth, 0],
      [0, 0, 1.2],
      [FACE_LIT, FACE_MID, FACE_DARK],
      INK,
      1.4,
    );
    drawCylinder(
      ctx,
      projection,
      [startX + length, 0, plenumZ + 0.6],
      [startX + length + 0.9, 0, plenumZ + 0.6],
      [0, 1, 0],
      [0, 0, 1],
      0.55,
      FACE_MID,
      INK,
      "#23211d",
      1.3,
    );
    this.anchors.intake = [
      projection.px(startX + length + 0.9, 0, plenumZ + 0.6),
      projection.py(startX + length + 0.9, 0, plenumZ + 0.6),
    ];
    if (frame.induction === "super") {
      this.drawBlower(ctx, frame, [this.xMin - 0.4, 0, plenumZ + 1.2]);
    }
  }
  drawBlower(ctx, frame, origin) {
    let projection = this.P;
    let length = Math.max(3, (this.xMax - this.xMin) * 0.8);
    let corner = [origin[0], origin[1] - 1.1, origin[2]];
    drawBox(
      ctx,
      projection,
      corner,
      [length, 0, 0],
      [0, 2.2, 0],
      [0, 0, 1.5],
      ["#3b3f44", "#2b2e32", "#1e2023"],
      INK,
      1.5,
    );
    let faceX = corner[0] + length + 0.01;
    let rotorAngle = (2.2 * frame.crankDeg * DEG) % (2 * Math.PI);
    let steps = blurSteps(2.2 * frame.sweepDeg);
    for (let [lobeY, spin] of [
      [origin[1] - 0.5, 1],
      [origin[1] + 0.5, -1],
    ]) {
      for (let step = 0; step < steps; step++) {
        let outline = [];
        for (let i = 0; i < 30; i++) {
          let theta = (i / 30) * Math.PI * 2;
          let radius =
            0.34 +
            0.13 *
              Math.cos(
                3 * (theta - spin * (rotorAngle - (2.2 * frame.sweepDeg * DEG * step) / steps)),
              );
          let y = lobeY + radius * Math.cos(theta);
          let z = origin[2] + 0.75 + radius * Math.sin(theta);
          outline.push(projection.px(faceX, y, z), projection.py(faceX, y, z));
        }
        ctx.globalAlpha = Math.min(1, 1.5 / steps);
        tracePolygon(ctx, outline);
        ctx.fillStyle = STEEL;
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  drawFlywheel(ctx, frame) {
    let projection = this.P;
    let faceX = this.xMin - 2;
    let axisY = [0, 1, 0];
    let axisZ = [0, 0, 1];
    let clutchGap = (1 - frame.clutch) * 0.55;
    drawCylinder(
      ctx,
      projection,
      [faceX - 0.75 - clutchGap, 0, 0],
      [faceX - 0.45 - clutchGap, 0, 0],
      axisY,
      axisZ,
      1.75,
      STEEL_DARK,
      INK,
      STEEL,
      1.4,
    );
    drawCylinder(
      ctx,
      projection,
      [faceX - 0.4, 0, 0],
      [faceX, 0, 0],
      axisY,
      axisZ,
      2.15,
      FACE_MID,
      INK,
      FACE_LIT,
      1.5,
    );
    let steps = blurSteps(frame.sweepDeg);
    let crankAngle = frame.crankDeg * DEG;
    for (let step = 0; step < steps; step++) {
      ctx.globalAlpha = Math.min(1, 1.4 / steps);
      for (let j = 0; j < 6; j++) {
        let boltAngle = crankAngle - (frame.sweepDeg * DEG * step) / steps + (j / 6) * Math.PI * 2;
        tracePolygon(
          ctx,
          circlePoints(
            projection,
            [faceX + 0.01, 1.35 * Math.cos(boltAngle), 1.35 * Math.sin(boltAngle)],
            axisY,
            axisZ,
            0.28,
          ),
        );
        ctx.fillStyle = INK_DIM;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    tracePolygon(ctx, circlePoints(projection, [faceX + 0.01, 0, 0], axisY, axisZ, 1.95));
    ctx.strokeStyle = INK_FAINT;
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    this.anchors.flywheel = [
      projection.px(faceX - 0.2, 0, -2.15),
      projection.py(faceX - 0.2, 0, -2.15),
    ];
  }
  drawPulley(ctx, frame) {
    let projection = this.P;
    let faceX = this.xMax + 1.45;
    drawCylinder(
      ctx,
      projection,
      [faceX, 0, 0],
      [faceX + 0.5, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      0.9,
      "#2b2e32",
      INK,
      STEEL,
      1.4,
    );
    let crankAngle = frame.crankDeg * DEG;
    let steps = blurSteps(frame.sweepDeg);
    for (let step = 0; step < steps; step++) {
      let angle = crankAngle - (frame.sweepDeg * DEG * step) / steps;
      ctx.globalAlpha = Math.min(1, 1.4 / steps);
      ctx.beginPath();
      ctx.moveTo(projection.px(faceX + 0.51, 0, 0), projection.py(faceX + 0.51, 0, 0));
      ctx.lineTo(
        projection.px(faceX + 0.51, 0.8 * Math.cos(angle), 0.8 * Math.sin(angle)),
        projection.py(faceX + 0.51, 0.8 * Math.cos(angle), 0.8 * Math.sin(angle)),
      );
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  constructor() {
    this.vib = { p1: [0, 0], f2y: [0, 0], f2z: [0, 0], c1: [0, 0], c2y: [0, 0], c2z: [0, 0] };
    this.P = new Projection(30, 30);
    this.banks = [];
    this.xMin = 0;
    this.xMax = 0;
    this.key = "";
    this.pulses = [];
    this.flames = [0, 0];
    this.flameBank = 0;
    this.cylFlash = new Float32Array(16);
    this.cylRing = new Float32Array(16);
    this.sparks = new Particles(320);
    this.embers = new Particles(220);
    this.popQueue = [0, 0];
    this.seed = [0, 0];
    this.tau = 0;
    this.turboAngle = 0;
    this.anchors = {
      crank: [0, 0],
      header: [0, 0],
      turbo: null,
      tip: [0, 0],
      flywheel: [0, 0],
      head: [0, 0],
      intake: [0, 0],
    };
    this.labels = [];
    this.flat = false;
    this.inline = true;
    this.rotary = false;
    this.half = 0;
    this.code = "";
  }
}

let PULSE_TIME = 0.34;

let scaleVec = (vector, factor) => [vector[0] * factor, vector[1] * factor, vector[2] * factor];

function blurSteps(sweepDeg) {
  return Math.max(1, Math.min(7, Math.ceil(Math.abs(sweepDeg) / 45)));
}
export {
  clamp01,
  SHAKE,
  HOT,
  INK_DIM,
  complexMul,
  DEG,
  radialSprite,
  INK_GHOST,
  INK_FAINT,
  AMBER,
  INK,
  FLASH,
  glowSprite,
  DEEP_RED,
  FACE_MID,
  drawBox,
  EngineView,
  Projection,
};
