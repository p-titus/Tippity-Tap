// RipplesSurfaceProbe - plain classes (not components): finds real objects and edges around an anchor on a real surface.
// All positions are surface coordinates (see RipplesSurface.ts): x, z along the surface, y out of it.
// World Query only gives a point and a normal, so after a new anchor a grid of points across the ripple area is
// hit-tested from the head, a few per frame, nearest first (what is found is applied while it runs), and each hit's height is compared with the anchor's surface:
//   - clearly above it: part of an object, if this surface is seen next to it (a footprint is fitted to the hits),
//   - clearly below it: an edge or drop (ripples fade there),
//   - no hit: unknown, nothing changes (the preview can miss surfaces that are there).
// Each object becomes an ordinary RipplesObstacle with nothing drawn, so ripples and the crash treat it exactly like
// the table obstacles.
// Must not: draw anything, or decide anchor logic.

import { RipplesObstacle } from "./RipplesObstacle"
import { Outline } from "./RipplesOutline"
import { Surface } from "./RipplesSurface"

export interface ProbeSettings {
  spacingCm: number // distance between probe points
  perFrame: number // hit tests started each frame
  minHeightCm: number // this far above the surface = an object
  dropCm: number // this far below the surface = an edge
}

/** One real object standing on a surface (or sticking out of a wall). */
export interface RealObject {
  shape: RipplesObstacle
  surface: Surface
  y: number // height of the surface it stands on (surface coordinates, cm)
  height: number // highest raised hit above that surface (cm)
  yaw: number // the frame its footprint was fitted in
  size: number // longest side of the footprint (cm)
  points: number[][] // raised hits [x, z, height]
  owners: number[] // ids of the anchors that saw it; it goes when the last of them goes
}

const MAX_HEIGHT_CM = 60 // higher hits are ignored (not something standing on this surface)
const NEAR_ANCHOR_CM = 8 // nothing is probed this close to the anchor (the tapping hand, the tap glow)
const MIN_POINTS = 2 // a single raised hit is treated as noise
const MAX_OBJECTS = 6
const MAX_REFINE = 60 // extra half-spaced probes round raised hits, to size small objects better
const SAME_HEIGHT_CM = 3
const KEEP_CLEAR_CM = 4 // a footprint reaching this close to its anchor would swallow the ripples: dropped
const MIN_DEPTH_HALF_CM = 4 // seen from one side only the front shows; give the footprint at least this half depth
const TIMEOUT_SEC = 4
const CIRCLE_TIMEOUT_SEC = 8 // a full circle has about twice the places to test
const FIRST_APPLY_SEC = 0.5 // first results are used this soon; each wait after that doubles (rebuilding the ripples costs time)
const SAME_PLACE = 0.4 // raised hits closer than this fraction of the probe spacing add nothing to a footprint
const OUTLINE_REACH = 0.35 // an outline reaches this fraction of the probe spacing beyond the raised hits
// [start of the tested stretch (cm from the head), how far past the point it ends, sideways nudge of the start]
const ATTEMPTS = [[0, 50, 0], [20, 150, 0.5], [0, 300, -0.5]]
const IN_VIEW_DOT = Math.cos((30 * Math.PI) / 180) // only places this near the middle of the view are tried again after a miss

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

interface Target {
  i: number // position in half-spacing steps: lateral
  j: number // forward
  attempt: number
}

/** The probe of one anchor's surface: runs for a while, and holds the edges it has found. */
export class SurfaceProbe {
  done = false
  raised: number[][] = [] // [x, z, height]
  flat: number[][] = [] // [x, z] of hits on the surface itself
  dropCount = 0
  unknownCount = 0
  dropsApplied = 0 // the dropCount the ripples were last rebuilt for (kept by the caller)
  private appliedNews = 0
  private appliedAge = 0
  private applies = 0
  used = new Set<number[]>() // raised hits already turned into (part of) an object
  private queue: Target[] = []
  private queued: { [key: string]: boolean } = {}
  private drops: { [key: string]: boolean } = {} // grid cells (full spacing) that are past an edge
  private inFlight = 0
  private refined = 0
  private age = 0
  private fx: number
  private fz: number
  private lx: number
  private lz: number
  private circle: boolean // true: probe all round the anchor (rings), not just a fan's sector

