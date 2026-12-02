// RipplesAnchorVisual - plain class (not a component): the placeholder visuals for ONE anchor.
// Owns: a FIXED ladder of "rungs" (each = a short chain of thin flat strips laid along a gentle arch, at a fixed
// distance from the anchor, evenly spaced) and the anchor's glow (RipplesAnchorGlow.ts).
// Rungs never move. A tap or beat "excites" them: they light up one after another (near to far), quickly,
// then cool down more slowly, outermost rung first. How far the light reaches depends on the energy of the tap/beat.
// Built ONLY from built-in primitives copied from PLACEHOLDER_* templates; no shader, no custom mesh, no texture.
// (Feathered edges need the learner's shader; until then each strip just tapers softly at the ends of a rung.)
// Must not: decide anchor logic. RipplesMain feeds it energy/colour and reads rung state (contacts, glow cover).

import { AnchorGlow, AnchorGlowParams, AnchorGlowState, GlowKind } from "./RipplesAnchorGlow"
import { RayParams, TipRays } from "./RipplesRays"
import { BokehParams, BokehSparkles, PUFF_AFTER_UP_SEC } from "./RipplesBokeh"
import { Filament, FilamentParams } from "./RipplesFilament"
import { Surface } from "./RipplesSurface"
import { MeetLine, StripContext, StripParams, starScale, starSegments, WaveStrips } from "./RipplesStrips"
import type { SurfaceScan } from "./RipplesScan"

/** fan: the arched ladder (table and mostly horizontal surfaces). ring: full circles (mostly vertical surfaces). */
export type RippleShape = "fan" | "ring"

export interface StripSpec {
  bx: number // template extent along the strip's length axis (after orientation fix)
  bz: number // template extent along the strip's width axis
  axis: number // thin axis of the template mesh
}

export interface RungState {
  obj: SceneObject | null // "Anchor<id>_Rung<n>" - parent of that rung's ribbon (lazily created)
  ribbon: SceneObject | null // "Anchor<id>_Rung<n>_Ribbon" - the single mesh for the whole rung
  mat: Material | null // one material per rung; plane-edge / obstacle fade travels in the ribbon's vertex alpha
  mb: MeshBuilder | null
  active: boolean // lit, waiting to light, or still cooling
  age: number // seconds since this rung was excited; negative while it waits its turn in the sweep
  level: number // current brightness 0..1 (what is drawn right now, before master brightness)
  from: number // level at the moment it was last excited
  peak: number // level it rises to
  rest: number // level it cools down to and holds while its anchor is live (0 = it goes out)
  decay: number // seconds this rung takes to cool from its peak
  bright: number // 0..1 energy of the excitation that lit it (kept for tests)
  color: vec3 // colour captured at excitation, drifts gently afterwards
  radius: number // FIXED distance from anchor centre (cm)
  halfAngle: number // half sector angle at this radius (rad)
  serial: number // increments each time this rung is excited
  poly: number[] // arc polyline in anchor-local XZ: [x0,z0,x1,z1,...] (STRIPS+1 points)
  // obstacle contact (read by RipplesMain; the hook for bubbles later). Refreshed every frame the rung is drawn.
  rim: number // 0..1 deepest the rung has run into any obstacle, as a fraction of the run-up distance
  contactX: number // world XZ of that deepest point
  contactZ: number
  contactSerial: number // the `serial` for which RipplesMain last fired a contact event (so it fires once per excitation)
  geom: RibbonGeom | null // everything about this rung's ribbon that only changes with VisualParams.geomVersion
}

/** A rung's ribbon never moves, so this is worked out once (see buildGeom). One entry per vertex (2 per station). */
export interface RibbonGeom {
  version: number // the VisualParams.geomVersion it was built for
  u: number[] // texture u per station (NOT per vertex)
  x: number[] // anchor-local position (cm)
  z: number[]
  fade: number[] // 0..1 plane-edge / obstacle survival
  splash: number[] // 0..1 splash weight
  hasSplash: boolean // false: no part of this rung can splash
  dirty: boolean // the mesh has not been written since the geometry was built
  splashed: boolean // the mesh currently holds splash brightening
}

