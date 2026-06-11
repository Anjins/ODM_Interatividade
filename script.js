const JAZZ_SCALE = ["C3","D3","Eb3","F3","G3","A3","Bb3","C4","D4","Eb4","F4","G4","A4","Bb4","C5"];

const INSTRUMENTS = [
  { name: "piano",       color: "#FE159C", octaveShift: 0,  shape: "pill",
    baseUrl: "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_grand_piano-mp3/",
    notes: ["C3","D3","E3","F3","G3","A3","B3","C4","D4","E4","F4","G4","A4","B4","C5"] },
  { name: "saxophone",   color: "#FBEA01", octaveShift: 0, legato: true,  shape: "rect",
    baseUrl: "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/tenor_sax-mp3/",
    notes: ["C3","D3","E3","F3","G3","A3","B3","C4","D4","E4","F4","G4","A4","B4","C5"] },
  { name: "double bass", color: "#0488C1", octaveShift: -1, shape: "cap",
    baseUrl: "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_bass-mp3/",
    notes: ["C2","D2","E2","F2","G2","A2","B2","C3","D3","E3","F3","G3","A3","B3","C4"] },
  { name: "trumpet",     color: "#E3261D", octaveShift: 0,  shape: "tab",
    baseUrl: "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/trumpet-mp3/",
    notes: ["C3","D3","E3","F3","G3","A3","B3","C4","D4","E4","F4","G4","A4","B4","C5"] },
  { name: "flute",       color: "#4DAD31", octaveShift: 0, legato: true, shape: "semi",
    baseUrl: "https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/flute-mp3/",
    notes: ["C4","D4","E4","F4","G4","A4","B4","C5","D5","E5","F5","G5","A5","B5","C6"] }
];

function getNote(yMid, imgH, shift) {
  const i = Math.round((yMid / imgH) * (JAZZ_SCALE.length - 1));
  const base = JAZZ_SCALE[Math.max(0, Math.min(i, JAZZ_SCALE.length - 1))];
  return shift === 0 ? base : base.replace(/(\d)/, o => String(Math.max(1, parseInt(o) + shift)));
}

function getNoteRowIndex(yMid, imgH) {
  return Math.round((yMid / imgH) * (JAZZ_SCALE.length - 1));
}

function buildSamplerUrls(baseUrl, notes) {
  const u = {};
  notes.forEach(n => { u[n] = baseUrl + n.replace("#", "s") + ".mp3"; });
  return u;
}

let allModules = [], imageSlots = [], samplers = [], activeTimeouts = [], samplersReady = false;

const addImageBtn   = document.getElementById("addImageBtn");
const fileInput     = document.getElementById("fileInput");
const playBtn       = document.getElementById("playBtn");
const stopBtn       = document.getElementById("stopBtn");
const clearBtn      = document.getElementById("clearBtn");
const exportBtn     = document.getElementById("exportBtn");
const densitySlider = document.getElementById("densitySlider");
const densityVal    = document.getElementById("densityVal");
const statusEl      = document.getElementById("status");
const statusDot     = document.getElementById("statusDot");
const outputCanvas  = document.getElementById("outputCanvas");
const oCtx          = outputCanvas.getContext("2d");
const imageListEl   = document.getElementById("imageList");
const legendEl      = document.getElementById("legend");
const legendBar     = document.getElementById("legendBar");
const emptyState    = document.getElementById("emptyState");
const compWrap      = document.getElementById("compositionWrap");
const compMeta      = document.getElementById("compMeta");

const processingCanvas = document.createElement("canvas");
const pCtx = processingCanvas.getContext("2d");

function setStatus(msg, state) {
  if (statusEl)  statusEl.textContent = msg;
  if (statusDot) statusDot.className = "status-dot" + (state ? " " + state : "");
}

let densityThreshold = 0.6;
densitySlider.addEventListener("input", () => {
  densityThreshold = parseFloat(densitySlider.value);
  densityVal.textContent = Math.round(densityThreshold * 100) + "%";
  rebuildComposition();
});

let loadedCount = 0;
samplers = INSTRUMENTS.map(inst => {
  return new Tone.Sampler({
    urls: buildSamplerUrls(inst.baseUrl, inst.notes),
    onload: () => { if (++loadedCount === INSTRUMENTS.length) { samplersReady = true; setStatus("ready", "ready"); } },
    onerror: () => { if (++loadedCount === INSTRUMENTS.length) { samplersReady = true; setStatus("ready", "ready"); } }
  }).toDestination();
});

addImageBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", async e => {
  const files = Array.from(e.target.files);
  if (!files.length) return;
  fileInput.value = "";
  for (const f of files) await loadImage(f);
  rebuildComposition();
});

async function loadImage(file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file), img = new Image();
    img.src = url;
    img.onload = async () => {
      const instrIndex = imageSlots.length % INSTRUMENTS.length;
      const inst = INSTRUMENTS[instrIndex];
      setStatus("scanning…", "loading");
      const mode = "type";
      const rawModules = await detectElements(img, inst, mode);
      imageSlots.push({ name: file.name, instrIndex, rawModules, mode, thumb: url });
      addImageChip(imageSlots.length - 1, file.name, inst, url, mode);
      resolve();
    };
  });
}

async function detectType(img, inst) {
  processingCanvas.width = img.width;
  processingCanvas.height = img.height;
  pCtx.filter = "grayscale(100%) contrast(200%) brightness(1.05)";
  pCtx.drawImage(img, 0, 0);
  pCtx.filter = "none";

  let words = [];
  try {
    const { data } = await Tesseract.recognize(processingCanvas, "eng", {
      tessedit_pageseg_mode: "3"
    });
    words = (data.words || []).filter(w => w.confidence > 30);
  } catch (e) { return []; }
  if (!words.length) return [];

  words.sort((a, b) => a.bbox.x0 - b.bbox.x0);

  const gap = img.width * 0.015;
  const deduped = [];
  for (const w of words) {
    const last = deduped[deduped.length - 1];
    if (last && Math.abs(w.bbox.x0 - last.bbox.x0) < gap) {
      last.bbox.x1 = Math.max(last.bbox.x1, w.bbox.x1);
      last.bbox.y0 = Math.min(last.bbox.y0, w.bbox.y0);
      last.bbox.y1 = Math.max(last.bbox.y1, w.bbox.y1);
      last.confidence = Math.max(last.confidence, w.confidence);
    } else {
      deduped.push({ ...w, bbox: { ...w.bbox } });
    }
  }

  const maxH = Math.max(...deduped.map(w => w.bbox.y1 - w.bbox.y0));

  return deduped.map(word => {
    const { x0, y0, x1, y1 } = word.bbox;
    const yMid = (y0 + y1) / 2;
    const wordH = y1 - y0;
    const ratio = wordH / maxH;
    let duration;
    if (ratio > 0.75) duration = "1n";
    else if (ratio > 0.5) duration = "2n";
    else if (ratio > 0.3) duration = "4n";
    else if (ratio > 0.15) duration = "8n";
    else duration = "16n";
    return {
      note: getNote(yMid, img.height, inst.octaveShift),
      duration,
      shape: (["pill","pill","cap","tab","semi"])[INSTRUMENTS.indexOf(inst)] || "rect",
      rowIndex: getNoteRowIndex(yMid, img.height),
      color: inst.color,
      instrumentIndex: INSTRUMENTS.indexOf(inst),
      instrumentName: inst.name,
      nx: x0 / img.width,
      source: "type"
    };
  });
}