  constructor(
    private session: HitTestSession,
    readonly anchorId: number,
    readonly surface: Surface,
    readonly center: vec3, // the tapped point, surface coordinates
    readonly yaw: number, // the anchor's forward direction on the surface
    sectorDeg: number, // 180 = all round
    reachCm: number,
    readonly s: ProbeSettings,
    private head: () => vec3,
    private view: () => vec3 // the direction the user is looking
  ) {
    this.fx = Math.sin(yaw)
    this.fz = Math.cos(yaw)
    this.lx = Math.cos(yaw)
    this.lz = -Math.sin(yaw)
    const step = s.spacingCm
    const across = Math.sin((sectorDeg * Math.PI) / 180)
    const n = Math.ceil((reachCm + step) / step)
    this.circle = sectorDeg >= 180
    const cells: Target[] = []
    for (let j = this.circle ? -n : -1; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const lat = i * step
        const fwd = j * step
        const d = Math.sqrt(lat * lat + fwd * fwd)
        if (d < NEAR_ANCHOR_CM || d > reachCm + step || (!this.circle && Math.abs(lat) > d * across + step)) continue
        cells.push({ i: 2 * i, j: 2 * j, attempt: 0 })
      }
    }
    cells.sort((a, b) => a.i * a.i + a.j * a.j - (b.i * b.i + b.j * b.j)) // near to far, like the ripples
    for (const c of cells) this.add(c)
  }

  private add(t: Target) {
    const key = t.i + "," + t.j
    if (this.queued[key]) return
    this.queued[key] = true
    this.queue.push(t)
  }

  /** Call once per frame until `done`. */
  step(dt: number) {
    if (this.done) return
    this.age += dt
    for (let k = 0; k < this.s.perFrame && this.queue.length > 0; k++) this.cast(this.queue.shift() as Target)
    if ((this.queue.length === 0 && this.inFlight === 0) || this.age > (this.circle ? CIRCLE_TIMEOUT_SEC : TIMEOUT_SEC)) this.done = true
  }

  /** True when there is something to apply: new results every so often while running, and once more at the end. */
  due(): boolean {
    const news = this.raised.length + this.dropCount
    if (!this.done && (news === this.appliedNews || this.age - this.appliedAge < FIRST_APPLY_SEC * 2 ** this.applies)) return false
    this.applies++
    this.appliedNews = news
    this.appliedAge = this.age
    return true
  }

  private cast(t: Target) {
    const half = this.s.spacingCm / 2
    const lat = t.i * half
    const fwd = t.j * half
    const p = this.surface.toWorld(new vec3(this.center.x + this.lx * lat + this.fx * fwd, this.center.y, this.center.z + this.lz * lat + this.fz * fwd))
    const from = this.head()
    const ray = p.sub(from)
    if (ray.length < 1) return
    const dir = ray.normalize()
    let side = dir.cross(vec3.up())
    if (side.length < 0.001) side = vec3.right()
    side = side.normalize()
    const [start, past, nudge] = ATTEMPTS[t.attempt]
    this.inFlight++
    this.session.hitTest(from.add(dir.uniformScale(start)).add(side.uniformScale(nudge)), p.add(dir.uniformScale(past)), (hit) => {
      this.inFlight--
      if (this.done) return
      if (!hit) {
        // far to the side of the view there is usually nothing to hit, and retrying there only delays the result
        if (t.attempt + 1 < ATTEMPTS.length && dir.dot(this.view()) > IN_VIEW_DOT) this.queue.push({ i: t.i, j: t.j, attempt: t.attempt + 1 })
        else this.unknownCount++
        return
      }
      this.read(t, this.surface.toSurface(hit.position))
    })
  }

  private read(t: Target, at: vec3) {
    const h = at.y - this.center.y
    if (h < -this.s.dropCm) {
      this.dropCount++
      if (t.i % 2 === 0 && t.j % 2 === 0) this.drops[t.i / 2 + "," + t.j / 2] = true
      return
    }
    if (h <= this.s.minHeightCm || h > MAX_HEIGHT_CM) {
      if (h <= this.s.minHeightCm) this.flat.push([at.x, at.z])
      return
    }
    // the hit itself (not the point aimed at) is on the object
    const dx = at.x - this.center.x
    const dz = at.z - this.center.z
    if (Math.sqrt(dx * dx + dz * dz) < NEAR_ANCHOR_CM) return
    this.raised.push([at.x, at.z, h])
    // look closer round it
    if (t.i % 2 !== 0 || t.j % 2 !== 0) return
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (this.refined >= MAX_REFINE) return
      this.refined++
      this.add({ i: t.i + a, j: t.j + b, attempt: 0 })
    }
  }

  /**
   * 0..1 survival of a ripple at surface (x, z): 0 past a found edge, 1 elsewhere (including wherever unknown). A wave
   * that has gone over an edge does not come back, so the whole way out from the anchor counts.
   */
  edge(x: number, z: number): number {
    if (this.dropCount === 0) return 1
    const dx = x - this.center.x
    const dz = z - this.center.z
    const d = Math.sqrt(dx * dx + dz * dz)
    let f = 1
    for (let r = d; r > 0 && f > 0; r -= this.s.spacingCm / 2) {
      const k = r / d
      f = Math.min(f, this.dropAt(this.center.x + dx * k, this.center.z + dz * k))
    }
    return f
  }

  /** Does the object made of these raised hits stand on this surface (seen next to it, with no edge in between)? */
  standsHere(group: number[][]): boolean {
    const link = this.s.spacingCm * 1.5
    return group.some((q) => this.edge(q[0], q[1]) > 0.5 && this.flat.some((p) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 <= link * link))
  }

  /** 0..1 survival at this one place: 0 on a cell that is past an edge. */
  private dropAt(x: number, z: number): number {
    const dx = x - this.center.x
    const dz = z - this.center.z
    const u = (dx * this.lx + dz * this.lz) / this.s.spacingCm
    const v = (dx * this.fx + dz * this.fz) / this.s.spacingCm
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    const d = (p: number, q: number) => (this.drops[p + "," + q] ? 1 : 0)
    const w = d(i, j) * (1 - a) * (1 - b) + d(i + 1, j) * a * (1 - b) + d(i, j + 1) * (1 - a) * b + d(i + 1, j + 1) * a * b
    return 1 - smooth((w - 0.2) / 0.6)
  }
}