export interface VisualParams { // the (x, z) in the callbacks are surface coordinates (world x, z on level surfaces)
  geomVersion: number // RipplesMain bumps this when a slider or obstacle that shapes the rungs or blocks changes
  spacingCm: number // even distance between rungs
  firstRadiusCm: number // distance of rung 1 from the anchor (just outside the glow)
  maxRadiusCm: number // farthest a rung may sit
  rungCount: number // rungs in the ladder (derived from the above, capped by the pool)
  sectorDeg: number
  archCm: number
  stripThicknessCm: number
  brightness: number // master brightness (peak alpha scale)
  maxAlpha: number // hard ceiling on any rung's alpha
  glow: AnchorGlowParams // the soft glow at the anchor (see RipplesAnchorGlow.ts)
  glowRadiusCm: number
  minReachRungs: number // rungs a barely-registering tap still lights
  brightnessFalloff: number // per-rung brightness multiplier (rung n = falloff^(n-1))
  sweepDelaySec: number // delay between one rung lighting and the next
  attackSec: number // time for one rung to rise to its peak (fast)
  cooldownSec: number // time for the nearest rung to cool from its peak (slow)
  outerCoolFactor: number // outermost rung's cooldown as a fraction of the nearest rung's
  restLevel: number // 0..1 faint level every rung cools to and holds while its anchor is live (rung n gets this x falloff^n)
  /** 0..1 survival of a wave at world (x,z) travelling from anchor (ax,az): plane-edge feather, obstacle run-up and shadow. */
  spatial: (ax: number, az: number, x: number, z: number) => number
  /** 0..1 splash weight at world (x,z) for a wave from anchor (ax,az): where the wave meets an obstacle's facing edge. */
  splash: (ax: number, az: number, x: number, z: number) => number
  /** How far (cm) towards the anchor (ax,az) the wave aimed at world (x,z) is held back by an obstacle. 0 = no bending. */
  lag: (ax: number, az: number, x: number, z: number) => number
  /** 0..1 how far into an obstacle (fraction of the run-up) world (x,z) is. */
  rimDepth: (x: number, z: number) => number
  splashGain: number // extra brightness at full splash: x(1 + gain). 0 = no splash
  splashMaxAlpha: number // ceiling on a splashing rung's opacity (maxAlpha only caps the rung body)
  splashSec: number // seconds the splash lasts after the rung lights (it never outlasts the rung's own cooldown)
  splashEnergyInfluence: number // 0..1: how much tap/beat energy scales the splash (0 = always full)
  strips: StripParams // the wave strips that replace ribbons and blocks (see RipplesStrips.ts)
  filament: FilamentParams // the line of light on the outermost lit strip (see RipplesFilament.ts)
  rays: RayParams // the soft rays at a wall star's tips (see RipplesRays.ts)
  bokeh: BokehParams // the soft discs leaving the strips' top edges (see RipplesBokeh.ts)
  eye: () => vec3 // the viewer's head, world
}

const STRIPS = 8 // segments of the coarse arc polyline
const RIBBON_SEGS = 24 // segments along the rung ribbon mesh (25 stations, 50 vertices, 48 triangles)
const RIBBON_WIDTH_MULT = 3 // ribbon is this many times stripThicknessCm wide, so the shader's soft edge has room to fade
const RIBBON_Y = 0.05 // cm above the plane
const RING_RIBBON_SEGS = 48 // a full circle needs twice the segments to look round
const RING_POLY_SEGS = 24 // coarse circle
// The RippleRung shader fades u below 0.15 and above 0.75 (the ends of a fan rung). A ring has no ends, so its u runs
// from RING_U_MIN up to RING_U_MAX and back again: no fade, no seam, and the shimmer still travels.
const RING_U_MIN = 0.2
const RING_U_MAX = 0.7

/**
 * Hold a ribbon's centre line back where its wave has had to get round an obstacle: each station moves towards the
 * anchor (the origin) by its lag, softened with its neighbours so the ribbon doesn't kink. Tangents are redone from the
 * bent points. Leaves everything untouched when nothing lags.
 */
function bendLine(x: number[], z: number[], tx: number[], tz: number[], closed: boolean, lag: (x: number, z: number) => number) {
  const n = x.length
  const raw: number[] = []
  let any = false
  for (let k = 0; k < n; k++) {
    raw.push(lag(x[k], z[k]))
    if (raw[k] > 0.001) any = true
  }
  if (!any) return
  // a closed ring's first and last stations are the same place
  const at = (k: number) => (closed ? (k + n - 1) % (n - 1) : Math.max(0, Math.min(n - 1, k)))
  for (let k = 0; k < n; k++) {
    const l = 0.25 * raw[at(k - 1)] + 0.5 * raw[at(k)] + 0.25 * raw[at(k + 1)]
    const d = Math.sqrt(x[k] * x[k] + z[k] * z[k])
    if (d < 0.001) continue
    const held = Math.max(0, 1 - l / d)
    x[k] *= held
    z[k] *= held
  }
  for (let k = 0; k < n; k++) {
    tx[k] = x[at(k + 1)] - x[at(k - 1)]
    tz[k] = z[at(k + 1)] - z[at(k - 1)]
  }
}

export function stripSpecFromTemplate(tpl: SceneObject): StripSpec {
  const rmv = tpl.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
  const mn = rmv.mesh.aabbMin
  const mx = rmv.mesh.aabbMax
  const ext = [mx.x - mn.x, mx.y - mn.y, mx.z - mn.z]
  let axis = 0
  for (let i = 1; i < 3; i++) if (ext[i] < ext[axis]) axis = i
  // after orientation fix the thin axis points up; length = x extent, width = the remaining horizontal extent
  const bz = axis === 1 ? ext[2] : axis === 2 ? ext[1] : ext[2]
  const bx = axis === 0 ? ext[1] : ext[0]
  return { bx: Math.max(bx, 0.0001), bz: Math.max(bz, 0.0001), axis }
}

function setColor(mat: Material, c: vec3, a: number) {
  // additive blend multiplies rgb by alpha already, so do not premultiply here (it would square the dimming)
  mat.mainPass.baseColor = new vec4(c.x, c.y, c.z, a)
}

