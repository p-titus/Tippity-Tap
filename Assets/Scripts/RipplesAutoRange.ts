// RipplesAutoRange - plain class (not a component): turns the unclipped band levels (dB) into 0..1 values that adjust
// themselves to whatever is playing, with nothing for the user to set.
//   Range: each band stretches between the quiet and loud levels of its own last few seconds.
//   Ceiling: how loud the recent peaks actually are sets the highest value allowed, so a loud passage reaches 1 while
//   the strongest moments of very quiet sound stay at half.
//   Moving floor: part of each band's recent dips is taken away, so sustained sound settles lower and new hits stand out.
// Must not: read audio or draw anything. RipplesAudioAnalysis feeds it.

const NUM = 8
const WINDOW_SEC = 8 // how far back the quiet and loud levels are taken from
const SAMPLE_SEC = 0.05 // at most one history entry per this long
const MAX_SAMPLES = Math.ceil(WINDOW_SEC / SAMPLE_SEC) + 1
const TARGET_SEC = 0.2 // how often the quiet and loud levels are worked out again
const LOW_PCT = 0.05 // ignore the most extreme dips
const HIGH_PCT = 0.95 // ignore the most extreme spikes
const HEADROOM_DB = 1.5
const MIN_SPAN_DB = 10 // quiet and loud are kept at least this far apart, so tiny fluctuations are not blown up
const GLIDE_SEC = 1 // the range moves towards new values over about this long
const RISE_SEC = 0.1 // ... but the ceiling rises this fast when the sound gets suddenly louder
const BLEND_SEC = 4 // the starting range hands over to the live one across this much audio
const KNEE = 0.85 // above this, values ease towards 1 instead of stopping flat at it
const CEILING_SEC = 1.5 // the ceiling glides to a new value over a few seconds
const QUIET_PEAK_DB = -42 // recent peaks (overall level) at or below this get the lowest ceiling
const LOUD_PEAK_DB = -20 // ... at or above this get the full ceiling
const MIN_CEILING = 0.5
const START_PEAK_DB = -28 // the recent peak assumed before any audio arrives
const FLOOR_RISE_SEC = 0.6 // the moving floor drops at once with the band and rises this slowly
const FLOOR_AMOUNT = 0.5 // how much of the moving floor is taken away
// starting range per band (dB), from two songs played into the microphone
const START_LOW = [-10, -12, -22, -32, -34, -42, -51, -58]
const START_HIGH = [4, 4, -6, -16, -16, -26, -31, -37]

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export class AutoRange {
  /** The current range per band (dB). */
  low: number[] = START_LOW.slice()
  high: number[] = START_HIGH.slice()
  /** MIN_CEILING..1 from how loud the recent peaks are. */
  ceiling = 1

  private times: number[] = []
  private samples: number[][] = [] // one array of NUM dB values per history entry, oldest first
  private liveLow: number[] = START_LOW.slice()
  private liveHigh: number[] = START_HIGH.slice()
  private heard = 0 // seconds of audio collected so far, up to BLEND_SEC
  private sinceTarget = TARGET_SEC
  private levels: number[] = [] // the overall level (raw RMS) of each history entry
  private livePeakDb = START_PEAK_DB
  private floors: number[] = [] // per band, the moving floor (0..1 of the range)

  constructor() {
    this.reset()
  }

  /** Forget everything (a different source). */
  reset() {
    this.low = START_LOW.slice()
    this.high = START_HIGH.slice()
    this.liveLow = START_LOW.slice()
    this.liveHigh = START_HIGH.slice()
    this.times = []
    this.samples = []
    this.heard = 0
    this.sinceTarget = TARGET_SEC
    this.levels = []
    this.livePeakDb = START_PEAK_DB
    this.floors = [0, 0, 0, 0, 0, 0, 0, 0]
    this.ceiling = this.ceilingFor(START_PEAK_DB)
  }

  /**
   * Move the range and ceiling on by one frame. Call only while audio is arriving.
   * @param db the latest band levels (unclipped dB)
   * @param rms the latest overall level (raw RMS)
   * @param now seconds, always increasing
   */
  update(db: ArrayLike<number>, rms: number, now: number, dt: number) {
    const n = this.times.length
    if (n === 0 || now - this.times[n - 1] >= SAMPLE_SEC) {
      const entry: number[] = []
      for (let b = 0; b < NUM; b++) entry.push(db[b])
      this.times.push(now)
      this.samples.push(entry)
      this.levels.push(rms)
      this.heard = Math.min(BLEND_SEC, this.heard + (n === 0 ? SAMPLE_SEC : Math.min(0.2, now - this.times[n - 1])))
    }
    while (this.times.length > 0 && (now - this.times[0] > WINDOW_SEC || this.times.length > MAX_SAMPLES)) {
      this.times.shift()
      this.samples.shift()
      this.levels.shift()
    }
    this.sinceTarget += dt
    if (this.sinceTarget >= TARGET_SEC && this.samples.length > 0) {
      this.sinceTarget = 0
      this.findLevels()
    }

    const w = this.heard / BLEND_SEC
    const glide = Math.min(1, dt / GLIDE_SEC)
    const rise = Math.min(1, dt / RISE_SEC)
    for (let b = 0; b < NUM; b++) {
      let lo = START_LOW[b] + (this.liveLow[b] - START_LOW[b]) * w
      let hi = START_HIGH[b] + (this.liveHigh[b] - START_HIGH[b]) * w
      const short = MIN_SPAN_DB - (hi - lo)
      if (short > 0) {
        lo -= short / 2
        hi += short / 2
      }
      this.low[b] += (lo - this.low[b]) * glide
      this.high[b] += (hi - this.high[b]) * glide
      const peak = db[b] + HEADROOM_DB
      if (peak > this.high[b]) this.high[b] += (peak - this.high[b]) * rise
    }
    const peakDb = START_PEAK_DB + (this.livePeakDb - START_PEAK_DB) * w
    this.ceiling += (this.ceilingFor(peakDb) - this.ceiling) * Math.min(1, dt / CEILING_SEC)
  }

  /**
   * 0..ceiling for band b at level `db`: its place in the recent range, less part of its moving floor, times the ceiling.
   * Call once per band per frame (it moves the floor on by `dt`).
   */
  value(b: number, db: number, dt: number): number {
    let x = (db - this.low[b]) / Math.max(1, this.high[b] - this.low[b])
    if (x > KNEE) x = KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE)))
    const c = clamp01(x)
    const old = this.floors[b]
    this.floors[b] = c < old ? c : old + (c - old) * Math.min(1, dt / FLOOR_RISE_SEC)
    const f = FLOOR_AMOUNT * this.floors[b]
    return ((c - f) / (1 - f)) * this.ceiling
  }

  private findLevels() {
    const count = this.samples.length
    const v: number[] = []
    for (let b = 0; b < NUM; b++) {
      for (let k = 0; k < count; k++) v[k] = this.samples[k][b]
      v.sort((x, y) => x - y)
      this.liveLow[b] = v[Math.floor(LOW_PCT * (count - 1))]
      this.liveHigh[b] = v[Math.floor(HIGH_PCT * (count - 1))] + HEADROOM_DB
    }
    const l = this.levels.slice().sort((x, y) => x - y)
    this.livePeakDb = (20 * Math.log(Math.max(1e-5, l[Math.floor(HIGH_PCT * (count - 1))]))) / Math.LN10
  }

  private ceilingFor(peakDb: number): number {
    return MIN_CEILING + (1 - MIN_CEILING) * clamp01((peakDb - QUIET_PEAK_DB) / (LOUD_PEAK_DB - QUIET_PEAK_DB))
  }
}
