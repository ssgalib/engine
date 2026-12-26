// Ported with permission from keir.is/revving by @probabletrain (https://x.com/probabletrain).
// One call to EngineSynth.process() renders a block: engine, driveline, pipes, induction, room.
function mapRpm(rpm, fromParams, toParams) {
  if (rpm <= 0) {
    return 0;
  }
  if (rpm < fromParams.idleRpm) {
    return (rpm * toParams.idleRpm) / fromParams.idleRpm;
  }
  let fraction = (rpm - fromParams.idleRpm) / Math.max(1, fromParams.redline - fromParams.idleRpm);
  return toParams.idleRpm + fraction * (toParams.redline - toParams.idleRpm);
}
const DEG = Math.PI / 180;
const SPEED_OF_SOUND = 343;
const STRAIGHT = 200;
const TURN_RADIUS = 60;
const TRACK_LENGTH = 2 * STRAIGHT + 2 * Math.PI * TURN_RADIUS;
function trackPoint(distance) {
  let straight = STRAIGHT;
  let radius = TURN_RADIUS;
  let halfStraight = straight / 2;
  let arcLength = Math.PI * radius;
  let along = distance % TRACK_LENGTH;
  if (along < 0) {
    along += TRACK_LENGTH;
  }
  if (along < straight) {
    return { x: -halfStraight + along, y: 0, h: 0 };
  }
  along -= straight;
  if (along < arcLength) {
    let angle = along / radius;
    return {
      x: halfStraight + radius * Math.sin(angle),
      y: -radius + radius * Math.cos(angle),
      h: -angle,
    };
  }
  along -= arcLength;
  if (along < straight) {
    return { x: halfStraight - along, y: -2 * radius, h: Math.PI };
  }
  along -= straight;
  let angle = along / radius;
  return {
    x: -halfStraight - radius * Math.sin(angle),
    y: -radius - radius * Math.cos(angle),
    h: Math.PI - angle,
  };
}
const EVO = 135;
const EVO_ROTARY = 112;
const EXHAUST_CLOSE = 375;
const INTAKE_OPEN = 345;
const INTAKE_CLOSE = 600;
const PLENUM_DECAY = 1.8;
const PLENUM_FILL = 1;
const MISFIRE_BELOW = 0.3;
const PLENUM_FILL_ROTARY = 0.25;
const PLENUM_KEEP_ROTARY = 0.9;
const ROTARY_MISS_BELOW = 0.3;
const ROTARY_FIRE_ABOVE = 0.62;
const MIN_BURN_RPM = 250;
const CLUTCH_CAPACITY = 1.7;
const OUT_GAIN = 3.5;
const CRACK_GAIN = 3;
const CRACK_DECAY = 5e-4;
const POP_TO_PIPE = 0.25;
const POP_GAIN = 2.4;
const DUCK_DEPTH = 0.55;
const BALANCE_RANGE = (Math.pow(10, 8 / 20) - 1) / (Math.pow(10, 8 / 20) + 1);
function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}
function intakeLift(angle, open, close) {
  if (angle < open || angle >= close) {
    return 0;
  }
  let sine = Math.sin((Math.PI * (angle - open)) / (close - open));
  return sine * sine;
}
function exhaustLift(angle, ramp = 14, open = EVO) {
  if (angle < open || angle >= EXHAUST_CLOSE) {
    return 0;
  }
  let rise = (angle - open) / ramp;
  if (rise < 1) {
    return rise * rise * (3 - 2 * rise);
  }
  let fall = (EXHAUST_CLOSE - angle) / 70;
  return fall < 1 ? fall * fall * (3 - 2 * fall) : 1;
}
function expansion(angle) {
  return Math.pow(1 + 4.5 * (1 - Math.cos(angle * DEG)), -1.3);
}
const TORQUE_NORM = (() => {
  let sum = 0;
  for (let i = 0; i < 180; i++) {
    sum += expansion(i + 0.5) * Math.sin((i + 0.5) * DEG);
  }
  return sum / 720;
})();
class Pipe {
  constructor() {
    this.buf = new Float32Array(8192);
    this.w = 0;
    this.len = 100;
    this.delay = 100;
    this.fb = -0.5;
    this.lp = 0;
    this.lpCoef = 0.5;
  }
  set(length, feedback, lpCoef) {
    this.len = clamp(length, 2, 8e3);
    this.delay = this.len;
    this.fb = feedback;
    this.lpCoef = lpCoef;
  }
  stretch(factor) {
    this.delay = clamp(this.len * factor, 2, 8e3);
  }
  process(input) {
    let readPos = this.w - this.delay;
    let index = Math.floor(readPos);
    let frac = readPos - index;
    let s0 = this.buf[(index + 8192) & 8191];
    let s1 = this.buf[(index + 8193) & 8191];
    let output = s0 + (s1 - s0) * frac;
    this.lp += this.lpCoef * (output - this.lp);
    this.buf[this.w] = input + this.fb * this.lp;
    this.w = (this.w + 1) & 8191;
    return output;
  }
}
class Noise {
  constructor() {
    this.s = 2654435769;
  }
  next() {
    let state = this.s;
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    this.s = state >>> 0;
    return (this.s / 4294967296) * 2 - 1;
  }
}
class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.z1 = 0;
    this.z2 = 0;
  }
  setLowpass(fs, freq, q) {
    let w0 = (2 * Math.PI * freq) / fs;
    let cosW0 = Math.cos(w0);
    let alpha = Math.sin(w0) / (2 * q);
    let a0 = 1 + alpha;
    this.b0 = (1 - cosW0) / 2 / a0;
    this.b1 = (1 - cosW0) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cosW0) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  setPeak(fs, freq, q, gainDb) {
    let amp = Math.pow(10, gainDb / 40);
    let w0 = (2 * Math.PI * freq) / fs;
    let cosW0 = Math.cos(w0);
    let alpha = Math.sin(w0) / (2 * q);
    let a0 = 1 + alpha / amp;
    this.b0 = (1 + alpha * amp) / a0;
    this.b1 = (-2 * cosW0) / a0;
    this.b2 = (1 - alpha * amp) / a0;
    this.a1 = (-2 * cosW0) / a0;
    this.a2 = (1 - alpha / amp) / a0;
  }
  setBandpass(fs, freq, q) {
    let w0 = (2 * Math.PI * freq) / fs;
    let cosW0 = Math.cos(w0);
    let alpha = Math.sin(w0) / (2 * q);
    let a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cosW0) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  process(input) {
    let output = this.b0 * input + this.z1;
    this.z1 = this.b1 * input - this.a1 * output + this.z2;
    this.z2 = this.b2 * input - this.a2 * output;
    return output;
  }
}
const MAX_CRACKS = 8;
class Bang {
  constructor() {
    this.active = false;
    this.bank = 0;
    this.t = 0;
    this.n = 0;
    this.end = 0;
    this.at = new Int32Array(MAX_CRACKS);
    this.amp = new Float64Array(MAX_CRACKS);
    this.hold = new Float64Array(MAX_CRACKS);
    this.kFall = new Float64Array(MAX_CRACKS);
    this.env = new Float64Array(MAX_CRACKS);
    this.tear = new Float64Array(MAX_CRACKS);
    this.kHi = new Float64Array(MAX_CRACKS);
    this.kLo = new Float64Array(MAX_CRACKS);
    this.hi = new Float64Array(MAX_CRACKS);
    this.hi2 = new Float64Array(MAX_CRACKS);
    this.lo = new Float64Array(MAX_CRACKS);
    this.out = new Float64Array(MAX_CRACKS);
    this.heave = new Float64Array(MAX_CRACKS);
    this.kT = new Float64Array(MAX_CRACKS);
    this.rng = new Noise();
  }
  start(fs, size, thump, params, rand, startAt) {
    this.active = true;
    this.t = 0;
    let peak = thump / (thump + 2);
    let count = clamp(Math.round(params.popSub * (0.3 + 0.6 * size + 0.6 * rand())), 1, MAX_CRACKS);
    this.n = count;
    let spread = params.popSpread * 0.001 * fs;
    let pitch = Math.max(0.2, params.popPitch);
    let brightness = rand();
    let onePole = (freq) => 1 - Math.exp((-2 * Math.PI * Math.min(freq, fs * 0.4)) / fs);
    let at = startAt;
    for (let i = 0; i < count; i++) {
      let scale = i === 0 ? 1 : 0.3 + 0.6 * rand();
      let amp = peak * scale;
      let crackSize = clamp(size * scale * (0.7 + 0.6 * rand()), 0.03, 1);
      this.at[i] = at;
      at += Math.round(spread * (0.35 + 1.3 * rand()));
      this.amp[i] = amp;
      this.hold[i] = ((0.0012 + 0.009 * crackSize) * fs) / Math.sqrt(pitch);
      this.kFall[i] = Math.exp(-1 / ((9e-4 + 0.0022 * crackSize) * fs));
      this.env[i] = 0;
      this.tear[i] = 2.5 + 5 * amp * params.popCrack;
      this.kHi[i] = onePole(
        (1500 + 3e3 * brightness * brightness) * pitch * Math.max(0.1, params.popBright),
      );
      this.kLo[i] = onePole((160 + 260 * (1 - crackSize)) * pitch);
      this.hi[i] = 0;
      this.hi2[i] = 0;
      this.lo[i] = 0;
      this.out[i] = 0;
      this.heave[i] = amp * (0.7 + 0.8 * crackSize) * params.popWhump;
      this.kT[i] = pitch / ((9e-4 + 0.0012 * crackSize) * fs);
    }
    this.bank = rand() < 0.5 ? 0 : 1;
    this.end = at + Math.round(0.08 * fs);
  }
  process() {
    let now = this.t++;
    let sum = 0;
    for (let i = 0; i < this.n; i++) {
      let age = now - this.at[i];
      if (age < 0) {
        continue;
      }
      let noise = this.rng.next();
      if (age < this.hold[i]) {
        this.env[i] = 1;
      } else {
        this.env[i] *= this.kFall[i];
      }
      this.hi[i] += this.kHi[i] * (noise - this.hi[i]);
      this.hi2[i] += this.kHi[i] * (this.hi[i] - this.hi2[i]);
      this.lo[i] += this.kLo[i] * (this.hi2[i] - this.lo[i]);
      let env = this.env[i];
      let crack = env > 1e-4 ? Math.tanh((this.hi2[i] - this.lo[i]) * this.tear[i] * env) : 0;
      this.out[i] += this.kHi[i] * (crack - this.out[i]);
      let heavePhase = (age - 0.8 * this.hold[i]) * this.kT[i];
      let click = age < 24 ? (1 - age / 24) * this.amp[i] : 0;
      let heave =
        heavePhase > 0 && heavePhase < 20
          ? this.heave[i] * 1.6 * Math.sin(heavePhase) * Math.exp(-0.32 * heavePhase)
          : 0;
      sum += this.amp[i] * 1.4 * this.out[i] + heave + 0.6 * click;
    }
    if (now > this.end) {
      this.active = false;
    }
    return sum;
  }
}
class PopReport {
  constructor(fs) {
    this.fs = fs;
    this.pipe = [new Pipe(), new Pipe()];
    this.body = [new Biquad(), new Biquad()];
    this.muf = [0, 0];
    this.ground = new Float32Array(1024);
    this.gi = 0;
    this.outdoors = null;
    this.groundAt = null;
    this.live = 0;
    this.l = 0;
    this.r = 0;
    this.tail = new Float32Array(2);
    this.outdoors = new OutdoorEcho(fs);
    this.groundAt = Math.round(0.0029 * fs);
  }
  set(params) {
    this.outdoors.set(params.popEchoDist);
    let lpCoef = 1 - Math.exp((-2 * Math.PI * 1800) / this.fs);
    for (let side = 0; side < 2; side++) {
      let length = (params.collectorLength + params.tailLength) * (side ? 1.035 : 1);
      this.pipe[side].set((2 * length * this.fs) / SPEED_OF_SOUND, -0.4, lpCoef);
      this.body[side].setBandpass(this.fs, (side ? 92 : 98) * params.popPitch, 0.9);
    }
  }
  wake() {
    this.live = Math.round(2.5 * this.fs);
  }
  process(popL, popR, params, muffler) {
    if (this.live <= 0) {
      return false;
    }
    this.live--;
    let shape = (input, side) => {
      let piped = this.pipe[side].process(input);
      let raw = input + 0.3 * piped + 1.5 * params.popWhump * this.body[side].process(input);
      this.muf[side] += (0.85 - 0.72 * muffler) * (raw - this.muf[side]);
      return this.muf[side] * (1 - 0.6 * muffler);
    };
    let left = shape(popL, 0);
    let right = params.banks > 1 ? shape(popR, 1) : left;
    let mono = (left + right) * 0.5;
    this.ground[this.gi] = mono;
    let reflection = this.ground[(this.gi - this.groundAt + 1024) & 1023];
    this.gi = (this.gi + 1) & 1023;
    this.l = left * 0.7 + right * 0.3 + reflection * 0.35;
    this.r = left * 0.3 + right * 0.7 + reflection * 0.35;
    this.outdoors.process(mono, this.tail);
    return true;
  }
}
class ExhaustChain {
  constructor() {
    this.collector = new Pipe();
    this.mufflerTube = new Pipe();
    this.tail = new Pipe();
    this.mufLp = 0;
    this.mufLpCoef = 0.1;
    this.prev = 0;
    this.muffler = 0.5;
    this.air = 0;
    this.airCoef = 0.5;
    this.radLp = 0;
    this.radCoef = 0.02;
    this.tailLen = 100;
    this.chamberGain = 0.5;
  }
  set(fs, params, scale) {
    let delayFor = (meters) => (2 * meters * fs) / SPEED_OF_SOUND;
    let onePole = (freq) => 1 - Math.exp((-2 * Math.PI * freq) / fs);
    this.collector.set(delayFor(params.collectorLength * scale), -0.45, onePole(4500));
    this.mufflerTube.set(delayFor(params.chamber * scale), 0.6, onePole(2500));
    this.airCoef = onePole(5e3);
    this.radCoef = onePole(150);
    this.tailLen = delayFor(params.tailLength * scale);
    this.chamberGain = params.chamberGain;
    this.setMuffler(fs, params.muffler);
  }
  stretch(factor) {
    this.collector.stretch(factor);
    this.mufflerTube.stretch(factor);
    this.tail.stretch(factor);
  }
  setMuffler(fs, muffler) {
    let onePole = (freq) => 1 - Math.exp((-2 * Math.PI * freq) / fs);
    this.tail.set(this.tailLen, -0.38, onePole(5e3 - 2500 * muffler));
    this.mufLpCoef = onePole(1e4 - 7500 * muffler);
    this.muffler = muffler;
  }
  process(input, load) {
    let collected = this.collector.process(input);
    this.mufLp += this.mufLpCoef * (collected - this.mufLp);
    let chamber = this.mufflerTube.process(this.mufLp);
    let mufflerOut =
      collected + this.chamberGain * chamber + this.muffler * (0.5 * this.mufLp - collected);
    let tailOut = this.tail.process(mufflerOut);
    let emphasized = tailOut + (1.4 + 2 * load) * (tailOut - this.prev);
    this.prev = tailOut;
    let drive = 1.6 + 1.4 * (1 - this.muffler);
    let driven = emphasized * drive;
    let ceiling = 2.2;
    let saturated =
      driven > 0
        ? ceiling * Math.tanh(driven / ceiling)
        : (ceiling * Math.tanh((driven * 0.7) / ceiling)) / 0.7;
    this.air += this.airCoef * (saturated - this.air);
    this.radLp += this.radCoef * (this.air - this.radLp);
    return (this.air - this.radLp) * (0.55 - 0.22 * this.muffler) * (1 - 0.55 * this.muffler);
  }
}
class Allpass {
  constructor(length, gain, size = 8192) {
    this.len = length;
    this.k = gain;
    this.buf = null;
    this.w = 0;
    this.buf = new Float32Array(size);
  }
  process(input) {
    let readIndex = (this.w - this.len + this.buf.length) % this.buf.length;
    let delayed = this.buf[readIndex];
    let stored = input - this.k * delayed;
    this.buf[this.w] = stored;
    this.w = (this.w + 1) % this.buf.length;
    return delayed + this.k * stored;
  }
}
class ModDelay {
  constructor(length, depth, rate, phase, fs) {
    this.len = length;
    this.depth = depth;
    this.rate = rate;
    this.fs = fs;
    this.buf = new Float32Array(16384);
    this.w = 0;
    this.ph = null;
    this.ph = phase;
  }
  write(input) {
    this.buf[this.w] = input;
    this.w = (this.w + 1) & 16383;
  }
  tap(delay) {
    let readPos = this.w - delay;
    let index = Math.floor(readPos);
    let frac = readPos - index;
    let s0 = this.buf[(index + 16384) & 16383];
    let s1 = this.buf[(index + 16385) & 16383];
    return s0 + (s1 - s0) * frac;
  }
  read() {
    this.ph += (this.rate / this.fs) * 2 * Math.PI;
    if (this.ph > Math.PI) {
      this.ph -= 2 * Math.PI;
    }
    return this.tap(this.len + this.depth * Math.sin(this.ph));
  }
}
class TunnelReverb {
  constructor(fs) {
    this.preLen = null;
    this.pre = null;
    this.in1 = null;
    this.in2 = null;
    this.apA = null;
    this.apB = null;
    this.dA = null;
    this.dB = null;
    this.ap2A = null;
    this.ap2B = null;
    this.d2A = null;
    this.d2B = null;
    this.lpA = 0;
    this.lpB = 0;
    this.lpCoef = null;
    this.decay = 0.78;
    this.flutter = null;
    this.flLp = 0;
    this.flCoef = null;
    this.slap = null;
    this.tapsL = null;
    this.tapsR = null;
    this.out = [0, 0];
    let ms = (millis) => (millis * fs) / 1e3;
    this.preLen = Math.round(ms(12));
    this.pre = new ModDelay(this.preLen, 0, 0, 0, fs);
    this.in1 = new Allpass(Math.round(ms(4.77)), 0.5);
    this.in2 = new Allpass(Math.round(ms(3.6)), 0.5);
    this.apA = new Allpass(Math.round(ms(22.6)), -0.6);
    this.apB = new Allpass(Math.round(ms(30.5)), -0.6);
    this.dA = new ModDelay(ms(149.6), ms(0.6), 0.7, 0, fs);
    this.dB = new ModDelay(ms(125), ms(0.6), 0.9, 2.1, fs);
    this.ap2A = new Allpass(Math.round(ms(60.5)), 0.5);
    this.ap2B = new Allpass(Math.round(ms(89.2)), 0.5);
    this.d2A = new ModDelay(ms(106.3), ms(0.4), 1.1, 1, fs);
    this.d2B = new ModDelay(ms(141.7), ms(0.4), 0.55, 3.3, fs);
    this.lpCoef = 1 - Math.exp((-2 * Math.PI * 4200) / fs);
    this.flutter = new ModDelay(ms(26.4), ms(0.15), 0.3, 0.5, fs);
    this.flCoef = 1 - Math.exp((-2 * Math.PI * 1800) / fs);
    this.slap = [ms(17), ms(31), ms(44)].map(Math.round);
    this.tapsL = [ms(8.9), ms(99.8), ms(64.2), ms(67), ms(6.3), ms(35.8)].map(Math.round);
    this.tapsR = [ms(11.8), ms(121.7), ms(41.3), ms(89.7), ms(70.9), ms(11.2)].map(Math.round);
  }
  process(input, out) {
    this.pre.write(input);
    let predelayed = this.pre.tap(this.preLen);
    let flutter = this.flutter.read();
    this.flLp += this.flCoef * (flutter - this.flLp);
    this.flutter.write(predelayed * 0.6 + this.flLp * 0.62);
    let slapL = 0;
    let slapR = 0;
    for (let i = 0; i < 3; i++) {
      let slap = this.pre.tap(this.slap[i]);
      slapL += slap * (i === 1 ? 0.3 : 0.45);
      slapR += slap * (i === 1 ? 0.45 : 0.3);
    }
    let diffused = this.in2.process(this.in1.process(predelayed + this.flLp * 0.5));
    let loopInA = diffused + this.d2B.read() * this.decay;
    let loopInB = diffused + this.d2A.read() * this.decay;
    let apOutA = this.apA.process(loopInA);
    this.dA.write(apOutA);
    this.lpA += this.lpCoef * (this.dA.read() - this.lpA);
    let ap2OutA = this.ap2A.process(this.lpA * this.decay);
    this.d2A.write(ap2OutA);
    let apOutB = this.apB.process(loopInB);
    this.dB.write(apOutB);
    this.lpB += this.lpCoef * (this.dB.read() - this.lpB);
    let ap2OutB = this.ap2B.process(this.lpB * this.decay);
    this.d2B.write(ap2OutB);
    let wetL =
      this.dA.tap(this.tapsL[0]) +
      this.dA.tap(this.tapsL[1]) -
      this.d2A.tap(this.tapsL[2]) +
      this.dB.tap(this.tapsL[3]) -
      this.d2B.tap(this.tapsL[4]) -
      this.d2B.tap(this.tapsL[5]);
    let wetR =
      this.dB.tap(this.tapsR[0]) +
      this.dB.tap(this.tapsR[1]) -
      this.d2B.tap(this.tapsR[2]) +
      this.dA.tap(this.tapsR[3]) -
      this.d2A.tap(this.tapsR[4]) -
      this.d2A.tap(this.tapsR[5]);
    out[0] = slapL * 0.9 + this.flLp * 0.8 + wetL * 0.6;
    out[1] = slapR * 0.9 + this.flLp * 0.8 + wetR * 0.6;
  }
}
const ECHO_GAIN = 0.55;
class OutdoorEcho {
  constructor(fs) {
    this.fs = fs;
    this.buf = null;
    this.w = 0;
    this.at = [0, 0, 0, 0, 0];
    this.lp = [0, 0, 0, 0];
    this.lpCoef = 0.2;
    this.smear = null;
    this.buf = new Float32Array(1 << Math.ceil(Math.log2(1.5 * fs)));
    this.smear = [11.3, 23.9, 13.7, 19.1].map(
      (millis) => new Allpass(Math.round((millis * fs) / 1e3), 0.55),
    );
  }
  set(distance) {
    let dist = clamp(distance, 5, 80);
    this.at = OutdoorEcho.FAR.map((far) =>
      Math.round(((2 * dist * far) / SPEED_OF_SOUND) * this.fs),
    );
    let cutoff = clamp(65e3 / dist, 700, 4e3);
    this.lpCoef = 1 - Math.exp((-2 * Math.PI * cutoff) / this.fs);
  }
  process(input, out) {
    let mask = this.buf.length - 1;
    this.buf[this.w] = input;
    let left = 0;
    let right = 0;
    for (let i = 0; i < 5; i++) {
      let echo = this.buf[(this.w - this.at[i]) & mask] / OutdoorEcho.FAR[i];
      left += echo * (1 - OutdoorEcho.PAN[i]);
      right += echo * OutdoorEcho.PAN[i];
    }
    this.w = (this.w + 1) & mask;
    let lp = this.lp;
    lp[0] += this.lpCoef * (left - lp[0]);
    lp[1] += this.lpCoef * (lp[0] - lp[1]);
    lp[2] += this.lpCoef * (right - lp[2]);
    lp[3] += this.lpCoef * (lp[2] - lp[3]);
    out[0] = this.smear[1].process(this.smear[0].process(lp[1]));
    out[1] = this.smear[3].process(this.smear[2].process(lp[3]));
  }
}
OutdoorEcho.FAR = [1, 1.31, 1.73, 2.19, 2.83];
OutdoorEcho.PAN = [0.25, 0.8, 0.6, 0.1, 0.9];
class RoomReverb {
  constructor(fs) {
    this.buf = new Float32Array(4096);
    this.idx = 0;
    this.fb = Array.from({ length: 6 }, () => new Float32Array(8192));
    this.fbLen = [2e3, 2300, 2600, 2100, 2400, 2700];
    this.lp = new Float64Array(6);
    this.fi = 0;
    this.apL = new Float32Array(1024);
    this.apR = new Float32Array(1024);
    this.apLen = [241, 307];
    this.ai = 0;
    this.tapsL = [];
    this.tapsR = [];
    this.gains = [0.4, 0.28, 0.2, 0.14];
    this.lpCoef = 0.2;
    this.g = 0.35;
    this.tailGain = 0.6;
    this.fs = null;
    this.fs = fs;
    this.setTunnel(false);
  }
  setTunnel(tunnel) {
    let fs = this.fs;
    let msToSamples = (millis) => Math.round((millis * fs) / 1e3);
    if (tunnel) {
      this.tapsL = [19.3, 41.7, 63.1, 84.9].map(msToSamples);
      this.tapsR = [27.1, 49.3, 70.7, 92.3].map(msToSamples);
      this.gains = [0.9, 0.8, 0.7, 0.6];
      this.fbLen = [61.7, 83.3, 109.1, 71.3, 97.9, 127.7].map(msToSamples);
      this.g = 0.72;
      this.tailGain = 1.6;
      this.lpCoef = 1 - Math.exp((-2 * Math.PI * 3800) / fs);
    } else {
      this.tapsL = [7.1, 17.3, 29.9, 43.7].map(msToSamples);
      this.tapsR = [10.3, 21.1, 34.3, 51.9].map(msToSamples);
      this.gains = [0.4, 0.28, 0.2, 0.14];
      this.fbLen = [41.3, 61.3, 79.9, 47.7, 74.9, 91.1].map(msToSamples);
      this.g = 0.42;
      this.tailGain = 0.6;
      this.lpCoef = 1 - Math.exp((-2 * Math.PI * 2500) / fs);
    }
  }
  process(input, out) {
    this.buf[this.idx] = input;
    let earlyL = 0;
    let earlyR = 0;
    for (let i = 0; i < 4; i++) {
      earlyL += this.gains[i] * this.buf[(this.idx - this.tapsL[i] + 4096) & 4095];
      earlyR += this.gains[i] * this.buf[(this.idx - this.tapsR[i] + 4096) & 4095];
    }
    this.idx = (this.idx + 1) & 4095;
    let lateL = 0;
    let lateR = 0;
    for (let i = 0; i < 6; i++) {
      let delayed = this.fb[i][(this.fi - this.fbLen[i] + 8192) & 8191];
      this.lp[i] += this.lpCoef * (delayed - this.lp[i]);
      if (i < 3) {
        lateL += this.lp[i];
      } else {
        lateR += this.lp[i];
      }
    }
    for (let i = 0; i < 6; i++) {
      this.fb[i][this.fi] =
        (i < 3 ? earlyL + (this.g * lateR) / 3 : earlyR + (this.g * lateL) / 3) *
        (i % 3 === 1 ? -1 : 1);
    }
    this.fi = (this.fi + 1) & 8191;
    let tailL = (lateL * this.tailGain) / 3;
    let tailR = (lateR * this.tailGain) / 3;
    let apDelayedL = this.apL[(this.ai - this.apLen[0] + 1024) & 1023];
    let apDelayedR = this.apR[(this.ai - this.apLen[1] + 1024) & 1023];
    let apStoredL = tailL - 0.5 * apDelayedL;
    let apStoredR = tailR - 0.5 * apDelayedR;
    this.apL[this.ai] = apStoredL;
    this.apR[this.ai] = apStoredR;
    this.ai = (this.ai + 1) & 1023;
    out[0] = earlyL + apDelayedL + 0.5 * apStoredL;
    out[1] = earlyR + apDelayedR + 0.5 * apStoredR;
  }
}
class EngineSynth {
  constructor(fs, params) {
    this.fs = null;
    this.dt = null;
    this.p = null;
    this.c = {
      throttle: 0,
      clutch: 1,
      brake: 0,
      gear: 0,
      ignition: false,
      starter: false,
      launch: 0,
    };
    this.n = 0;
    this.phi = new Float64Array(16);
    this.bank = new Int8Array(16);
    this.prevPsi = new Float64Array(16);
    this.p0 = new Float64Array(16);
    this.pe = new Float64Array(16);
    this.crack = new Float64Array(16);
    this.evoJit = new Float64Array(16);
    this.wet = new Float64Array(16);
    this.plenum = 0;
    this.huntN = 0;
    this.missMask = 0;
    this.huff = 0;
    this.isc = 0;
    this.missing = false;
    this.fired = 0;
    this.theta = 0;
    this.omega = 0;
    this.omegaIn = 0;
    this.speed = 0;
    this.locked = false;
    this.twist = 0;
    this.lastRatio = 0;
    this.shaftT = 0;
    this.meshPhase = 0;
    this.meshWob = 0;
    this.meshPhase2 = 0;
    this.meshPhaseIn = 0;
    this.shaftPhO = 0;
    this.shaftPhI = 0;
    this.cabin1 = new Biquad();
    this.fmt = [[], [], [], []];
    this.fmtLp = [0, 0, 0, 0];
    this.fmtCabin = -1;
    this.meshNz = new Biquad();
    this.meshNzN = 0;
    this.cabin2 = new Biquad();
    this.cabinBuf = new Float32Array(1);
    this.cabinI = 0;
    this.cabinLp = 0;
    this.whineAm = 0;
    this.whineOut = 0;
    this.tcMaxLoad = 1;
    this.tyreSlid = false;
    this.popCount = 0;
    this.popMax = 0;
    this.driven = 0;
    this.cut = false;
    this.cutT = 0;
    this.throttleS = 0;
    this.clutchS = 1;
    this.loadS = 0;
    this.afterglow = 0;
    this.hiCam = false;
    this.aliveFor = 0;
    this.stillFor = 0;
    this.wasAlive = false;
    this.windLp = 0;
    this.windLo = new Biquad();
    this.windMid = new Biquad();
    this.windHi = new Biquad();
    this.windGlass = new Biquad();
    this.windRum = 0;
    this.wk0 = 0;
    this.wk1 = 0;
    this.wk2 = 0;
    this.wkA = 0;
    this.wkL = 0;
    this.wkR = 0;
    this.gust = 0;
    this.pk0 = 0;
    this.pk1 = 0;
    this.pk2 = 0;
    this.pk3 = 0;
    this.pk4 = 0;
    this.pk5 = 0;
    this.pk6 = 0;
    this.tyreBp = new Biquad();
    this.tyreHum = 0;
    this.windN = 0;
    this.popLp = [0, 0];
    this.report = null;
    this.duck = 0;
    this.flyBang = new Float32Array(65536);
    this.flyBangLp = 0;
    this.driftN = 0;
    this.driftA = 0;
    this.driftB = 0;
    this.driftPh = 0;
    this.charge = 1;
    this.running = false;
    this.valveOpen = true;
    this.valveCold = 0;
    this.mufEff = -1;
    this.crankTime = 0;
    this.rng = new Noise();
    this.header = Array.from({ length: 16 }, () => new Pipe());
    this.chains = [new ExhaustChain(), new ExhaustChain()];
    this.body = new Biquad();
    this.body2 = new Biquad();
    this.room = null;
    this.tunnelRoom = null;
    this.tunnelOut = new Float32Array(2);
    this.tunnelS = 0;
    this.roomOut = new Float32Array(2);
    this.sceneS = 0;
    this.sceneOn = "none";
    this.carX = 0;
    this.carY = 0;
    this.carH = 0;
    this.flyBuf = new Float32Array(65536);
    this.flyFilled = 0;
    this.flyW = 0;
    this.flyLp = 0;
    this.flyShadow = 0;
    this.intakeTube = new Pipe();
    this.headerOut = new Float64Array(2);
    this.intakeLp = 0;
    this.intakeLpCoef = 0.1;
    this.blockLp = 0;
    this.blockLpCoef = 0.01;
    this.bangs = Array.from({ length: 12 }, () => new Bang());
    this.bangOut = new Float64Array(2);
    this.bangRefractory = 0;
    this.popCluster = 0;
    this.cutBurst = 0;
    this.throttlePrev = 0;
    this.liftTime = 0;
    this.boost = 0;
    this.turbo = 0;
    this.bovEnv = 0;
    this.bovStart = 1;
    this.bovPhase = 0;
    this.bovGate = 0;
    this.bovBp = new Biquad();
    this.bovBp2 = new Biquad();
    this.surgeT = 0;
    this.surgeN0 = 1;
    this.surgePh = 0;
    this.surgeFade = 0;
    this.ventP = 0;
    this.ventV = 0;
    this.jetS = 0;
    this.sFlow = 0;
    this.sPress = 0;
    this.revS = 0;
    this.bovTick = 0;
    this.whinePhase = 0;
    this.whinePhase2 = 0;
    this.ersPhase = 0;
    this.ersLevel = 0;
    this.whooshLp = 0;
    this.turboLp = new Float64Array(2);
    this.turboLpCoef = 0.3;
    this.tick = 0;
    this.tickDecay = 0.99;
    this.dcX = new Float64Array(2);
    this.dcY = new Float64Array(2);
    this.kBlow = 0.01;
    this.crackDecay = 0.9;
    this.clipEnv = [0, 0];
    this.fs = fs;
    this.dt = 1 / fs;
    this.p = params;
    this.room = new RoomReverb(fs);
    this.tunnelRoom = new TunnelReverb(fs);
    this.report = new PopReport(fs);
    this.cabin1.setBandpass(fs, 820, 2.5);
    this.cabin2.setBandpass(fs, 1650, 3);
    this.cabinBuf = new Float32Array(Math.round(fs * 0.0043));
    this.body.setLowpass(fs, 110, 0.75);
    this.body2.setLowpass(fs, 240, 0.7);
    this.kBlow = 1 / (0.0015 * fs);
    this.crackDecay = Math.exp(-1 / (CRACK_DECAY * fs));
    this.turboLpCoef = 1 - Math.exp((-2 * Math.PI * 2200) / fs);
    this.tickDecay = Math.exp(-1 / (7e-4 * fs));
    this.setParams(params);
  }
  placeCar() {
    if (this.sceneOn === "flyby") {
      this.carX = -150 + this.sceneS;
      this.carY = 0;
      this.carH = 0;
    } else if (this.sceneOn === "oval") {
      let point = trackPoint(this.sceneS - STRAIGHT / 2);
      this.carX = point.x;
      this.carY = point.y;
      this.carH = point.h;
    }
  }
  setParams(params, keepRevs = false) {
    let prevParams = this.p;
    this.p = params;
    if (keepRevs) {
      let rpm = (this.omega * 60) / (2 * Math.PI);
      this.omega = (mapRpm(rpm, prevParams, params) * 2 * Math.PI) / 60;
      let topRatio = params.gears[params.gears.length - 1] * params.finalDrive;
      let topSpeed = ((params.redline * 2 * Math.PI) / 60 / topRatio) * params.wheelRadius;
      if (this.speed > topSpeed) {
        this.speed = topSpeed;
      }
      this.locked = false;
    }
    this.n = Math.min(params.firing.length, 16);
    for (let i = 0; i < this.n; i++) {
      this.phi[i] = params.firing[i].angle;
      this.bank[i] = params.firing[i].collector ?? params.firing[i].bank;
    }
    let fs = this.fs;
    let delayFor = (meters) => (2 * meters * fs) / SPEED_OF_SOUND;
    let onePole = (freq) => 1 - Math.exp((-2 * Math.PI * freq) / fs);
    for (let i = 0; i < this.n; i++) {
      let spread = params.headerSpread?.[i] ?? 1 + 0.2 * (((i * 7919) % 97) / 97 - 0.5);
      this.header[i].set(delayFor(params.headerLength * spread), -0.55, onePole(5500));
    }
    this.chains[0].set(fs, params, 1);
    this.chains[1].set(fs, params, 1.035);
    this.report.set(params);
    this.intakeTube.set(delayFor(params.intakeLength), -0.5, onePole(2500));
    if (params.scene !== this.sceneOn) {
      this.sceneS = 0;
      this.flyBuf.fill(0);
      this.flyBang.fill(0);
      this.flyBangLp = 0;
      this.flyW = 0;
      this.flyLp = 0;
      this.flyFilled = 0;
      this.sceneOn = params.scene;
      this.placeCar();
    }
    this.intakeLpCoef = onePole(900);
    this.blockLpCoef = onePole(140);
    if (this.c.gear > params.gears.length) {
      this.c.gear = params.gears.length;
    }
  }
  setControls(controls) {
    if (controls.gear !== void 0 && controls.gear !== this.c.gear) {
      this.locked = false;
    }
    Object.assign(this.c, controls);
    if (this.c.gear > this.p.gears.length) {
      this.c.gear = this.p.gears.length;
    }
  }
  getState() {
    let state = {
      rpm: (this.omega * 60) / (2 * Math.PI),
      speed: this.speed,
      scene: this.sceneOn,
      carX: this.carX,
      carY: this.carY,
      carH: this.carH,
      lap: Math.floor(this.sceneS / TRACK_LENGTH),
      gear: this.c.gear,
      load: this.loadS,
      running: this.running,
      cut: this.cut,
      slip: this.omega - this.omegaIn,
      shaftT: this.shaftT,
      twist: this.twist,
      clutch: this.clutchS,
      crank: this.theta,
      fired: this.fired,
      boost: this.boost,
      turbo: this.turbo,
      bov: this.bovEnv,
      pops: this.popCount,
      popSize: this.popMax,
      tc: this.p.tractionControl && this.throttleS > this.tcMaxLoad + 0.02,
      wheelspin: this.tyreSlid,
      ers: this.ersLevel,
      valveOpen: this.valveOpen,
      hiCam: this.hiCam,
      missed: this.missMask,
    };
    this.fired = 0;
    this.missMask = 0;
    this.popCount = 0;
    this.popMax = 0;
    return state;
  }
  setCabin(cabin) {
    for (let i = 0; i < 4; i++) {
      this.fmt[i] = EngineSynth.FORMANTS.map(([freq, q, gainDb]) => {
        let filter = new Biquad();
        filter.setPeak(this.fs, freq, q, gainDb * cabin);
        return filter;
      });
    }
    this.fmtCabin = cabin;
  }
  throughCabin(input, channel, cabin) {
    let signal = input;
    for (let filter of this.fmt[channel]) {
      signal = filter.process(signal);
    }
    this.fmtLp[channel] += (signal - this.fmtLp[channel]) * 0.3;
    return (
      (this.fmtLp[channel] + (signal - this.fmtLp[channel]) * (1 - 0.45 * cabin)) /
      (1 + 0.2 * cabin)
    );
  }
  out(input, channel, params) {
    if (params.clip <= 0) {
      return Math.tanh(input * params.master * OUT_GAIN);
    }
    let level = Math.abs(input);
    let env = this.clipEnv[channel];
    this.clipEnv[channel] = level > env ? env + (level - env) * 0.02 : env + (level - env) * 3e-4;
    let envFloor = Math.max(0.001, this.clipEnv[channel]);
    let ceiling = envFloor * (1 - 0.8 * params.clip);
    let clipped = clamp(input, -ceiling, ceiling) * Math.pow(envFloor / ceiling, 0.8);
    return Math.tanh(clipped * params.master * OUT_GAIN);
  }
  process(outL, outR = outL) {
    let params = this.p;
    let rand = () => (this.rng.next() + 1) * 0.5;
    let ctl = this.c;
    let fs = this.fs;
    let dt = this.dt;
    let cylCount = this.n;
    let kThrottleUp = 1 - Math.exp(-1 / (0.05 * fs));
    let kThrottleDown = 1 - Math.exp(-1 / (0.012 * fs));
    let kClutchIn = 1 - Math.exp(-1 / (0.03 * fs));
    let kClutchOut = 1 - Math.exp(-1 / (0.004 * fs));
    this.driftN++;
    if ((this.driftN & 3) === 0) {
      let elapsed = (4 * outL.length) / fs;
      this.driftA += ((this.rng.next() - this.driftA) * elapsed) / 0.6;
      this.driftB += ((this.rng.next() - this.driftB) * elapsed) / 2.5;
      this.driftPh += elapsed * 0.23;
      let stretch =
        1 + 0.006 * this.driftA + 0.01 * this.driftB + 0.004 * Math.sin(this.driftPh * 2 * Math.PI);
      for (let cyl = 0; cyl < this.n; cyl++) {
        this.header[cyl].stretch(stretch);
      }
      this.chains[0].stretch(stretch);
      this.chains[1].stretch(1 / stretch);
      this.intakeTube.stretch(1 + 0.008 * this.driftB);
    }
    for (let i = 0; i < outL.length; i++) {
      this.throttleS +=
        (ctl.throttle < this.throttleS ? kThrottleDown : kThrottleUp) *
        (ctl.throttle - this.throttleS);
      this.clutchS +=
        (ctl.clutch < this.clutchS ? kClutchOut : kClutchIn) * (ctl.clutch - this.clutchS);
      this.driven += ((ctl.gear > 0 && this.clutchS > 0.5 ? 1 : 0) - this.driven) * (dt / 0.15);
      let throttle = params.tractionControl
        ? Math.min(this.throttleS, this.tcMaxLoad)
        : this.throttleS;
      let rpm = (this.omega * 60) / (2 * Math.PI);
      let revs = Math.max(0, rpm) / params.redline;
      let launching = ctl.launch > 0;
      let limitRpm = launching ? Math.min(ctl.launch, params.redline) : params.redline;
      let limiterMode = launching ? (this.clutchS < 0.1 ? "bang" : "hold") : params.limiter;
      let limiterBand =
        launching && limiterMode === "hold" ? limitRpm * 0.12 : Math.max(150, limitRpm * 0.025);
      let softCut = 0;
      if (limiterMode === "bang") {
        if (rpm > limitRpm) {
          if (!this.cut) {
            this.cutT = 0;
          }
          this.cut = true;
        } else {
          if (this.cut) {
            this.cutT += dt;
            if (this.cutT >= params.limCut && rpm < limitRpm - Math.max(30, limitRpm * 0.005)) {
              this.cut = false;
            }
          }
        }
      } else {
        softCut = clamp((rpm - (limitRpm - limiterBand)) / limiterBand, 0, 1);
        this.cut = softCut > 0.3;
      }
      if (rpm < 50) {
        this.crankTime = 0;
      } else {
        if (!this.running) {
          this.crankTime += dt;
        }
      }
      let alive = ctl.ignition && rpm > MIN_BURN_RPM && this.crankTime > 0.3;
      if (alive) {
        this.afterglow = 0.35;
      } else {
        if (this.afterglow > 0) {
          this.afterglow -= dt;
        }
      }
      let runningDown = !alive && this.afterglow > 0 && rpm > MIN_BURN_RPM;
      let fuelOn = (alive || runningDown) && rpm < limitRpm + limiterBand;
      if (params.cycle > 720) {
        let iscTarget = clamp((1.5 * (params.idleRpm - rpm)) / params.idleRpm, -0.08, 0.3);
        this.isc += (iscTarget - this.isc) * Math.min(1, dt / 0.22);
      } else {
        this.isc = 0;
      }
      let idleThrottle = clamp(
        (params.cycle > 720
          ? (0.4 * (params.idleRpm - rpm)) / params.idleRpm + this.isc
          : (1.3 * (params.idleRpm - rpm)) / params.idleRpm) + 0.06,
        0,
        0.4,
      );
      let load = fuelOn ? Math.min(Math.max(throttle, idleThrottle), 1 - softCut) : throttle;
      this.loadS = load;
      let overrun = throttle < 0.03 && rpm > params.idleRpm * 1.4;
      if (throttle > 0.1) {
        this.liftTime = 0;
      } else {
        this.liftTime += dt;
      }
      if (this.throttlePrev > 0.3 && ctl.throttle < 0.05 && rpm > params.idleRpm * 1.6) {
        this.cutBurst = 1;
      }
      this.throttlePrev += (ctl.throttle - this.throttlePrev) * Math.min(1, dt / 0.08);
      this.cutBurst *= 1 - dt / 0.22;
      this.popCluster *= 1 - dt / 0.18;
      if (this.bangRefractory > 0) {
        this.bangRefractory--;
      }
      let fading = overrun || runningDown;
      this.aliveFor = alive ? this.aliveFor + dt : 0;
      let justStarted = alive && this.aliveFor < 0.5;
      this.charge +=
        ((fading ? 0 : 1) - this.charge) *
        (dt / (fading ? (runningDown ? 0.3 : 0.1) : justStarted ? 0.35 : 0.05));
      if (alive && !this.wasAlive) {
        this.charge = Math.min(this.charge, 0.15);
      }
      this.wasAlive = alive;
      let combusting = fuelOn && (!fading || this.charge > 0.03);
      let airCharge = 0.3 + 0.7 * load;
      let flow = Math.min(1, rpm / 2500);
      let cycle = params.cycle;
      let to720 = 720 / cycle;
      let idleness =
        cycle > 720 ? Math.pow(clamp(1 - load / 0.2, 0, 1), 1.5) : (1 - load) * (1 - load);
      let overlap =
        params.camOverlap > 0
          ? params.camOverlap *
            idleness *
            clamp(1 - (rpm - 1.3 * params.idleRpm) / (1.3 * params.idleRpm), 0, 1) *
            (0.7 + 0.45 * this.huntN)
          : 0;
      if (this.plenum > 1e-4) {
        let firingInterval = 120 / (Math.max(300, rpm) * cylCount * to720);
        if (cycle === 720) {
          this.plenum *= 1 - dt / (PLENUM_DECAY * firingInterval);
        } else {
          if (overlap <= 0) {
            this.plenum *= 1 - dt / 0.1;
          }
        }
      } else {
        this.plenum = 0;
      }
      this.huff *= 1 - dt / 0.012;
      let blowdown = params.blowdownSharp * clamp((load - 0.12) / 0.88, 0, 1);
      let valveRamp = Math.min(
        14 / (1 + 1.33 * blowdown),
        (0.001 * 6 * Math.max(300, rpm)) / (1 + 2 * blowdown),
      );
      let crackAmount = CRACK_GAIN * Math.sqrt(blowdown);
      if (params.vtecRpm > 0) {
        if (!this.hiCam && rpm > params.vtecRpm && throttle > 0.35) {
          this.hiCam = true;
        } else {
          if (this.hiCam && (rpm < params.vtecRpm - 250 || throttle < 0.15)) {
            this.hiCam = false;
          }
        }
      } else {
        this.hiCam = false;
      }
      let camShift = this.hiCam ? 18 : 0;
      let evo = (cycle > 720 ? EVO_ROTARY : EVO) - camShift;
      let intakeGain = this.hiCam ? 1.7 : 1;
      let wasRunning = this.running;
      this.running = alive && rpm > Math.max(params.idleRpm * 0.45, 350);
      if (this.running && !wasRunning) {
        this.valveCold = params.valveCold;
      }
      if (this.valveCold > 0) {
        this.valveCold -= dt;
      }
      if (params.valve === "open") {
        this.valveOpen = true;
      } else {
        if (params.valve === "closed") {
          this.valveOpen = false;
        } else {
          if (this.valveCold > 0) {
            this.valveOpen = true;
          } else {
            if (rpm > params.valveRpm) {
              this.valveOpen = true;
            } else {
              if (rpm < params.valveRpm - 500) {
                this.valveOpen = false;
              }
            }
          }
        }
      }
      let mufflerTarget = this.valveOpen ? params.muffler : Math.min(1, params.muffler + 0.55);
      if (this.mufEff < 0) {
        this.mufEff = mufflerTarget;
      }
      if (Math.abs(mufflerTarget - this.mufEff) > 0.002) {
        this.mufEff += (mufflerTarget - this.mufEff) * Math.min(1, dt / 0.25);
        for (let chain of this.chains) {
          chain.setMuffler(fs, this.mufEff);
        }
      }
      this.theta += rpm * 6 * dt;
      if (this.theta >= cycle) {
        this.theta -= cycle;
      }
      let theta = this.theta;
      this.headerOut[0] = 0;
      this.headerOut[1] = 0;
      let intakeFlow = 0;
      let pressureSum = 0;
      let powerSum = 0;
      let compressionSum = 0;
      for (let cyl = 0; cyl < cylCount; cyl++) {
        let angle = theta - this.phi[cyl];
        if (angle < 0) {
          angle += cycle;
        }
        angle *= to720;
        let prevAngle = this.prevPsi[cyl];
        this.prevPsi[cyl] = angle;
        let sinAngle = Math.sin(angle * DEG);
        if (angle < prevAngle - 360) {
          this.fired |= 1 << cyl;
          this.evoJit[cyl] = 3 * this.rng.next();
          let limiterCut = limiterMode === "bang" ? this.cut : rpm > limitRpm;
          let chargeLeft = fading ? this.charge : 1;
          let rotor = cycle > 720 ? Math.floor(cyl / 3) : -1;
          let freshAir = overlap > 0 ? clamp(1 - this.plenum * (1.1 + 0.4 * rand()), 0, 1) : 1;
          let misfire;
          if (rotor >= 0) {
            let rotorFill = 1 - this.plenum * 1.25;
            if (overlap > 0 && !this.missing && rotorFill < ROTARY_MISS_BELOW + 0.08 * this.huntN) {
              this.missing = true;
            }
            if (
              this.missing &&
              (overlap <= 0 || rotorFill > ROTARY_FIRE_ABOVE + 0.08 * this.huntN)
            ) {
              this.missing = false;
            }
            misfire = this.missing;
            if (overlap > 0) {
              this.plenum *= PLENUM_KEEP_ROTARY;
            }
          } else {
            misfire = overlap > 0 && this.wet[cyl] < 0.5 && freshAir < MISFIRE_BELOW + 0.2 * rand();
          }
          if (overlap > 0) {
            this.huntN += (1.5 * this.rng.next() - this.huntN) * 0.025;
          }
          if (combusting && !limiterCut && !misfire && rand() < (overrun ? 0.3 * chargeLeft : 1)) {
            let roughness =
              0.08 + 0.22 * params.idleRough * (1 - load) * (1 - load) + 0.5 * (1 - chargeLeft);
            let basePressure = fading
              ? 0.1 + 0.35 * this.charge
              : airCharge * (0.35 + 0.65 * this.charge);
            let fillFactor =
              (0.3 + 0.7 * freshAir) *
              (1 + 0.6 * this.wet[cyl]) *
              (rotor >= 0 && this.wet[cyl] > 0.5 ? 1.4 : 1);
            this.wet[cyl] = 0;
            this.p0[cyl] = basePressure * fillFactor * (1 + roughness * this.rng.next());
            if (overlap > 0) {
              let blowback = overlap * Math.min(1.6, this.p0[cyl] / airCharge);
              this.plenum = Math.min(
                1.2,
                this.plenum + (rotor >= 0 ? PLENUM_FILL_ROTARY : PLENUM_FILL) * blowback,
              );
              this.huff = Math.max(this.huff, blowback);
            }
          } else if (misfire && combusting && !limiterCut) {
            this.p0[cyl] = 0;
            this.wet[cyl] = 1;
            this.missMask |= 1 << cyl;
            if (rotor < 0) {
              this.plenum *= 0.5;
            } else {
              for (let j = rotor * 3; j < rotor * 3 + 3; j++) {
                this.wet[j] = 1;
              }
            }
            if (
              rotor >= 0 &&
              params.pops > 0 &&
              this.bangRefractory <= 0 &&
              rand() < 0.12 * params.pops
            ) {
              let popSize = 0.15 + 0.2 * rand();
              let bang = this.bangs.find((candidate) => !candidate.active) ?? this.bangs[0];
              let startAt = Math.round(((evo / 360) * 60 * fs) / Math.max(300, rpm));
              bang.start(
                fs,
                popSize,
                (0.7 + 4.5 * popSize) * params.popThump * 0.7,
                params,
                rand,
                startAt,
              );
              this.popCount++;
              if (popSize > this.popMax) {
                this.popMax = popSize;
              }
              this.bangRefractory = Math.round(0.03 * fs);
            }
          } else {
            this.p0[cyl] = 0;
            if (
              limiterCut &&
              ctl.launch > 0 &&
              params.twoStep &&
              this.bangRefractory <= 0 &&
              rand() < 0.6
            ) {
              let popSize = 0.75 + 0.25 * rand();
              let bang = this.bangs.find((candidate) => !candidate.active) ?? this.bangs[0];
              let startAt = Math.round(((evo / 360) * 60 * fs) / Math.max(300, rpm));
              bang.start(fs, popSize, (0.7 + 4.5 * popSize) * 1.3, params, rand, startAt);
              this.popCount++;
              this.popMax = 1;
              this.bangRefractory = Math.round((0.035 + 0.03 * rand()) * fs);
            } else if (
              overrun &&
              rpm > params.idleRpm * 1.5 &&
              params.pops > 0 &&
              this.bangRefractory <= 0
            ) {
              let liftDecay = Math.exp(-this.liftTime / 0.7) + 0.012 * revs;
              let popChance =
                params.pops *
                params.popRate *
                (1 + 1.5 * params.popBang) *
                ((0.03 + 0.09 * revs) * liftDecay * (1 + 4 * this.popCluster) +
                  0.35 * this.cutBurst);
              if (rand() < popChance) {
                let popSize = Math.min(
                  1,
                  Math.pow(rand(), 1.6) +
                    0.35 * this.cutBurst +
                    params.popBang * (0.5 + 0.5 * rand()),
                );
                let thump =
                  (0.7 + 4.5 * popSize) *
                  params.popThump *
                  (0.6 + 0.4 * params.pops) *
                  (1 + 0.6 * params.popBang);
                let bang = this.bangs.find((candidate) => !candidate.active) ?? this.bangs[0];
                let startAt = Math.round(((evo / 360) * 60 * fs) / Math.max(300, rpm));
                bang.start(fs, popSize, thump, params, rand, startAt);
                this.popCount++;
                if (popSize > this.popMax) {
                  this.popMax = popSize;
                }
                this.popCluster = Math.min(1, this.popCluster + 0.35);
                this.bangRefractory = Math.round(
                  (0.01 + 0.05 * popSize) * (0.4 + 1.2 * rand()) * fs,
                );
              }
            }
          }
        }
        let evoJitter = this.evoJit[cyl];
        if (prevAngle < evo + evoJitter && angle >= evo + evoJitter) {
          this.pe[cyl] =
            this.p0[cyl] > 0 ? this.p0[cyl] * expansion(evo) : -0.02 * (1 - 0.6 * airCharge);
          this.crack[cyl] = crackAmount * this.pe[cyl];
          this.tick += 0.5;
        }
        if (prevAngle < INTAKE_OPEN && angle >= INTAKE_OPEN) {
          this.tick += 0.3;
        }
        let lift = exhaustLift(angle - evoJitter, valveRamp, evo);
        let blow = this.pe[cyl] * lift;
        this.pe[cyl] -= blow * this.kBlow;
        let pumping =
          angle > 180 && angle < 360 ? lift * -sinAngle * (0.004 + 0.01 * airCharge) * flow : 0;
        let pulse = blow + pumping + this.crack[cyl] * lift;
        this.crack[cyl] *= this.crackDecay;
        let exhaustIn = pulse + this.rng.next() * lift * (blow * 0.22 + 3e-4 * airCharge * flow);
        this.headerOut[this.bank[cyl]] += this.header[cyl].process(exhaustIn * 9);
        if (this.huff > 0.002 && angle > INTAKE_OPEN - 20 && angle < INTAKE_OPEN + 40) {
          intakeFlow += this.huff * (0.6 + 0.5 * this.rng.next()) * 0.012;
        }
        intakeFlow +=
          intakeLift(angle, INTAKE_OPEN - camShift * 0.7, INTAKE_CLOSE + camShift * 0.7) *
          (sinAngle > 0 ? sinAngle : 0) *
          (0.3 + 0.7 * load) *
          flow *
          intakeGain;
        if (angle < 180) {
          let pressure = this.p0[cyl] * expansion(angle);
          pressureSum += pressure;
          powerSum += pressure * sinAngle;
        }
        if (angle >= 540 || angle < 180) {
          let compression = 0.3 * airCharge * expansion(angle >= 540 ? 720 - angle : angle);
          compressionSum += compression * sinAngle;
          if (angle >= 540) {
            pressureSum += compression;
          }
        }
      }
      let torqueCurve =
        (0.5 + 0.5 * Math.sin(Math.PI * clamp((revs - 0.1) / 0.9, 0, 1))) *
        (params.vtecRpm > 0 ? (this.hiCam ? 1.12 : 0.94) : 1);
      if (params.induction === "super") {
        this.boost = params.boost * Math.min(1.1, 0.45 + revs * 1.1) * load;
        this.turbo = 0;
      } else if (params.induction === "turbo") {
        let turboTarget = clamp(load * Math.pow(revs * 2.2, 1.2), 0, 1);
        let lagTime = turboTarget > this.turbo ? params.lag : params.lag * 2.5;
        this.turbo += ((turboTarget - this.turbo) * dt) / lagTime;
        let boostTarget = params.boost * this.turbo * clamp(load * 3, 0, 1);
        if (
          boostTarget < this.boost - 0.15 &&
          this.boost > 0.25 &&
          params.bov !== "none" &&
          this.bovEnv < 0.3 * this.boost
        ) {
          this.bovEnv = this.boost;
          this.bovStart = this.boost;
          this.bovPhase = 0;
          this.surgeT = 0;
          this.surgeN0 = Math.max(0.05, this.turbo);
          let spool = Math.max(0.1, this.turbo);
          this.sFlow = 1 * spool;
          this.sPress = 0.15 * spool * spool + 1.9 * 0.6 * spool * spool;
          this.surgeFade = 0;
          this.revS = 0;
          this.ventP = this.boost;
          this.ventV = 0;
          this.jetS = 0;
        }
        this.boost +=
          (boostTarget - this.boost) * (boostTarget > this.boost ? dt / 0.08 : dt / 0.03);
      } else {
        this.boost = 0;
        this.turbo = 0;
      }
      let torqueTarget = combusting
        ? Math.pow(load, 0.8) *
          torqueCurve *
          params.peakTorque *
          (1 + 0.9 * this.boost) *
          (fading || justStarted ? this.charge : 1)
        : 0;
      let gasTorque =
        cylCount > 0 ? torqueTarget * (powerSum / (cylCount * to720 * airCharge * TORQUE_NORM)) : 0;
      let friction =
        params.peakTorque *
        (0.05 + 0.1 * revs + 0.12 * revs * revs * (1 - load)) *
        (!alive && !ctl.starter && rpm < 250 ? 0.12 + 0.88 * (rpm / 250) : 1);
      let starterTorque = ctl.starter
        ? Math.max(params.peakTorque * 0.4, params.inertia * 80) * Math.max(0, 1 - rpm / 350)
        : 0;
      let engineTorque =
        gasTorque +
        compressionSum * params.peakTorque * 0.5 -
        friction * (this.omega < 0 ? -2 : 1) +
        starterTorque;
      let wheelRadius = params.wheelRadius;
      let ratio = ctl.gear > 0 ? params.gears[ctl.gear - 1] * params.finalDrive : 0;
      let speed = this.speed;
      let roadLoad =
        speed > 0.02
          ? params.drag * speed * speed +
            0.012 * params.mass * 9.81 +
            Math.min(
              params.brakeG * params.mass * 9.81,
              params.grip * (params.mass * 9.81 + params.downforce * speed * speed) * 0.9,
            ) *
              ctl.brake
          : 0;
      if (ratio !== this.lastRatio) {
        this.twist = 0;
        this.lastRatio = ratio;
        if (ratio > 0) {
          this.omegaIn = (speed / wheelRadius) * ratio;
          this.locked = false;
        }
      }
      if (ratio > 0 && this.clutchS > 0.002) {
        let vehicleInertia = params.mass * (wheelRadius / ratio) * (wheelRadius / ratio);
        let gearboxInertia = 0.08 * params.inertia;
        let loadTorque = (roadLoad * wheelRadius) / ratio;
        let maxTorque = params.peakTorque * (params.induction === "na" ? 1 : 1 + 0.9 * this.boost);
        let clutchTorque = this.clutchS * this.clutchS * CLUTCH_CAPACITY * maxTorque;
        let gripTorque =
          (params.grip * (params.mass * 9.81 + params.downforce * speed * speed) * wheelRadius) /
          ratio;
        let slip = Math.abs(this.omega - this.omegaIn);
        let wheelspin =
          !this.locked && clutchTorque >= gripTorque && slip > (this.tyreSlid ? 5 : 15);
        this.tyreSlid = wheelspin;
        let transferable = Math.min(clutchTorque, wheelspin ? gripTorque * 0.7 : gripTorque);
        let availableTorque = torqueCurve * params.peakTorque * (1 + 0.9 * this.boost);
        let spinAmount = wheelspin ? Math.min(1, slip / 60) : 0;
        let allowedTorque = (wheelspin ? 0.6 - 0.15 * spinAmount : 0.9) * gripTorque + friction;
        let tcLoad =
          availableTorque > 0 ? Math.pow(clamp(allowedTorque / availableTorque, 0, 1), 1 / 0.8) : 1;
        this.tcMaxLoad += (tcLoad - this.tcMaxLoad) * (dt / 0.05);
        let wheelOmega = (speed / wheelRadius) * ratio;
        let stiffness = (params.dlStiffness * 1e3) / (ratio * ratio);
        let lash = (params.dlLash * DEG * ratio) / 2;
        let inLash = Math.abs(this.twist) < lash;
        let windup = inLash ? 0 : this.twist - Math.sign(this.twist) * lash;
        let driveInertia = this.locked ? params.inertia + gearboxInertia : gearboxInertia;
        let reducedInertia = (driveInertia * vehicleInertia) / (driveInertia + vehicleInertia);
        let damping = 2 * params.dlDamping * Math.sqrt(stiffness * reducedInertia);
        let shaftTorque = stiffness * windup + (inLash ? 0 : damping * (this.omegaIn - wheelOmega));
        this.shaftT = shaftTorque;
        if (this.locked && Math.abs(this.omega - this.omegaIn) > 2) {
          this.locked = false;
        }
        if (this.locked) {
          let accel = (engineTorque - shaftTorque) / (params.inertia + gearboxInertia);
          let clutchLoad = engineTorque - params.inertia * accel;
          if (Math.abs(clutchLoad) > transferable * 1.05) {
            this.locked = false;
          } else {
            this.omega += accel * dt;
            this.omegaIn = this.omega;
          }
        }
        if (!this.locked) {
          let slipBefore = this.omega - this.omegaIn;
          let clutchTransfer = transferable * Math.tanh(slipBefore / 3);
          this.omega += ((engineTorque - clutchTransfer) / params.inertia) * dt;
          this.omegaIn += ((clutchTransfer - shaftTorque) / gearboxInertia) * dt;
          let slipAfter = this.omega - this.omegaIn;
          if (Math.abs(slipAfter) < 3 || slipBefore * slipAfter < 0) {
            let lockedAccel = (engineTorque - shaftTorque) / (params.inertia + gearboxInertia);
            let lockedLoad = engineTorque - params.inertia * lockedAccel;
            let lashRattle = inLash && Math.abs(this.omegaIn - wheelOmega) > 3;
            if (Math.abs(lockedLoad) <= transferable && !lashRattle) {
              this.locked = true;
              let sharedOmega =
                (params.inertia * this.omega + gearboxInertia * this.omegaIn) /
                (params.inertia + gearboxInertia);
              this.omega = sharedOmega;
              this.omegaIn = sharedOmega;
            }
          }
        }
        if (this.omegaIn < 0) {
          this.omegaIn = 0;
        }
        let wheelTorque = (shaftTorque * ratio) / wheelRadius;
        this.speed = Math.max(0, speed + ((wheelTorque - roadLoad) / params.mass) * dt);
        let newWheelOmega = (this.speed / wheelRadius) * ratio;
        this.twist += (this.omegaIn - newWheelOmega) * dt;
        let maxTwist = lash + (3 * maxTorque) / Math.max(1, stiffness);
        this.twist = clamp(this.twist, -maxTwist, maxTwist);
      } else {
        this.locked = false;
        this.tyreSlid = false;
        this.tcMaxLoad += (1 - this.tcMaxLoad) * (dt / 0.05);
        this.omega += (engineTorque / params.inertia) * dt;
        this.speed = Math.max(0, speed - (roadLoad / params.mass) * dt);
        this.omegaIn = ratio > 0 ? (this.speed / wheelRadius) * ratio : this.omega;
        this.twist *= 1 - dt * 20;
        this.shaftT = 0;
      }
      if (this.omega < 0 && (alive || ctl.starter)) {
        this.omega = 0;
      }
      if (this.omega < -4) {
        this.omega = -4;
      }
      if (Math.abs(this.omega) < 0.4 && !ctl.starter) {
        this.stillFor += dt;
        if (this.stillFor > 0.15) {
          this.omega = 0;
        }
      } else {
        this.stillFor = 0;
      }
      let popL = 0;
      let popR = 0;
      for (let bang of this.bangs) {
        if (!bang.active) {
          continue;
        }
        let sample = bang.process();
        if (bang.bank === 0 || params.banks === 1) {
          popL += sample;
        } else {
          popR += sample;
        }
        this.report.wake();
        this.duck = Math.max(this.duck, Math.min(1, Math.abs(sample)));
      }
      this.duck *= 1 - dt / 0.07;
      if (params.popTone !== 0) {
        this.popLp[0] += (popL - this.popLp[0]) * 0.1;
        this.popLp[1] += (popR - this.popLp[1]) * 0.1;
        let highGain = 1 + 1.5 * params.popTone;
        popL = this.popLp[0] * (2 - highGain) + (popL - this.popLp[0]) * highGain;
        popR = this.popLp[1] * (2 - highGain) + (popR - this.popLp[1]) * highGain;
      }
      let exhL = this.headerOut[0];
      let exhR = params.banks > 1 ? this.headerOut[1] : exhL;
      let exhSum = exhL + exhR;
      if (params.induction === "turbo") {
        let lp = this.turboLp;
        if (params.banks > 1) {
          lp[0] += this.turboLpCoef * (exhL - lp[0]);
          lp[1] += this.turboLpCoef * (exhR - lp[1]);
          exhL = lp[0] * 0.55;
          exhR = lp[1] * 0.55;
        } else {
          lp[0] += this.turboLpCoef * (exhSum - lp[0]);
          exhL = lp[0] * 0.45;
          exhR = exhL;
        }
      }
      exhL += popL * POP_TO_PIPE;
      exhR += (params.banks > 1 ? popR : popL) * POP_TO_PIPE;
      if (params.banks > 1 && params.bankBalance !== 0) {
        let balance = clamp(params.bankBalance, -1, 1) * BALANCE_RANGE;
        let norm = 1 / Math.sqrt(1 + balance * balance);
        exhL *= (1 + balance) * norm;
        exhR *= (1 - balance) * norm;
      }
      let tailL = this.chains[0].process(exhL, load);
      let tailR = this.chains[1].process(exhR, load);
      let reportLive = this.report.process(popL, popR, params, this.mufEff);
      let duckGain = 1 - DUCK_DEPTH * this.duck;
      let bodyRumble = this.body2.process(this.body.process(exhSum)) * 0.55 * params.body;
      let noise = this.rng.next();
      this.intakeLp += this.intakeLpCoef * (noise * intakeFlow - this.intakeLp);
      let intakeSound = (this.intakeTube.process(this.intakeLp) + this.intakeLp) * 0.08;
      this.blockLp += this.blockLpCoef * (pressureSum - this.blockLp);
      let blockSound = this.blockLp * 1.2;
      let valveTicks = this.tick * noise * 0.012 * (1 - flow) * (1 - flow);
      this.tick *= this.tickDecay;
      let induction = 0;
      this.whineOut = 0;
      if (params.gearWhine > 0 && ratio > 0 && this.omegaIn > 1) {
        let gearRatio = params.gears[ctl.gear - 1];
        let outShaftHz = this.omegaIn / gearRatio / (2 * Math.PI);
        let inShaftHz = this.omegaIn / (2 * Math.PI);
        let meshHz = outShaftHz * params.gearWhineOrder;
        this.shaftPhO += outShaftHz * dt;
        if (this.shaftPhO >= 1) {
          this.shaftPhO -= 1;
        }
        this.shaftPhI += inShaftHz * dt;
        if (this.shaftPhI >= 1) {
          this.shaftPhI -= 1;
        }
        let outShaftAngle = this.shaftPhO * 2 * Math.PI;
        let inShaftAngle = this.shaftPhI * 2 * Math.PI;
        let runout =
          0.3 * Math.sin(outShaftAngle) +
          0.15 * Math.sin(2 * outShaftAngle + 1.3) +
          0.12 * Math.sin(inShaftAngle + 0.5);
        this.meshWob += (noise - this.meshWob) * 0.002;
        this.meshPhase +=
          meshHz * (1 + 0.003 * this.meshWob + 0.004 * Math.sin(outShaftAngle + 2)) * dt;
        if (this.meshPhase >= 1) {
          this.meshPhase -= 1;
        }
        this.meshPhase2 += meshHz * 1.12 * (1 + 0.003 * Math.sin(inShaftAngle)) * dt;
        if (this.meshPhase2 >= 1) {
          this.meshPhase2 -= 1;
        }
        let meshAngle = this.meshPhase * 2 * Math.PI;
        let meshAngle2 = this.meshPhase2 * 2 * Math.PI;
        let torqueLevel = clamp(Math.abs(this.shaftT) / params.peakTorque, 0, 1.5);
        let driveSide = this.shaftT > 0 ? 1 : 0.45;
        this.whineAm += (noise * 0.5 - this.whineAm) * 7e-4;
        let wobble = clamp(1 + 9 * this.whineAm, 0.3, 1.8) * (1 + runout);
        let speedGain = Math.min(1.4, Math.pow(outShaftHz / 68, outShaftHz < 68 ? 3 : 1.3));
        let brightness = clamp(1 - meshHz / 1e3, 0, 1);
        let whineAmp =
          params.gearWhine *
          speedGain *
          (0.03 + 0.36 * Math.pow(torqueLevel, 0.7) * driveSide) *
          wobble;
        if ((this.meshNzN++ & 63) === 0) {
          this.meshNz.setBandpass(fs, Math.min(meshHz, fs * 0.4), 6);
        }
        let meshNoise =
          this.meshNz.process(noise) *
          params.gearWhine *
          speedGain *
          (0.08 + 0.1 * brightness + 0.25 * Math.pow(1 - Math.min(1, torqueLevel), 2)) *
          clamp(wobble, 0.5, 1.5);
        let inMeshHz =
          inShaftHz * (params.gearWhineTeeth?.[ctl.gear - 1] ?? params.gearWhineOrderIn);
        this.meshPhaseIn += inMeshHz * (1 + 0.003 * Math.sin(inShaftAngle + 1.7)) * dt;
        if (this.meshPhaseIn >= 1) {
          this.meshPhaseIn -= 1;
        }
        let inMeshAngle = this.meshPhaseIn * 2 * Math.PI;
        let inSpeedGain = Math.min(1.4, Math.pow(inMeshHz / 1500, 1.3));
        let inWhineAmp =
          params.gearWhine *
          params.gearWhineIn *
          inSpeedGain *
          Math.min(1, speedGain) *
          (0.03 + 0.36 * Math.pow(torqueLevel, 0.7) * driveSide) *
          (1 + 0.25 * Math.sin(inShaftAngle)) *
          clamp(wobble, 0.5, 1.5);
        let whine =
          whineAmp *
            (Math.sin(meshAngle) +
              (0.08 + 0.45 * brightness) * Math.sin(2 * meshAngle + 0.4) +
              (0.035 + 0.35 * brightness) * Math.sin(3 * meshAngle + 1.1) +
              (0.05 + 0.25 * brightness) * Math.sin(4 * meshAngle + 2) +
              0.2 * brightness * Math.sin(5 * meshAngle + 2.6) +
              0.25 * Math.sin(meshAngle2)) +
          inWhineAmp * (Math.sin(inMeshAngle) + 0.1 * Math.sin(2 * inMeshAngle + 0.9)) +
          meshNoise;
        let resonance = this.cabin1.process(whine) * 2.2 + this.cabin2.process(whine) * 1.6;
        let echo = this.cabinBuf[this.cabinI];
        let cabinOut = whine * 0.6 + resonance + echo * 0.45;
        this.cabinBuf[this.cabinI] = this.cabinLp + (cabinOut - this.cabinLp) * 0.35;
        this.cabinLp = this.cabinBuf[this.cabinI];
        this.cabinI = (this.cabinI + 1) % this.cabinBuf.length;
        this.whineOut = cabinOut * 0.36;
      }
      if (params.induction === "super" && params.whine > 0) {
        let whineHz = (rpm / 60) * 2.8 * 4 * params.whinePitch;
        this.whinePhase += whineHz * dt;
        if (this.whinePhase >= 1) {
          this.whinePhase -= 1;
        }
        this.whinePhase2 += whineHz * 1.004 * dt;
        if (this.whinePhase2 >= 1) {
          this.whinePhase2 -= 1;
        }
        let angleA = this.whinePhase * 2 * Math.PI;
        let angleB = this.whinePhase2 * 2 * Math.PI;
        let wave =
          Math.sin(angleA) +
          load *
            (0.6 * Math.sin(2 * angleB) +
              0.35 * Math.sin(3 * angleA) +
              0.25 * Math.sin(4 * angleB));
        let gate = clamp((load - 0.08) / 0.25, 0, 1) * this.driven;
        induction +=
          wave *
          params.whine *
          gate *
          Math.pow(load, 1.2) *
          Math.pow(Math.min(1, revs * 1.1), 2.2) *
          0.16;
      } else if (params.induction === "turbo") {
        let spool = this.turbo;
        if (params.whine > 0 && spool > 0.02) {
          let whineHz = (200 + 3200 * spool) * params.whinePitch;
          this.whinePhase += whineHz * dt;
          if (this.whinePhase >= 1) {
            this.whinePhase -= 1;
          }
          let whineAngle = this.whinePhase * 2 * Math.PI;
          induction +=
            (Math.sin(whineAngle) + 0.3 * Math.sin(2 * whineAngle)) *
            params.whine *
            spool *
            spool *
            0.03;
        }
        this.whooshLp += 0.25 * (noise - this.whooshLp);
        let whooshGain = 0.3 + 0.7 * Math.min(1, load * 1.5);
        let bovSound = 0;
        if (this.bovEnv > 0.002 && params.bov === "flutter") {
          let surgeSpool = clamp(spool, 0, 1.2);
          let peakFlow = 0.5 * surgeSpool + 0.02;
          let pressureRise = 0.6 * surgeSpool * surgeSpool;
          let pressureBase = 0.15 * surgeSpool * surgeSpool;
          let flowNorm = this.sFlow / peakFlow - 1;
          let compressorPressure =
            this.sFlow >= 0
              ? pressureBase +
                pressureRise * (1 + 1.5 * flowNorm - 0.5 * flowNorm * flowNorm * flowNorm)
              : pressureBase +
                0.5 * pressureRise * (this.sFlow / peakFlow) * (this.sFlow / peakFlow);
          let coupling = 1.5 * (0.5 + 0.5 * surgeSpool);
          let step = 2 * Math.PI * params.flRate * 1.25 * (0.35 + 0.65 * surgeSpool) * dt;
          let throttleFlow = (0.06 + 3 * load) * Math.sqrt(Math.max(0, this.sPress));
          let flowDelta = coupling * (compressorPressure - this.sPress) * step;
          let pressDelta = ((this.sFlow - throttleFlow) / coupling) * step;
          this.sFlow = clamp(this.sFlow + flowDelta, -3, 3);
          this.sPress = clamp(this.sPress + pressDelta, -0.5, 3);
          let reverseFlow = Math.max(0, -this.sFlow);
          let forwardFlow = Math.max(0, this.sFlow);
          this.revS +=
            (reverseFlow - this.revS) * Math.min(1, dt / (reverseFlow > this.revS ? 0.009 : 0.014));
          let settled = load > 0.2 || spool < 0.06;
          this.surgeFade +=
            ((settled ? 0 : 1) - this.surgeFade) * Math.min(1, dt / (settled ? 0.06 : 0.01));
          let fade = this.surgeFade;
          whooshGain = whooshGain + (0.35 + this.revS * 1 + forwardFlow * 0.3 - whooshGain) * fade;
          let surgeHz = params.flPitch * (0.3 + 0.7 * spool);
          if ((this.bovTick++ & 63) === 0) {
            this.bovBp.setBandpass(fs, surgeHz, 5);
            this.bovBp2.setBandpass(fs, params.flPitchEnd, 4);
          }
          this.surgePh += surgeHz * dt;
          if (this.surgePh >= 1) {
            this.surgePh -= 1;
          }
          let surgeAngle = this.surgePh * 2 * Math.PI;
          let surgeWave =
            Math.sin(surgeAngle) +
            0.45 * Math.sin(2 * surgeAngle) +
            0.2 * Math.sin(3 * surgeAngle) +
            0.1 * Math.sin(4 * surgeAngle);
          let chuff =
            (this.whooshLp * 0.6 + surgeWave * 0.25 * this.revS) * whooshGain * spool * spool;
          let chuffOut = this.bovBp.process(chuff) * 4;
          let hiss = (noise - this.whooshLp) * whooshGain * spool * spool * 0.6 * params.flHiss;
          let ventBurst = this.bovBp2.process(Math.max(0, -pressDelta) * 25 * spool);
          bovSound =
            (chuffOut + hiss + ventBurst) *
            Math.min(1, this.bovStart / 0.6) *
            1.8 *
            fade *
            params.flLevel;
          this.turbo *= 1 - dt / (1 + 0.6 * (1 - Math.min(1, reverseFlow)));
          if (settled && fade < 0.02) {
            this.bovEnv = 0;
          }
        } else if (this.bovEnv > 0.002) {
          let ventTarget = params.boost * spool * spool * 1.1;
          let inflow = 2.5 * spool * Math.max(0, 1 - this.ventP / Math.max(0.05, ventTarget));
          let pressureRoot = Math.sqrt(Math.max(0, this.ventP));
          let ventOut = 6 * this.ventV * pressureRoot;
          let throttleOut = 8 * load * pressureRoot;
          this.ventP = clamp(this.ventP + (inflow - ventOut - throttleOut) * dt, 0, 3);
          let valveTarget = load < 0.12 && this.ventP > 0.04 ? 1 : 0;
          this.ventV +=
            (valveTarget - this.ventV) *
            Math.min(1, dt / (valveTarget > this.ventV ? 0.025 : 0.05));
          let jet = this.ventV * Math.pow(this.ventP, 0.75);
          this.jetS += (jet - this.jetS) * Math.min(1, dt / 0.004);
          if ((this.bovTick++ & 63) === 0) {
            this.bovBp.setBandpass(
              fs,
              1200 + 3500 * Math.sqrt(Math.min(1, this.ventP / Math.max(0.1, params.boost))),
              0.6,
            );
          }
          let hiss = noise - this.whooshLp;
          induction +=
            (this.bovBp.process(noise) * 2.2 + hiss * 0.35) * this.jetS * 0.62 * params.flLevel;
          if (this.ventV < 0.01 && this.ventP < 0.02) {
            this.bovEnv = 0;
          }
        } else {
          this.revS = 0;
        }
        induction += this.whooshLp * whooshGain * spool * spool * 0.06 + bovSound;
      }
      if (params.mguk > 0) {
        let ersHz = rpm * 0.16;
        this.ersPhase += ersHz * dt;
        if (this.ersPhase >= 1) {
          this.ersPhase -= 1;
        }
        let ersAngle = this.ersPhase * 2 * Math.PI;
        let ersTarget = overrun ? 0.6 : load > 0.5 ? load * load : 0.03;
        this.ersLevel += ((ersTarget - this.ersLevel) * dt) / 0.15;
        induction +=
          (Math.sin(ersAngle) + 0.12 * Math.sin(2 * ersAngle)) *
          params.mguk *
          this.ersLevel *
          Math.min(1, revs * 1.5) *
          0.022;
      }
      let bay = blockSound + intakeSound + valveTicks + (exhL + exhR) * 0.02 + induction;
      if (params.scene !== "none") {
        this.sceneS += this.speed * dt;
        this.placeCar();
        let dx = -this.carX;
        let dy = 20 - this.carY;
        let distance = Math.min(450, Math.sqrt(dx * dx + dy * dy));
        let rearness =
          0.5 - 0.5 * ((Math.cos(this.carH) * dx + Math.sin(this.carH) * dy) / distance);
        let tailMono = (tailL + tailR) * 0.5;
        this.flyShadow += (tailMono - this.flyShadow) * (1 - Math.exp((-2 * Math.PI * 1200) / fs));
        let source =
          (bay * 0.9 + this.flyShadow * 0.4) * (1 - rearness) +
          (tailMono * 1.1 + bay * 0.25) * rearness +
          bodyRumble * 0.3;
        this.flyBuf[this.flyW] = source;
        this.flyBang[this.flyW] = reportLive
          ? (this.report.l + this.report.r) * 0.5 * (0.35 + 0.65 * rearness) +
            (this.report.tail[0] + this.report.tail[1]) *
              0.5 *
              ECHO_GAIN *
              params.popEcho *
              params.popEcho
          : 0;
        let delaySamples = (distance / SPEED_OF_SOUND) * fs;
        let readPos = this.flyW - delaySamples;
        let index = Math.floor(readPos);
        let frac = readPos - index;
        let mask = this.flyBuf.length - 1;
        let s0 = this.flyBuf[(index + this.flyBuf.length) & mask];
        let s1 = this.flyBuf[(index + 1 + this.flyBuf.length) & mask];
        let bang0 = this.flyBang[(index + this.flyBang.length) & mask];
        let bang1 = this.flyBang[(index + 1 + this.flyBang.length) & mask];
        this.flyW = (this.flyW + 1) & mask;
        let heard = s0 + (s1 - s0) * frac;
        if (this.flyFilled < delaySamples) {
          let fadeIn = this.flyFilled / delaySamples;
          heard = heard * fadeIn + source * (1 - fadeIn);
        }
        if (this.flyFilled < 1e7) {
          this.flyFilled++;
        }
        let cutoff = 14e3 / (1 + distance / 20);
        let airCoef = 1 - Math.exp((-2 * Math.PI * cutoff) / fs);
        let attenuation = Math.pow(Math.min(1, 20 / distance), 0.8);
        this.flyLp += (heard - this.flyLp) * airCoef;
        heard = this.flyLp * attenuation * 2.8;
        this.flyBangLp += (bang0 + (bang1 - bang0) * frac - this.flyBangLp) * airCoef;
        let bangHeard = this.flyBangLp * attenuation * POP_GAIN * params.master;
        let panAngle = (Math.atan2(this.carX, Math.max(1, dy)) + Math.PI / 2) / 2;
        let left = heard * Math.cos(panAngle);
        let right = heard * Math.sin(panAngle);
        this.room.process(heard * 0.5, this.roomOut);
        left += this.roomOut[0] * 0.12;
        right += this.roomOut[1] * 0.12;
        let dcLeft = left - this.dcX[0] + 0.995 * this.dcY[0];
        this.dcX[0] = left;
        this.dcY[0] = dcLeft;
        let dcRight = right - this.dcX[1] + 0.995 * this.dcY[1];
        this.dcX[1] = right;
        this.dcY[1] = dcRight;
        let outLeft = this.out(dcLeft, 0, params);
        let outRight = this.out(dcRight, 1, params);
        let bangLeft = Math.tanh(bangHeard * Math.cos(panAngle));
        let bangRight = Math.tanh(bangHeard * Math.sin(panAngle));
        outL[i] = (outLeft + bangLeft) / (1 + outLeft * bangLeft);
        outR[i] = (outRight + bangRight) / (1 + outRight * bangRight);
        continue;
      }
      let mic = params.mic;
      let roadL = 0;
      let roadR = 0;
      if (params.wind > 0 && this.speed > 0.5) {
        let kmh = this.speed * 3.6;
        let white = this.rng.next();
        this.pk0 = 0.99886 * this.pk0 + white * 0.0555179;
        this.pk1 = 0.99332 * this.pk1 + white * 0.0750759;
        this.pk2 = 0.969 * this.pk2 + white * 0.153852;
        this.pk3 = 0.8665 * this.pk3 + white * 0.3104856;
        this.pk4 = 0.55 * this.pk4 + white * 0.5329522;
        this.pk5 = -0.7616 * this.pk5 - white * 0.016898;
        let pink =
          (this.pk0 +
            this.pk1 +
            this.pk2 +
            this.pk3 +
            this.pk4 +
            this.pk5 +
            this.pk6 +
            white * 0.5362) *
          0.11;
        this.pk6 = white * 0.115926;
        if ((this.windN++ & 63) === 0) {
          let step = 64 / fs;
          this.wk0 += ((this.rng.next() - this.wk0) * step) / 0.35;
          this.wk1 += ((this.rng.next() - this.wk1) * step) / 0.8;
          this.wk2 += ((this.rng.next() - this.wk2) * step) / 1.6;
          this.wkA += ((this.rng.next() - this.wkA) * step) / 0.5;
          this.wkL += ((this.rng.next() - this.wkL) * step) / 0.9;
          this.wkR += ((this.rng.next() - this.wkR) * step) / 0.9;
          this.gust *= 1 - step / 0.6;
          if (this.rng.next() > 0.985 - 0.01 * Math.min(1, kmh / 200)) {
            this.gust = Math.min(1, this.gust + 0.5 + 0.5 * Math.abs(this.rng.next()));
          }
          let speedScale = Math.sqrt(Math.max(0.2, kmh / 120));
          let loHz = clamp(170 * speedScale * (1 + 0.18 * this.wk2), 100, 600);
          let midHz = clamp(520 * speedScale * (1 + 0.22 * this.wk1), 250, 1600);
          let hiHz = clamp(1250 * speedScale * (1 + 0.3 * this.wk0 + 0.15 * this.gust), 500, 4200);
          this.windLo.setBandpass(fs, loHz, 2.2);
          this.windMid.setBandpass(fs, midHz, 3.5);
          this.windHi.setBandpass(fs, hiHz, 6);
          this.windGlass.setBandpass(fs, 240 + 60 * this.wk2, 1.8);
          this.tyreBp.setBandpass(fs, clamp(110 + 1.2 * kmh, 110, 420), 1.2);
        }
        let openAir = params.openAir;
        let windCurve = Math.pow(Math.min(1, kmh / 320), 3);
        let windAmp = params.wind * windCurve * (0.75 + 0.25 * this.wkA + 0.6 * this.gust);
        let lo = this.windLo.process(pink);
        let mid = this.windMid.process(pink);
        let hi = this.windHi.process(pink);
        let windSound;
        if (openAir) {
          this.windRum += (pink - this.windRum) * 0.012;
          let rumble = Math.tanh(this.windRum * 6) * 0.5;
          windSound =
            (lo * 2.6 + mid * 2.2 + hi * 1.3 * (0.6 + 0.4 * this.gust) + rumble) * windAmp * 1.1;
        } else {
          let cabinWind = lo * 2.2 + mid * 1.2 + this.windGlass.process(pink) * 2.5;
          this.windLp += (cabinWind - this.windLp) * 0.09;
          windSound = (this.windLp * 1.4 + mid * 0.25) * windAmp * 0.9;
        }
        this.tyreHum += (clamp(30 + 0.6 * kmh, 30, 150) / fs) * 2 * Math.PI;
        if (this.tyreHum > Math.PI) {
          this.tyreHum -= 2 * Math.PI;
        }
        let tyreAmp =
          params.wind * Math.min(1, kmh / 220) * (openAir ? 0.45 : 0.4) * (0.85 + 0.15 * this.wkA);
        let tyre = (this.tyreBp.process(pink) * 2 + 0.12 * Math.sin(this.tyreHum)) * tyreAmp * 0.4;
        roadL = windSound * (1 + 0.25 * this.wkL) + tyre;
        roadR = windSound * (1 + 0.25 * this.wkR) + tyre;
      }
      let tailGain = 1 - 0.75 * mic;
      let bayGain = 0.35 + 0.65 * mic;
      let pan = params.banks > 1 ? 0.7 : 0.6;
      let gearSound = this.whineOut * (0.45 + 0.55 * mic);
      let mixL =
        (tailL * pan + tailR * (1 - pan)) * tailGain +
        bay * bayGain +
        bodyRumble +
        gearSound +
        roadL;
      let mixR =
        (tailR * pan + tailL * (1 - pan)) * tailGain +
        bay * bayGain +
        bodyRumble +
        gearSound +
        roadR;
      if (params.cabin > 0) {
        if (params.cabin !== this.fmtCabin) {
          this.setCabin(params.cabin);
        }
        mixL = this.throughCabin(mixL, 0, params.cabin);
        mixR = this.throughCabin(mixR, 1, params.cabin);
      }
      let reportL = 0;
      let reportR = 0;
      if (reportLive) {
        let reportGain = 1 - 0.6 * mic;
        let echoGain = ECHO_GAIN * params.popEcho * params.popEcho * (1 - this.tunnelS);
        reportL = (this.report.l + this.report.tail[0] * echoGain) * reportGain;
        reportR = (this.report.r + this.report.tail[1] * echoGain) * reportGain;
        if (params.cabin > 0) {
          reportL = this.throughCabin(reportL, 2, params.cabin);
          reportR = this.throughCabin(reportR, 3, params.cabin);
        }
      }
      this.tunnelS += ((params.tunnel ? 1 : 0) - this.tunnelS) * (dt / 0.45);
      let tunnelMix = this.tunnelS;
      let roomIn = (mixL + mixR) * 0.5 + (reportL + reportR) * 0.3 * tunnelMix;
      this.room.process(roomIn, this.roomOut);
      if (tunnelMix > 0.002) {
        this.tunnelRoom.process(roomIn, this.tunnelOut);
        let dryGain = 1 + 0.8 * tunnelMix;
        mixL =
          mixL * dryGain +
          this.roomOut[0] * params.room * (1 - 0.5 * tunnelMix) +
          this.tunnelOut[0] * params.room * 3 * tunnelMix;
        mixR =
          mixR * dryGain +
          this.roomOut[1] * params.room * (1 - 0.5 * tunnelMix) +
          this.tunnelOut[1] * params.room * 3 * tunnelMix;
      } else {
        mixL += this.roomOut[0] * params.room;
        mixR += this.roomOut[1] * params.room;
      }
      let dcL = mixL - this.dcX[0] + 0.995 * this.dcY[0];
      this.dcX[0] = mixL;
      this.dcY[0] = dcL;
      let dcR = mixR - this.dcX[1] + 0.995 * this.dcY[1];
      this.dcX[1] = mixR;
      this.dcY[1] = dcR;
      let popGain = POP_GAIN * params.master;
      outL[i] = Math.tanh(this.out(dcL, 0, params) * duckGain + reportL * popGain);
      outR[i] = Math.tanh(this.out(dcR, 1, params) * duckGain + reportR * popGain);
    }
  }
}
EngineSynth.FORMANTS = [
  [42, 1.8, 6],
  [205, 2.6, 8],
  [400, 3.5, 7],
  [550, 4.5, 6],
  [750, 4.5, 6],
];

export { mapRpm, trackPoint, TRACK_LENGTH, EngineSynth };
