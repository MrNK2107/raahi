// Browser voice I/O: speech recognition (Web Speech API), speech synthesis,
// audio cues and a live mic level meter. No API keys needed.

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export const recognitionSupported = Boolean(Recognition);

export class Listener {
  constructor({ lang = 'en-IN', track = null, onInterim = () => {}, onFinal = () => {}, onState = () => {}, onError = () => {} } = {}) {
    this.lang = lang;
    this.track = track; // optional MediaStreamTrack to recognise instead of the default mic
    this.handlers = { onInterim, onFinal, onState, onError };
    this.wanted = false;
    this.suspended = false;
    this.rec = null;
    this.state = 'off';
  }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.handlers.onState(state);
  }

  _build() {
    const rec = new Recognition();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => this._setState(this.suspended ? 'suspended' : 'listening');
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.handlers.onFinal(r[0].transcript.trim(), r[0].confidence);
        else interim += r[0].transcript;
      }
      this.handlers.onInterim(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.wanted = false;
      this.handlers.onError(e.error);
    };
    rec.onend = () => {
      this.rec = null;
      if (this.wanted && !this.suspended) {
        setTimeout(() => this._open(), 150);
      } else {
        this._setState(this.wanted ? 'suspended' : 'off');
      }
    };
    return rec;
  }

  _open() {
    if (!recognitionSupported || this.rec || !this.wanted || this.suspended) return;
    try {
      this.rec = this._build();
      if (this.track) {
        try { this.rec.start(this.track); } catch { this.rec.start(); }
      } else {
        this.rec.start();
      }
    } catch (err) {
      this.rec = null;
      this.handlers.onError(String(err));
    }
  }

  start() {
    this.wanted = true;
    this.suspended = false;
    this._open();
    if (!recognitionSupported) this._setState('listening');
  }

  stop() {
    this.wanted = false;
    this.rec?.abort();
    this._setState('off');
  }

  /** Pause while Raahi itself is speaking, so it does not transcribe its own voice. */
  suspend() {
    if (!this.wanted) return;
    this.suspended = true;
    this.rec?.abort();
    this._setState('suspended');
  }

  resume() {
    if (!this.wanted) return;
    this.suspended = false;
    this._setState('listening');
    this._open();
  }

  setLang(lang) {
    this.lang = lang;
    if (this.rec) this.rec.abort();
  }
}

// ---------- speech synthesis ----------
let voicesReady = null;
function loadVoices() {
  if (!('speechSynthesis' in globalThis)) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const got = speechSynthesis.getVoices();
    if (got.length) return resolve(got);
    speechSynthesis.onvoiceschanged = () => resolve(speechSynthesis.getVoices());
    setTimeout(() => resolve(speechSynthesis.getVoices()), 1500);
  });
  return voicesReady;
}

function pickVoice(voices, lang) {
  const base = lang.split('-')[0];
  return (
    voices.find((v) => v.lang === lang && /google/i.test(v.name)) ||
    voices.find((v) => v.lang === lang) ||
    // No Indian-English voice installed: the Hindi voice reads English and Hinglish with an Indian accent.
    (lang === 'en-IN' ? voices.find((v) => v.lang === 'hi-IN' && /google/i.test(v.name)) : null) ||
    voices.find((v) => v.lang.startsWith(base) && /google/i.test(v.name)) ||
    voices.find((v) => v.lang.startsWith(base)) ||
    (base === 'en' ? null : voices.find((v) => v.lang === 'en-IN')) ||
    null
  );
}

export class Speaker {
  constructor({ onStart = () => {}, onEnd = () => {} } = {}) {
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.rate = 1;
    this.muted = false;
    this.speaking = false;
  }

  cancel() {
    if ('speechSynthesis' in globalThis) speechSynthesis.cancel();
  }

  async say(text, lang = 'en-IN') {
    if (!text || this.muted || !('speechSynthesis' in globalThis)) return;
    const voices = await loadVoices();
    this.cancel();
    // Read symbols as words.
    const spoken = String(text).replace(/\s*\+\s*/g, ' plus ').replace(/\s*=\s*/g, ' equals ');
    const chunks = spoken.match(/[^.?!।]+[.?!।]?/g) || [spoken];
    this.speaking = true;
    this.onStart();
    try {
      for (const chunk of chunks) {
        if (!chunk.trim()) continue;
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(chunk.trim());
          const detected = /[ऀ-ॿ]/.test(chunk) ? 'hi-IN' : /[஀-௿]/.test(chunk) ? 'ta-IN' : lang;
          u.lang = detected;
          const v = pickVoice(voices, detected);
          if (v) u.voice = v;
          u.rate = this.rate;
          u.onend = resolve;
          u.onerror = resolve;
          speechSynthesis.speak(u);
          // Chrome sometimes never fires onend for long text; guard with a timeout.
          setTimeout(resolve, 1500 + chunk.length * 110);
        });
        if (!this.speaking) break;
      }
    } finally {
      this.speaking = false;
      this.onEnd();
    }
  }

  stop() {
    this.speaking = false;
    this.cancel();
  }
}

// ---------- audio cues (earcons) ----------
let ctx = null;
function audio() {
  if (!ctx) ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freqs, { dur = 0.09, gap = 0.02, type = 'sine', vol = 0.12 } = {}) {
  try {
    const ac = audio();
    let t = ac.currentTime;
    for (const f of freqs) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
      t += dur + gap;
    }
  } catch {
    /* audio not available */
  }
}

export const cue = {
  listenOn: () => tone([523, 784]),
  listenOff: () => tone([784, 523]),
  command: () => tone([880, 1175], { dur: 0.06 }),
  written: () => tone([1320], { dur: 0.04, vol: 0.05 }),
  error: () => tone([220, 196], { type: 'triangle', dur: 0.14 }),
  submit: () => tone([523, 659, 784, 1047], { dur: 0.11 }),
};

// ---------- audio-track mode ----------
// Builds mic -> mixer -> MediaStreamTrack. Recognition reads that track, and the
// mixer also accepts injected audio clips (used to record the scripted demo video
// with real recognition of real audio).
export async function buildInputTrack() {
  const ac = audio();
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mix = ac.createGain();
  ac.createMediaStreamSource(mic).connect(mix);
  const dest = ac.createMediaStreamDestination();
  mix.connect(dest);
  return {
    track: dest.stream.getAudioTracks()[0],
    async inject(url) {
      const buf = await ac.decodeAudioData(await (await fetch(url)).arrayBuffer());
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(mix);
      src.connect(ac.destination);
      await new Promise((resolve) => { src.onended = resolve; src.start(); });
    },
  };
}

// ---------- mic level meter ----------
export async function micLevel(onLevel, existing = null) {
  if (!existing && !navigator.mediaDevices?.getUserMedia) return () => {};
  const stream = existing || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const ac = audio();
  const src = ac.createMediaStreamSource(stream);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 512;
  src.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let raf = 0;
  const loop = () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
    raf = requestAnimationFrame(loop);
  };
  loop();
  return () => {
    cancelAnimationFrame(raf);
    if (!existing) stream.getTracks().forEach((t) => t.stop());
  };
}