/** The audio analysis as the shaders see it. All values 0..1. */
export interface AudioFeed {
  level: number
  low: number
  mid: number
  high: number
  beatPulse: number
  bands: number[] // 8 mel bands, low to high, 0..1
  /** Fill `out` with the 8 bands as they were `secondsAgo` seconds ago. */
  bandsAgo: (secondsAgo: number, out: number[]) => void
}

/**
 * Push the audio analysis into a material's custom shader parameters. The names are the ScriptNames of the
 * Float Parameters in the shader graph: audioLevel (already in RippleRung), plus audioLow, audioMid, audioHigh, beatPulse
 * (add Float Parameters with exactly these ScriptNames whenever a shader wants them; setting one a shader doesn't have is harmless).
 */
export function pushAudio(mat: Material, a: AudioFeed) {
  const pass = mat.mainPass as any
  pass.audioLevel = a.level
  pass.audioLow = a.low
  pass.audioMid = a.mid
  pass.audioHigh = a.high
  pass.beatPulse = a.beatPulse
}

// The sweep line: shows the scan as it happens, then fades.
const SWEEP_WIDTH = 0.6 // of a rung ribbon's width
const SWEEP_ALPHA = 0.85 // material opacity, as a fraction of the first rung's full opacity
const SWEEP_MOVING = 0.75 // vertex opacity of the part still travelling
const SWEEP_CAUGHT = 1 // ...of a part caught on an obstacle
const SWEEP_AT_DROP = 0.35 // ...of a part resting on an edge
const SWEEP_FADE_SEC = 0.4
const STRIP_SINK_BELOW = 0.4 // a wave strip's crest starts to sink when its rung is down to this share of its peak
const SWEEP_BREAK_CM = 5 // neighbouring parts further apart than this (towards the anchor) are not joined

interface Ribbon {
  obj: SceneObject
  mb: MeshBuilder
  mat: Material
}

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

export class AnchorVisual {
  root: SceneObject
  rungs: RungState[] = []
  private glow: AnchorGlow | null = null
  private strips: WaveStrips | null = null // set: this anchor draws wave strips instead of ribbons and blocks
  meetOthers: MeetLine[] = [] // lit strips of the other anchors on this surface; RipplesMain sets it before each update
  private filament: Filament | null = null // wave strip anchors only
  private rays: TipRays | null = null // wave strip anchors only
  private bokeh: BokehSparkles | null = null // wave strip anchors only
  private sweep: Ribbon | null = null
  private sweepRadius = 0
  private sweepFade = 1
  private sweepOver = false
  dirAngle = 0 // yaw of the "away from user" direction: forward = (sin a, cos a) in (x,z)
  shape: RippleShape = "fan"
  surface = Surface.WORLD // the coordinates the ripple maths is done in; the root is turned the same way
  private stripSpec: StripSpec
  private stripTpl: SceneObject
  private name: string
  private ribbonBaseMat: Material // PLACEHOLDER_StripMat: assign the RippleRung shader to it and every ribbon picks it up