function detectImage(img, inst) {
  const BANDS = 6;
  const MIN_RUN = 0.02;

  const scale = Math.min(1, 600 / Math.max(img.width, img.height));
  const sw = Math.round(img.width * scale), sh = Math.round(img.height * scale);
  processingCanvas.width = sw;
  processingCanvas.height = sh;
  pCtx.filter = "none";
  pCtx.drawImage(img, 0, 0, sw, sh);

  const { data } = pCtx.getImageData(0, 0, sw, sh);

  const lum = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const r = data[i*4], g = data[i*4+1], b = data[i*4+2];
    lum[i] = Math.round(((0.299*r + 0.587*g + 0.114*b) / 255) * (BANDS - 1));
  }

  const runs = [];
  for (let y = 0; y < sh; y++) {
    let runStart = 0, runBand = lum[y * sw];
    for (let x = 1; x <= sw; x++) {
      const cur = x < sw ? lum[y * sw + x] : -1;
      if (cur !== runBand) {
        const len = x - runStart;
        if (len / sw >= MIN_RUN) runs.push({ band: runBand, x0: runStart, x1: x, y });
        runStart = x; runBand = cur;
      }
    }
  }

  if (!runs.length) return [];

  const COL_BINS = 16;
  const grid = {};
  for (const r of runs) {
    const col = Math.floor((r.x0 / sw) * COL_BINS);
    const key = `${r.band}_${col}`;
    if (!grid[key]) grid[key] = { minY: r.y, maxY: r.y, x0: r.x0, x1: r.x1, count: 0, band: r.band, col };
    const g = grid[key];
    g.minY = Math.min(g.minY, r.y);
    g.maxY = Math.max(g.maxY, r.y);
    g.x0   = Math.min(g.x0, r.x0);
    g.x1   = Math.max(g.x1, r.x1);
    g.count++;
  }

  const MIN_SPAN = sh * 0.03;
  const cells = Object.values(grid).filter(g => (g.maxY - g.minY) >= MIN_SPAN);

  if (!cells.length) return [];

  cells.sort((a, b) => a.x0 - b.x0);

  const merged = [];
  for (const c of cells) {
    const prev = merged[merged.length - 1];
    if (prev && prev.band === c.band && Math.abs(prev.col - c.col) <= 1) {
      prev.x0 = Math.min(prev.x0, c.x0);
      prev.x1 = Math.max(prev.x1, c.x1);
      prev.minY = Math.min(prev.minY, c.minY);
      prev.maxY = Math.max(prev.maxY, c.maxY);
      prev.count += c.count;
    } else {
      merged.push({ ...c });
    }
  }

  return merged.map(c => {
    const origX0 = c.x0 / scale, origX1 = c.x1 / scale;
    const origY0 = c.minY / scale, origY1 = c.maxY / scale;
    const w = origX1 - origX0, h = origY1 - origY0;
    const yMid = origY0 + h / 2;
    const ratio = w / Math.max(h, 1);
    let duration;
    if (ratio > 5)        duration = "1n";
    else if (ratio > 2.5) duration = "2n";
    else if (ratio > 1)   duration = "4n";
    else if (ratio > 0.5) duration = "8n";
    else                  duration = "16n";
    return {
      note: getNote(yMid, img.height, inst.octaveShift),
      duration,
      shape: (["pill","pill","cap","tab","semi"])[INSTRUMENTS.indexOf(inst)] || "rect",
      rowIndex: getNoteRowIndex(yMid, img.height),
      color: inst.color,
      instrumentIndex: INSTRUMENTS.indexOf(inst),
      instrumentName: inst.name,
      nx: origX0 / img.width,
      source: "image"
    };
  });
}

async function detectElements(img, inst, mode) {
  if (mode === "type")  return await detectType(img, inst);
  if (mode === "image") return detectImage(img, inst);
  return [];
}

function clusterModules(modules, windowSize) {
  if (!modules.length) return [];
  const sorted = [...modules].sort((a, b) => a.nx - b.nx);
  const clusters = [];
  let group = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const sameInstrument = sorted[i].instrumentIndex === group[0].instrumentIndex;
    if (sameInstrument && sorted[i].nx - group[0].nx <= windowSize) {
      group.push(sorted[i]);
    } else {
      clusters.push(collapseGroup(group));
      group = [sorted[i]];
    }
  }
  clusters.push(collapseGroup(group));
  return clusters;
}

function collapseGroup(group) {
  if (group.length === 1) return group[0];
  const rowCounts = {};
  for (const m of group) rowCounts[m.rowIndex] = (rowCounts[m.rowIndex] || 0) + 1;
  const rowIndex = parseInt(Object.entries(rowCounts).sort((a, b) => b[1] - a[1])[0][0]);
  const ORDER = ["1n","2n","4n","8n","16n"];
  const duration = group.map(m => m.duration).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0];
  const rep = { ...group[0], rowIndex, duration };
  rep.shape = (["pill","pill","cap","tab","semi"])[rep.instrumentIndex] || "rect";
  const scaleNote = JAZZ_SCALE[Math.max(0, Math.min(rowIndex, JAZZ_SCALE.length - 1))];
  const shift = INSTRUMENTS[rep.instrumentIndex].octaveShift;
  rep.note = shift === 0 ? scaleNote
    : scaleNote.replace(/(\d)/, o => String(Math.max(1, parseInt(o) + shift)));
  return rep;
}

