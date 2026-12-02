// RipplesScan - plain class (not a component): "how far can the wave go?" for ONE anchor.
// Spokes fan out from the anchor along its surface. Places on each spoke are looked at near to far (see Sampler), so
// the finished radius can drive the expanding sweep line. The first raised hit (obstacle) or low hit (drop) on a spoke
// sets how far ripples travel that way. No objects are built and nothing is rebuilt once the scan is done.
// A stop needs a second blocked place beside it, so one noisy hit does nothing. No result = open.
// All positions are surface coordinates (see RipplesSurface.ts): x, z along the surface, y out of it.
// Must not: draw anything, or decide anchor logic.

import { Surface } from "./RipplesSurface"

export interface ScanSettings {
  stepCm: number // distance between tested places along a spoke
  perFrame: number // hit tests started each frame
  minHeightCm: number // this far above the surface = an obstacle
  dropCm: number // this far below the surface = an edge
  minSweepSec: number // the sweep never finishes sooner than this, so it can be seen
  maxSweepSec: number // the scan gives up here; whatever is unknown counts as open
  wrapCm: number // how far a wave spills round an obstacle's edge (0 = none)
  featherCm: number // a wave starts to fade this far before its stop
  pastCm: number // ...and has gone this far past it
}

export type StopKind = "open" | "obstacle" | "drop"

const SPOKE_DEG = 12 // target angle between spokes
const MAX_HEIGHT_CM = 60 // higher hits are ignored (not something standing on this surface)
const START_CM = 8 // nothing is tested this close to the anchor (the tapping hand, the tap glow)
const OPEN = 1e9
// [start of the tested stretch (cm from the head), how far past the place it ends, sideways nudge of the start]
const ATTEMPTS = [[0, 50, 0], [20, 150, 0.5], [0, 300, -0.5]]
const IN_VIEW_DOT = Math.cos((30 * Math.PI) / 180) // only places this near the middle of the view are retried

/** Looks at one place (surface coordinates) and answers with what is seen there, or null if nothing is. */
export type Sampler = (aim: vec3, done: (seen: vec3 | null) => void) => void

/**
 * Real surfaces: World Query hit tests aimed from the head. A miss near the middle of the view is tried again in
 * slightly different ways. Hits that `ignore` rejects (a hand) count as nothing seen.
 */
export function worldSampler(
  session: HitTestSession,
  surface: Surface,
  head: () => vec3,
  view: () => vec3, // the direction the user is looking
  ignore: (world: vec3) => boolean = () => false
): Sampler {
  return (aim, done) => {
    const p = surface.toWorld(aim)
    const attempt = (n: number) => {
      const from = head()
      const ray = p.sub(from)
      if (ray.length < 1) return done(null)
      const dir = ray.normalize()
      let side = dir.cross(vec3.up())
      if (side.length < 0.001) side = vec3.right()
      side = side.normalize()
      const [start, past, nudge] = ATTEMPTS[n]
      session.hitTest(from.add(dir.uniformScale(start)).add(side.uniformScale(nudge)), p.add(dir.uniformScale(past)), (hit) => {
        if (hit && !ignore(hit.position)) return done(surface.toSurface(hit.position))
        // far to the side of the view there is usually nothing to hit, and retrying there only delays the sweep
        if (!hit && n + 1 < ATTEMPTS.length && dir.dot(view()) > IN_VIEW_DOT) return attempt(n + 1)
        done(null)
      })
    }
    attempt(0)
  }
}

const EMPTY = 0
const FLAT = 1
const RAISED = 2
const LOW = 3

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

interface Target {
  spoke: number
  k: number // place along the spoke
}

export class SurfaceScan {
  done = false
  revision = 0 // goes up whenever a spoke's stop changes
  casts = 0 // hit tests started (for logs and tests)
  private cells: number[][] = [] // [spoke][place] = EMPTY / FLAT / RAISED / LOW
  private stops: number[] = [] // per spoke: radius (cm) where the wave stops, OPEN if it doesn't
  private kinds: StopKind[] = []
  private queue: Target[] = []
  private waiting: number[] = [] // per place along the spokes: tests not yet answered
  private age = 0
  private readonly count: number // spokes
  private readonly places: number // tested places along each spoke
  private readonly first: number // angle (rad, from the anchor's forward) of spoke 0
  private readonly gap: number // angle between spokes
  private readonly closed: boolean // true: spokes go all round (rings)

