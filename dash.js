// Ported with permission from keir.is/revving by @probabletrain (https://x.com/probabletrain).
import {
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
} from "./engine-view.js";
import { gearbox } from "./cars.js";
import { TRACK_LENGTH, trackPoint } from "./synth.js";

let monoFont = { v: "monospace" };

let TUNNEL_SLAPS = [17, 31, 44];

let fmt = function (value, digits = 0) {
  return Number.isFinite(value) ? value.toFixed(digits) : "-";
};

let signed = function (value, digits = 0) {
  return (value >= 0 ? "+" : "") + fmt(value, digits);
};

class Dash {
  resize() {
    let canvas = this.canvas;
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    let height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    this.k = width / 1920;
    this.bg = null;
  }
  onState(msg, now, firing, cfg) {
    let body = this.body;
    let msgDt = Math.max(0.004, Math.min(0.05, (now - this.lastMsg) / 1e3));
    let rawAlpha = ((msg.rpm - this.lastRpm) * 2 * Math.PI) / 60 / msgDt;
    this.alpha += (rawAlpha - this.alpha) * Math.min(1, msgDt / 0.02);
    this.lastRpm = msg.rpm;
    this.lastMsg = now;
    let reactionTorque = cfg.inertia * this.alpha + msg.shaftT;
    for (
      this.rockTarget =
        0.6 * Math.max(-0.17, Math.min(0.17, (-0.11 * reactionTorque) / cfg.peakTorque)),
        this.crankAt = msg.crank,
        this.crankT = now,
        this.rpmAt = msg.rpm;
      this.msgT.length && now - this.msgT[0] > 1e3;
    ) {
      this.msgT.shift();
    }
    this.msgT.push(now);
    let degPerMs = Math.max(0.001, (6 * msg.rpm) / 1e3);
    if (msg.fired) {
      for (let cyl = 0; cyl < 16; cyl++) {
        if (!(msg.fired & (1 << cyl))) {
          continue;
        }
        let event = firing.find((entry) => entry.cyl === cyl);
        let delayMs = 0;
        if (event) {
          let cycleDeg = cfg.layout === "rotary" ? 1080 : 720;
          if (
            (delayMs =
              ((((msg.crank - event.angle) % cycleDeg) + cycleDeg) % cycleDeg) / degPerMs) > 30
          ) {
            delayMs = 0;
          }
        }
        let slot = 4095 & this.evN++;
        this.evT[slot] = now - delayMs;
        this.evC[slot] = cyl;
        if (msg.missed & (1 << cyl)) {
          this.evM[slot] = 1;
          body.rockV += 0.72 * (Math.random() - 0.5);
          continue;
        }
        this.evM[slot] = 0;
        let fireInfo = this.engine.fire(cyl, msg.load, delayMs / 1e3);
        let idleness = clamp01(1.8 - msg.rpm / cfg.idleRpm);
        let idleRough = cfg.sound?.idleRough ?? 1;
        let kick =
          0.6 *
          (cfg.layout === "rotary"
            ? 0.7
            : Math.max(0.6, Math.min(1.6, Math.sqrt(4 / cfg.cylinders)))) *
          (0.3 + 0.7 * msg.load) *
          (1 + (Math.random() - 0.5) * 1.5 * idleRough * idleness) *
          (1 / (1 + msg.rpm / 1400)) *
          (msg.running ? 1 : 0.6);
        body.rockV -= 4 * kick;
        body.nodV -= 2.6 * kick * fireInfo.xn;
        body.vx += 260 * fireInfo.side * kick;
        body.vy -= 380 * kick;
        this.cam.vx += (Math.random() - 0.5) * 60 * kick;
        this.cam.vy -= 70 * kick;
      }
    }
    if (msg.pops > 0) {
      this.engine.pop(msg.popSize);
      this.popT.push(now);
      this.popN += msg.pops;
      let popKick = SHAKE * (200 + 900 * msg.popSize);
      this.cam.vx += (Math.random() - 0.5) * popKick;
      this.cam.vy += (Math.random() - 0.5) * popKick;
      body.vx += (Math.random() - 0.5) * popKick * 0.6;
      body.vy -= 0.3 * popKick;
      body.nodV += SHAKE * (1.2 + 2 * msg.popSize);
    }
    if (msg.cut !== this.wasCut) {
      this.cutFlips++;
      let cutKick = (msg.cut ? 1 : -1) * SHAKE;
      body.rockV += cutKick * (2.5 + 2 * Math.random());
      body.vx += (Math.random() - 0.5) * 260 * SHAKE;
      body.vy += (Math.random() - 0.5) * 200 * SHAKE;
      this.cam.vx += (Math.random() - 0.5) * 380 * SHAKE;
      this.cam.vy += (Math.random() - 0.5) * 300 * SHAKE;
    }
    if (msg.cut && !this.wasCut) {
      this.cutSpans.push([now, 1 / 0]);
    }
    if (!msg.cut && this.wasCut && this.cutSpans.length) {
      this.cutSpans[this.cutSpans.length - 1][1] = now;
    }
    this.wasCut = msg.cut;
    if (msg.hiCam && !this.wasHi) {
      this.camSpans.push([now, 1 / 0]);
      this.camFlash = 1;
      body.nodV += 1.5 * SHAKE;
      this.cam.vy += 160 * SHAKE;
    }
    if (!msg.hiCam && this.wasHi && this.camSpans.length) {
      this.camSpans[this.camSpans.length - 1][1] = now;
    }
    this.wasHi = msg.hiCam;
  }
  draw(frame) {
    let { g: ctx } = this;
    let { cfg, state, dt } = frame;
    let now = performance.now();
    for (this.t += dt, this.frameT.push(now); this.frameT.length && now - this.frameT[0] > 1e3;) {
      this.frameT.shift();
    }
    for (; this.msgT.length && now - this.msgT[0] > 1e3;) {
      this.msgT.shift();
    }
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    if (!this.bg) {
      this.bg = this.grid();
    }
    ctx.drawImage(this.bg, 0, 0, 1920, 1080);
    let rpm = Math.max(0, state.rpm);
    this.needle += (rpm - this.needle) * Math.min(1, dt / 0.035);
    if (rpm >= this.peak || now - this.peakT > 1500) {
      this.peak = rpm;
      this.peakT = now;
    }
    let cycleDeg = cfg.layout === "rotary" ? 1080 : 720;
    let crankDeg = (this.crankAt + 6 * this.rpmAt * ((now - this.crankT) / 1e3) + 10800) % cycleDeg;
    let sweepDeg = crankDeg - this.lastCrank;
    if (sweepDeg < 0) {
      sweepDeg += cycleDeg;
    }
    if (!state.running && rpm < 30) {
      sweepDeg = 0;
    }
    sweepDeg = Math.max(sweepDeg, 6 * rpm * dt);
    this.lastCrank = crankDeg;
    this.shake(frame, rpm, crankDeg, dt);
    let heatTarget = state.running
      ? clamp01(0.75 * state.load + (rpm / cfg.redline) * 0.55 - 0.12)
      : 0;
    this.heat += (heatTarget - this.heat) * Math.min(1, dt / (heatTarget > this.heat ? 2.2 : 7));
    this.dtLast = dt;
    this.tunnelS += ((frame.tunnel ? 1 : 0) - this.tunnelS) * Math.min(1, dt / 0.45);
    this.tunnelOff = (this.tunnelOff + state.speed * dt) % 6;
    if (state.gear !== this.lastGear) {
      this.gearFrom = this.lastGear;
      this.gearDir = state.gear > this.lastGear ? 1 : -1;
      this.gearAnim = 0;
      this.body.rockV += SHAKE * this.gearDir * (4 + 4 * state.load);
      this.body.vy += 260 * SHAKE;
      this.cam.vy += SHAKE * (520 + 300 * state.load);
      this.cam.vx += SHAKE * this.gearDir * 300;
      if (state.gear > this.lastGear && this.lastGear > 0) {
        this.wash = 1;
      }
      this.lastGear = state.gear;
    }
    this.gearAnim = Math.min(1, this.gearAnim + dt / 0.16);
    this.wash = Math.max(0, this.wash - dt / 0.25);
    this.camS += ((state.hiCam ? 1 : 0) - this.camS) * Math.min(1, dt / 0.05);
    this.camFlash = Math.max(0, this.camFlash - dt / 0.45);
    if (state.scene !== this.scene) {
      this.scene = state.scene;
      this.rings = [];
    }
    if (this.tunnelS > 0.01) {
      this.tunnel(state.scene !== "none");
    }
    this.scale(frame);
    if (state.scene === "none") {
      let engine = this.engine;
      engine.build(cfg, frame.firing);
      if (this.fitKey !== engine.key) {
        this.fitKey = engine.key;
        engine.fit(970, 474, 760, 540, 70);
      }
      let savedOx = engine.P.ox;
      let savedOy = engine.P.oy;
      engine.P.ox += this.body.x + this.imb[0];
      engine.P.oy += this.body.y + this.imb[1];
      engine.P.setRock(this.body.rock, this.body.nod + this.free[0], this.free[1]);
      engine.draw(ctx, {
        cfg,
        induction: frame.induction,
        flash: frame.flash,
        crankDeg,
        sweepDeg,
        rpm,
        load: state.load,
        turbo: state.turbo,
        clutch: state.clutch,
        heat: this.heat,
        cam: this.camS,
        camFlash: this.camFlash,
        dt,
      });
      engine.P.ox = savedOx;
      engine.P.oy = savedOy;
      for (let label of engine.labels) {
        let flash = frame.flash[label.cyl] ?? 0;
        this.mono(
          String(label.cyl + 1),
          label.x,
          label.y,
          flash > 0.15 ? HOT : INK_DIM,
          "center",
          13,
          600,
        );
      }
    } else {
      this.drawScene(frame, dt, now);
    }
    this.needleDraw(frame);
    this.readouts(frame, rpm);
    this.tape(frame, now, crankDeg, sweepDeg);
    this.live(frame, sweepDeg);
    this.spectrum(frame);
    this.gearChart(frame);
    this.scope(frame);
    this.mono("keir.is/revving  \xb7  @probabletrain", 960, 918, INK_DIM, "center", 15, 500);
    this.corner(frame);
    if (this.wash > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,90,31,".concat(0.09 * this.wash, ")");
      ctx.fillRect(0, 0, 1920, 1080);
      ctx.globalCompositeOperation = "source-over";
    }
    if (this.camFlash > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,178,26,".concat(
        (0.08 * this.camFlash * this.camFlash).toFixed(3),
        ")",
      );
      ctx.fillRect(0, 0, 1920, 1080);
      ctx.globalCompositeOperation = "source-over";
    }
    if (state.cut) {
      ctx.fillStyle = "rgba(255,42,26,".concat(
        (0.04 + 0.03 * Math.sin(60 * this.t)).toFixed(3),
        ")",
      );
      ctx.fillRect(0, 0, 1920, 1080);
    }
  }
  shake(frame, rpm, crankDeg, dt) {
    let { cfg, state } = frame;
    let body = this.body;
    let cam = this.cam;
    let subDt = dt / 4;
    let springAccel = (pos, vel, rest, freqHz, damping) => {
      let omega = 2 * Math.PI * freqHz;
      return -omega * omega * (pos - rest) - 2 * damping * omega * vel;
    };
    for (let step = 0; step < 4; step++) {
      body.rockV += springAccel(body.rock, body.rockV, this.rockTarget, 6.5, 0.2) * subDt;
      body.rock += body.rockV * subDt;
      body.nodV += springAccel(body.nod, body.nodV, 0, 8, 0.22) * subDt;
      body.nod += body.nodV * subDt;
      body.vx += springAccel(body.x, body.vx, 0, 11, 0.22) * subDt;
      body.vy += springAccel(body.y, body.vy, 0, 11, 0.22) * subDt;
      body.x += body.vx * subDt;
      body.y += body.vy * subDt;
      cam.vx += springAccel(cam.x, cam.vx, 0, 9, 0.3) * subDt;
      cam.vy += springAccel(cam.y, cam.vy, 0, 9, 0.3) * subDt;
      cam.x += cam.vx * subDt;
      cam.y += cam.vy * subDt;
    }
    body.rock = Math.max(-0.3, Math.min(0.3, body.rock));
    body.nod = Math.max(-0.14, Math.min(0.14, body.nod));
    body.x = Math.max(-36, Math.min(36, body.x));
    body.y = Math.max(-36, Math.min(36, body.y));
    cam.x = Math.max(-16, Math.min(16, cam.x));
    cam.y = Math.max(-16, Math.min(16, cam.y));
    if (state.cut) {
      cam.vx += (Math.random() - 0.5) * 140 * SHAKE;
      cam.vy += (Math.random() - 0.5) * 140 * SHAKE;
    }
    let rpmFrac = clamp01(rpm / cfg.redline);
    let vibAmp = rpm > 60 ? 0.6 * (0.3 + 0.7 * rpmFrac) * (0.75 + 0.25 * state.load) : 0;
    let vib = (function (coeffs, theta) {
      let first = [Math.cos(theta), Math.sin(theta)];
      let second = [Math.cos(2 * theta), Math.sin(2 * theta)];
      let primary = complexMul(coeffs.p1, first);
      let couple = complexMul(coeffs.c1, first);
      return {
        y: primary[0] + complexMul(coeffs.f2y, second)[0],
        z: primary[1] + complexMul(coeffs.f2z, second)[0],
        yaw: couple[0] + complexMul(coeffs.c2y, second)[0],
        pitch: couple[1] + complexMul(coeffs.c2z, second)[0],
      };
    })(this.engine.vib, crankDeg * DEG);
    let proj = this.engine.P;
    let offY = 0.45 * vib.y * vibAmp;
    let offZ = 0.45 * vib.z * vibAmp;
    this.free = [0.13 * vib.pitch * vibAmp, 0.13 * vib.yaw * vibAmp];
    this.imb = [
      proj.px(0, offY, offZ) - proj.px(0, 0, 0),
      proj.py(0, offY, offZ) - proj.py(0, 0, 0),
    ];
    let cylFactor = Math.max(0.6, Math.min(1.6, Math.sqrt(4 / cfg.cylinders)));
    let buzz = state.running ? 0.6 * cylFactor * (0.3 + 2 * rpmFrac * (0.2 + 0.8 * state.load)) : 0;
    let firePhase = (crankDeg * DEG * cfg.cylinders) / 2;
    let x = cam.x + 0.15 * body.x + 0.35 * this.imb[0] + buzz * Math.sin(0.5 * firePhase + 0.7);
    let y =
      cam.y +
      0.15 * body.y +
      0.35 * this.imb[1] +
      40 * (body.rock - this.rockTarget) +
      buzz * Math.cos(firePhase);
    if (this.stage) {
      let pxScale = this.stage.clientWidth / 1920;
      this.stage.style.transform = "translate3d("
        .concat((x * pxScale).toFixed(2), "px, ")
        .concat((y * pxScale).toFixed(2), "px, 0)");
    }
  }
  tunnel(withScene) {
    let ctx = this.g;
    let strength = this.tunnelS;
    ctx.fillStyle = "rgba(120,52,10,".concat((0.22 * strength).toFixed(3), ")");
    ctx.fillRect(0, 0, 1920, 1080);
    let sodiumSprite = radialSprite("sodium", [
      [0, "rgba(255,170,60,1)"],
      [0.25, "rgba(255,120,30,0.35)"],
      [1, "rgba(255,90,20,0)"],
    ]);
    let archPath = (size) => {
      ctx.beginPath();
      ctx.moveTo(960 - 4.5 * size, 460 + 1.3 * size);
      ctx.lineTo(960 - 4.5 * size, 460 - 2.2 * size);
      ctx.arc(960, 460 - 2.2 * size, 4.5 * size, Math.PI, 0);
      ctx.lineTo(960 + 4.5 * size, 460 + 1.3 * size);
    };
    ctx.strokeStyle = "rgba(230,227,218,".concat((0.12 * strength).toFixed(3), ")");
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let [rayX, rayY] of [
      [-4.5, -1.3],
      [4.5, -1.3],
      [-4.5, 2.2],
      [4.5, 2.2],
      [-3.18, 5.38],
      [3.18, 5.38],
      [0, 6.7],
    ]) {
      ctx.moveTo(960 + (520 * rayX) / 1.4, 460 - (520 * rayY) / 1.4);
      ctx.lineTo(960, 460);
    }
    ctx.stroke();
    for (let ring = 26; ring >= 0; ring--) {
      let depth = 1.4 + 6 * ring - this.tunnelOff;
      if (depth < 1.1) {
        continue;
      }
      let size = 520 / depth;
      let alpha = clamp01((depth - 1.1) / 2.5) * clamp01(1 - depth / 150) * strength;
      if (!(alpha < 0.01)) {
        archPath(size);
        ctx.strokeStyle = "rgba(230,227,218,".concat((0.3 * alpha).toFixed(3), ")");
        ctx.lineWidth = Math.max(1, 0.06 * size);
        ctx.stroke();
        ctx.globalCompositeOperation = "lighter";
        for (let side of [-3.18, 3.18]) {
          let lampX = 960 + size * side;
          let lampY = 460 - 5.38 * size;
          let glow = Math.min(300, 2.4 * size);
          ctx.globalAlpha = 0.85 * alpha;
          ctx.drawImage(sodiumSprite, lampX - glow / 2, lampY - glow / 2, glow, glow);
          ctx.fillStyle = "rgba(255,220,150,1)";
          ctx.fillRect(lampX - 0.12 * size, lampY - 0.05 * size, 0.24 * size, 0.1 * size);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
    }
    this.mono(
      "in the tunnel \xb7 walls 9 m \xb7 slaps 17 31 44 ms \xb7 flutter 26.4 ms \xb7 RT60 ≈ 3.9 s",
      1872,
      116,
      "rgba(255,170,80,".concat(strength.toFixed(3), ")"),
      "right",
      13,
      600,
    );
  }
  grid() {
    let canvas = document.createElement("canvas");
    canvas.width = Math.round(1920 * this.k);
    canvas.height = Math.round(1080 * this.k);
    let ctx = canvas.getContext("2d");
    ctx.scale(this.k, this.k);
    ctx.fillStyle = "#0a0b0c";
    ctx.fillRect(0, 0, 1920, 1080);
    ctx.fillStyle = "rgba(230,227,218,0.07)";
    for (let x = 24; x < 1920; x += 24) {
      for (let y = 24; y < 1080; y += 24) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = "rgba(230,227,218,0.16)";
    for (let x = 120; x < 1920; x += 120) {
      for (let y = 120; y < 1080; y += 120) {
        ctx.fillRect(x - 3, y, 7, 1);
        ctx.fillRect(x, y - 3, 1, 7);
      }
    }
    return canvas;
  }
  head(title, x, y, width, note = "") {
    let ctx = this.g;
    this.mono(title, x, y, INK_DIM, "left", 12, 500);
    if (note) {
      this.mono(note, x + width, y, INK_GHOST, "right", 12, 500);
    }
    ctx.fillStyle = INK_FAINT;
    ctx.fillRect(x, y + 10, width, 1);
  }
  rmax(cfg) {
    let step = cfg.redline > 1e4 ? 2e3 : 1e3;
    return Math.ceil((1.08 * cfg.redline) / step) * step;
  }
  ang(rpm, maxRpm) {
    return (135 + 270 * clamp01(rpm / maxRpm)) * DEG;
  }
  scale(frame) {
    let ctx = this.g;
    let { cfg } = frame;
    let maxRpm = this.rmax(cfg);
    let tickStep = (maxRpm > 1e4 ? 2e3 : 1e3) / 10;
    let redline = cfg.redline;
    let needle = this.needle;
    for (let tickRpm = 0; tickRpm <= maxRpm + 1; tickRpm += tickStep) {
      let angle = this.ang(tickRpm, maxRpm);
      let tickIndex = Math.round(tickRpm / tickStep);
      let isMajor = tickIndex % 10 == 0;
      let isMid = tickIndex % 5 == 0;
      let isLit = tickRpm <= needle;
      let tickLen = isMajor ? 26 : isMid ? 16 : 9;
      let cos = Math.cos(angle);
      let sin = Math.sin(angle);
      ctx.beginPath();
      ctx.moveTo(960 + 350 * cos, 470 + 350 * sin);
      ctx.lineTo(960 + cos * (350 + tickLen), 470 + sin * (350 + tickLen));
      ctx.strokeStyle = tickRpm >= redline ? (isLit ? AMBER : HOT) : isLit ? INK : INK_GHOST;
      ctx.lineWidth = isMajor ? 3 : isLit ? 2 : 1.2;
      ctx.stroke();
      if (isMajor) {
        this.mono(
          String(tickRpm / 1e3),
          960 + 396 * cos,
          470 + 396 * sin,
          tickRpm >= redline ? HOT : isLit ? INK : INK_DIM,
          "center",
          20,
          600,
        );
      }
    }
    let needleAngle = this.ang(needle, maxRpm);
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.arc(960, 470, 342, this.ang(0, maxRpm), this.ang(maxRpm, maxRpm));
    ctx.strokeStyle = INK_FAINT;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(960, 470, 342, this.ang(0, maxRpm), Math.min(needleAngle, this.ang(redline, maxRpm)));
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(960, 470, 342, this.ang(redline, maxRpm), this.ang(maxRpm, maxRpm));
    ctx.strokeStyle = "rgba(255,90,31,0.35)";
    ctx.stroke();
    if (needle > redline) {
      ctx.beginPath();
      ctx.arc(960, 470, 342, this.ang(redline, maxRpm), needleAngle);
      ctx.strokeStyle = HOT;
      ctx.lineWidth = 10;
      ctx.stroke();
    }
    let vtecRpm = cfg.vtec ?? 0;
    if (vtecRpm > 0) {
      let vtecAngle = this.ang(vtecRpm, maxRpm);
      let redAngle = this.ang(redline, maxRpm);
      ctx.beginPath();
      ctx.arc(960, 470, 328, vtecAngle, redAngle);
      ctx.strokeStyle = this.camS > 0.5 ? "rgba(255,178,26,0.5)" : INK_GHOST;
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (this.camS > 0.01 && needle > vtecRpm) {
        ctx.beginPath();
        ctx.arc(960, 470, 342, vtecAngle, Math.min(needleAngle, redAngle));
        ctx.strokeStyle = AMBER;
        ctx.globalAlpha = this.camS;
        ctx.lineWidth = 6 + 6 * this.camFlash;
        ctx.setLineDash([7, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      let cos = Math.cos(vtecAngle);
      let sin = Math.sin(vtecAngle);
      ctx.beginPath();
      ctx.moveTo(960 + 316 * cos, 470 + 316 * sin);
      ctx.lineTo(960 + 380 * cos, 470 + 380 * sin);
      ctx.strokeStyle = this.camS > 0.5 ? AMBER : INK_DIM;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      this.mono(
        "vtec",
        960 + 296 * cos,
        470 + 296 * sin,
        this.camS > 0.5 ? AMBER : INK_DIM,
        "center",
        12,
        600,
      );
    }
    this.mono("\xd71000 rpm", 760, 760, INK_GHOST, "center", 12);
  }
  needleDraw(frame) {
    let ctx = this.g;
    let { cfg, state } = frame;
    let maxRpm = this.rmax(cfg);
    let needle = this.needle;
    let angle = this.ang(needle, maxRpm);
    let prevAngle = this.ang(this.needlePrev, maxRpm);
    ctx.globalCompositeOperation = "lighter";
    if (Math.abs(angle - prevAngle) > 0.004) {
      ctx.beginPath();
      ctx.moveTo(960 + 320 * Math.cos(prevAngle), 470 + 320 * Math.sin(prevAngle));
      ctx.arc(960, 470, 380, prevAngle, angle, angle < prevAngle);
      ctx.arc(960, 470, 320, angle, prevAngle, angle >= prevAngle);
      ctx.closePath();
      ctx.fillStyle = "rgba(255,90,31,0.35)";
      ctx.fill();
    }
    this.needlePrev = needle;
    let cos = Math.cos(angle);
    let sin = Math.sin(angle);
    ctx.beginPath();
    ctx.moveTo(960 + 310 * cos, 470 + 310 * sin);
    ctx.lineTo(960 + 384 * cos, 470 + 384 * sin);
    ctx.strokeStyle = HOT;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.strokeStyle = FLASH;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
    let peakAngle = this.ang(this.peak, maxRpm);
    ctx.fillStyle = INK;
    ctx.fillRect(960 + 380 * Math.cos(peakAngle) - 2, 470 + 380 * Math.sin(peakAngle) - 2, 4, 4);
    this.revMatch(frame, maxRpm, this.dtLast);
    if (frame.launch && frame.ctl.launch > 0) {
      let launchAngle = this.ang(frame.ctl.launch, maxRpm);
      ctx.beginPath();
      ctx.moveTo(960 + 328 * Math.cos(launchAngle), 470 + 328 * Math.sin(launchAngle));
      ctx.lineTo(960 + 378 * Math.cos(launchAngle), 470 + 378 * Math.sin(launchAngle));
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    let lightsFrom = 0.7 * cfg.redline;
    let shiftRpm = 0.95 * cfg.redline;
    let shiftNow = this.needle >= shiftRpm && state.gear > 0 && state.gear < cfg.gears.length;
    let blinkOn = shiftNow && Math.floor(16 * this.t) % 2 == 0;
    for (let led = 0; led < 15; led++) {
      let ledX = 960 + (led - 7) * 17;
      let ledLit = this.needle >= lightsFrom + ((shiftRpm - lightsFrom) * led) / 14;
      ctx.fillStyle = shiftNow
        ? blinkOn
          ? FLASH
          : INK_FAINT
        : ledLit
          ? led >= 11
            ? HOT
            : INK
          : INK_FAINT;
      ctx.fillRect(ledX - 6, 732, 12, 8);
    }
  }
  revMatch(frame, maxRpm, dt) {
    let { cfg, state } = frame;
    let ctx = this.g;
    let gears = cfg.gears;
    let gear = state.gear;
    let wheelRpm = Math.max(0, state.rpm - (60 * state.slip) / (2 * Math.PI));
    let smoothing = Math.min(1, dt / 0.06);
    let targets = [
      gear >= 2 ? (wheelRpm * gears[gear - 2]) / gears[gear - 1] : 0,
      gear >= 1 && gear < gears.length ? (wheelRpm * gears[gear]) / gears[gear - 1] : 0,
    ];
    for (let i = 0; i < 2; i++) {
      let target = targets[i];
      if (target < 0.6 * cfg.idleRpm || !state.running) {
        this.match[i] = 0;
        continue;
      }
      this.match[i] = this.match[i] ? this.match[i] + (target - this.match[i]) * smoothing : target;
      let overRev = this.match[i] > cfg.redline;
      let angle = this.ang(Math.min(this.match[i], cfg.redline), maxRpm);
      let markX = 960 + 380 * Math.cos(angle);
      let markY = 470 + 380 * Math.sin(angle);
      if (overRev) {
        ctx.strokeStyle = "rgba(255,90,31,0.6)";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(markX - 2.5, markY - 2.5, 5, 5);
      } else {
        if (i === 0) {
          ctx.fillStyle = INK_DIM;
          ctx.fillRect(markX - 2, markY - 2, 4, 4);
        } else {
          ctx.strokeStyle = INK_DIM;
          ctx.lineWidth = 1;
          ctx.strokeRect(markX - 2, markY - 2, 4, 4);
        }
      }
    }
  }
  readouts(frame, rpm) {
    let ctx = this.g;
    let { state } = frame;
    let gearLabel = (gear) => (gear === 0 ? "N" : String(gear));
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = "700 104px ".concat(monoFont.v);
    ctx.fillStyle = state.cut ? HOT : INK;
    ctx.fillText(String(Math.round(rpm)).padStart(5, " "), 960, 830);
    this.mono("rpm", 1128, 820, INK_DIM, "left", 14);
    if ((frame.cfg.vtec ?? 0) > 0) {
      this.camFlag(1128, 764);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(530, 670, 160, 190);
    ctx.clip();
    ctx.textBaseline = "alphabetic";
    let ease = 1 - Math.pow(1 - this.gearAnim, 3);
    ctx.font = "700 150px ".concat(monoFont.v);
    ctx.textAlign = "center";
    if (ease < 1) {
      ctx.fillStyle = INK_GHOST;
      ctx.fillText(gearLabel(this.gearFrom), 610, 836 - 170 * this.gearDir * ease);
    }
    ctx.fillStyle = state.gear === 0 ? INK_DIM : INK;
    ctx.fillText(gearLabel(state.gear), 610, 836 + 170 * this.gearDir * (1 - ease));
    ctx.restore();
    this.mono("gear", 610, 870, INK_DIM, "center", 12);
    ctx.textBaseline = "alphabetic";
    ctx.font = "700 64px ".concat(monoFont.v);
    ctx.textAlign = "center";
    ctx.fillStyle = INK;
    ctx.fillText(String(Math.round(3.6 * state.speed)), 1290, 820);
    this.mono("km/h", 1290, 870, INK_DIM, "center", 12);
  }
  camFlag(x, y) {
    let ctx = this.g;
    let active = this.camS > 0.5;
    let flash = this.camFlash;
    let pulse = 1 + 0.25 * flash * flash;
    ctx.save();
    ctx.translate(x + 39, y + 15);
    ctx.scale(pulse, pulse);
    if (active) {
      if (flash > 0.02) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.8 * flash;
        ctx.drawImage(glowSprite(), -130, -130, 260, 260);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.fillStyle = flash > 0.5 ? FLASH : AMBER;
      ctx.fillRect(-39, -15, 78, 30);
    } else {
      ctx.strokeStyle = INK_GHOST;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-38.25, -14.25, 76.5, 28.5);
    }
    ctx.restore();
    this.mono(
      active ? "VTEC" : "vtec",
      x + 39,
      y + 15 + 1,
      active ? "#0b0c0d" : INK_GHOST,
      "center",
      active ? 18 + 4 * flash * flash : 15,
      700,
    );
  }
  tape(frame, now, crankDeg, sweepDeg) {
    let ctx = this.g;
    let { firing, cfg } = frame;
    let cycleDeg = cfg.layout === "rotary" ? 1080 : 720;
    let cylLabel = (event) =>
      cfg.layout === "rotary"
        ? `${Math.floor(event.cyl / 3) + 1}`.concat("abc"[event.cyl % 3])
        : `${event.cyl + 1}`.concat(cfg.layout === "inline" ? "" : "LR"[event.bank]);
    let ordered = firing.slice().sort((a, b) => a.angle - b.angle);
    let rows = ordered.length;
    let rowH = Math.min(24, 250 / rows);
    let rowOfCyl = new Int8Array(16).fill(-1);
    ordered.forEach((event, row) => (rowOfCyl[event.cyl] = row));
    this.head("firing", 48, 152, 360, `${500} ms →`);
    for (let [start, end] of this.cutSpans) {
      let startX = 408 - ((now - start) / 1e3 / 0.5) * 320;
      let endX = end === 1 / 0 ? 408 : 408 - ((now - end) / 1e3 / 0.5) * 320;
      if (!(endX < 88)) {
        ctx.fillStyle = "rgba(255,90,31,0.16)";
        ctx.fillRect(Math.max(88, startX), 178, endX - Math.max(88, startX), rows * rowH + 8);
      }
    }
    for (let [start, end] of this.camSpans) {
      let startX = Math.max(88, 408 - ((now - start) / 1e3 / 0.5) * 320);
      let endX = end === 1 / 0 ? 408 : 408 - ((now - end) / 1e3 / 0.5) * 320;
      if (!(endX < 88)) {
        ctx.fillStyle = "rgba(255,178,26,0.07)";
        ctx.fillRect(startX, 178, endX - startX, rows * rowH + 8);
        ctx.fillStyle = AMBER;
        ctx.fillRect(startX, 174, endX - startX, 2);
        if (startX > 90) {
          this.mono("vtec", startX + 4, 167, AMBER, "left", 11, 600);
        }
      }
    }
    this.camSpans = this.camSpans.filter((span) => span[1] === 1 / 0 || now - span[1] < 500);
    this.cutSpans = this.cutSpans.filter((span) => span[1] === 1 / 0 || now - span[1] < 500);
    for (let row = 0; row < rows; row++) {
      let rowY = 182 + row * rowH + rowH / 2;
      this.mono(cylLabel(ordered[row]), 48, rowY, INK_DIM, "left", Math.min(12, 0.8 * rowH));
      ctx.fillStyle = INK_FAINT;
      ctx.fillRect(88, rowY, 320, 1);
    }
    let eventCount = Math.min(this.evN, 4096);
    ctx.globalCompositeOperation = "lighter";
    if (this.tunnelS > 0.05) {
      let echoes = TUNNEL_SLAPS.map((slapMs, slapIdx) => [slapMs, 0.45 * Math.pow(0.7, slapIdx)]);
      for (let bounce = 2; bounce <= 6; bounce++) {
        echoes.push([26.4 * bounce, 0.3 * Math.pow(0.72, bounce)]);
      }
      for (let i = 0; i < eventCount; i++) {
        let slot = (this.evN - 1 - i) & 4095;
        let age = (now - this.evT[slot]) / 1e3;
        if (age > 0.7) {
          break;
        }
        let row = rowOfCyl[this.evC[slot]];
        if (row < 0) {
          continue;
        }
        let rowY = 182 + row * rowH + 0.3 * rowH;
        for (let [delayMs, gain] of echoes) {
          let echoAge = age - delayMs / 1e3;
          if (!(echoAge < 0 || echoAge > 0.5)) {
            ctx.fillStyle = "rgba(255,140,40,".concat((gain * this.tunnelS).toFixed(3), ")");
            ctx.fillRect(408 - (echoAge / 0.5) * 320 - 0.5, rowY, 1.5, 0.4 * rowH);
          }
        }
      }
    }
    for (let i = 0; i < eventCount; i++) {
      let slot = (this.evN - 1 - i) & 4095;
      let age = (now - this.evT[slot]) / 1e3;
      if (age > 0.5) {
        break;
      }
      let row = rowOfCyl[this.evC[slot]];
      if (row < 0) {
        continue;
      }
      let x = 408 - (age / 0.5) * 320;
      let y = 182 + row * rowH + 0.12 * rowH;
      if (this.evM[slot]) {
        ctx.fillStyle = INK_DIM;
        ctx.fillRect(x - 1, y, 2.5, 0.14 * rowH);
        ctx.fillRect(x - 1, y + 0.62 * rowH, 2.5, 0.14 * rowH);
        continue;
      }
      ctx.fillStyle = age < 0.05 ? AMBER : age < 0.15 ? HOT : DEEP_RED;
      ctx.fillRect(x - 1, y, 2.5, 0.76 * rowH);
    }
    ctx.globalCompositeOperation = "source-over";
    let popY = 182 + rows * rowH + 14;
    this.mono("pop", 48, popY, INK_DIM, "left", 12);
    ctx.fillStyle = INK_FAINT;
    ctx.fillRect(88, popY, 320, 1);
    this.popT = this.popT.filter((popTime) => now - popTime < 500);
    for (let popTime of this.popT) {
      let x = 408 - ((now - popTime) / 1e3 / 0.5) * 320;
      ctx.fillStyle = AMBER;
      ctx.fillRect(x - 3, popY - 6, 6, 12);
    }
    let gaps = ordered.map(
      (event, idx) =>
        (idx + 1 < rows ? ordered[idx + 1].angle : ordered[0].angle + cycleDeg) - event.angle,
    );
    let orderY = popY + 30;
    this.mono(
      "order  ".concat(
        ordered
          .map((event) => (cfg.layout === "rotary" ? cylLabel(event) : event.cyl + 1))
          .join("-"),
      ),
      48,
      orderY,
      INK,
      "left",
      13,
      500,
      360,
    );
    this.mono(
      "gaps   ".concat(gaps.map((gap) => gap.toFixed(0)).join(" "), "\xb0"),
      48,
      orderY + 20,
      INK,
      "left",
      13,
      500,
      360,
    );
    let crankY = orderY + 70;
    this.head("crank", 48, crankY - 24, 360, `${fmt(crankDeg, 1)}°`);
    let degX = (deg) => 48 + (deg / cycleDeg) * 360;
    for (let deg = 0; deg <= cycleDeg; deg += 30) {
      ctx.fillStyle = deg % 180 == 0 ? INK_DIM : INK_FAINT;
      ctx.fillRect(degX(deg), crankY + 6, 1, deg % 180 == 0 ? 12 : 6);
      if (deg % 180 == 0) {
        this.mono(String(deg), degX(deg), crankY + 30, INK_GHOST, "center", 11);
      }
    }
    for (let event of ordered) {
      let flash = frame.flash[event.cyl] ?? 0;
      ctx.fillStyle = flash > 0.1 ? HOT : INK_DIM;
      ctx.beginPath();
      ctx.moveTo(degX(event.angle), crankY + 6);
      ctx.lineTo(degX(event.angle) - 4, crankY - 2);
      ctx.lineTo(degX(event.angle) + 4, crankY - 2);
      ctx.fill();
    }
    let sweep = Math.min(cycleDeg, sweepDeg);
    if (sweep > 10) {
      ctx.fillStyle = "rgba(230,227,218,0.18)";
      let sweepStart = crankDeg - sweep;
      if (sweepStart >= 0) {
        ctx.fillRect(degX(sweepStart), crankY + 2, degX(crankDeg) - degX(sweepStart), 3);
      } else {
        ctx.fillRect(degX(0), crankY + 2, degX(crankDeg) - degX(0), 3);
        ctx.fillRect(
          degX(cycleDeg + sweepStart),
          crankY + 2,
          degX(cycleDeg) - degX(cycleDeg + sweepStart),
          3,
        );
      }
    }
    ctx.fillStyle = INK;
    ctx.fillRect(degX(crankDeg) - 1, crankY - 4, 2, 14);
    this.leftY = Math.max(560, crankY + 80);
  }
  live(frame, sweepDeg) {
    let { state, ctl, foot } = frame;
    let top = this.leftY;
    this.head("state", 48, top - 24, 360, "worklet → main");
    let rows = [
      ["throttle", `${fmt(ctl.throttle, 2)}  foot `.concat(fmt(foot, 2)), ctl.throttle > 0.95],
      ["brake", fmt(ctl.brake, 2), ctl.brake > 0.05],
      ["clutch", fmt(state.clutch, 3), state.clutch < 0.97 && state.clutch > 0.03],
      ["load", fmt(state.load, 3)],
      [
        "slip",
        `${signed((60 * state.slip) / (2 * Math.PI))} rpm`,
        Math.abs(state.slip) > 5 && state.clutch > 0.02,
      ],
      ["shaft", `${signed(state.shaftT)} Nm`],
      ["twist", `${signed(state.twist, 4)} rad`],
      [
        "boost",
        `${signed(state.boost, 2)} bar  spool `.concat(fmt(100 * state.turbo), "%"),
        state.bov > 0.05,
      ],
      ["dθ/frame", `${fmt(sweepDeg)}°`],
      ["running", state.running ? "1" : "0"],
      ["ign cut", state.cut ? "LIMITER" : state.tc ? "TC" : "0", state.cut || state.tc],
      ["wheelspin", state.wheelspin ? "1" : "0", state.wheelspin],
      ["valve", state.valveOpen ? "open" : "shut"],
      ["cam", state.hiCam ? "HIGH" : "low", state.hiCam],
      ["pops", String(this.popN)],
    ];
    if (frame.state.ers > 0.01) {
      rows.push(["mgu-k", fmt(state.ers, 2), true]);
    }
    rows.forEach((row, idx) => {
      let [label, value, hot] = row;
      let y = top + 18 * idx;
      this.mono(label, 48, y, INK_DIM, "left", 12);
      this.mono(value, 158, y, hot ? HOT : INK, "left", 13, 500);
    });
  }
  spectrum(frame) {
    let ctx = this.g;
    let { state, cfg } = frame;
    this.head("fft", 1512, 152, 360, "0 – 2 kHz  log");
    let bins = frame.spectrum;
    let binCount = bins ? Math.min(bins.length, Math.floor(2e3 / frame.spectrumHz)) : 0;
    let freqX = (hz) => 1512 + (Math.log(Math.max(20, hz) / 20) / Math.log(100)) * 360;
    if (bins) {
      let holdLen = Math.floor(120) + 1;
      if (!(this.specHold && this.specHold.length === holdLen)) {
        this.specHold = new Float32Array(holdLen);
      }
      let hold = this.specHold;
      let decay = (60 / 3.9) * (255 / 70) * this.dtLast;
      ctx.beginPath();
      ctx.moveTo(1512, 322);
      for (let px = 0, col = 0; px <= 360; px += 3, col++) {
        let bin = Math.min(
          binCount - 1,
          Math.round((20 * Math.pow(100, px / 360)) / frame.spectrumHz),
        );
        let level = Math.max(bins[bin] ?? 0, bins[bin + 1] ?? 0);
        hold[col] = this.tunnelS > 0.05 ? Math.max(level, hold[col] - decay) : level;
        ctx.lineTo(1512 + px, 322 - (level / 255) * 150);
      }
      ctx.lineTo(1872, 322);
      ctx.closePath();
      ctx.fillStyle = "rgba(230,227,218,0.08)";
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      if (this.tunnelS > 0.05) {
        ctx.beginPath();
        for (let px = 0, col = 0; px <= 360; px += 3, col++) {
          let y = 322 - (hold[col] / 255) * 150;
          if (col === 0) {
            ctx.moveTo(1512 + px, y);
          } else {
            ctx.lineTo(1512 + px, y);
          }
        }
        ctx.strokeStyle = "rgba(255,140,40,".concat((0.9 * this.tunnelS).toFixed(3), ")");
        ctx.lineWidth = 1.5;
        ctx.stroke();
        this.mono(
          "tail",
          1518,
          184,
          "rgba(255,140,40,".concat(this.tunnelS.toFixed(3), ")"),
          "left",
          12,
          600,
        );
      }
    }
    for (let hz of [50, 100, 200, 500, 1e3, 2e3]) {
      ctx.fillStyle = INK_FAINT;
      ctx.fillRect(freqX(hz), 172, 1, 150);
      this.mono(hz >= 1e3 ? `${hz / 1e3}k` : String(hz), freqX(hz), 334, INK_GHOST, "center", 11);
    }
    let fireHz = (state.rpm / 60) * (cfg.cylinders / 2);
    if (fireHz > 5) {
      for (let harmonic = 1; harmonic <= 3; harmonic++) {
        let x = freqX(fireHz * harmonic);
        if (x > 1872) {
          break;
        }
        ctx.fillStyle = harmonic === 1 ? HOT : "rgba(255,90,31,0.4)";
        ctx.fillRect(x - 0.5, 172, harmonic === 1 ? 2 : 1, 150);
      }
      this.mono("f₀ ".concat(fmt(fireHz), " Hz"), 1872, 184, HOT, "right", 12, 600);
    }
  }
  gearChart(frame) {
    let ctx = this.g;
    let { cfg, state } = frame;
    let rpmPerSpeed = (60 * cfg.finalDrive) / (2 * Math.PI * cfg.wheelRadius);
    let topRatio = cfg.gears[cfg.gears.length - 1] ?? 1;
    let maxSpeed = Math.max(10, (cfg.redline / (topRatio * rpmPerSpeed)) * 1.05);
    this.head(
      "rpm \xd7 speed",
      1512,
      376,
      360,
      `${gearbox(cfg).label}, `.concat(cfg.gears.length, " gears"),
    );
    let speedX = (speed) => 1512 + (speed / maxSpeed) * 360;
    let rpmY = (rpm) => 600 - (rpm / (1.1 * cfg.redline)) * 200;
    ctx.fillStyle = "rgba(255,90,31,0.25)";
    ctx.fillRect(1512, rpmY(cfg.redline), 360, 1);
    ctx.strokeStyle = INK_GHOST;
    ctx.lineWidth = 1;
    ctx.strokeRect(1512.5, 400.5, 360, 200);
    cfg.gears.forEach((ratio, idx) => {
      let isCurrent = state.gear === idx + 1;
      let gearTopSpeed = cfg.redline / (ratio * rpmPerSpeed);
      ctx.beginPath();
      ctx.moveTo(speedX(0), rpmY(0));
      ctx.lineTo(
        speedX(Math.min(maxSpeed, gearTopSpeed)),
        rpmY(Math.min(maxSpeed, gearTopSpeed) * ratio * rpmPerSpeed),
      );
      ctx.strokeStyle = isCurrent ? INK : INK_GHOST;
      ctx.lineWidth = isCurrent ? 2 : 1;
      ctx.stroke();
      if (gearTopSpeed < maxSpeed) {
        this.mono(
          String(idx + 1),
          speedX(gearTopSpeed) + 2,
          rpmY(cfg.redline) - 10,
          isCurrent ? INK : INK_GHOST,
          "center",
          11,
        );
      }
    });
    let dot = [speedX(Math.min(maxSpeed, state.speed)), rpmY(Math.max(0, state.rpm))];
    this.trail.push(dot);
    if (this.trail.length > 90) {
      this.trail.shift();
    }
    ctx.globalCompositeOperation = "lighter";
    for (let i = 1; i < this.trail.length; i++) {
      ctx.fillStyle = "rgba(255,90,31,".concat((i / this.trail.length) * 0.6, ")");
      ctx.fillRect(this.trail[i][0] - 1, this.trail[i][1] - 1, 2, 2);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = HOT;
    ctx.beginPath();
    ctx.arc(dot[0], dot[1], 5, 0, 2 * Math.PI);
    ctx.fill();
    this.mono("km/h →", 1872, 614, INK_GHOST, "right", 11);
    this.mono(String(Math.round(3.6 * maxSpeed)), 1814, 614, INK_GHOST, "right", 11);
    this.head("pedals", 1512, 636, 360);
    [
      ["thr", Math.max(frame.foot, frame.ctl.throttle), HOT],
      ["brk", frame.ctl.brake, INK],
      ["clu", 1 - state.clutch, INK],
    ].forEach((row, idx) => {
      let [label, value] = row;
      let y = 660 + 22 * idx;
      this.mono(label, 1512, y, INK_DIM, "left", 12);
      ctx.fillStyle = INK_FAINT;
      ctx.fillRect(1552, y - 6, 270, 12);
      ctx.fillStyle = idx === 0 ? HOT : INK;
      ctx.fillRect(1552, y - 6, 270 * clamp01(value), 12);
      this.mono(fmt(100 * clamp01(value)), 1872, y, INK, "right", 12);
    });
    this.head("model", 1512, 748, 360);
    [
      [
        cfg.layout === "rotary" ? "rotors" : "cyl",
        cfg.layout === "rotary"
          ? `${cfg.cylinders} wankel, 3 faces each`
          : `${cfg.cylinders} `
              .concat(
                cfg.layout === "inline"
                  ? "inline"
                  : cfg.layout === "flat"
                    ? "flat"
                    : "V".concat(cfg.bankAngle, "\xb0"),
                " ",
              )
              .concat(cfg.crank),
      ],
      ["redline", `${cfg.redline}  idle `.concat(cfg.idleRpm)],
      ["torque", `${cfg.peakTorque} Nm  I `.concat(cfg.inertia, " kg\xb7m\xb2")],
      [
        "pipes",
        "hdr "
          .concat(cfg.headerLength, " col ")
          .concat(cfg.collectorLength, " tail ")
          .concat(cfg.tailLength, " m"),
      ],
      ["mass", `${cfg.mass} kg  fd `.concat(cfg.finalDrive)],
    ].forEach((row, idx) => {
      let [label, value] = row;
      this.mono(label, 1512, 772 + 18 * idx, INK_DIM, "left", 12);
      this.mono(value, 1592, 772 + 18 * idx, INK, "left", 12, 500, 280);
    });
  }
  scope(frame) {
    let ctx = this.g;
    let wave = frame.wave;
    ctx.fillStyle = INK_FAINT;
    ctx.fillRect(48, 962, 1824, 1);
    this.mono("out", 48, 910, INK_DIM, "left", 12);
    this.mono(
      `${fmt((1536 / frame.sampleRate) * 1e3, 1)} ms  ×`.concat(
        fmt(this.scopeGain, 1),
        "  triggered",
      ),
      1872,
      910,
      INK_GHOST,
      "right",
      12,
    );
    if (!wave) {
      return;
    }
    let trigger = 0;
    for (let i = 1; i < wave.length - 1536; i++) {
      if (wave[i - 1] < 0 && wave[i] >= 0) {
        trigger = i;
        break;
      }
    }
    let peak = 0;
    for (let i = 0; i < 1536; i++) {
      peak = Math.max(peak, Math.abs(wave[trigger + i] ?? 0));
    }
    let targetGain = 0.9 / Math.max(0.05, peak);
    this.scopeGain += (targetGain - this.scopeGain) * (targetGain < this.scopeGain ? 0.5 : 0.05);
    let points = new Float32Array(768);
    for (let i = 0; i < 1536; i += 2) {
      points[i / 2] =
        962 - 46 * Math.max(-1, Math.min(1, (wave[trigger + i] ?? 0) * this.scopeGain));
    }
    if (this.tunnelS > 0.05) {
      this.scopeHist.unshift(points);
      if (this.scopeHist.length > 14) {
        this.scopeHist.pop();
      }
      for (let age = this.scopeHist.length - 1; age >= 1; age--) {
        let past = this.scopeHist[age];
        ctx.beginPath();
        for (let i = 0; i < past.length; i++) {
          let x = 48 + ((2 * i) / 1536) * 1824;
          if (i === 0) {
            ctx.moveTo(x, past[i]);
          } else {
            ctx.lineTo(x, past[i]);
          }
        }
        ctx.strokeStyle = "rgba(255,140,40,".concat(
          (0.35 * (1 - age / 14) * this.tunnelS).toFixed(3),
          ")",
        );
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else {
      this.scopeHist.length = 0;
    }
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      let x = 48 + ((2 * i) / 1536) * 1824;
      if (i === 0) {
        ctx.moveTo(x, points[i]);
      } else {
        ctx.lineTo(x, points[i]);
      }
    }
    ctx.strokeStyle = peak > 0.97 ? HOT : INK;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  corner(frame) {
    let fps = this.frameT.length;
    let msgRate = this.msgT.length;
    let lines = [
      `${fps} fps  `.concat(msgRate, " msg/s"),
      `${(frame.sampleRate / 1e3).toFixed(1)} kHz  `.concat(frame.firing.length, " cyl"),
    ];
    this.mono(lines.join("   "), 1872, 92, INK_GHOST, "right", 11);
  }
  drawScene(frame, dt, now) {
    let ctx = this.g;
    let { state } = frame;
    let isOval = state.scene === "oval";
    let proj = this.sceneP;
    proj.setAngles(8, 52);
    proj.setRock(0);
    proj.scale = isOval ? 1.75 : 3;
    proj.ox = 960;
    proj.oy = 470;
    let focusY = isOval ? -50 : 10;
    proj.ox -= proj.px(0, focusY, 0) - 960;
    proj.oy -= proj.py(0, focusY, 0) - 470;
    let toScreen = function (x, y, z = 0) {
      return [proj.px(x, y, z), proj.py(x, y, z)];
    };
    ctx.save();
    ctx.beginPath();
    ctx.arc(960, 470, 336, 0, 2 * Math.PI);
    ctx.clip();
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (isOval) {
      for (let dist = 0; dist <= TRACK_LENGTH + 1; dist += 6) {
        let point = trackPoint(dist);
        let [sx, sy] = toScreen(point.x, point.y);
        if (dist === 0) {
          ctx.moveTo(sx, sy);
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.closePath();
    } else {
      let [startX, startY] = toScreen(-400, 0);
      let [endX, endY] = toScreen(400, 0);
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
    }
    ctx.strokeStyle = INK_GHOST;
    ctx.lineWidth = 12 * proj.scale + 2;
    ctx.stroke();
    ctx.strokeStyle = FACE_MID;
    ctx.lineWidth = 12 * proj.scale;
    ctx.stroke();
    ctx.setLineDash([8, 10]);
    ctx.strokeStyle = INK_DIM;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    if (this.tunnelS > 0.02 && !isOval) {
      ctx.strokeStyle = "rgba(255,150,60,".concat((0.8 * this.tunnelS).toFixed(3), ")");
      ctx.lineWidth = 1.5;
      for (let wallY of [-7.5, 7.5]) {
        let [startX, startY] = toScreen(-400, wallY);
        let [endX, endY] = toScreen(400, wallY);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        for (let postX = -400 + (this.tunnelOff % 6); postX < 400; postX += 6) {
          let [baseX, baseY] = toScreen(postX, wallY);
          let [topX, topY] = toScreen(postX, wallY, 7);
          ctx.beginPath();
          ctx.moveTo(baseX, baseY);
          ctx.lineTo(topX, topY);
          ctx.stroke();
        }
      }
    }
    for (let dist = -150; dist <= 150; dist += 50) {
      let [markX, markY] = toScreen(dist, 10);
      ctx.fillStyle = INK_DIM;
      ctx.fillRect(markX - 0.5, markY - 4, 1, 8);
      this.mono(`${dist > 0 ? "+" : ""}`.concat(dist), markX, markY + 14, INK_GHOST, "center", 11);
    }
    this.ringClock += dt;
    if (this.ringClock > 0.035 && state.speed > 0.5) {
      this.ringClock = 0;
      this.rings.push({ x: state.carX, y: state.carY, t: now });
    }
    this.rings = this.rings.filter((ring) => now - ring.t < 900);
    for (let ring of this.rings) {
      let age = (now - ring.t) / 1e3;
      let radius = 343 * age * proj.scale;
      let [ringX, ringY] = toScreen(ring.x, ring.y);
      ctx.beginPath();
      ctx.ellipse(ringX, ringY, radius, radius * proj.sp, 0, 0, 2 * Math.PI);
      ctx.strokeStyle = "rgba(255,90,31,".concat(0.5 * (1 - age / 0.9), ")");
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    let [micBaseX, micBaseY] = toScreen(0, 20);
    let [micX, micY] = toScreen(0, 20, 6);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(micBaseX, micBaseY);
    ctx.lineTo(micX, micY);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillRect(micX - 4, micY - 4, 8, 8);
    this.mono("mic", micX + 10, micY, INK, "left", 12);
    let heading = state.carH;
    let headCos = Math.cos(heading);
    let headSin = Math.sin(heading);
    drawBox(
      ctx,
      proj,
      [
        state.carX - (4.6 * headCos) / 2 + (2 * headSin) / 2,
        state.carY - (4.6 * headSin) / 2 - (2 * headCos) / 2,
        0,
      ],
      [4.6 * headCos, 4.6 * headSin, 0],
      [-(2 * headSin), 2 * headCos, 0],
      [0, 0, 1.3],
      ["#6b7076", "#45494e", "#2b2e32"],
      INK,
      1,
    );
    let [carSx, carSy] = toScreen(state.carX, state.carY, 1.3);
    ctx.strokeStyle = INK_DIM;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(carSx, carSy);
    ctx.lineTo(carSx + 18, carSy - 26);
    ctx.lineTo(carSx + 30, carSy - 26);
    ctx.stroke();
    this.mono(
      `${Math.round(3.6 * state.speed)} km/h`,
      carSx + 34,
      carSy - 26,
      INK,
      "left",
      12,
      600,
    );
    ctx.restore();
    let toMicX = -state.carX;
    let toMicY = 20 - state.carY;
    let micDist = Math.hypot(toMicX, toMicY) || 1;
    let doppler =
      343 / Math.max(50, 343 - (state.speed * (headCos * toMicX + headSin * toMicY)) / micDist);
    this.mono(
      isOval ? "oval  lap ".concat(state.lap + 1) : "flyby",
      960,
      220,
      INK,
      "center",
      14,
      600,
    );
    this.mono(
      `${fmt(micDist)} m to mic   doppler ×`.concat(fmt(doppler, 3)),
      960,
      242,
      doppler > 1.003 ? HOT : INK_DIM,
      "center",
      13,
    );
  }
  mono(text, x, y, color, align, size = 13, weight = 400, maxWidth) {
    let ctx = this.g;
    ctx.fillStyle = color;
    ctx.font = `${weight} `.concat(size, "px ").concat(monoFont.v);
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    if (maxWidth) {
      ctx.fillText(text, x, y, maxWidth);
    } else {
      ctx.fillText(text, x, y);
    }
  }
  constructor(canvas) {
    this.canvas = canvas;
    this.bg = null;
    this.engine = new EngineView();
    this.k = 1;
    this.t = 0;
    this.crankAt = 0;
    this.crankT = 0;
    this.rpmAt = 0;
    this.lastCrank = 0;
    this.needle = 0;
    this.needlePrev = 0;
    this.peak = 0;
    this.peakT = 0;
    this.body = { rock: 0, rockV: 0, nod: 0, nodV: 0, x: 0, y: 0, vx: 0, vy: 0 };
    this.rockTarget = 0;
    this.alpha = 0;
    this.lastRpm = 0;
    this.lastMsg = 0;
    this.cutFlips = 0;
    this.cam = { x: 0, y: 0, vx: 0, vy: 0 };
    this.stage = null;
    this.heat = 0;
    this.wash = 0;
    this.lastGear = 0;
    this.gearAnim = 1;
    this.gearFrom = 0;
    this.gearDir = 1;
    this.evT = new Float64Array(4096);
    this.evC = new Int8Array(4096);
    this.evM = new Uint8Array(4096);
    this.evN = 0;
    this.popT = [];
    this.popN = 0;
    this.cutSpans = [];
    this.wasCut = false;
    this.camSpans = [];
    this.wasHi = false;
    this.camS = 0;
    this.camFlash = 0;
    this.match = [0, 0];
    this.msgT = [];
    this.frameT = [];
    this.trail = [];
    this.rings = [];
    this.ringClock = 0;
    this.scene = "none";
    this.sceneP = new Projection(10, 40);
    this.fitKey = "";
    this.leftY = 600;
    this.tunnelS = 0;
    this.tunnelOff = 0;
    this.specHold = null;
    this.scopeHist = [];
    this.dtLast = 1 / 60;
    this.scopeGain = 1;
    this.imb = [0, 0];
    this.free = [0, 0];
    this.g = canvas.getContext("2d");
    this.stage = canvas.parentElement;
    let cssFont = getComputedStyle(canvas).getPropertyValue("--font-mono").trim();
    if (cssFont) {
      monoFont.v = cssFont;
    }
    this.resize();
  }
}
export { Dash };