function rebuildComposition() {
  const raw = imageSlots.flatMap(s => s.rawModules);
  const windowSize = 0.01 + (1.0 - densityThreshold) * 0.11;
  allModules = clusterModules(raw, windowSize);
  drawOutputComposition();
  buildLegend();
  playBtn.disabled = allModules.length === 0;
  exportBtn.disabled = allModules.length === 0;
  compMeta.textContent = `${allModules.length} modules · ${imageSlots.length} image${imageSlots.length !== 1 ? "s" : ""}`;
  const has = allModules.length > 0;
  emptyState.style.display = has ? "none" : "flex";
  compWrap.style.display   = has ? "flex" : "none";
  legendBar.style.display  = has ? "flex" : "none";
  setStatus(has ? `${allModules.length} modules ready` : "ready", "ready");
}

const ROWS      = 15;
const SLOTS     = 48;
const OUT_W     = 1200;
const OUT_H     = 480;
const ROW_H     = Math.floor((OUT_H - 2) / ROWS);
const SLOT_W    = Math.floor((OUT_W - 2) / SLOTS);
const BLOCK_PAD = 2;
const DUR_SLOTS = { "1n": 8, "2n": 4, "4n": 2, "8n": 1, "16n": 1 };

function snapToGrid(modules) {
  const rowOccupied = Array.from({ length: ROWS }, () => []);
  const snapped = [];
  for (const m of modules) {
    const row  = Math.max(0, Math.min(ROWS - 1, m.rowIndex));
    const span = DUR_SLOTS[m.duration] || 1;
    let slot = Math.round(m.nx * (SLOTS - span));
    slot = Math.max(0, Math.min(SLOTS - span, slot));
    while (slot + span <= SLOTS && rowOccupied[row].some(([s, e]) => slot < e && slot + span > s)) {
      slot++;
    }
    if (slot + span > SLOTS) continue;
    rowOccupied[row].push([slot, slot + span]);
    const inst = INSTRUMENTS[m.instrumentIndex];
    snapped.push({ row, slotStart: slot, slotSpan: span, color: inst.color,
      shape: (["pill","pill","cap","tab","semi"])[m.instrumentIndex] || "rect",
      note: m.note, duration: m.duration, instrumentIndex: m.instrumentIndex });
  }
  return snapped;
}

function drawOutputComposition(hi = -1) {
  outputCanvas.width  = OUT_W;
  outputCanvas.height = OUT_H;
  oCtx.fillStyle = "#0a0a0a";
  oCtx.fillRect(0, 0, OUT_W, OUT_H);
  oCtx.strokeStyle = "#161616";
  oCtx.lineWidth = 1;
  for (let r = 0; r <= ROWS; r++) {
    const y = r * ROW_H;
    oCtx.beginPath(); oCtx.moveTo(0, y); oCtx.lineTo(OUT_W, y); oCtx.stroke();
  }
  const gridModules = snapToGrid(allModules);
  gridModules.forEach((g, i) => {
    const x = g.slotStart * SLOT_W + BLOCK_PAD;
    const y = g.row * ROW_H + BLOCK_PAD;
    const w = g.slotSpan * SLOT_W - BLOCK_PAD * 2;
    const h = ROW_H - BLOCK_PAD * 2;
    oCtx.globalAlpha = i === hi ? 1 : 0.88;
    oCtx.fillStyle = g.color;
    drawBlock(oCtx, x, y, w, h, g.shape);
    if (i === hi) {
      oCtx.globalAlpha = 1;
      oCtx.strokeStyle = "#fff";
      oCtx.lineWidth = 1.5;
      oCtx.beginPath();
      oCtx.rect(x - 1, y - 1, w + 2, h + 2);
      oCtx.stroke();
    }
  });
  oCtx.globalAlpha = 1;
  outputCanvas._gridModules = gridModules;
}

function drawBlock(ctx, x, y, w, h, shape) {
  const hr = h / 2;
  ctx.beginPath();
  if (shape === "pill")      roundRectSimple(ctx, x, y, w, h, hr);
  else if (shape === "semi") roundRectSimple(ctx, x, y, w, h, [hr, 0, 0, hr]);
  else if (shape === "tab")  roundRectSimple(ctx, x, y, w, h, [hr, 0, 0, 0]);
  else if (shape === "cap")  roundRectSimple(ctx, x, y, w, h, [0, 0, 0, hr]);
  else                       ctx.rect(x, y, w, h);
  ctx.fill();
}

function roundRectSimple(ctx, x, y, w, h, r) {
  const [tl, tr, br, bl] = Array.isArray(r)
    ? r.map(v => Math.min(v, w / 2, h / 2))
    : [r, r, r, r].map(v => Math.min(v, w / 2, h / 2));
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y); ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br); ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h); ctx.arcTo(x, y + h, x, y + h - bl, y + h - bl >= y ? bl : 0);
  ctx.lineTo(x, y + tl); ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