  /**
   * @param sample how a place is looked at (World Query, or the table's obstacles)
   * @param center the tapped point, surface coordinates
   * @param yaw the anchor's forward direction on the surface
   * @param halfAngle half the angle the ripples cover (rad); PI or more = all round
   */
  constructor(
    private sample: Sampler,
    private center: vec3,
    private yaw: number,
    halfAngle: number,
    readonly reachCm: number,
    readonly s: ScanSettings
  ) {
    this.closed = halfAngle >= Math.PI
    const span = this.closed ? 2 * Math.PI : 2 * halfAngle
    const parts = Math.max(1, Math.ceil(span / ((SPOKE_DEG * Math.PI) / 180)))
    this.count = this.closed ? parts : parts + 1
    this.gap = span / parts
    this.first = this.closed ? -Math.PI : -halfAngle
    this.places = Math.max(1, Math.ceil((reachCm - START_CM) / s.stepCm) + 1)
    for (let i = 0; i < this.count; i++) {
      this.cells.push([])
      for (let k = 0; k < this.places; k++) this.cells[i].push(EMPTY)
      this.stops.push(OPEN)
      this.kinds.push("open")
    }
    // shell by shell, so the sweep line can follow
    for (let k = 0; k < this.places; k++) {
      this.waiting.push(this.count)
      for (let i = 0; i < this.count; i++) this.queue.push({ spoke: i, k })
    }
  }

  private radiusOf(k: number): number {
    return START_CM + k * this.s.stepCm
  }

  /** Call once per frame until `done`. */
  step(dt: number) {
    if (this.done) return
    this.age += dt
    let started = 0
    while (started < this.s.perFrame && this.queue.length > 0) {
      const t = this.queue.shift() as Target
      // past a stop nothing more needs testing
      if (this.radiusOf(t.k) > this.stops[t.spoke] + this.s.stepCm) {
        this.waiting[t.k]--
        continue
      }
      this.cast(t)
      started++
    }
    const answered = this.waiting.every((n) => n <= 0)
    if ((answered && this.age >= this.s.minSweepSec) || this.age >= this.s.maxSweepSec) this.done = true
  }

  /**
   * Radius (cm) of the sweep line: it waits for the scan, and never runs ahead of the minimum sweep time. Once done it
   * is at full reach.
   */
  front(): number {
    if (this.done) return this.reachCm
    let k = 0
    while (k < this.places && this.waiting[k] <= 0) k++
    const scanned = k >= this.places ? this.reachCm : this.radiusOf(k)
    return Math.min(scanned, (this.reachCm * this.age) / Math.max(0.05, this.s.minSweepSec))
  }

  private cast(t: Target) {
    const a = this.yaw + this.first + t.spoke * this.gap
    const r = this.radiusOf(t.k)
    this.casts++
    this.sample(new vec3(this.center.x + Math.sin(a) * r, this.center.y, this.center.z + Math.cos(a) * r), (seen) => {
      if (this.done) return
      this.waiting[t.k]--
      if (seen) this.read(t, seen)
    })
  }

  private read(t: Target, at: vec3) {
    const h = at.y - this.center.y
    if (h > MAX_HEIGHT_CM) return
    if (h < -this.s.dropCm) {
      this.mark(t.spoke, t.k, LOW) // the hit is far below and beyond: the edge belongs to the place aimed at
      return
    }
    if (h <= this.s.minHeightCm) {
      this.mark(t.spoke, t.k, FLAT)
      return
    }
    // a raised hit may be in front of the place aimed at: record it where it actually is
    const dx = at.x - this.center.x
    const dz = at.z - this.center.z
    const r = Math.sqrt(dx * dx + dz * dz)
    if (r < START_CM - this.s.stepCm / 2) return
    const spoke = this.spokeAt(Math.atan2(dx, dz) - this.yaw)
    const k = Math.max(0, Math.round((r - START_CM) / this.s.stepCm))
    if (spoke >= 0 && k < this.places) this.mark(spoke, k, RAISED)
  }

  private mark(spoke: number, k: number, what: number) {
    if (this.cells[spoke][k] === RAISED) return
    this.cells[spoke][k] = what
    // a mark can confirm a stop on its own spoke or on either neighbour
    for (let d = -1; d <= 1; d++) {
      const i = this.neighbour(spoke, d)
      if (i >= 0) this.solve(i)
    }
  }

  private neighbour(spoke: number, d: number): number {
    const i = spoke + d
    if (this.closed) return (i + this.count) % this.count
    return i >= 0 && i < this.count ? i : -1
  }

