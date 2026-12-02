// RipplesAudioAnalysis - owns audio playback (mp3 loop) + analysis (level, low/mid/high bands, beat).
// @inputs: the two mp3 AudioTrackAssets, an AudioComponent, optional microphone asset.
// Must not: draw anything or know about anchors. Visuals read level/bands/beat from here.
// Three peer sources, chosen with the "Audio Source" dropdown (can be changed live in the inspector):
//   Love And Loss mp3 | Room mp3 | Microphone. Exactly one is played/analysed; there is NO silent fallback between them.
// If the chosen source delivers no samples the level stays at 0, `source` reads "none" and a warning is logged.
import Event from "SpectaclesInteractionKit.lspkg/Utils/Event"
import { AutoRange } from "./RipplesAutoRange"

@component
export class RipplesAudioAnalysis extends BaseScriptComponent {
  @ui.label('<span style="color: #60A5FA;">RipplesAudioAnalysis - plays the loop and analyses it</span>')
  @ui.separator

  @ui.group_start("References")
  @input
  @hint("AudioComponent that plays the mp3 loop.")
  audio!: AudioComponent

  @input
  @hint("Default loop: HHD_LoveAndLoss_Mix_01.mp3")
  loveAndLoss!: AudioTrackAsset

  @input
  @hint("Alternate loop: HHD_Room_Mix_01.mp3")
  room!: AudioTrackAsset

  @input
  @allowUndefined
  @hint("Microphone Audio asset (needed for the Microphone source; may not work in every preview).")
  micAsset: AudioTrackAsset
  @ui.group_end

  @ui.separator
  @ui.group_start("Settings")
  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Love And Loss (mp3)", "loveAndLoss"), new ComboBoxItem("Room (mp3)", "room"), new ComboBoxItem("Microphone", "mic")]))
  @hint("Which input drives the ripples. Change it while the preview runs to test each one.")
  audioSource: string = "mic"

  @input
  @widget(new SliderWidget(0.2, 3, 0.05))
  @hint("Gain applied to the measured level before it drives visuals.")
  levelGain: number = 1.2

  @input
  @widget(new SliderWidget(1.1, 3, 0.05))
  @hint("A beat fires when low-band energy exceeds its running average by this factor.")
  beatThreshold: number = 1.45

  @input
  @hint("Auto Range (on): each of the 8 frequency bands adjusts itself to the last few seconds of sound, and the strongest moments of quiet sound reach lower than those of loud sound. Off: the fixed Band Floor and Band Gain below. Can be switched while the preview runs.")
  autoRange: boolean = true

  @input
  @widget(new SliderWidget(0, 0.8, 0.01))
  @hint("Band Floor (only with Auto Range off): everything below this raw value counts as 0.")
  bandFloor: number = 0.3

  @input
  @widget(new SliderWidget(0.5, 3, 0.05))
  @hint("Band Gain (only with Auto Range off): multiplier on the 8 frequency bands after the floor is removed (result is clamped to 0..1).")
  bandGain: number = 1.3
  @ui.group_end

  // ---- exposed state (read by visuals and by tests) ----
  /** Number of mel bands (low to high frequency). */
  readonly numMel = 8
  /** 0..1 per band, low (index 0) to high (index 7): mel spectrogram, auto range (or floor/gain), instant attack and quick release. */
  bands: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
  level = 0
  low = 0
  mid = 0
  high = 0
  beatCount = 0
  lastBeatTime = -10
  beatStrength = 0 // 0..1 strength of the most recent beat
  beatPulse = 0 // 0..1 smooth envelope for shaders: jumps up on each beat, eases back to 0 over ~0.35 s
  source: string = "none" // "loveAndLoss" | "room" | "mic" | "none" (chosen source delivering no samples)
  readonly onBeat = new Event<number>()

  private frame = new Float32Array(1024)
  private provider: AudioTrackProvider | null = null
  private avgLow = 0.0001
  private t = 0
  private micProvider: MicrophoneAudioProvider | null = null
  private activeSource = ""
  private warnedNoSamples = false
  private noSampleTime = 0
  private recoverTime = 0
  private lastMicLog = -10
  private heldLvl = 0
  private heldLo = 0
  private heldMi = 0
  private heldHi = 0

  // ---- mel spectrogram (ported from Audio Analyzer Helper v2.1.0, same maths: dB, -50..0 dB -> 0..1) ----
  private mel: MelSpectrogram | null = null
  private melBuf: Float32Array | null = null
  private melRate = 0
  private melFrameSize = 512
  melRaw = new Float32Array(8) // raw 0..1 mel bands before floor/gain
  private lastShape = new vec3(0, 1, 1)
  private melDb = new Float32Array(8) // mel bands in dB before any clipping (what the auto range works from)
  private haveDb = false
  private ranger = new AutoRange()
  private rangedSource = ""
  private readonly sumAxis = new vec3(1, 0, 0)