function addImageChip(index, name, inst, thumbUrl, mode) {
  const chip = document.createElement("div");
  chip.className = "image-chip";
  chip.dataset.index = index;
  chip.innerHTML = `
    <div class="chip-bar" style="background:${inst.color}"></div>
    <img class="chip-thumb" src="${thumbUrl}" />
    <div class="chip-info">
      <div class="chip-name">${name}</div>
      <div class="chip-instr">${inst.name}</div>
    </div>
    <div class="chip-mode-group">
      <button class="chip-mode ${mode==='type' ?'active':''}" data-index="${index}" data-mode="type">type</button>
      <button class="chip-mode ${mode==='image'?'active':''}" data-index="${index}" data-mode="image">image</button>
    </div>
    <button class="chip-remove" data-index="${index}">✕</button>`;

  chip.querySelectorAll(".chip-mode").forEach(btn => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.dataset.index);
      const newMode = btn.dataset.mode;
      const slot = imageSlots[idx];
      if (slot.mode === newMode) return;
      slot.mode = newMode;
      chip.querySelectorAll(".chip-mode").forEach(b => b.classList.toggle("active", b.dataset.mode === newMode));
      setStatus("re-scanning…", "loading");
      const im = new Image(); im.src = slot.thumb;
      im.onload = async () => {
        slot.rawModules = await detectElements(im, INSTRUMENTS[slot.instrIndex], newMode);
        rebuildComposition();
      };
    });
  });

  chip.querySelector(".chip-remove").addEventListener("click", e => {
    e.stopPropagation(); removeImage(index);
  });
  imageListEl.appendChild(chip);
}

function removeImage(index) {
  imageSlots.splice(index, 1);
  imageSlots.forEach((slot, i) => {
    slot.instrIndex = i % INSTRUMENTS.length;
    const inst = INSTRUMENTS[slot.instrIndex];
    slot.rawModules.forEach(m => {
      m.color = inst.color;
      m.instrumentIndex = slot.instrIndex;
      m.instrumentName = inst.name;
    });
  });
  imageListEl.innerHTML = "";
  imageSlots.forEach((slot, i) => addImageChip(i, slot.name, INSTRUMENTS[slot.instrIndex], slot.thumb, slot.mode));
  rebuildComposition();
}

clearBtn.addEventListener("click", () => {
  stopPlayback();
  imageSlots = []; allModules = [];
  imageListEl.innerHTML = ""; legendEl.innerHTML = "";
  oCtx.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
  playBtn.disabled = true;
  exportBtn.disabled = true;
  emptyState.style.display = "flex";
  compWrap.style.display = "none";
  legendBar.style.display = "none";
  setStatus("ready", "ready");
});

function buildLegend() {
  const used = [...new Set(allModules.map(m => m.instrumentIndex))];
  const instrHTML = used.map(i => {
    const inst = INSTRUMENTS[i];
    return `<div class="legend-item">
      <canvas data-inst="${i}" width="40" height="14" style="flex-shrink:0"></canvas>
      <span>${inst.name}</span>
    </div>`;
  }).join("");
  const durs = [
    { d: "1n", label: "whole" }, { d: "2n", label: "half" },
    { d: "4n", label: "quarter" }, { d: "8n", label: "eighth" }
  ];
  const durHTML = durs.map(({ d, label }) => {
    const slots = DUR_SLOTS[d] || 1, maxSlots = DUR_SLOTS["1n"];
    const w = Math.round((slots / maxSlots) * 36);
    return `<div class="legend-item">
      <div class="legend-dur-bar" style="width:${w}px"></div>
      <span>${label}</span>
    </div>`;
  }).join("");
  legendEl.innerHTML = `
    <div class="legend-group"><div class="legend-title">instrument</div>${instrHTML}</div>
    <div class="legend-group"><div class="legend-title">duration</div>${durHTML}</div>`;
  legendEl.querySelectorAll("canvas[data-inst]").forEach(c => {
    const inst = INSTRUMENTS[parseInt(c.dataset.inst)];
    const lCtx = c.getContext("2d");
    lCtx.fillStyle = inst.color;
    drawBlock(lCtx, 1, 1, 38, 12, "rect");
  });
}