/** The real objects found so far, shared by every anchor on the same surface. */
export class RealObjects {
  list: RealObject[] = []
  version = 0 // goes up whenever the list or a footprint changes
  outlines = false // true: objects keep the outline of their raised hits instead of a fitted circle or rectangle
  private made = 0

  constructor(private parent: SceneObject) {}

  /** The objects standing on this surface at height y. */
  on(surface: Surface, y: number): RealObject[] {
    return this.list.filter((o) => o.surface === surface && Math.abs(o.y - y) < SAME_HEIGHT_CM)
  }

  /** Is a tap at world point p on top of a small object (as on the table, a tap there does nothing)? */
  isOnTop(p: vec3, minHeightCm: number, maxSizeCm: number): boolean {
    return this.list.some((o) => {
      const s = o.surface.toSurface(p)
      // off a wall or slope, only as far out as the object was seen to stick: a table in front of a wall stays tappable
      const top = o.surface === Surface.WORLD ? MAX_HEIGHT_CM : o.height + SAME_HEIGHT_CM
      return s.y > o.y + minHeightCm && s.y < o.y + top && o.size <= maxSizeCm && o.shape.contains(s.x, s.z)
    })
  }

  /**
   * Turn a probe's raised hits into obstacles. Safe to call again as the probe finds more: hits already part of an
   * object are skipped. Returns how many objects it added or grew.
   */
  add(probe: SurfaceProbe): number {
    const link = probe.s.spacingCm * 1.5
    const near = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= link * link
    // group raised hits that are close to each other
    const left = probe.raised.filter((p) => !probe.used.has(p))
    // add the points that are somewhere new: several anchors (and refinements) see the same places, and a footprint's
    // cost grows with the square of its points. Returns true if any were added
    const same = probe.s.spacingCm * SAME_PLACE
    const gather = (into: number[][], from: number[][]): boolean => {
      const before = into.length
      for (const q of from) if (!into.some((p) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < same * same)) into.push(q)
      return into.length > before
    }
    const groups: number[][][] = []
    while (left.length > 0) {
      const g: number[][] = [left.pop() as number[]]
      for (let k = 0; k < g.length; k++) {
        for (let i = left.length - 1; i >= 0; i--) {
          if (near(g[k], left[i])) g.push(left.splice(i, 1)[0])
        }
      }
      groups.push(g)
    }
    groups.sort((a, b) => b.length - a.length)
    let count = 0
    for (const g of groups) {
      // the same object as one already known on this surface?
      const touching = this.on(probe.surface, probe.center.y).filter((o) => o.points.some((p) => g.some((q) => near(p, q))))
      const old = touching[0]
      if (old) {
        for (const q of g) probe.used.add(q)
        if (old.owners.indexOf(probe.anchorId) < 0) old.owners.push(probe.anchorId)
        old.height = Math.max(old.height, ...g.map((q) => q[2]))
        let changed = gather(old.points, g)
        // new hits may join what looked like separate objects
        for (const other of touching.slice(1)) {
          changed = gather(old.points, other.points) || changed
          old.height = Math.max(old.height, other.height)
          for (const id of other.owners) if (old.owners.indexOf(id) < 0) old.owners.push(id)
          this.remove(other)
        }
        if (!changed) continue
        this.fit(old, probe.s.spacingCm)
        count++
        // grown until it would swallow its own anchor's ripples: dropped, as if it had been found all at once
        const mine = old.owners.length === 1 && old.owners[0] === probe.anchorId
        if (mine && old.shape.signedDistance(probe.center.x, probe.center.z) < KEEP_CLEAR_CM) this.remove(old)
        continue
      }
      if (g.length < MIN_POINTS || this.list.length >= MAX_OBJECTS || !probe.standsHere(g)) continue
      const obj = global.scene.createSceneObject("RealObject" + ++this.made)
      obj.setParent(this.parent)
      const shape = obj.createComponent(RipplesObstacle.getTypeName()) as RipplesObstacle
      const height = Math.max(...g.map((q) => q[2]))
      const points: number[][] = []
      gather(points, g)
      const o: RealObject = { shape, surface: probe.surface, y: probe.center.y, height, yaw: probe.yaw, size: 0, points, owners: [probe.anchorId] }
      this.fit(o, probe.s.spacingCm)
      if (shape.signedDistance(probe.center.x, probe.center.z) < KEEP_CLEAR_CM) {
        obj.destroy()
        continue
      }
      this.list.push(o)
      for (const q of g) probe.used.add(q)
      count++
    }
    if (count > 0) this.version++
    return count
  }

