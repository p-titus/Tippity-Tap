// RipplesRays - plain class (not a component): the soft rays at the tips of ONE wall star, used while Use Strips and Use
// Tip Rays are on. When a tap or a strong beat's wave arrives, a straight ray fades in at every tip of the farthest strip
// that wave lights, then fades out where it is. Rays lie flat on the surface: they never turn, wander or travel.
// ONE additive mesh per anchor (one draw call), using a copy of the rung material (the learner's RippleRung shader). It
// holds two sets of rays, so a wave reaching a different strip fades in while the last one is still fading out.
// The mesh is rewritten only while rays are showing.
// Must not: decide anchor logic or audio analysis. AnchorVisual says when a wave is on its way, and how far it goes.

import { StripContext, StripParams } from "./RipplesStrips"

export interface RayParams {
  enabled: boolean
  lengthCm: number // from the start of a ray (inside the tip) to its end
  insetCm: number // how far inside the tip a ray starts
  widthCm: number // the ribbon's width up to the tip; it tapers beyond
  brightness: number // 1 = the shader's full alpha
  whiten: number // 0 = the strip's colour, 1 = white
  riseSec: number // about how long a ray takes to appear
  fadeSec: number // about how long it takes to fade away
  beatEnergy: number // beats with at least this much energy light the rays (taps always do)
}

const SLOTS = 2
const TAIL_STATIONS = 4 // stations from the tip to the end
const STATIONS = TAIL_STATIONS + 2 // plus the start and the tip
const Y = 0.1 // cm above the surface plane: just over the strips' feet
const MIN_GAP_SEC = 0.34 // fewer than 3 pulses a second
const START_ALPHA = 0 // brightness where a ray starts, as a share of its brightness at the tip: it fades in, no hard end
const END_WIDTH = 0.3 // width left at the far end
const TAIL_CURVE = 1.2 // 1 = brightness falls evenly beyond the tip; higher = more of it close to the tip
const SETTLE = 2.3 // time constants in "about this long" (90% of the way there)
const U_MIN = 0.2 // the RippleRung shader fades u below 0.15 and above 0.75
const U_MAX = 0.7

interface Pending {
  wait: number // seconds until the wave arrives
  radius: number
  energy: number
}

interface Slot {
  radius: number // tip distance from the anchor; 0 = never used
  level: number // current brightness 0..1
  target: number // the level it is rising to
  rising: boolean
}

export class TipRays {
  private obj: SceneObject
  private mat: Material
  private mb: MeshBuilder | null = null
  private points = 0
  private pending: Pending[] = []
  private slots: Slot[] = []
  private sincePulse = MIN_GAP_SEC

  constructor(parent: SceneObject, name: string, baseMat: Material) {
    this.obj = global.scene.createSceneObject(name)
    this.obj.setParent(parent)
    this.obj.createComponent("Component.RenderMeshVisual")
    const m = baseMat.clone()
    m.mainPass.blendMode = BlendMode.Add
    m.mainPass.depthWrite = false
    m.mainPass.twoSided = true
    // vertices move and the first upload is all zeros: cull against a fixed box (anchor-local cm), not the mesh bounds
    m.mainPass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    m.mainPass.frustumCullMin = new vec3(-140, -2, -140)
    m.mainPass.frustumCullMax = new vec3(140, 2, 140)
    ;(m.mainPass as any).coreWidth = 0.5
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial = m
    this.mat = m
    for (let s = 0; s < SLOTS; s++) this.slots.push({ radius: 0, level: 0, target: 0, rising: false })
    this.obj.enabled = false
  }

  /** Nothing is waiting and nothing is lit, so an update would do nothing. (Its timer only matters once something is.) */
  get idle(): boolean {
    return this.pending.length === 0 && !this.obj.enabled && !this.slots.some((s) => s.level > 0 || s.rising)
  }

  get material(): Material {
    return this.mat
  }

  /** A wave is on its way to the strip `radius` cm out and arrives in `wait` seconds. */
  schedule(wait: number, radius: number, energy: number) {
    this.pending.push({ wait, radius, energy })
  }