  constructor(
    parent: SceneObject,
    name: string,
    stripTpl: SceneObject,
    stripSpec: StripSpec,
    poolSize: number
  ) {
    this.name = name
    this.stripSpec = stripSpec
    this.stripTpl = stripTpl
    this.ribbonBaseMat = (stripTpl.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial
    this.root = global.scene.createSceneObject(name)
    this.root.setParent(parent)
    for (let i = 0; i < poolSize; i++) {
      this.rungs.push({
        obj: null,
        ribbon: null,
        mat: null,
        mb: null,
        active: false,
        age: 0,
        level: 0,
        from: 0,
        peak: 0,
        rest: 0,
        decay: 1,
        bright: 0,
        color: vec3.one(),
        radius: 0,
        halfAngle: 0,
        serial: 0,
        poly: [],
        rim: 0,
        contactX: 0,
        contactZ: 0,
        contactSerial: -1,
        geom: null,
      })
    }
  }

  /** Draw this anchor as wave strips. Call before the first excite. */
  useStrips(p: StripParams, bokehMaterial: Material | null) {
    this.strips = new WaveStrips(this.root, this.name + "_Strips", p.material ? p.material : this.ribbonBaseMat, this.rungs.length)
    // made after the strips, so its light is drawn over them
    this.filament = new Filament(this.root, this.name + "_Filament", this.ribbonBaseMat)
    this.rays = new TipRays(this.root, this.name + "_Rays", this.ribbonBaseMat)
    this.bokeh = new BokehSparkles(this.root, this.name + "_Bokeh", bokehMaterial, this.ribbonBaseMat)
  }

  /** Give this anchor its glow. The material falls back to `template` until one is assigned. */
  addGlow(p: AnchorGlowParams, template: Material) {
    this.glow = new AnchorGlow(this.root, this.name + "_Glow", p.material ? p.material : template)
  }

  /** A beat, a tap or an on-beat tap goes through the anchor's glow. */
  pulseGlow(kind: GlowKind, strength: number = 1) {
    if (this.glow) this.glow.pulse(kind, strength)
  }

  get glowState(): AnchorGlowState | null {
    return this.glow ? this.glow.info : null
  }

  setPosition(p: vec3) {
    this.root.getTransform().setWorldPosition(p)
  }

  /** Lay this anchor on a wall or slope: local +Y = out of the surface. Call before the first excite. */
  setSurface(position: vec3, surface: Surface) {
    this.surface = surface
    const t = this.root.getTransform()
    t.setWorldPosition(position)
    t.setWorldRotation(surface.rotation)
  }

  /** Where the anchor is, in its surface's coordinates. */
  get at(): vec3 {
    return this.surface.toSurface(this.root.getTransform().getWorldPosition())
  }

  /** This anchor's lit wave strips, for the other anchors on its surface to cross. Empty without strips. */
  meetLines(): MeetLine[] {
    return this.strips ? this.strips.lines(this.at) : []
  }

  /** A point of this anchor's frame in the world. */
  toWorld(p: vec3): vec3 {
    return this.root.getTransform().getWorldTransform().multiplyPoint(p)
  }

  /** A world point in this anchor's frame (x, z along the surface, y out of it). */
  toLocal(p: vec3): vec3 {
    return this.root.getTransform().getInvertedWorldTransform().multiplyPoint(p)
  }

  private get segs(): number {
    return this.shape === "ring" ? RING_RIBBON_SEGS : RIBBON_SEGS
  }

  private buildRung(i: number): RungState {
    const r = this.rungs[i]
    const robj = global.scene.createSceneObject(this.name + "_Rung" + i)
    robj.setParent(this.root)
    r.obj = robj
    if (this.strips) {
      // the strips share one mesh: a rung needs no mesh or material of its own
      robj.enabled = false
      return r
    }
    const ribbon = this.makeRibbon(robj, this.name + "_Rung" + i + "_Ribbon")
    r.ribbon = ribbon.obj
    r.mat = ribbon.mat
    r.mb = ribbon.mb
    robj.enabled = false
    return r
  }

  /** One flat ribbon mesh along an arc (a rung, or the sweep line). */
  private makeRibbon(parent: SceneObject, name: string): Ribbon {
    // Layout: position, texture0 (u along the arc, v across), color (rgb white, a = edge/obstacle fade).
    // Vertices 2k (inner side, v=0) and 2k+1 (outer side, v=1) per station k. Positions are filled every frame in fillRibbon().
    const ro = global.scene.createSceneObject(name)
    ro.setParent(parent)
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "color", components: 4 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const verts: number[] = []
    const segs = this.segs
    for (let k = 0; k <= segs; k++) {
      const u = k / segs
      verts.push(0, RIBBON_Y, 0, u, 0, 1, 1, 1, 0)
      verts.push(0, RIBBON_Y, 0, u, 1, 1, 1, 1, 0)
    }
    mb.appendVerticesInterleaved(verts)
    const idx: number[] = []
    for (let k = 0; k < segs; k++) {
      // both triangles CCW seen from above (+Y), given station k+1 lies in the direction of increasing u
      idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2)
    }
    mb.appendIndices(idx)
    const rmv = ro.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = mb.getMesh()
    mb.updateMesh()
    const m = this.ribbonBaseMat.clone()
    m.mainPass.blendMode = BlendMode.Add
    m.mainPass.depthWrite = false
    m.mainPass.twoSided = true // thin sheet
    // vertices move every frame and the first upload is all zeros, so cull against a fixed box (anchor-local cm) instead of the mesh bounds
    m.mainPass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    m.mainPass.frustumCullMin = new vec3(-120, -2, -120)
    m.mainPass.frustumCullMax = new vec3(120, 2, 120)
    rmv.mainMaterial = m
    return { obj: ro, mb, mat: m }
  }

  /**
   * Draw the sweep line for this frame: an arc (fan) or circle (ring) of the rung's own shape that grows with the scan.
   * Wherever it meets something it stays there, brighter on an obstacle and dimmer on an edge, while the rest travels on.
   * Fades once the scan is done and the line has arrived.
   * @param edge 0..1 fade at the edge of the surface at (x, z), surface coordinates
   */
  drawSweep(dt: number, p: VisualParams, scan: SurfaceScan, alpha: number, color: vec3, audio: AudioFeed, edge: (x: number, z: number) => number) {
    if (this.sweepOver) return
    const speed = (2 * scan.reachCm) / Math.max(0.1, scan.s.minSweepSec)
    this.sweepRadius = Math.max(p.glowRadiusCm, Math.min(scan.front(), this.sweepRadius + speed * dt))
    if (scan.done && this.sweepRadius >= scan.reachCm - 0.01) this.sweepFade -= dt / SWEEP_FADE_SEC
    if (this.sweepFade <= 0) {
      if (this.sweep) this.sweep.obj.destroy()
      this.sweep = null
      this.sweepOver = true
      return
    }
    if (!this.sweep) this.sweep = this.makeRibbon(this.root, this.name + "_Sweep")
    const ap = this.at
    const ring = this.shape === "ring"
    const segs = this.segs
    const rad = this.sweepRadius
    const half = (p.stripThicknessCm * RIBBON_WIDTH_MULT * SWEEP_WIDTH) / 2
    const x: number[] = []
    const z: number[] = []
    const a: number[] = []
    for (let k = 0; k <= segs; k++) {
      const q = this.arcPoint(rad, k / segs, p)
      const d = Math.sqrt(q.x * q.x + q.y * q.y)
      const stop = scan.stopToward(q.x, q.y)
      const caught = d > stop.radius
      const held = caught && d > 0.001 ? stop.radius / d : 1
      x.push(q.x * held)
      z.push(q.y * held)
      a.push(!caught ? SWEEP_MOVING : stop.kind === "drop" ? SWEEP_AT_DROP : SWEEP_CAUGHT)
    }
    // where one part is caught far short of its neighbour, break the line: a joining piece would be a long streak
    for (let k = 0; k < segs; k++) {
      const near = Math.sqrt(x[k] * x[k] + z[k] * z[k])
      const next = Math.sqrt(x[k + 1] * x[k + 1] + z[k + 1] * z[k + 1])
      if (Math.abs(next - near) > SWEEP_BREAK_CM) a[k] = a[k + 1] = 0
    }
    for (let k = 0; k <= segs; k++) {
      const along = k / segs
      const u = ring ? RING_U_MIN + (RING_U_MAX - RING_U_MIN) * (1 - Math.abs(along * 2 - 1)) : along
      // across the line: away from the anchor
      const d = Math.sqrt(x[k] * x[k] + z[k] * z[k]) || 1
      const nx = x[k] / d
      const nz = z[k] / d
      const va = a[k] * edge(ap.x + x[k], ap.z + z[k])
      // vertex 2k is the inner side, as on a rung
      this.sweep.mb.setVertexInterleaved(2 * k, [x[k] - half * nx, RIBBON_Y, z[k] - half * nz, u, 0, 1, 1, 1, va])
      this.sweep.mb.setVertexInterleaved(2 * k + 1, [x[k] + half * nx, RIBBON_Y, z[k] + half * nz, u, 1, 1, 1, 1, va])
    }
    this.sweep.mb.updateMesh()
    setColor(this.sweep.mat, color, Math.min(p.maxAlpha, p.brightness) * SWEEP_ALPHA * alpha * smooth(this.sweepFade))
    pushAudio(this.sweep.mat, audio)
  }

