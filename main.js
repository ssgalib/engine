// Ported with permission from keir.is/revving by @probabletrain (https://x.com/probabletrain).
import {
  loadCar,
  ALL_CARS,
  firingOrder,
  DEFAULT_LIM_CUT,
  driveline,
  listCars,
  saveCar,
  gearbox,
  volumeToGain,
  loadVolume,
  saveVolume,
} from "./cars.js";
import { mapRpm } from "./synth.js";
import { Dash } from "./dash.js";

function mount(root) {
  let byId = (id) => root.querySelector("#".concat(id));
  let cleanups = [];
  let disposed = false;
  let savedCar =
    loadCar() ??
    ALL_CARS.find((candidate) => candidate.name === "Toyota Supra MkIV (2JZ-GTE)") ??
    ALL_CARS[0];
  let car = { ...savedCar, gears: [...savedCar.gears] };
  let mic = 0.3;
  let body = 2.5;
  let room = 0.4;
  let tunnel = false;
  let scene = "none";
  let tractionControl = true;
  let drive = 1;
  let clip = 0.15;
  let cabin = 0.5;
  let wind = 1;
  let sound = {
    pops: 0.5,
    popRate: 1,
    popSub: 2,
    popSpread: 40,
    popCrack: 1,
    popThump: 1,
    popBang: 0,
    popPitch: 1,
    popBright: 1,
    popWhump: 1,
    popTone: 0,
    popEcho: 0,
    popEchoDist: 35,
    induction: "na",
    boost: 0.8,
    whine: 0.3,
    whinePitch: 1,
    lag: 0.6,
    bov: "vent",
    mguk: 0,
    gearWhine: 0,
    gearWhineOrder: 11,
    gearWhineOrderIn: 23,
    gearWhineIn: 0.3,
    idleRough: 1,
    camOverlap: 0,
    chamberGain: 0.5,
    bankBalance: 0,
    blowdownSharp: 0,
    flRate: 14,
    flPitch: 650,
    flPitchEnd: 130,
    flDur: 1.2,
    flHiss: 0.6,
    flLevel: 0.5,
  };
  let CAR_SLIDERS = [
    "cylinders",
    "bankAngle",
    "redline",
    "idleRpm",
    "peakTorque",
    "inertia",
    "headerLength",
    "collectorLength",
    "tailLength",
    "muffler",
    "valveRpm",
    "valveCold",
    "chamber",
    "intakeLength",
    "mass",
    "finalDrive",
  ];
  let formatters = {
    bankAngle: (value) => `${value}°`,
    redline: (value) => `${value}`,
    idleRpm: (value) => `${value}`,
    peakTorque: (value) => `${value} Nm`,
    inertia: (value) => `${value.toFixed(3)}`,
    headerLength: (value) => `${value.toFixed(2)} m`,
    collectorLength: (value) => `${value.toFixed(2)} m`,
    tailLength: (value) => `${value.toFixed(2)} m`,
    muffler: (value) => (value < 0.05 ? "straight" : value.toFixed(2)),
    valveRpm: (value) => `${value}`,
    valveCold: (value) => `${value} s`,
    chamber: (value) => `${Math.round(343 / (2 * value))} Hz`,
    intakeLength: (value) => `${value.toFixed(2)} m`,
    mass: (value) => `${value} kg`,
    finalDrive: (value) => value.toFixed(2),
  };
  let firing = firingOrder(car);
  function sendParams(swap = false) {
    if (
      car.cylinders > 1 &&
      car.layout !== "inline" &&
      car.cylinders % 2 == 1 &&
      car.crank !== "even"
    ) {
      car.crank = "even";
    }
    firing = firingOrder(car);
    if (synthNode) {
      synthNode.port.postMessage({
        type: "params",
        params: {
          firing: firingOrder(car),
          banks: car.layout === "inline" ? 1 : 2,
          cycle: car.layout === "rotary" ? 1080 : 720,
          redline: car.redline,
          limiter: car.limiter,
          limCut: car.limCut ?? DEFAULT_LIM_CUT,
          idleRpm: car.idleRpm,
          peakTorque: car.peakTorque,
          inertia: car.inertia,
          headerLength: car.headerLength,
          headerSpread: car.headerSpread,
          collectorLength: car.collectorLength,
          tailLength: car.tailLength,
          muffler: car.muffler,
          valve: car.valve,
          valveRpm: car.valveRpm,
          valveCold: car.valveCold,
          chamber: car.chamber,
          intakeLength: car.intakeLength,
          gears: car.gears,
          finalDrive: car.finalDrive,
          mass: car.mass,
          wheelRadius: car.wheelRadius,
          grip: car.grip,
          brakeG: car.brakeG ?? 0.9 * car.grip,
          ...driveline(car),
          vtecRpm: car.vtec ?? 0,
          twoStep: car.twoStep ?? false,
          drag: car.drag,
          downforce: car.downforce,
          ...sound,
          mic: mic,
          body: body,
          room: room,
          tunnel: tunnel,
          scene: scene,
          tractionControl: tractionControl,
          master: drive,
          clip: clip,
          cabin: car.openAir ? 0 : cabin,
          wind: wind * (car.sound?.wind ?? 1),
          openAir: !!car.openAir,
        },
        swap,
      });
    }
    (function () {
      for (let key of CAR_SLIDERS) {
        byId(key).value = String(car[key]);
        let valueLabel = root.querySelector("#".concat(key, "-val"));
        if (valueLabel) {
          valueLabel.textContent = (formatters[key] ?? String)(car[key]);
        }
      }
      byId("layout").value = car.layout;
      byId("crank").value = car.crank;
      byId("limiter").value = car.limiter;
      byId("valve").value = car.valve;
      byId("bankAngle").disabled = car.layout !== "v";
      if (car.layout === "inline" && car.crank === "shared") {
        byId("crank").value = "even";
      }
    })();
    (function () {
      let shortName = car.name.replace(/\s*\(.*\)\s*$/, "");
      let engineCode = car.name.match(/\((.*)\)/)?.[1] ?? "";
      byId("carname").textContent = shortName;
      byId("carspec").textContent = [
        engineCode,
        car.layout === "rotary"
          ? `${layoutName(car)} wankel`
          : `${layoutName(car)}`
              .concat(car.layout === "v" ? " ".concat(car.bankAngle, "\xb0") : "", " ")
              .concat(
                car.crank === "cross"
                  ? "crossplane"
                  : car.crank === "shared"
                    ? "shared-pin"
                    : "even-fire",
              ),
        `${sound.induction === "na" ? "n/a" : sound.induction}`,
        `${car.redline} rpm`,
      ]
        .filter(Boolean)
        .join(" \xb7 ");
      for (let item of Array.from(carList.children)) {
        item.classList.toggle("on", item.dataset.name === car.name);
      }
    })();
  }
  let layoutName = (config) =>
    config.layout === "rotary"
      ? `${config.cylinders}-rotor`
      : config.cylinders === 1
        ? "single"
        : `${config.layout === "inline" ? "I" : config.layout === "flat" ? "F" : "V"}`.concat(
            config.cylinders,
          );
  let carList = byId("carlist");
  carList.replaceChildren();
  let cars = listCars();
  byId("carcount").textContent = `${cars.length}`;
  for (let entry of cars) {
    let button = document.createElement("button");
    button.dataset.name = entry.name;
    button.dataset.search = `${entry.name} `
      .concat(layoutName(entry), " ")
      .concat(entry.sound?.induction ?? "")
      .toLowerCase();
    let layoutTag = document.createElement("b");
    layoutTag.textContent = layoutName(entry);
    let nameLabel = document.createElement("span");
    nameLabel.textContent = entry.name;
    let redlineLabel = document.createElement("small");
    redlineLabel.textContent = `${entry.redline}`;
    button.append(layoutTag, nameLabel, redlineLabel);
    button.onclick = () => {
      selectCar(entry.name);
      closePicker();
    };
    carList.appendChild(button);
  }
  let picker = byId("picker");
  let carFilter = byId("carfilter");
  function openPicker() {
    keys.clear();
    picker.hidden = false;
    carFilter.value = "";
    filterCars();
    carFilter.focus();
  }
  function closePicker() {
    picker.hidden = true;
    carFilter.blur();
  }
  function filterCars() {
    let query = carFilter.value.trim().toLowerCase();
    for (let item of Array.from(carList.children)) {
      item.hidden =
        !!query && !query.split(/\s+/).every((word) => item.dataset.search.includes(word));
    }
  }
  function stepCar(direction) {
    let currentIndex = Math.max(
      0,
      cars.findIndex((entry) => entry.name === car.name),
    );
    selectCar(cars[(currentIndex + direction + cars.length) % cars.length].name);
  }
  carFilter.oninput = filterCars;
  carFilter.onkeydown = (event) => {
    if (event.key === "Escape") {
      closePicker();
    }
    if (event.key === "Enter") {
      let firstVisible = Array.from(carList.children).find((item) => !item.hidden);
      if (firstVisible) {
        firstVisible.click();
      }
    }
    event.stopPropagation();
  };
  picker.onclick = (event) => {
    if (event.target === picker) {
      closePicker();
    }
  };
  byId("carbtn").onclick = openPicker;
  byId("carall").onclick = openPicker;
  byId("carprev").onclick = () => stepCar(-1);
  byId("carnext").onclick = () => stepCar(1);
  let SOUND_DEFAULTS = {
    induction: "na",
    pops: 0.5,
    popRate: 1,
    popSub: 2,
    popSpread: 40,
    popCrack: 1,
    popThump: 1,
    popBang: 0,
    popPitch: 1,
    popBright: 1,
    popWhump: 1,
    popTone: 0,
    popEcho: 0,
    popEchoDist: 35,
    mguk: 0,
    gearWhine: 0,
    gearWhineOrder: 11,
    gearWhineOrderIn: 23,
    gearWhineIn: 0.3,
    idleRough: 1,
    camOverlap: 0,
    chamberGain: 0.5,
    bankBalance: 0,
    blowdownSharp: 0,
    bov: "vent",
  };
  function applySound(soundPreset) {
    Object.assign(sound, soundPreset);
    for (let key of [
      "pops",
      "popRate",
      "popSub",
      "popSpread",
      "popCrack",
      "popThump",
      "popBang",
      "popPitch",
      "popBright",
      "popWhump",
      "popTone",
      "popEcho",
      "popEchoDist",
      "boost",
      "whine",
      "whinePitch",
      "lag",
      "mguk",
    ]) {
      byId(key).value = String(sound[key]);
      byId(`${key}-val`).textContent = sound[key].toFixed(2);
    }
    byId("induction").value = sound.induction;
    byId("bov").value = sound.bov;
    root.dataset.induction = sound.induction;
  }
  function showCabin() {
    byId("cabin").disabled = !!car.openAir;
    byId("cabin-val").textContent = car.openAir
      ? "open air"
      : cabin === 0
        ? "off"
        : cabin.toFixed(2);
  }
  function selectCar(name) {
    let selected = ALL_CARS.find((candidate) => candidate.name === name);
    let previousCar = car;
    car = { ...selected, gears: [...selected.gears] };
    saveCar(selected.name);
    applySound({ ...SOUND_DEFAULTS, ...selected.sound });
    showCabin();
    if (controls.gear > car.gears.length) {
      controls.gear = car.gears.length;
    }
    if (controls.gear > 0 && state.speed > 1) {
      let targetRpm = mapRpm(state.rpm, previousCar, car);
      let bestGear = car.gears.length;
      let bestDiff = 1 / 0;
      for (let i = 1; i <= car.gears.length; i++) {
        let gearRpm = rpmInGear(i);
        if (!(gearRpm > car.redline || Math.abs(gearRpm - targetRpm) >= bestDiff)) {
          bestGear = i;
          bestDiff = Math.abs(gearRpm - targetRpm);
        }
      }
      controls.gear = bestGear;
    }
    launchArmed = false;
    launching = false;
    controls.launch = 0;
    sendParams(true);
    updateControls(0);
  }
  applySound({ ...SOUND_DEFAULTS, ...car.sound });
  showCabin();
  for (let key of CAR_SLIDERS) {
    byId(key).oninput = (event) => {
      let value = Number(event.target.value);
      if (Number.isFinite(value)) {
        car[key] = key === "cylinders" ? Math.max(1, Math.min(16, Math.round(value))) : value;
        sendParams();
      }
    };
  }
  byId("layout").onchange = (event) => {
    car.layout = event.target.value;
    if (car.layout === "flat") {
      car.bankAngle = 180;
    } else {
      if (car.layout === "v" && car.bankAngle === 180) {
        car.bankAngle = 90;
      }
    }
    sendParams();
  };
  byId("crank").onchange = (event) => {
    car.crank = event.target.value;
    sendParams();
  };
  byId("valve").onchange = (event) => {
    car.valve = event.target.value;
    sendParams();
  };
  byId("limiter").onchange = (event) => {
    car.limiter = event.target.value;
    sendParams();
  };
  byId("mic").oninput = (event) => {
    mic = Number(event.target.value);
    byId("mic-val").textContent = mic < 0.33 ? "tail" : mic < 0.66 ? "mixed" : "bay";
    sendParams();
  };
  byId("body").oninput = (event) => {
    body = Number(event.target.value);
    byId("body-val").textContent = body.toFixed(2);
    sendParams();
  };
  byId("room").oninput = (event) => {
    room = Number(event.target.value);
    byId("room-val").textContent = room.toFixed(2);
    sendParams();
  };
  for (let key of [
    "pops",
    "popRate",
    "popSub",
    "popSpread",
    "popCrack",
    "popThump",
    "popBang",
    "popPitch",
    "popBright",
    "popWhump",
    "popTone",
    "popEcho",
    "popEchoDist",
    "boost",
    "whine",
    "whinePitch",
    "lag",
    "mguk",
    "flRate",
    "flPitch",
    "flPitchEnd",
    "flDur",
    "flHiss",
    "flLevel",
  ]) {
    byId(key).oninput = (event) => {
      sound[key] = Number(event.target.value);
      byId(`${key}-val`).textContent = sound[key].toFixed(2);
      sendParams();
    };
  }
  function toggleScene(name) {
    scene = scene === name ? "none" : name;
    byId("flyby").classList.toggle("on", scene === "flyby");
    byId("oval").classList.toggle("on", scene === "oval");
    byId("flyexit").hidden = scene === "none";
    byId("flyexit").textContent = scene === "oval" ? "exit oval (O)" : "exit flyby (F)";
    sendParams();
  }
  byId("induction").onchange = (event) => {
    sound.induction = event.target.value;
    root.dataset.induction = sound.induction;
    sendParams();
  };
  byId("bov").onchange = (event) => {
    sound.bov = event.target.value;
    sendParams();
  };
  root.dataset.induction = sound.induction;
  byId("tc").onchange = (event) => {
    tractionControl = event.target.checked;
    sendParams();
  };
  byId("flyby").onclick = () => toggleScene("flyby");
  byId("oval").onclick = () => toggleScene("oval");
  byId("flyexit").onclick = () => toggleScene(scene);
  byId("tunnel").onchange = (event) => {
    tunnel = event.target.checked;
    sendParams();
  };
  byId("cabin").oninput = (event) => {
    cabin = Number(event.target.value);
    byId("cabin-val").textContent = cabin === 0 ? "off" : cabin.toFixed(2);
    sendParams();
  };
  byId("wind").oninput = (event) => {
    wind = Number(event.target.value);
    byId("wind-val").textContent = wind === 0 ? "off" : wind.toFixed(2);
    sendParams();
  };
  byId("clip").oninput = (event) => {
    clip = Number(event.target.value);
    byId("clip-val").textContent = clip === 0 ? "off" : clip.toFixed(2);
    sendParams();
  };
  byId("master").oninput = (event) => {
    drive = Number(event.target.value);
    byId("master-val").textContent = drive.toFixed(2);
    sendParams();
  };
  byId("master-val").textContent = drive.toFixed(2);
  let controls = {
    throttle: 0,
    clutch: 1,
    brake: 0,
    gear: 0,
    ignition: false,
    starter: false,
    launch: 0,
  };
  let launchArmed = false;
  let shiftDenied = 0;
  let launching = false;
  let launchRpmSmooth = 0;
  let launchRpmPrev = 0;
  let launchTime = 0;
  let launchHookRpm = 0;
  let lastControls = "";
  let keys = new Set();
  let hasShiftedUp = false;
  let audioReady = false;
  let shiftTimer = 0;
  let clutchPos = 0;
  let downshifting = false;
  let shiftSettling = false;
  let clutchTarget = 1;
  let engageTime = 0.6;
  let crankTimer = 0;
  let flareTimer = 0;
  let state = {
    valveOpen: true,
    hiCam: false,
    missed: 0,
    rpm: 0,
    speed: 0,
    gear: 0,
    load: 0,
    running: false,
    cut: false,
    slip: 0,
    shaftT: 0,
    twist: 0,
    clutch: 1,
    crank: 0,
    fired: 0,
    boost: 0,
    turbo: 0,
    bov: 0,
    pops: 0,
    popSize: 0,
    tc: false,
    wheelspin: false,
    ers: 0,
    scene: "none",
    carX: 0,
    carY: 0,
    carH: 0,
    lap: 0,
  };
  let flash = new Float32Array(16);
  function shift(delta) {
    let newGear = Math.max(0, Math.min(car.gears.length, controls.gear + delta));
    if (newGear !== controls.gear) {
      if (delta < 0 && newGear > 0 && rpmInGear(newGear) > 1.02 * car.redline) {
        shiftDenied = 0.5;
        return;
      }
      controls.gear = newGear;
      if (byId("autoclutch").checked) {
        shiftTimer = (downshifting = delta < 0 && newGear > 0 && state.speed > 1)
          ? 0.7
          : gearbox(car).shift;
        engageTime = state.speed > 1 ? Math.min(0.18, gearbox(car).engage) : gearbox(car).engage;
        shiftSettling = state.speed > 1;
      }
      if (delta > 0 && newGear > 1) {
        hasShiftedUp = true;
      }
    }
  }
  function toggleTune() {
    let isTuning = root.classList.toggle("tuning");
    byId("tune").classList.toggle("on", isTuning);
  }
  function setIgnition(on) {
    controls.ignition = on;
    if (!on) {
      crankTimer = 0;
      controls.starter = false;
    }
  }
  byId("tune").onclick = toggleTune;
  let engineButton = byId("engine");
  let enginePressedAt = 0;
  function pressEngine() {
    if (state.running && controls.ignition) {
      setIgnition(false);
      return;
    }
    setIgnition(true);
    controls.starter = true;
    enginePressedAt = performance.now();
  }
  function releaseEngine() {
    if (enginePressedAt) {
      controls.starter = false;
      if (performance.now() - enginePressedAt < 300 && !state.running) {
        crankTimer = 3;
      }
      enginePressedAt = 0;
    }
  }
  engineButton.onpointerdown = (event) => {
    event.preventDefault();
    pressEngine();
  };
  engineButton.onpointerup = releaseEngine;
  engineButton.onpointerleave = releaseEngine;
  setIgnition(true);
  let keyHints = Array.from(root.querySelectorAll("[data-k]"));
  for (let hint of keyHints) {
    let hintKey = hint.dataset.k;
    hint.onpointerdown = (event) => {
      event.preventDefault();
      keys.add(hintKey);
      if (hintKey === "e") {
        shift(1);
      }
      if (hintKey === "q") {
        shift(-1);
      }
    };
    hint.onpointerup = hint.onpointerleave = () => keys.delete(hintKey);
  }
  let isTextInput = (element) =>
    element instanceof HTMLInputElement && (element.type === "number" || element.type === "text");
  for (let slider of Array.from(root.querySelectorAll("input[type=range]"))) {
    slider.addEventListener("pointerup", () => setTimeout(() => slider.blur(), 0));
    slider.addEventListener("change", () => slider.blur());
  }
  root.addEventListener("change", (event) => event.target.blur());
  root.addEventListener("click", (event) => {
    let control = event.target.closest("button, input[type=checkbox]");
    if (control) {
      control.blur();
    }
  });
  let onKeyDown = (event) => {
    if (
      isTextInput(event.target) ||
      ((event.key === " " || event.key.startsWith("Arrow")) && event.preventDefault(), event.repeat)
    ) {
      return;
    }
    let key = event.key.toLowerCase();
    keys.add(key);
    if (key === "e" || key === "arrowright") {
      shift(1);
    }
    if (key === "q" || key === "arrowleft") {
      shift(-1);
    }
    if (key === "i") {
      setIgnition(!controls.ignition);
    }
    if (key === "l") {
      toggleLaunch();
    }
    if (key === "enter") {
      pressEngine();
    }
    if (key === "f") {
      toggleScene("flyby");
    }
    if (key === "o") {
      toggleScene("oval");
    }
    if (key === "t") {
      let tunnelToggle = byId("tunnel");
      tunnelToggle.checked = !tunnelToggle.checked;
      tunnelToggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (key === "r") {
      toggleRecording();
    }
    if (key === "c") {
      event.preventDefault();
      openPicker();
    }
    if (key === "[") {
      stepCar(-1);
    }
    if (key === "]") {
      stepCar(1);
    }
    if (key === "escape" && root.classList.contains("tuning")) {
      toggleTune();
    }
  };
  let onKeyUp = (event) => {
    let key = event.key.toLowerCase();
    if (isTextInput(event.target)) {
      return void keys.delete(key);
    }
    keys.delete(key);
    if (key === "enter") {
      releaseEngine();
    }
  };
  let clearKeys = () => keys.clear();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearKeys);
  cleanups.push(() => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", clearKeys);
  });
  let hiddenTimer = 0;
  let hiddenAt = 0;
  let onVisibility = () => {
    if (document.hidden) {
      keys.clear();
      controls.throttle = 0;
      controls.brake = 0;
      throttleHeld = false;
      brakeHeld = false;
      padThrottle = false;
      padBrake = false;
      padClutch = false;
      launchArmed = false;
      launching = false;
      controls.launch = 0;
      hiddenAt = performance.now();
      if (!hiddenTimer) {
        hiddenTimer = window.setInterval(() => {
          let now = performance.now();
          updateControls(Math.min(1, (now - hiddenAt) / 1e3));
          hiddenAt = now;
          checkAudioClock();
        }, 250);
      }
    } else {
      clearInterval(hiddenTimer);
      hiddenTimer = 0;
      if (audioReady && audio?.state === "suspended") {
        audio.resume();
      }
      checkAudioClock();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    clearInterval(hiddenTimer);
  });
  let wallClock = Date.now();
  let audioClock = 0;
  let restarting = false;
  function checkAudioClock() {
    if (!audio || !audioReady) {
      return;
    }
    let wallElapsed = (Date.now() - wallClock) / 1e3;
    let audioElapsed = audio.currentTime - audioClock;
    wallClock = Date.now();
    audioClock = audio.currentTime;
    if (wallElapsed > 2 && wallElapsed - audioElapsed > 1.5) {
      restartAudio();
    }
  }
  async function restartAudio() {
    let context = audio;
    if (context && !restarting && context.state === "running") {
      restarting = true;
      try {
        await context.suspend();
        await context.resume();
      } finally {
        restarting = false;
        audioClock = context.currentTime;
        wallClock = Date.now();
      }
    }
  }
  let onDeviceChange = () => void restartAudio();
  navigator.mediaDevices?.addEventListener("devicechange", onDeviceChange);
  cleanups.push(() => {
    return navigator.mediaDevices?.removeEventListener("devicechange", onDeviceChange);
  });
  let padButtons = [];
  let padThrottle = false;
  let padBrake = false;
  let padClutch = false;
  function startFlareRpm() {
    return car.startFlare ?? Math.max(1500, 2.1 * car.idleRpm);
  }
  function launchRpm() {
    return car.launchRpm ?? 0;
  }
  function rpmInGear(gear = controls.gear) {
    return gear === 0
      ? 0
      : ((state.speed / car.wheelRadius) * car.gears[gear - 1] * car.finalDrive * 60) /
          (2 * Math.PI);
  }
  function toggleLaunch() {
    if (launchArmed) {
      launchArmed = false;
      launching = false;
      controls.launch = 0;
      return;
    }
    if (launchRpm() && !(state.speed > 1) && state.running) {
      launchArmed = true;
      launching = false;
      if (controls.gear === 0) {
        controls.gear = 1;
      }
    }
  }
  function updateControls(dt) {
    let throttleKey = keys.has("w") || keys.has("arrowup");
    let brakeKey = keys.has("s") || keys.has("arrowdown");
    if (throttleKey) {
      controls.throttle = Math.min(1, controls.throttle + dt / 0.18);
    } else {
      if (throttleHeld) {
        controls.throttle = Math.max(0, controls.throttle - dt / 0.2);
      }
    }
    throttleHeld = throttleKey || (throttleHeld && controls.throttle > 0);
    if (brakeKey) {
      controls.brake = Math.min(1, controls.brake + dt / 0.15);
    } else {
      if (brakeHeld) {
        controls.brake = Math.max(0, controls.brake - dt / 0.15);
      }
    }
    brakeHeld = brakeKey || (brakeHeld && controls.brake > 0);
    (function (padIndex) {
      let pad = navigator.getGamepads?.()[0];
      if (!pad) {
        return;
      }
      let isPressed = (index) => {
        return !!pad.buttons[index]?.pressed;
      };
      let rightTrigger = pad.buttons[7]?.value ?? 0;
      let leftTrigger = pad.buttons[6]?.value ?? 0;
      if (rightTrigger > 0.02 || padThrottle) {
        controls.throttle = rightTrigger;
        padThrottle = rightTrigger > 0.02;
      }
      if (leftTrigger > 0.02 || padBrake) {
        controls.brake = leftTrigger;
        padBrake = leftTrigger > 0.02;
      }
      if (isPressed(5) && !padButtons[5]) {
        shift(1);
      }
      if (isPressed(4) && !padButtons[4]) {
        shift(-1);
      }
      if (isPressed(0) && !padButtons[0]) {
        setIgnition(true);
        crankTimer = 3;
      }
      padClutch = !!isPressed(2);
      padButtons = pad.buttons.map((button) => button.pressed);
    })(0);
    if (crankTimer > 0) {
      crankTimer -= dt;
      controls.starter = true;
      if (state.running) {
        crankTimer = 0;
        controls.starter = false;
        flareTimer = startFlareRpm() ? 0.6 : 0;
      }
      if (crankTimer <= 0) {
        controls.starter = false;
      }
    }
    if (shiftDenied > 0) {
      shiftDenied -= dt;
    }
    if (flareTimer > 0) {
      flareTimer -= dt;
      if (state.rpm > startFlareRpm()) {
        flareTimer = 0;
      }
    }
    if (
      launchArmed &&
      (!launching &&
        controls.throttle > 0.5 &&
        state.clutch < 0.05 &&
        state.rpm > 0.8 * launchRpm() &&
        ((launching = true),
        (clutchPos = 0),
        (launchRpmSmooth = state.rpm),
        (launchRpmPrev = state.rpm),
        (launchTime = 0),
        (launchHookRpm = 0)),
      (controls.launch = launchRpm()),
      launching)
    ) {
      launchTime += dt;
      let gearRpm = rpmInGear();
      let rampRpm = Math.min(
        0.95 * car.redline,
        launchRpm() + Math.max(0.45 * gearRpm, 0.08 * car.redline * launchTime),
      );
      if (launchHookRpm === 0 && gearRpm > 0.9 * rampRpm) {
        launchHookRpm = rampRpm;
      }
      let holdRpm = launchHookRpm || rampRpm;
      let hooked = launchHookRpm > 0 && gearRpm > 0.97 * launchHookRpm;
      controls.launch = hooked ? 0 : holdRpm;
      let engageDuration = Math.max(0.35, gearbox(car).engage);
      let rpmDeficit =
        (holdRpm -
          (launchRpmSmooth = Math.min(
            state.rpm,
            launchRpmSmooth + (state.rpm - launchRpmSmooth) * Math.min(1, dt / 0.12),
          ))) /
        holdRpm;
      let rpmDropRate = Math.max(0, (launchRpmPrev - state.rpm) / holdRpm / dt);
      launchRpmPrev = state.rpm;
      clutchPos = Math.max(
        0.1,
        Math.min(
          1,
          clutchPos +
            (hooked
              ? 1 / engageDuration
              : Math.max(
                  -1 / 0.6,
                  Math.min(1 / engageDuration, 10 * (0.105 - rpmDeficit) - 0.6 * rpmDropRate),
                )) *
              dt,
        ),
      );
      if ((hooked && clutchPos >= 0.98) || 3.6 * state.speed > 70) {
        launchArmed = false;
        launching = false;
        controls.launch = 0;
      }
    }
    let launchButton = byId("launch");
    launchButton.hidden = !launchRpm();
    launchButton.classList.toggle("on", launchArmed);
    byId("launchlbl").textContent = launchArmed
      ? launching
        ? "go"
        : "launch ".concat(launchRpm())
      : "launch";
    let launchBlockedReason = state.running
      ? state.speed > 1
        ? "only from a standstill"
        : ""
      : "engine not running";
    launchButton.disabled = !launchArmed && launchBlockedReason !== "";
    launchButton.title =
      launchBlockedReason || "hold ".concat(launchRpm(), " rpm, throttle to go (L)");
    let engineState =
      state.running && controls.ignition
        ? "running"
        : controls.starter || crankTimer > 0
          ? "cranking"
          : !controls.ignition && state.rpm > 150
            ? "stopping"
            : "start";
    if (engineButton.dataset.state !== engineState) {
      engineButton.dataset.state = engineState;
      byId("enginelbl").textContent =
        engineState === "running"
          ? "stop"
          : engineState === "cranking"
            ? "cranking…"
            : engineState === "stopping"
              ? "stopping…"
              : "start";
      engineButton.title =
        engineState === "running"
          ? "stop the engine (Enter)"
          : "tap to start, hold to crank (Enter)";
    }
    let clutch = 1;
    if (keys.has(" ") || padClutch) {
      clutch = 0;
    }
    if (launchArmed && !launching) {
      clutch = 0;
    }
    let blipThrottle = 0;
    if (shiftTimer > 0 && ((shiftTimer -= dt), (clutch = 0), downshifting && controls.gear > 0)) {
      let gearRpm = rpmInGear();
      if (gearRpm < car.redline) {
        blipThrottle = Math.max(0, Math.min(1, (1.02 * gearRpm - state.rpm) / 800 + 0.15));
        if (Math.abs(state.rpm - gearRpm) < 0.03 * gearRpm) {
          shiftTimer = 0;
          engageTime = Math.min(0.12, gearbox(car).engage);
        }
      } else {
        downshifting = false;
      }
    }
    if (launching) {
      clutch = Math.min(clutch, clutchPos);
      clutchTarget = clutchPos;
    } else if (byId("autoclutch").checked && controls.gear > 0) {
      let engageRpm = 1.25 * car.idleRpm;
      let progress = Math.max(
        0,
        Math.min(
          1,
          (Math.max(state.rpm, rpmInGear()) - engageRpm) / (0.25 * (car.redline - engageRpm)),
        ),
      );
      let smoothProgress = progress * progress * (3 - 2 * progress);
      clutchTarget = smoothProgress;
      let engageDuration = engageTime;
      clutchPos += Math.max(-dt / 0.05, Math.min(dt / engageDuration, smoothProgress - clutchPos));
      clutch = Math.min(clutch, clutchPos);
    } else {
      clutchPos = clutch;
    }
    controls.clutch = clutch;
    if (
      shiftSettling &&
      shiftTimer <= 0 &&
      (clutchPos >= clutchTarget - 0.02 || state.speed < 1 || keys.has(" ") || padClutch)
    ) {
      shiftSettling = false;
    }
    if (controls.gear === 0) {
      shiftSettling = false;
    }
    let effectiveThrottle = shiftSettling
      ? blipThrottle
      : Math.max(controls.throttle, blipThrottle, flareTimer > 0 ? 0.55 : 0, launchArmed ? 1 : 0);
    let sentControls = { ...controls, throttle: effectiveThrottle };
    let serialized = JSON.stringify(sentControls);
    if (serialized !== lastControls && synthNode) {
      synthNode.port.postMessage({ type: "controls", controls: sentControls });
      lastControls = serialized;
    }
  }
  byId("launch").onclick = toggleLaunch;
  let throttleHeld = false;
  let brakeHeld = false;
  let synthNode = null;
  async function startAudio() {
    audio = new AudioContext({ latencyHint: "interactive" });
    let resumed = audio.resume(); // resolves once the context is running
    await audio.audioWorklet.addModule("./worklet.js");
    synthNode = new AudioWorkletNode(audio, "engine", { outputChannelCount: [2] });
    (analyser = audio.createAnalyser()).fftSize = 2048;
    analyser.smoothingTimeConstant = 0.6;
    spectrum = new Uint8Array(analyser.frequencyBinCount);
    wave = new Float32Array(analyser.fftSize);
    synthNode.connect(analyser);
    synthNode.port.onmessage = (message) => {
      if (message.data.type === "state") {
        state = message.data.state;
        for (let i = 0; i < 16; i++) {
          if (state.fired & (1 << i)) {
            flash[i] = 1;
          }
        }
        dash.onState(state, performance.now(), firing, car);
      }
    };
    (volumeNode = audio.createGain()).gain.value = volumeToGain(volume);
    synthNode.connect(volumeNode);
    volumeNode.connect(audio.destination);
    await resumed;
    sendParams();
    lastControls = "";
    wallClock = Date.now();
    audioClock = audio.currentTime;
  }
  let audio = null;
  let volumeNode = null;
  let recorder = null;
  let recordPending = false;
  let recordChunks = [];
  let recordStart = 0;
  let recordAudio = null;
  let RECORD_TYPES = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,opus",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  async function captureTab() {
    let mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.getDisplayMedia) {
      return null;
    }
    try {
      let stream = await mediaDevices.getDisplayMedia({
        video: { frameRate: 60, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "exclude",
        monitorTypeSurfaces: "exclude",
      });
      return stream.getVideoTracks()[0] ?? null;
    } catch (error) {
      return null;
    }
  }
  async function steadySize(track) {
    let win = window;
    if (!win.MediaStreamTrackProcessor || !win.MediaStreamTrackGenerator) {
      return track;
    }
    let generator = new win.MediaStreamTrackGenerator({ kind: "video" });
    let canvas = new OffscreenCanvas(2, 2);
    let ctx = canvas.getContext("2d", { alpha: false });
    let startedAt = performance.now();
    let sizeChangedAt = startedAt;
    let width = 0;
    let height = 0;
    let settled = false;
    return new Promise((resolve) => {
      let resizer = new TransformStream({
        transform(frame, controller) {
          let frameWidth = frame.displayWidth;
          let frameHeight = frame.displayHeight;
          let now = performance.now();
          if (!settled) {
            if (frameWidth !== width || frameHeight !== height) {
              width = frameWidth;
              height = frameHeight;
              sizeChangedAt = now;
            }
            if (now - sizeChangedAt < 500 && now - startedAt < 3e3) {
              return frame.close();
            }
            settled = true;
            canvas.width = width;
            canvas.height = height;
            resolve(generator);
          }
          if (frameWidth === width && frameHeight === height) {
            return controller.enqueue(frame);
          }
          let scale = Math.min(width / frameWidth, height / frameHeight);
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(
            frame,
            (width - frameWidth * scale) / 2,
            (height - frameHeight * scale) / 2,
            frameWidth * scale,
            frameHeight * scale,
          );
          controller.enqueue(new VideoFrame(canvas, { timestamp: frame.timestamp }));
          frame.close();
        },
        flush: () => resolve(generator),
      });
      new win.MediaStreamTrackProcessor({ track: track }).readable
        .pipeThrough(resizer)
        .pipeTo(generator.writable)
        .catch(() => resolve(generator));
    });
  }
  async function toggleRecording() {
    if (recorder) {
      recorder.stop();
      return;
    }
    if (recordPending || !audio || !synthNode || typeof MediaRecorder == "undefined") {
      return;
    }
    let mimeType = RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      return;
    }
    recordPending = true;
    byId("reclbl").textContent = "share tab…";
    let tabTrack = await captureTab();
    let sourceTrack =
      tabTrack != null ? tabTrack : byId("dash").captureStream(60).getVideoTracks()[0];
    let videoTrack = await steadySize(sourceTrack);
    recordPending = false;
    if (!audio || !synthNode || sourceTrack.readyState === "ended") {
      sourceTrack.stop();
      byId("reclbl").textContent = "record";
      return;
    }
    recordAudio = audio.createMediaStreamDestination();
    synthNode.connect(recordAudio);
    let stream = new MediaStream([videoTrack, ...recordAudio.stream.getAudioTracks()]);
    sourceTrack.onended = () => recorder?.stop();
    let mediaRecorder = new MediaRecorder(stream, {
      mimeType: mimeType,
      videoBitsPerSecond: 16e6,
      audioBitsPerSecond: 256e3,
    });
    recordChunks = [];
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size) {
        recordChunks.push(event.data);
      }
    };
    mediaRecorder.onstop = () => {
      let extension = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
      let blob = new Blob(recordChunks, { type: mimeType.split(";")[0] });
      let link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      let slug = car.name
        .replace(/\(.*$/, "")
        .trim()
        .replace(/[^a-z0-9]+/gi, "-")
        .toLowerCase();
      link.download = "revving-".concat(slug, ".").concat(extension);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1e4);
      for (let track of [sourceTrack, ...stream.getTracks()]) {
        track.stop();
      }
      if (synthNode) {
        synthNode.disconnect(recordAudio);
      }
      recordAudio = null;
      recorder = null;
      byId("record").classList.remove("on");
      byId("reclbl").textContent = "record";
    };
    mediaRecorder.start(1e3);
    recorder = mediaRecorder;
    recordStart = performance.now();
    byId("record").classList.add("on");
    byId("record").title = "recording "
      .concat(tabTrack ? "the tab" : "the dash only", " as ")
      .concat(mimeType, " (R to stop)");
  }
  byId("record").onclick = () => void toggleRecording();
  let volume = loadVolume();
  let volumeInput = byId("volume");
  volumeInput.value = String(volume);
  volumeInput.oninput = () => {
    volume = Number(volumeInput.value);
    saveVolume(volume);
    if (volumeNode && audio) {
      volumeNode.gain.setTargetAtTime(volumeToGain(volume), audio.currentTime, 0.02);
    }
  };
  let starting = false;
  async function begin() {
    if (audio) {
      if (audio.state !== "running") {
        audio.resume();
      }
      return;
    }
    if (!starting) {
      starting = true;
      await startAudio();
      audioReady = true;
      window.removeEventListener("keydown", onFirstKey, true);
      byId("overlay").remove();
      setIgnition(true);
      crankTimer = 3;
    }
  }
  let onFirstKey = (event) => {
    if (!(event.metaKey || event.ctrlKey || event.altKey)) {
      event.preventDefault();
      event.stopPropagation();
      begin();
    }
  };
  window.addEventListener("keydown", onFirstKey, true);
  cleanups.push(() => window.removeEventListener("keydown", onFirstKey, true));
  byId("overlay").onclick = () => void begin();
  let dash = new Dash(byId("dash"));
  let onResize = () => dash.resize();
  window.addEventListener("resize", onResize);
  cleanups.push(() => window.removeEventListener("resize", onResize));
  let analyser = null;
  let spectrum = null;
  let wave = null;
  let neutralPeakRpm = 0;
  let coachHtml = "";
  let drivingTime = 0;
  let lastFrame = performance.now();
  sendParams();
  requestAnimationFrame(function frame(timestamp) {
    if (disposed) {
      return;
    }
    let dt = Math.min(0.1, (timestamp - lastFrame) / 1e3);
    lastFrame = timestamp;
    for (let i = 0; i < 16; i++) {
      flash[i] = Math.max(0, flash[i] - dt / 0.12);
    }
    checkAudioClock();
    updateControls(dt);
    (function (elapsed) {
      let coach;
      if (analyser && spectrum) {
        analyser.getByteFrequencyData(spectrum);
      }
      if (analyser && wave) {
        analyser.getFloatTimeDomainData(wave);
      }
      dash.draw({
        cfg: car,
        induction: sound.induction,
        boostMax: sound.boost,
        state: state,
        ctl: { ...controls, launch: launchArmed ? launchRpm() : 0 },
        foot: controls.throttle,
        firing: firing,
        flash: flash,
        spectrum: spectrum,
        spectrumHz: analyser ? analyser.context.sampleRate / analyser.fftSize : 1,
        wave: wave,
        sampleRate: audio?.sampleRate ?? 48e3,
        denyFlash: shiftDenied,
        launch: launchArmed,
        tunnel: tunnel,
        dt: elapsed,
      });
      if (state.gear === 0) {
        neutralPeakRpm = Math.max(neutralPeakRpm, state.rpm);
      }
      coach = "";
      if (audioReady) {
        if (state.running || !(state.rpm > 150) || controls.ignition) {
          if (state.running || !(crankTimer <= 0) || controls.starter) {
            if (state.running) {
              if (controls.gear === 0 && neutralPeakRpm < 0.6 * car.redline) {
                coach = "hold <kbd>W</kbd> to rev it";
              } else {
                if (controls.gear === 0) {
                  coach = "<kbd>E</kbd> first gear, then hold <kbd>W</kbd>";
                } else {
                  if (!hasShiftedUp || state.speed < 8) {
                    coach = "<kbd>E</kbd> up &nbsp;<kbd>Q</kbd> down &nbsp;<kbd>S</kbd> brake";
                  } else {
                    if (drivingTime < 6) {
                      coach =
                        "<kbd>[</kbd><kbd>]</kbd> another engine &nbsp;<kbd>F</kbd> flyby &nbsp;<kbd>T</kbd> tunnel";
                    }
                  }
                }
              }
            } else {
              coach = "<i>cranking…</i>";
            }
          } else {
            coach = "<kbd>Enter</kbd> start the engine";
          }
        } else {
          coach = "<i>running down…</i>";
        }
      } else {
        coach = "";
      }
      if (hasShiftedUp && state.speed >= 8) {
        drivingTime += 1 / 60;
      }
      if (coach !== coachHtml) {
        coachHtml = coach;
        byId("coach").innerHTML = coach;
        byId("coach").dataset.pulse = coach.includes("hold <kbd>W") ? "1" : "0";
      }
      for (let hint of keyHints) {
        let hintKey = hint.dataset.k;
        if (
          keys.has(hintKey) ||
          (hintKey === "w" && controls.throttle > 0.05) ||
          (hintKey === "s" && controls.brake > 0.05) ||
          (hintKey === " " && keys.has(" "))
        ) {
          hint.dataset.down = "";
        } else {
          delete hint.dataset.down;
        }
      }
      let status = [];
      if (controls.ignition) {
        if (controls.starter) {
          status.push("cranking");
        } else {
          if (audioReady && !state.running && state.rpm < 100 && crankTimer <= 0) {
            status.push("stalled");
          }
        }
      } else {
        status.push("ignition off");
      }
      if (state.cut) {
        status.push("rev limiter");
      }
      if (shiftDenied > 0) {
        status.push("downshift refused - would over-rev");
      }
      if (state.scene === "flyby") {
        status.push(
          state.carX < 0
            ? "flyby - mic ".concat(Math.round(-state.carX), " m ahead")
            : "flyby - ".concat(Math.round(state.carX), " m past the mic (toggle Flyby to reset)"),
        );
      }
      if (state.scene === "oval") {
        status.push("oval - lap ".concat(state.lap + 1));
      }
      if (state.tc) {
        status.push("traction control");
      }
      if (state.wheelspin) {
        status.push("wheelspin");
      }
      if (
        Math.abs(state.slip) > 5 &&
        state.clutch > 0.02 &&
        controls.gear > 0 &&
        !state.wheelspin
      ) {
        status.push(
          "clutch slipping ".concat(Math.round((60 * state.slip) / (2 * Math.PI)), " rpm"),
        );
      }
      byId("status").textContent = status.join("  \xb7  ");
    })(dt);
    if (recorder) {
      let seconds = Math.floor((timestamp - recordStart) / 1e3);
      byId("reclbl").textContent = "rec "
        .concat(Math.floor(seconds / 60), ":")
        .concat(String(seconds % 60).padStart(2, "0"));
    }
    requestAnimationFrame(frame);
  });
  return () => {
    disposed = true;
    for (let cleanup of cleanups) {
      cleanup();
    }
    if (synthNode) {
      synthNode.disconnect();
    }
    if (!(audio == null)) {
      audio.close();
    }
  };
}
mount(document.querySelector(".root"));