  private blocked(spoke: number, k: number): boolean {
    return spoke >= 0 && k >= 0 && k < this.places && this.cells[spoke][k] >= RAISED
  }

  /** The first blocked place on this spoke with a second blocked place beside it. */
  private solve(spoke: number) {
    for (let k = 0; k < this.places; k++) {
      if (!this.blocked(spoke, k)) continue
      let backed = this.blocked(spoke, k + 1)
      for (const d of [-1, 1]) {
        const i = this.neighbour(spoke, d)
        for (let j = k - 1; j <= k + 1; j++) backed = backed || this.blocked(i, j)
      }
      if (!backed) continue
      // the last clear place: never inside the thing
      const stop = this.radiusOf(k) - this.s.stepCm
      if (stop !== this.stops[spoke]) {
        this.stops[spoke] = stop
        this.kinds[spoke] = this.cells[spoke][k] === LOW ? "drop" : "obstacle"
        this.revision++
      }
      return
    }
  }

  /** The nearest spoke to an angle measured from the anchor's forward direction, or -1 outside a fan's spread. */
  private spokeAt(angle: number): number {
    let a = (angle - this.first) % (2 * Math.PI)
    if (a < -this.gap / 2) a += 2 * Math.PI
    if (a >= 2 * Math.PI - this.gap / 2) a -= 2 * Math.PI
    const i = Math.round(a / this.gap)
    if (this.closed) return (i + this.count) % this.count
    return i >= 0 && i < this.count ? i : -1
  }

  /** How many spokes found something, for logs. */
  summary(): string {
    const found = this.stops.map((r, i) => (r < OPEN ? this.kinds[i] + " " + Math.round(r) : "")).filter((t) => t)
    return found.length + "/" + this.count + " spokes stopped" + (found.length ? " (" + found.join(", ") + ")" : "")
  }

  /** Where a wave stops in the direction of offset (x, z) from the anchor: radius (cm, huge when open) and why. */
  stopToward(x: number, z: number): { radius: number; kind: StopKind } {
    const angle = Math.atan2(x, z) - this.yaw
    let a = (angle - this.first) % (2 * Math.PI)
    if (a < -this.gap / 2) a += 2 * Math.PI
    let i = Math.floor(a / this.gap)
    let t = a / this.gap - i
    if (!this.closed && (i < 0 || i >= this.count - 1)) {
      i = i < 0 ? 0 : this.count - 1
      t = 0
    }
    const p = this.closed ? ((i % this.count) + this.count) % this.count : i
    const q = this.neighbour(p, 1)
    const near = q < 0 || t < 0.5 ? p : q
    // between two stopped spokes the stop runs smoothly from one to the other
    if (q >= 0 && this.stops[p] < OPEN && this.stops[q] < OPEN) {
      return { radius: this.stops[p] + (this.stops[q] - this.stops[p]) * t, kind: this.kinds[near] }
    }
    return { radius: this.stops[near], kind: this.kinds[near] }
  }

  /**
   * 0..1 brightness of a wave at offset (x, z) from the anchor. It melts away softly, from featherCm before the stop to
   * pastCm beyond it. Beside an obstacle's edge some of the wave spills round into the faded side, fading out over
   * wrapCm. Never at a drop.
   */
  survival(x: number, z: number): number {
    const r = Math.sqrt(x * x + z * z)
    const stop = this.stopToward(x, z)
    const from = stop.radius - this.s.featherCm
    if (r <= from) return 1
    const melt = 1 - smooth((r - from) / Math.max(0.1, this.s.featherCm + this.s.pastCm))
    if (stop.kind !== "obstacle" || this.s.wrapCm <= 0) return melt
    return Math.max(melt, 1 - smooth(this.cmPastClear(x, z, r) / this.s.wrapCm))
  }

  /** Distance (cm), round the circle of radius r, from (x, z) to the nearest direction not yet fading at that radius. */
  private cmPastClear(x: number, z: number, r: number): number {
    const angle = Math.atan2(x, z) - this.yaw
    let best = OPEN
    for (let i = 0; i < this.count; i++) {
      if (this.stops[i] - this.s.featherCm < r) continue
      let d = Math.abs((angle - (this.first + i * this.gap)) % (2 * Math.PI))
      if (d > Math.PI) d = 2 * Math.PI - d
      // the clear region reaches half way to the next spoke
      best = Math.min(best, Math.max(0, d - this.gap / 2) * r)
    }
    return best
  }
}