  /** The point (anchor-local x, z in a vec2) at `along` 0..1 of the arc or circle with radius `rad`. */
  private arcPoint(rad: number, along: number, p: VisualParams): vec2 {
    if (this.shape === "ring") {
      const a = along * 2 * Math.PI
      const k = this.strips ? starScale(a, this.dirAngle, p.strips.starPoints, p.strips.starDepth, p.strips.starSharpness) : 1
      return new vec2(Math.sin(a) * rad * k, Math.cos(a) * rad * k)
    }
    // the same arch as buildGeom (keep these formulas in step)
    const fx = Math.sin(this.dirAngle)
    const fz = Math.cos(this.dirAngle)
    const lx = Math.cos(this.dirAngle)
    const lz = -Math.sin(this.dirAngle)
    const uu = along * 2 - 1
    const spread = 0.45 + 0.55 * Math.min(1, rad / p.maxRadiusCm)
    const lat = rad * Math.sin((p.sectorDeg * Math.PI) / 180) * spread * uu
    const fwd = rad - p.archCm * uu * uu * (0.4 + 0.6 * Math.min(1, rad / p.maxRadiusCm))
    return new vec2(fx * fwd + lx * lat, fz * fwd + lz * lat)
  }

  /** Something this anchor's ripples stop at has changed: work their shapes out again. */
  reshape() {
    for (const r of this.rungs) r.geom = null
    if (this.strips) this.strips.reshape()
  }

  /** Number of rungs in use for these params. */
  rungCountFor(p: VisualParams): number {
    // wave strip stars are kept smaller than the ladder, so they sit at a similar size to the fans
    const n = this.strips && this.shape === "ring" ? Math.min(p.rungCount, Math.round(p.strips.starRungs)) : p.rungCount
    return Math.max(1, Math.min(this.rungs.length, n))
  }

  /**
   * A tap or beat arrives with `energy` 0..1. Rungs light in order from the nearest outward (each waiting
   * sweepDelaySec after the last). Reach = minReachRungs for a barely-registering hit, all rungs for a full one;
   * brightness falls with rung number. A rung that is already lit is never dimmed by a new hit.
   */
  excite(energy: number, p: VisualParams, color: vec3, fromTap: boolean = false) {
    const n = this.rungCountFor(p)
    const e = Math.max(0, Math.min(1, energy))
    const reach = p.minReachRungs + (n - p.minReachRungs) * Math.max(0, (e - 0.4) / 0.6)
    let farthest = -1 // the farthest strip this wave lights: where its trails leave from
    for (let i = 0; i < n; i++) {
      const vis = Math.max(0, Math.min(1, reach - i))
      const peak = e * Math.pow(p.brightnessFalloff, i) * vis
      if (peak < 0.01) continue
      farthest = i
      const r = this.rungs[i].obj ? this.rungs[i] : this.buildRung(i)
      if (r.active && r.age < p.attackSec) {
        // a wave is on its way here or still rising: it carries on, to the stronger of the two. Restarting it on every
        // beat would stall rungs mid-rise and keep the outer ones from ever lighting.
        if (peak > r.peak) {
          if (smooth(Math.max(0, r.age) / p.attackSec) > 0.9) r.age = p.attackSec * 0.5 // all but risen: give it time to rise again
          const t = smooth(Math.max(0, r.age) / p.attackSec)
          r.from = (r.level - peak * t) / (1 - t) // so the level doesn't jump
          r.peak = peak
          r.bright = e
          r.color = color
        }
        continue
      }
      const startLevel = r.active ? r.level : 0
      r.from = startLevel
      r.peak = Math.max(peak, startLevel)
      r.rest = Math.min(r.peak, Math.max(0, p.restLevel) * Math.pow(p.brightnessFalloff, i))
      r.age = -i * p.sweepDelaySec
      r.decay = p.cooldownSec * (n > 1 ? 1 + (p.outerCoolFactor - 1) * (i / (n - 1)) : 1)
      r.bright = e
      r.color = color
      r.radius = p.firstRadiusCm + i * p.spacingCm
      r.serial++
      if (!r.active && r.mat) setColor(r.mat, color, 0) // starts invisible; update() fades it in (no pop)
      r.active = true
      ;(r.obj as SceneObject).enabled = true
    }
    // the farthest strip this wave lights lets out a puff once its crest is up
    if (this.bokeh && p.bokeh.enabled && farthest >= 0) this.bokeh.schedule(farthest, Math.max(0, p.attackSec - this.rungs[farthest].age) + PUFF_AFTER_UP_SEC, e)
    if (this.rays && farthest >= 0 && this.shape === "ring" && p.rays.enabled && (fromTap || e >= p.rays.beatEnergy)) {
      this.rays.schedule(Math.max(0, p.attackSec * 0.5 - this.rungs[farthest].age), this.rungs[farthest].radius, e)
    }
  }