  /** Fit a circle or a rectangle round the object's raised hits. */
  private fit(o: RealObject, spacingCm: number) {
    const fx = Math.sin(o.yaw)
    const fz = Math.cos(o.yaw)
    let u0 = 1e9
    let u1 = -1e9
    let v0 = 1e9
    let v1 = -1e9
    for (const [x, z] of o.points) {
      const u = x * fz - z * fx // lateral
      const v = x * fx + z * fz // forward (away from the user)
      u0 = Math.min(u0, u)
      u1 = Math.max(u1, u)
      v0 = Math.min(v0, v)
      v1 = Math.max(v1, v)
    }
    const pad = spacingCm * 0.25
    const hu = (u1 - u0) / 2 + pad
    let hv = (v1 - v0) / 2 + pad
    let cv = (v0 + v1) / 2
    const depth = Math.min(hu, MIN_DEPTH_HALF_CM)
    if (hv < depth) {
      cv = v0 - pad + depth // keep the near face where it was seen and extend away from the user
      hv = depth
    }
    const cu = (u0 + u1) / 2
    const round = Math.max(hu, hv) <= 10 && Math.max(hu, hv) / Math.min(hu, hv) < 1.4
    const s = o.shape
    s.shape = round ? "circle" : "rect"
    s.setOutline(null)
    s.radius = Math.max(hu, hv)
    s.halfX = hu
    s.halfZ = hv
    o.size = 2 * Math.max(hu, hv)
    if (this.outlines) {
      // the hits in the object's own frame. Seen from one side only the front shows: repeat it further back
      const local = o.points.map(([x, z]) => [x * fz - z * fx - cu, x * fx + z * fz - cv])
      const reach = spacingCm * OUTLINE_REACH
      const short = 2 * depth - (v1 - v0 + 2 * reach)
      if (short > 0) for (const p of local.slice()) local.push([p[0], p[1] + short])
      s.setOutline(new Outline(local, spacingCm * 1.5, reach))
    }
    // The obstacle draws nothing; its transform is read as SURFACE coordinates, which is what its maths is asked in
    const t = s.getSceneObject().getTransform()
    t.setWorldPosition(new vec3(cu * fz + cv * fx, o.y, -cu * fx + cv * fz))
    t.setWorldRotation(quat.angleAxis(o.yaw, vec3.up()))
    s.refresh()
  }

  /** An anchor has gone: forget the objects only it had seen. */
  release(anchorId: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const o = this.list[i]
      const k = o.owners.indexOf(anchorId)
      if (k >= 0) o.owners.splice(k, 1)
      if (o.owners.length === 0) this.remove(o)
    }
  }

  private remove(o: RealObject) {
    o.shape.getSceneObject().destroy()
    this.list.splice(this.list.indexOf(o), 1)
    this.version++
  }
}