  // ---- short history of the bands so a rung can show the audio from a moment ago (music travelling outwards) ----
  private readonly histLen = 96 // ~1.5 s at 60 fps
  private histT = new Float32Array(96)
  private histB = new Float32Array(96 * 8)
  private histHead = -1 // index of the newest entry
  private histCount = 0

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.startAudio())
    this.createEvent("UpdateEvent").bind(() => this.update())
  }

  private startAudio() {
    const choice = this.audioSource
    if (choice !== this.activeSource) {
      print("[RipplesAudioAnalysis] t=" + this.t.toFixed(1) + "s source change: '" + this.activeSource + "' -> '" + choice + "'")
    }
    this.activeSource = choice
    this.warnedNoSamples = false
    this.noSampleTime = 0
    this.recoverTime = 0
    try {
      if (this.audio.isPlaying()) this.audio.stop(true)
    } catch (e) {} // first call at startup: the player is not enabled yet
    if (this.micProvider) {
      try {
        this.micProvider.stop()
      } catch (e) {}
      this.micProvider = null
    }
    this.provider = null
    if (choice === "mic") {
      if (!this.micAsset) {
        print("[RipplesAudioAnalysis] Microphone source chosen but the Mic Asset input is empty. Assign a Microphone Audio asset.")
      } else {
        this.micProvider = this.micAsset.control as MicrophoneAudioProvider
        this.micProvider.start()
        // size the frame buffer from the provider; a too-small buffer can make getAudioFrame return 0 samples
        const mp = this.micProvider as any
        const maxF = typeof mp.maxFrameSize === "number" ? mp.maxFrameSize : 0
        if (maxF > this.frame.length) this.frame = new Float32Array(maxF)
        print("[RipplesAudioAnalysis] mic started: sampleRate " + mp.sampleRate + " maxFrameSize " + maxF + " buffer " + this.frame.length)
      }
    } else {
      const track = choice === "room" ? this.room : this.loveAndLoss
      if (this.playLoop(track)) {
        this.provider = track ? track.control : null
        this.setupFileProvider()
      }
    }
    this.bands.fill(0)
    if (choice !== this.rangedSource) {
      // a restart of the same source keeps what has been learned
      this.rangedSource = choice
      this.ranger.reset()
      this.haveDb = false
    }
    print("[RipplesAudioAnalysis] source = " + choice)
  }

  /**
   * Start looping a track. Returns false if it cannot play (e.g. "AudioTrack is empty" when the file is briefly
   * unavailable). The error must not escape: when it did, no further retry ran and the ripples got no more audio.
   */
  private playLoop(track: AudioTrackAsset): boolean {
    try {
      this.audio.audioTrack = track
      this.audio.volume = 1
      this.audio.play(-1)
      return true
    } catch (e) {
      print("[RipplesAudioAnalysis] could not play the loop, will retry: " + e)
      return false
    }
  }

  /** Switch source at runtime: "loveAndLoss" | "room" | "mic" (also useful for tests). */
  setSource(choice: string) {
    print("[RipplesAudioAnalysis] setSource('" + choice + "') requested")
    this.audioSource = choice
    this.startAudio()
  }

  /** File (mp3) tracks are read with getAudioBuffer and a playhead synced to the AudioComponent, so analysis loops with playback. */
  private setupFileProvider() {
    const p = this.provider as any
    if (!p) return
    try {
      p.loops = -1
      const maxF = typeof p.maxFrameSize === "number" ? p.maxFrameSize : 0
      if (maxF > this.frame.length) this.frame = new Float32Array(maxF)
    } catch (e) {}
  }

  private readFrame(p: AudioTrackProvider | null): number {
    if (!p) return 0
    let shape: vec3
    try {
      if (p === this.micProvider) {
        shape = (p as any).getAudioFrame(this.frame)
      } else {
        if (!this.audio.isPlaying()) return 0
        const pp = p as any
        pp.position = this.audio.position
        const rate = typeof pp.sampleRate === "number" && pp.sampleRate > 0 ? pp.sampleRate : 44100
        const want = Math.min(this.frame.length, Math.max(1, Math.round(getDeltaTime() * rate)))
        shape = pp.getAudioBuffer(this.frame, want)
      }
    } catch (e) {
      return 0
    }
    if (shape) this.lastShape = shape
    if (p === this.micProvider && this.t - this.lastMicLog > 1) {
      this.lastMicLog = this.t
      print("[RipplesAudioAnalysis] mic getAudioFrame shape = " + (shape ? shape.x + "," + shape.y + "," + shape.z : "null") + " frame[0..2] = " + this.frame[0] + "," + this.frame[1] + "," + this.frame[2])
    }
    return shape ? Math.min(this.frame.length, Math.max(0, Math.floor(shape.x))) : 0
  }

  private buildMel(rate: number) {
    this.melRate = rate
    // a frame must fit inside one update's worth of samples: 512 at 32 kHz and above, 256 below (e.g. microphone)
    this.melFrameSize = rate >= 32000 ? 512 : 256
    try {
      this.mel = MachineLearning.createMelSpectrogramBuilder()
        .setSampleRate(rate)
        .setNumMel(this.numMel)
        .setFrameSize(this.melFrameSize)
        .setHopSize(this.melFrameSize / 4)
        .setFFTSize(this.melFrameSize * 4)
        .setMinFreq(0)
        .setMaxFreq(Math.min(12000, rate / 2))
        .build()
      this.melBuf = new Float32Array(Math.max(this.mel.maxTensorSize, 1024))
    } catch (e) {
      print("[RipplesAudioAnalysis] mel spectrogram unavailable: " + e)
      this.mel = null
      this.melBuf = null
    }
  }

  /** Run the mel spectrogram on this frame's `n` samples. Leaves melRaw untouched if it cannot (too few samples, no mel). */
  private analyseBands(n: number, rate: number) {
    if (!this.mel || this.melRate !== rate) this.buildMel(rate)
    const mel = this.mel
    const buf = this.melBuf
    if (!mel || !buf || n < this.melFrameSize) return
    try {
      const shape = mel.process(this.frame, new vec3(n, 1, 1), buf)
      if (shape.x !== this.numMel || shape.y < 1) return
      const data = new Float32Array(buf.buffer, 0, shape.x * shape.y)
      TensorMath.powerToDb(data, 80, data)
      for (let b = 0; b < this.numMel; b++) {
        let sum = 0
        for (let f = 0; f < shape.y; f++) sum += data[f * shape.x + b]
        this.melDb[b] = sum / shape.y
      }
      this.haveDb = true
      TensorMath.clamp(data, -50, 0, data)
      TensorMath.addScalar(data, 50, data)
      TensorMath.mulScalar(data, 1 / 50, data)
      TensorMath.sum(data, shape, this.sumAxis, this.melRaw) // keeps x (the bands), sums the frames
      TensorMath.mulScalar(this.melRaw, 1 / shape.y, this.melRaw) // mean over the frames
    } catch (e) {
      // leave the previous values
    }
  }

  /** Fill `out` (8 values) with the bands as they were `secondsAgo` seconds ago (0 = now). Clamped to the history length. */
  getBandsAgo(secondsAgo: number, out: number[]) {
    const nb = this.numMel
    if (this.histCount === 0 || secondsAgo <= 0) {
      for (let b = 0; b < nb; b++) out[b] = this.bands[b]
      return
    }
    const target = this.t - secondsAgo
    // walk back from the newest entry to the first one at or before the target time
    let newer = this.histHead
    let older = newer
    for (let k = 1; k < this.histCount; k++) {
      const idx = (this.histHead - k + this.histLen) % this.histLen
      older = idx
      if (this.histT[idx] <= target) break
      newer = idx
    }
    const t0 = this.histT[older]
    const t1 = this.histT[newer]
    const f = t1 > t0 ? Math.max(0, Math.min(1, (target - t0) / (t1 - t0))) : 1
    for (let b = 0; b < nb; b++) out[b] = this.histB[older * nb + b] + (this.histB[newer * nb + b] - this.histB[older * nb + b]) * f
  }

  private update() {
    const dt = getDeltaTime()
    this.t += dt
    if (this.audioSource !== this.activeSource) this.startAudio() // inspector dropdown changed while running
    const src = this.activeSource
    const n = this.readFrame(src === "mic" ? this.micProvider : this.provider)
    if (n === 0) {
      this.noSampleTime += dt
      if (!this.warnedNoSamples && this.noSampleTime > 2) {
        this.warnedNoSamples = true
        print("[RipplesAudioAnalysis] '" + src + "' has delivered no samples for 2 s (level will stay 0).")
      }
    } else {
      this.noSampleTime = 0
    }
    // mp3 sources: if playback stopped for some reason, restart it; the provider position follows audio.position each frame.
    if (n === 0 && src !== "mic") {
      this.recoverTime += dt
      if (this.recoverTime > 1.5) {
        print("[RipplesAudioAnalysis] still no samples: restarting '" + src + "'")
        this.startAudio()
        return
      }
    } else {
      this.recoverTime = 0
    }
    // The microphone delivers in bursts (a big chunk, then several frames with 0 samples), so a short gap is NOT "no samples":
    // hold the last measurement through gaps shorter than 0.5 s and only report "none" after a real stall.
    const stalled = n === 0 && this.noSampleTime > 0.5
    let lvl = this.heldLvl
    let lo = this.heldLo
    let mi = this.heldMi
    let hi = this.heldHi
    if (stalled) {
      lvl = 0
      lo = 0
      mi = 0
      hi = 0
    }
    if (n > 0) {
      lvl = 0
      lo = 0
      mi = 0
      hi = 0
      // crude 3-band split with two one-pole low-passes: low <~ 250Hz, low+mid <~ 2kHz, rest = high
      let a = 0
      let b = 0
      let sum = 0
      let sLo = 0
      let sMid = 0
      let sHi = 0
      for (let i = 0; i < n; i++) {
        const x = this.frame[i]
        a += 0.03 * (x - a)
        b += 0.25 * (x - b)
        const l = a
        const m = b - a
        const h = x - b
        sum += x * x
        sLo += l * l
        sMid += m * m
        sHi += h * h
      }
      lvl = Math.sqrt(sum / n)
      lo = Math.sqrt(sLo / n)
      mi = Math.sqrt(sMid / n)
      hi = Math.sqrt(sHi / n)
      this.heldLvl = lvl
      this.heldLo = lo
      this.heldMi = mi
      this.heldHi = hi
    } else if (stalled) {
      this.heldLvl = 0
      this.heldLo = 0
      this.heldMi = 0
      this.heldHi = 0
    }
    this.source = n > 0 || !stalled ? src : "none"

    // 8 mel bands (floor and gain applied here so the visuals get a usable 0..1 range)
    if (n > 0) {
      const p = src === "mic" ? this.micProvider : this.provider
      const rate = p && typeof (p as any).sampleRate === "number" && (p as any).sampleRate > 0 ? ((p as any).sampleRate as number) : 44100
      this.analyseBands(n, rate)
    } else if (stalled) {
      this.melRaw.fill(0)
    } // else: gap between mic bursts, keep the previous bands
    // the auto range keeps learning while switched off, so switching it on is seamless
    const ranged = this.haveDb && !stalled
    if (ranged) this.ranger.update(this.melDb, lvl, this.t, dt)
    const span = Math.max(0.05, 1 - this.bandFloor)
    for (let b = 0; b < this.numMel; b++) {
      let v: number
      let fall = 10
      if (this.autoRange) {
        v = ranged ? this.ranger.value(b, this.melDb[b], dt) : 0
        fall = 10 + (12 * b) / (this.numMel - 1) // lows fall more slowly than highs
      } else {
        v = Math.max(0, Math.min(1, ((this.melRaw[b] - this.bandFloor) / span) * this.bandGain))
      }
      const old = this.bands[b]
      this.bands[b] = v > old ? v : old + (v - old) * Math.min(1, dt * fall) // instant attack, quick release
    }
    this.histHead = (this.histHead + 1) % this.histLen
    this.histT[this.histHead] = this.t
    for (let b = 0; b < this.numMel; b++) this.histB[this.histHead * this.numMel + b] = this.bands[b]
    this.histCount = Math.min(this.histLen, this.histCount + 1)

    const g = this.levelGain * 3 // raw RMS is small; scale to ~0..1
    const sm = (old: number, v: number) => (v > old ? v : old + (v - old) * Math.min(1, dt * 8))
    this.level = sm(this.level, Math.min(1, lvl * g))
    this.low = sm(this.low, Math.min(1, lo * g))
    this.mid = sm(this.mid, Math.min(1, mi * g))
    this.high = sm(this.high, Math.min(1, hi * g * 1.5))

    // beat: low-band energy over running average, with refractory period
    this.beatPulse = Math.max(0, this.beatPulse - dt / 0.35)
    this.avgLow += (lo - this.avgLow) * Math.min(1, dt * 1.5)
    const refractory = this.t - this.lastBeatTime > 0.22
    if (refractory && lo > 0.003 && lo > this.avgLow * this.beatThreshold) {
      // 0..1: how far above the threshold this beat is (a barely-registering beat ~0, a big one ~1)
      this.fireBeat(Math.max(0, Math.min(1, (lo / this.avgLow - this.beatThreshold) / this.beatThreshold)))
    }
  }

  private fireBeat(strength: number = 0.7) {
    this.beatStrength = strength
    this.beatPulse = Math.max(this.beatPulse, 0.6 + 0.4 * strength)
    this.lastBeatTime = this.t
    this.beatCount++
    this.onBeat.invoke(this.t)
  }

  /** Seconds since the last detected beat. */
  secondsSinceBeat(): number {
    return this.t - this.lastBeatTime
  }

  /** Test hook: force a beat now. */
  debugForceBeat() {
    this.fireBeat()
  }
}