  /**
   * Work out everything about a rung's ribbon that does not change from frame to frame: the coarse arc polyline, the 50
   * vertex positions, their plane-edge / obstacle fade, splash weight and wall dimming, and the deepest rim contact.
   * Anchors and rungs never move, so this only runs again when p.geomVersion changes.
   * Inner vertex 2k = P + s*n, outer vertex 2k+1 = P - s*n, with n = (tz, -tx) from the arc tangent (keeps the winding up-facing).
   */
  private buildGeom(r: RungState, p: VisualParams, ap: vec3): RibbonGeom {
    const rad = r.radius
    const a0 = this.dirAngle
    const fx = Math.sin(a0)
    const fz = Math.cos(a0)
    const lx = Math.cos(a0)
    const lz = -Math.sin(a0)
    const sector = (p.sectorDeg * Math.PI) / 180
    // fans out a bit with distance: starts narrower, widens to the full sector
    const spread = 0.45 + 0.55 * Math.min(1, rad / p.maxRadiusCm)
    const halfW = rad * Math.sin(sector) * spread
    const c = 0.4 + 0.6 * Math.min(1, rad / p.maxRadiusCm)
    r.halfAngle = Math.atan2(halfW, rad)
    const segs = this.segs
    // coarse arc (8 segments), anchor-local: the rung's centre line, for checks that don't need the full ribbon
    const ring = this.shape === "ring"
    if (ring) r.halfAngle = Math.PI
    const poly: number[] = []
    const star = ring && this.strips !== null
    const polySegs = star ? starSegments(p.strips.starPoints) : ring ? RING_POLY_SEGS : STRIPS
    for (let k = 0; k <= polySegs; k++) {
      let qx: number
      let qz: number
      if (ring) {
        const a = (k / polySegs) * 2 * Math.PI
        const sk = star ? starScale(a, this.dirAngle, p.strips.starPoints, p.strips.starDepth, p.strips.starSharpness) : 1
        qx = Math.sin(a) * rad * sk
        qz = Math.cos(a) * rad * sk
      } else {
        const u = (k / polySegs) * 2 - 1
        const lat = halfW * u
        const fwd = rad - p.archCm * u * u * c
        qx = fx * fwd + lx * lat
        qz = fz * fwd + lz * lat
      }
      const d = Math.sqrt(qx * qx + qz * qz)
      const held = d > 0.001 ? 1 - p.lag(ap.x, ap.z, ap.x + qx, ap.z + qz) / d : 1
      poly.push(qx * held, qz * held)
    }
    r.poly = poly

    const s = (p.stripThicknessCm * RIBBON_WIDTH_MULT) / 2
    const g: RibbonGeom = { version: p.geomVersion, u: [], x: [], z: [], fade: [], splash: [], hasSplash: false, dirty: true, splashed: false }
    let bestRim = 0
    let bestX = 0
    let bestZ = 0
    // the centre line first: its points and tangents, before any bending
    const cx: number[] = []
    const cz: number[] = []
    const ctx: number[] = []
    const ctz: number[] = []
    for (let k = 0; k <= segs; k++) {
      const along = k / segs
      const uu = along * 2 - 1
      const lat = halfW * uu
      const fwd = rad - p.archCm * uu * uu * c
      let px = fx * fwd + lx * lat
      let pz = fz * fwd + lz * lat
      // tangent = d(point)/du
      const dfwd = -2 * p.archCm * uu * c
      let tx = fx * dfwd + lx * halfW
      let tz = fz * dfwd + lz * halfW
      if (ring) {
        const a = along * 2 * Math.PI
        px = Math.sin(a) * rad
        pz = Math.cos(a) * rad
        tx = Math.cos(a)
        tz = -Math.sin(a)
        g.u.push(RING_U_MIN + (RING_U_MAX - RING_U_MIN) * (1 - Math.abs(uu)))
      } else {
        g.u.push(along)
      }
      cx.push(px)
      cz.push(pz)
      ctx.push(tx)
      ctz.push(tz)
    }
    bendLine(cx, cz, ctx, ctz, ring, (x, z) => p.lag(ap.x, ap.z, ap.x + x, ap.z + z))
    for (let k = 0; k <= segs; k++) {
      const px = cx[k]
      const pz = cz[k]
      let tx = ctx[k]
      let tz = ctz[k]
      const tl = Math.sqrt(tx * tx + tz * tz) || 1
      tx /= tl
      tz /= tl
      const nx = tz
      const nz = -tx
      const wx = ap.x + px
      const wz = ap.z + pz
      const rim = p.rimDepth(wx, wz)
      if (rim > bestRim) {
        bestRim = rim
        bestX = wx
        bestZ = wz
      }
      // each edge of the ribbon is faded where it actually lies, so a wide ribbon doesn't carry its centre's light into a wall
      for (let side = 0; side < 2; side++) {
        const off = side === 0 ? s : -s
        const vx = px + off * nx
        const vz = pz + off * nz
        const fade = p.spatial(ap.x, ap.z, ap.x + vx, ap.z + vz)
        const splash = fade > 0 ? p.splash(ap.x, ap.z, ap.x + vx, ap.z + vz) : 0
        if (splash > 0) g.hasSplash = true
        g.x.push(vx)
        g.z.push(vz)
        g.fade.push(fade)
        g.splash.push(splash)
      }
    }
    r.rim = bestRim
    r.contactX = bestX
    r.contactZ = bestZ
    r.geom = g
    return g
  }

