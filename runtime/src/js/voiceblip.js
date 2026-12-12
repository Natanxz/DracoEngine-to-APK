// Procedural Web Audio API character voice blip synthesizer.
// Zero external audio assets required; unlocks cleanly on first user gesture.

export var VOICE_PRESETS = [
  { id: "off", label: "Off (Silent)", freq: 0, type: "sine", dur: 0.035 },
  { id: "soft", label: "Soft (Gentle)", freq: 440, type: "sine", dur: 0.038 },
  { id: "mid", label: "Mid (Balanced)", freq: 340, type: "triangle", dur: 0.04 },
  { id: "deep", label: "Deep (Low)", freq: 185, type: "triangle", dur: 0.045 },
  { id: "high", label: "High (Bright)", freq: 620, type: "sine", dur: 0.032 },
  { id: "robot", label: "Synth (Square)", freq: 290, type: "square", dur: 0.03 },
  { id: "typewriter", label: "Typewriter Click", freq: 920, type: "sawtooth", dur: 0.016 }
];

var audioCtx = null;
var lastBlipAt = 0;

function getCtx() {
  if (audioCtx) {
    if (audioCtx.state === "suspended") {
      try { audioCtx.resume().catch(function () {}); } catch (e) {}
    }
    return audioCtx;
  }
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    return audioCtx;
  } catch (e) {
    return null;
  }
}

export function voicePresetById(id) {
  for (var i = 0; i < VOICE_PRESETS.length; i++) {
    if (VOICE_PRESETS[i].id === id) return VOICE_PRESETS[i];
  }
  return VOICE_PRESETS[0];
}

export function playVoiceBlip(presetId, volume, charCode) {
  if (!presetId || presetId === "off") return;
  var vol = Math.max(0, Math.min(1, Number(volume != null ? volume : 0.45)));
  if (vol <= 0.01) return;
  var nowMs = Date.now();
  if (nowMs - lastBlipAt < 42) return;
  lastBlipAt = nowMs;

  var preset = voicePresetById(presetId);
  if (!preset || !preset.freq) return;
  var ctx = getCtx();
  if (!ctx) return;

  try {
    var t0 = ctx.currentTime;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = preset.type || "sine";

    // Subtle deterministic pitch variation based on character code for natural cadence
    var jitter = 1;
    if (typeof charCode === "number" && charCode > 0) {
      jitter = 0.93 + ((charCode % 11) * 0.014);
    } else {
      jitter = 0.95 + Math.random() * 0.1;
    }
    var baseFreq = preset.freq * jitter;
    osc.frequency.setValueAtTime(baseFreq, t0);
    if (preset.id === "typewriter") {
      osc.frequency.exponentialRampToValueAtTime(160, t0 + preset.dur);
    } else {
      osc.frequency.exponentialRampToValueAtTime(Math.max(80, baseFreq * 0.88), t0 + preset.dur);
    }

    var peak = (preset.type === "square" || preset.type === "sawtooth") ? vol * 0.09 : vol * 0.18;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + preset.dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + preset.dur + 0.01);
  } catch (e) {}
}