async function startPlayback() {
  await Tone.start(); stopPlayback();
  const reverb = new Tone.Reverb({ decay: 2.5, wet: 0.22 });
  const comp   = new Tone.Compressor({ threshold: -20, ratio: 4, attack: 0.04, release: 0.25 });
  await reverb.generate(); reverb.connect(comp); comp.toDestination();
  samplers.forEach(s => { s.disconnect(); s.connect(reverb); });
  let time = Tone.now() + 0.3;
  const SWING = 0.03;
  allModules.forEach((m, i) => {
    const inst = INSTRUMENTS[m.instrumentIndex];
    const ds = Tone.Time(m.duration).toSeconds(), nt = time + (i % 2 === 1 ? SWING : 0);
    const playDur = inst.legato ? ds * 0.8 * 1.35 : m.duration;
    try { samplers[m.instrumentIndex].triggerAttackRelease(m.note, playDur, nt); } catch (e) {}
    const delay = Math.max(0, (nt - Tone.now()) * 1000);
    activeTimeouts.push(setTimeout(() => drawOutputComposition(i), delay));
    activeTimeouts.push(setTimeout(() => drawOutputComposition(-1), delay + ds * 700));
    time += ds * 0.8;
  });
  stopBtn.disabled = false; playBtn.disabled = true;
  setStatus("playing…", "playing");
  const t = setTimeout(() => {
    setStatus(`${allModules.length} modules ready`, "ready");
    playBtn.disabled = false; stopBtn.disabled = true;
    drawOutputComposition(-1);
  }, (time - Tone.now()) * 1000 + 800);
  activeTimeouts.push(t);
}

function stopPlayback() {
  activeTimeouts.forEach(clearTimeout); activeTimeouts = [];
  Tone.Transport.stop(); Tone.Transport.cancel();
  playBtn.disabled = allModules.length === 0; stopBtn.disabled = true;
  if (allModules.length > 0) {
    drawOutputComposition(-1);
    setStatus(`${allModules.length} modules ready`, "ready");
  }
}

playBtn.addEventListener("click", startPlayback);
stopBtn.addEventListener("click", stopPlayback);

exportBtn.addEventListener("click", exportVideo);

async function exportVideo() {
  if (!allModules.length) return;
  await Tone.start();
  exportBtn.disabled = true;
  playBtn.disabled = true;
  setStatus("recording…", "playing");
  const audioCtx  = Tone.getContext().rawContext;
  const audioDest = audioCtx.createMediaStreamDestination();
  const reverb = new Tone.Reverb({ decay: 2.5, wet: 0.22 });
  const comp   = new Tone.Compressor({ threshold: -20, ratio: 4, attack: 0.04, release: 0.25 });
  await reverb.generate();
  reverb.connect(comp); comp.toDestination(); comp.connect(audioDest);
  samplers.forEach(s => { s.disconnect(); s.connect(reverb); });
  const canvasStream = outputCanvas.captureStream(30);
  audioDest.stream.getAudioTracks().forEach(t => canvasStream.addTrack(t));
  const mimeType = ["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"]
    .find(m => MediaRecorder.isTypeSupported(m)) || "video/webm";
  const recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 4_000_000 });
  const chunks = [];
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.start(100);
  let time = Tone.now() + 0.3;
  const recTimeouts = [];
  allModules.forEach((m, i) => {
    const inst = INSTRUMENTS[m.instrumentIndex];
    const ds = Tone.Time(m.duration).toSeconds(), nt = time + (i % 2 === 1 ? 0.03 : 0);
    const playDur = inst.legato ? ds * 0.8 * 1.35 : m.duration;
    try { samplers[m.instrumentIndex].triggerAttackRelease(m.note, playDur, nt); } catch (e) {}
    const delay = Math.max(0, (nt - Tone.now()) * 1000);
    recTimeouts.push(setTimeout(() => drawOutputComposition(i), delay));
    recTimeouts.push(setTimeout(() => drawOutputComposition(-1), delay + ds * 700));
    time += ds * 0.8;
  });
  setTimeout(() => {
    recTimeouts.forEach(clearTimeout);
    recorder.stop(); drawOutputComposition(-1);
  }, (time - Tone.now()) * 1000 + 1200);
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: mimeType });
    const url  = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "typo-jazz.webm"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    exportBtn.disabled = allModules.length === 0;
    playBtn.disabled   = allModules.length === 0;
    setStatus(`${allModules.length} modules ready`, "ready");
  };
}