  /**
   * Write the rung ribbon's 50 vertices from its cached geometry. Only the vertex alpha ever changes (while splashing),
   * so a rung that is just lit or cooling leaves its mesh alone: the material alpha carries that.
   * Vertex colour alpha = the plane-edge / obstacle survival factor at that vertex (the shader multiplies by it).
   */
  private fillRibbon(r: RungState, g: RibbonGeom, splashAmt: number, keff: number) {
    const splashing = splashAmt > 0
    if (!g.dirty && !splashing && !g.splashed) return
    const mb = r.mb as MeshBuilder
    for (let v = 0; v < g.x.length; v++) {
      const side = v & 1
      // splash: brighten where the wave meets an obstacle. The material alpha was raised by keff, so divide it back out
      // here: with no splash weight the vertex alpha is fade / keff and the two cancel exactly.
      const fade = splashing ? g.fade[v] * (1 + splashAmt * g.splash[v]) : g.fade[v]
      const alphaV = Math.min(1, fade / keff)
      mb.setVertexInterleaved(2 * (v >> 1) + side, [g.x[v], RIBBON_Y, g.z[v], g.u[v >> 1], side, 1, 1, 1, alphaV])
    }
    g.dirty = false
    g.splashed = splashing
    mb.updateMesh()
  }

  /**
   * @param alpha anchor-level alpha (1 live, fading to 0 when stale)
   * @returns number of rungs currently lit
   */
  update(dt: number, p: VisualParams, alpha: number, audio: AudioFeed, color: vec3): number {
    const audioLevel = audio.level
    let lit = 0
    const ap = this.at
    if (this.glow) this.glow.update(dt, p.glow, alpha, color, (m) => pushAudio(m, audio))
    // one context for the whole frame (it was being rebuilt for every rung)
    const context = this.strips ? this.stripContext(dt, p, ap) : null
    for (let i = 0; i < this.rungs.length; i++) {
      const r = this.rungs[i]
      if (!r.active || !r.obj) continue
      r.age += dt
      let lvl = r.level
      if (r.age >= 0) {
        if (r.age < p.attackSec) {
          lvl = r.from + (r.peak - r.from) * smooth(r.age / p.attackSec) // quick, soft rise
        } else {
          const x = (r.age - p.attackSec) / Math.max(0.05, r.decay)
          // slow, soft cool-down. Wave strips stay strong for longer, then let go
          const fall = x >= 1 ? 0 : this.strips ? 1 - x * x : (1 - x) * (1 - x)
          lvl = r.rest + (r.peak - r.rest) * fall // cools to the faint rest level, not to nothing
        }
      }
      r.level = lvl
      if (r.age >= p.attackSec && lvl < 0.004) {
        r.active = false
        r.level = 0
        r.obj.enabled = false
        if (this.strips) this.strips.hide(i)
        continue
      }
      if (lvl > 0.01) lit++
      r.radius = p.firstRadiusCm + i * p.spacingCm
      // gentle drift: colour eases toward the live audio colour
      r.color = r.color.add(color.sub(r.color).uniformScale(Math.min(1, dt * 0.3)))
      const a = Math.min(p.maxAlpha, p.brightness * lvl * alpha * (0.85 + 0.15 * Math.min(1, audioLevel)))
      const g = r.geom && r.geom.version === p.geomVersion ? r.geom : this.buildGeom(r, p, ap)
      if (this.strips) {
        // the crest keeps following the music at full height, and sinks only in the last part of the cool-down
        const gain = r.peak > 0.001 ? smooth(lvl / r.peak / STRIP_SINK_BELOW) * alpha : 0
        this.strips.draw(i, p.strips, context as StripContext, r.radius, r.color, a, gain, audio.bandsAgo)
        continue
      }
      // splash: strongest right after the rung lights, easing off over splashSec; a stronger tap/beat splashes more.
      // The material alpha rises by keff (up to splashMaxAlpha); fillRibbon divides it out everywhere except at the contact.
      let splashAmt = 0
      let keff = 1
      let matAlpha = a
      if (g.hasSplash && p.splashGain > 0 && a > 0.0005) {
        const env = 1 - smooth((r.age - p.attackSec) / Math.max(0.05, p.splashSec))
        const en = 1 + (r.bright - 1) * p.splashEnergyInfluence
        splashAmt = p.splashGain * env * Math.max(0, en)
        if (splashAmt > 0.001) {
          matAlpha = Math.max(a, Math.min(p.splashMaxAlpha, a * (1 + splashAmt)))
          keff = matAlpha / a
        } else {
          splashAmt = 0
        }
      }
      this.fillRibbon(r, g, splashAmt, keff)
      // overall brightness only: the soft sides, the end taper (shader, from u) and the plane-edge / obstacle fade
      // (vertex alpha) are applied by the RippleRung shader
      const mat = r.mat as Material
      setColor(mat, r.color, matAlpha)
      // feeds the RippleRung shader's audio parameters (audioLevel today; audioLow/Mid/High and beatPulse once the shader has them)
      pushAudio(mat, audio)
      ;(r.ribbon as SceneObject).enabled = a > 0.002
    }
    if (this.strips) {
      this.strips.finish(color)
      this.strips.music(p.strips, audio.bands, dt)
      pushAudio(this.strips.material, audio)
      this.updateFilament(dt, p, alpha, audio)
      this.updateRays(dt, p, ap, alpha, color, audio)
      this.updateBokeh(dt, p, ap, alpha, audio)
    }
    return lit
  }