  private build(points: number) {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "color", components: 4 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const rays = SLOTS * points
    const verts: number[] = []
    for (let k = 0; k < rays * STATIONS * 2; k++) verts.push(0, Y, 0, 0, 0, 1, 1, 1, 0)
    mb.appendVerticesInterleaved(verts)
    const idx: number[] = []
    for (let r = 0; r < rays; r++) {
      for (let k = 0; k < STATIONS - 1; k++) {
        const a = (r * STATIONS + k) * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    mb.appendIndices(idx)
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh = mb.getMesh()
    mb.updateMesh()
    this.mb = mb
    this.points = points
  }

  /** A wave has arrived: brighten the set already on that strip, or take over the fainter one. */
  private pulse(radius: number, energy: number) {
    const level = 0.5 + 0.5 * Math.max(0, Math.min(1, energy))
    let slot = this.slots.find((s) => s.level > 0 && Math.abs(s.radius - radius) < 0.01)
    if (!slot) {
      slot = this.slots.reduce((a, b) => (b.level < a.level ? b : a))
      slot.radius = radius
      slot.level = 0
    }
    slot.target = Math.max(level, slot.level)
    slot.rising = true
  }

  /**
   * Call once per frame.
   * @param alpha anchor-level alpha (1 live, fading to 0 when stale)
   * @param stripColor the colour the strips show at their crest
   */
  update(p: RayParams, sp: StripParams, c: StripContext, alpha: number, stripColor: vec3) {
    const dt = c.dt
    this.sincePulse += dt
    for (const q of this.pending) q.wait -= dt
    const due = this.pending.filter((q) => q.wait <= 0)
    this.pending = this.pending.filter((q) => q.wait > 0)
    if (due.length > 0 && p.enabled && c.ring && this.sincePulse >= MIN_GAP_SEC) {
      // waves arriving together make one pulse: the strongest of them
      const q = due.reduce((a, b) => (b.energy > a.energy ? b : a))
      this.pulse(q.radius, q.energy)
      this.sincePulse = 0
    }

    let any = false
    for (const s of this.slots) {
      if (s.level <= 0 && !s.rising) continue
      if (s.rising) {
        s.level = Math.min(s.target, s.level + (s.target * dt) / Math.max(0.01, p.riseSec))
        if (s.level >= s.target) s.rising = false
      } else {
        s.level *= Math.exp((-dt * SETTLE) / Math.max(0.05, p.fadeSec))
        if (s.level < 0.01) s.level = 0
      }
      if (s.level > 0) any = true
    }
    if (!p.enabled || !c.ring || !any) {
      this.obj.enabled = false
      return
    }

    const points = Math.max(3, Math.round(sp.starPoints))
    if (!this.mb || this.points !== points) this.build(points)
    const mb = this.mb as MeshBuilder
    const length = Math.max(0.5, p.lengthCm)
    const inset = Math.max(0, Math.min(length * 0.8, p.insetCm))
    for (let s = 0; s < SLOTS; s++) {
      const slot = this.slots[s]
      for (let t = 0; t < points; t++) {
        const a = c.dirAngle - (t / points) * 2 * Math.PI // the same tips as the strips: one points forward
        const dx = Math.sin(a)
        const dz = Math.cos(a)
        const start = Math.max(0, slot.radius - inset)
        let open = 1 // light never carries on past a stop: this only goes down along a ray
        for (let k = 0; k < STATIONS; k++) {
          const tail = Math.max(0, k - 1) / TAIL_STATIONS // 0 at the start and the tip, 1 at the end
          const d = k === 0 ? start : start + inset + (length - inset) * tail
          const x = dx * d
          const z = dz * d
          if (slot.level > 0) open = Math.min(open, c.spatial(c.anchor.x, c.anchor.z, c.anchor.x + x, c.anchor.z + z))
          const shape = k === 0 ? START_ALPHA : Math.pow(1 - tail, TAIL_CURVE)
          const half = (p.widthCm / 2) * (1 - (1 - END_WIDTH) * tail)
          const va = slot.level * shape * open * alpha
          const u = U_MIN + (U_MAX - U_MIN) * ((d - start) / length)
          const base = ((s * points + t) * STATIONS + k) * 2
          mb.setVertexInterleaved(base, [x + dz * half, Y, z - dx * half, u, 0, 1, 1, 1, va])
          mb.setVertexInterleaved(base + 1, [x - dz * half, Y, z + dx * half, u, 1, 1, 1, 1, va])
        }
      }
    }
    mb.updateMesh()

    const w = Math.max(0, Math.min(1, p.whiten))
    const col = stripColor.add(vec3.one().sub(stripColor).uniformScale(w))
    const rgba = new vec4(col.x, col.y, col.z, 1)
    const pass = this.mat.mainPass as any
    pass.tailColor = rgba
    pass.leadColor = rgba
    pass.hotColor = rgba
    pass.shimmerColor = rgba
    pass.baseColor = new vec4(col.x, col.y, col.z, p.brightness)
    this.obj.enabled = true
  }
}