  private stripContext(dt: number, p: VisualParams, ap: vec3): StripContext {
    return { dirAngle: this.dirAngle, ring: this.shape === "ring", sectorDeg: p.sectorDeg, archCm: p.archCm, maxRadiusCm: p.maxRadiusCm, anchor: ap, geomVersion: p.geomVersion, dt, spatial: p.spatial, others: this.meetOthers }
  }

  /** The colour the strips show at their crest: the strip material's Top Colour, or `fallback` without one. */
  private crestColor(p: VisualParams, fallback: vec3): vec3 {
    const material = p.strips.material
    const top = material ? ((material.mainPass as any).topColour as vec4 | undefined) : undefined
    return top ? new vec3(top.x, top.y, top.z) : fallback
  }

  /** Rays belong to wall stars: they start inside the tips of the strip a wave reaches. */
  private updateRays(dt: number, p: VisualParams, ap: vec3, alpha: number, color: vec3, audio: AudioFeed) {
    const rays = this.rays
    if (!rays || (!p.rays.enabled && rays.idle)) return
    rays.update(p.rays, p.strips, this.stripContext(dt, p, ap), alpha, this.crestColor(p, color))
    pushAudio(rays.material, audio)
  }

  /** The bokeh puff leaves the top edge of the farthest strip a new wave reaches. */
  private updateBokeh(dt: number, p: VisualParams, ap: vec3, alpha: number, audio: AudioFeed) {
    const bokeh = this.bokeh
    const strips = this.strips
    if (!bokeh || !strips || (!p.bokeh.enabled && bokeh.idle)) return
    // which way gravity pulls in this anchor's frame: straight in on a table, down the wall on a wall
    const here = this.toWorld(vec3.zero())
    const down = this.toLocal(here.add(new vec3(0, -1, 0))).sub(this.toLocal(here)).normalize()
    bokeh.update(p.bokeh, this.stripContext(dt, p, ap), (i) => strips.crest(i), alpha, this.toLocal(p.eye()), audio.bands, down)
    pushAudio(bokeh.material, audio)
  }

  /** The filament follows the outermost strip that is showing. */
  private updateFilament(dt: number, p: VisualParams, alpha: number, audio: AudioFeed) {
    const filament = this.filament
    const strips = this.strips
    if (!filament || !strips) return
    if (!p.filament.enabled) {
      if (filament.visible) filament.hide()
      return
    }
    let i = this.rungs.length - 1
    while (i >= 0 && !(this.rungs[i].active && this.rungs[i].level - this.rungs[i].rest > 0.01 && strips.crest(i))) i--
    if (i < 0 || !p.filament.enabled) {
      filament.hide()
      return
    }
    const r = this.rungs[i]
    // it dims with the strip's own brightness; a stronger tap or beat is brighter
    const presence = (r.peak > 0.001 ? Math.min(1, Math.max(0, r.level - r.rest) / r.peak) : 0) * (0.5 + 0.5 * r.bright) * alpha
    const fresh = r.age >= 0 && r.age < p.attackSec + 0.1
    const color = this.crestColor(p, r.color)
    filament.draw(dt, p.filament, i, r.serial, fresh, strips.crest(i)!, this.shape === "ring", presence, this.toLocal(p.eye()), color, audio.bands, p.strips.starPoints)
    pushAudio(filament.material, audio)
  }

  destroy() {
    this.root.destroy()
  }
}
