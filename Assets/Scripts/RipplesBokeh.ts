// RipplesBokeh - plain class (not a component): the bokeh "feathers" of ONE anchor, used while Use Strips and Use Bokeh are
// on. Each tap or beat sends one wave outwards; when it has risen on the FARTHEST strip it reaches, that strip lets out a
// puff: a few soft discs thrown out of three small piles along its top edge (a bigger one in the middle). They are
// born INSIDE the fan, about halfway up its wall, small and unseen; they become visible and grow as the push carries them
// out through its face (so they come out of the fan, not out of the air above it), and drag stops the push within about
// 0.3 s. Then they float: swaying gently, sinking slowly with
// gravity (on a wall, down the wall) and fading out. The beat never steers a disc after birth; it only sends new puffs.
// Each disc is given one of the 8 audio bands when it is born (louder bands more likely). The band decides its colour
// (Low Color through Mid Color to High Color) and its size (bass large, treble small), and while it lives that band
// (smoothed) swells and brightens it.
// Comfort: every path is short and decided at birth, lift is capped, discs fade out close to the head, and puffs come
// fewer than 2 times a second.
// Obstacles and edges: a disc is born only where the strip shows, and dims if its drift would end past a stop.
// ONE additive mesh per anchor (one draw call): a square per disc, turned to face the viewer. Dead discs have no size.
// The SCRIPT owns place, size, colour and brightness; the learner's shader owns the shape of the disc
// (contract in devpost/bokeh-shader-recipe.md):
//   texture0 = 0..1 across and up the square
//   color.rgb = the disc's colour,  color.a = how bright it is
// Without a bokeh material a copy of the rung material (RippleRung) stands in. That shader ignores vertex colour, so all
// discs then take the colour of the first disc of the newest puff.
// Must not: decide anchor logic or audio analysis. AnchorVisual says which strip a wave is heading for.

import { CrestLine, StripContext } from "./RipplesStrips"

export interface BokehParams {
  enabled: boolean
  material: Material | null // the learner's bokeh material; null = the rung material stands in
  countMin: number // discs in one puff for a barely-registering hit...
  countMax: number // ...and for a full one
  sizeMinCm: number // treble discs
  sizeMaxCm: number // bass discs
  lifeMinSec: number
  lifeMaxSec: number
  speedMinCm: number // cm per second at the moment of the puff
  speedMaxCm: number
  liftMaxCm: number // a disc never rises more than this off the surface after birth
  sinkCm: number // cm per second a disc sinks with gravity once the puff has slowed
  swayCm: number // how far it sways to each side
  swaySec: number // time for one sway there and back
  audioSwell: number // how much its band swells it: 0.25 = from 25% smaller (silent) to 25% larger (full)
  brightness: number // 1 = the shader's full alpha
  whiten: number // 0 = the band's colour, 1 = white
  lowColor: vec3 // the colour of the lowest band...
  midColor: vec3 // ...the middle bands...
  highColor: vec3 // ...and the highest
}

/** Seconds after a strip's crest is fully up that its puff leaves. AnchorVisual adds this to the crest's own rise time. */
export const PUFF_AFTER_UP_SEC = 0.25

const POOL = 96 // most discs one anchor can show; further births are skipped, so none is cut off
const MIN_WAVE_GAP_SEC = 0.5 // fewer than 2 puffs a second
const DRAG_SEC = 0.3 // time constant of the push: total travel is speed x this; it is fastest at this time, and gentle at the start
const SINK_FROM_SEC = 0.4 // gravity takes hold once the push has mostly gone
const SINK_EASE_SEC = 0.8 // ...and builds up over about this long
const FADE_IN_SEC = 0.03 // just enough to avoid a hard first frame
const START_HEIGHT = 0.45 // a disc starts this share of the way up the crest's wall
const EMERGE_SHARE = 0.5 // it is fully visible, and full size, once it has moved this share of its crest's height...
const EMERGE_MIN_CM = 0.12 // ...but never less than this (outer fans are barely off the ground)...
const EMERGE_MAX_CM = 0.8 // ...or more than this (tall crests)
const EMERGE_SIZE = 0.4 // its size when it starts, as a share of full
const LIFT_LEVEL_DEG: [number, number] = [5, 28] // angle off the surface on fans (level surfaces): mostly away from the strip...
const LIFT_WALL_DEG: [number, number] = [15, 45] // ...and on wall stars, where "up" is towards the viewer
const CONE_LEVEL_DEG = 25 // each disc leaves up to this far to either side of straight out (fans)...
const CONE_WALL_DEG = 40 // ...and (wall stars)
const FLOOR_CM = 0.15 // a disc never goes below this off the surface
const MIN_OPEN = 0.35 // no birth where a stop or end fade has dimmed the strip more than this
const PILE_SPREAD = 0.07 // how far (share of the strip) a pile's discs start to each side of its centre
const FAN_PILES = [
  { at: 0.5, share: 0.5 },
  { at: 0.22, share: 0.25 },
  { at: 0.78, share: 0.25 },
]
const RING_PILES = 3 // evenly spaced round a star, from a random start
const BAND_FLOOR = 0.05 // weight a silent band still has when a disc picks its band
const SIZE_JITTER = 0.25 // a disc's size is its band's size, +/- this share
const RISE_SEC = 0.2 // smoothing of each disc's band, so it glows rather than flickers
const FALL_SEC = 0.5
const QUIET_BRIGHT = 0.6 // brightness with its band silent, as a share of with it full
const NEAR_GONE_CM = 20 // invisible this close to the head...
const NEAR_FULL_CM = 35 // ...and fully visible from here
const SETTLE = 2.3 // time constants in "about this long" (90% of the way there)

interface Disc {
  age: number
  life: number // 0 = the slot is free
  x: number // birth place, anchor-local
  y: number
  z: number
  dx: number // unit direction the push goes, along the surface
  dz: number
  speed: number
  lift: number // the share of its travel that goes up...
  out: number // ...and along the surface
  size: number
  phase: number // of the sway
  band: number // which of the audio bands it follows
  level: number // that band, smoothed
  bright: number // from the strength of the hit, the strip's fade and the anchor's
  endOpen: number // 0..1 opacity left where its push ends
  emergeCm: number // how far it has to move to be fully visible: about half its crest's height
  color: vec3
}

interface Pending {
  rung: number
  wait: number // seconds until the puff
  energy: number
}

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

const between = (a: number, b: number, t: number) => Math.min(a, b) + Math.abs(b - a) * t

const mixColor = (a: vec3, b: vec3, t: number) => a.add(b.sub(a).uniformScale(Math.max(0, Math.min(1, t))))

export class BokehSparkles {
  private obj: SceneObject
  private mat: Material
  private standIn: boolean
  private mb: MeshBuilder | null = null
  private discs: Disc[] = []
  private pending: Pending[] = []
  private sinceWave = MIN_WAVE_GAP_SEC

  constructor(parent: SceneObject, name: string, ownMat: Material | null, standInMat: Material) {
    this.obj = global.scene.createSceneObject(name)
    this.obj.setParent(parent)
    this.obj.createComponent("Component.RenderMeshVisual")
    this.standIn = !ownMat
    const m = (ownMat ? ownMat : standInMat).clone()
    m.mainPass.blendMode = BlendMode.Add
    m.mainPass.depthWrite = false
    m.mainPass.twoSided = true
    // vertices move and the first upload is all zeros: cull against a fixed box (anchor-local cm), not the mesh bounds
    m.mainPass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    m.mainPass.frustumCullMin = new vec3(-140, -5, -140)
    m.mainPass.frustumCullMax = new vec3(140, 35, 140)
    if (this.standIn) (m.mainPass as any).coreWidth = 0.5
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial = m
    this.mat = m
    this.obj.enabled = false
  }

  /** Nothing is waiting and no disc is showing. */
  get idle(): boolean {
    return this.pending.length === 0 && !this.discs.some((d) => d.life > 0)
  }

  get material(): Material {
    return this.mat
  }

  /**
   * A new wave is heading out. Ignored if the last puff was too recent.
   * @param rung the farthest strip the wave lights: the puff leaves from its top edge
   * @param wait seconds until that strip's crest is up, plus PUFF_AFTER_UP_SEC
   * @param energy 0..1 strength of the tap or beat
   */
  schedule(rung: number, wait: number, energy: number) {
    if (this.sinceWave < MIN_WAVE_GAP_SEC) return
    this.sinceWave = 0
    this.pending.push({ rung, wait, energy })
  }

  private build() {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "color", components: 4 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const verts: number[] = []
    for (let k = 0; k < POOL * 4; k++) verts.push(0, 0, 0, 0, 0, 0, 0, 0, 0)
    mb.appendVerticesInterleaved(verts)
    const idx: number[] = []
    for (let d = 0; d < POOL; d++) {
      const a = d * 4
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
    mb.appendIndices(idx)
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh = mb.getMesh()
    mb.updateMesh()
    this.mb = mb
    for (let d = 0; d < POOL; d++) {
      this.discs.push({ age: 0, life: 0, x: 0, y: 0, z: 0, dx: 0, dz: 0, speed: 0, lift: 0, out: 0, size: 0, phase: 0, band: 0, level: 0, bright: 0, endOpen: 0, emergeCm: EMERGE_MIN_CM, color: vec3.one() })
    }
  }

  /** Pick a band, louder ones more likely. */
  private pickBand(bands: number[]): number {
    let total = 0
    for (const b of bands) total += BAND_FLOOR + Math.pow(Math.max(0, Math.min(1, b)), 1.5)
    let r = Math.random() * total
    for (let b = 0; b < bands.length; b++) {
      r -= BAND_FLOOR + Math.pow(Math.max(0, Math.min(1, bands[b])), 1.5)
      if (r <= 0) return b
    }
    return bands.length - 1
  }

  /** A band's colour: Low Color at the lowest band, Mid Color in the middle, High Color at the highest; then whitened. */
  private bandColor(p: BokehParams, band: number, count: number): vec3 {
    const t = count > 1 ? band / (count - 1) : 0
    const c = t < 0.5 ? mixColor(p.lowColor, p.midColor, t * 2) : mixColor(p.midColor, p.highColor, (t - 0.5) * 2)
    return mixColor(c, vec3.one(), p.whiten)
  }

  /** Where along the strip (0..1) a new disc starts: in one of the piles. */
  private pileAt(ring: boolean, start: number): number {
    if (ring) {
      const pile = Math.floor(Math.random() * RING_PILES)
      const at = start + pile / RING_PILES + (Math.random() - 0.5) * 2 * PILE_SPREAD * 0.6
      return at - Math.floor(at)
    }
    let r = Math.random()
    for (const pile of FAN_PILES) {
      r -= pile.share
      if (r <= 0) return Math.max(0, Math.min(1, pile.at + (Math.random() - 0.5) * 2 * PILE_SPREAD))
    }
    return 0.5
  }

  /** The wave has risen on the farthest strip: a puff leaves its top edge. Returns the colour of its first disc. */
  private birth(p: BokehParams, c: StripContext, q: Pending, line: CrestLine, alpha: number, bands: number[]): vec3 | null {
    if (!this.mb) this.build()
    const count = Math.round(between(p.countMin, p.countMax, Math.max(0, Math.min(1, q.energy))))
    const segs = line.x.length - 1
    const range = c.ring ? LIFT_WALL_DEG : LIFT_LEVEL_DEG
    const start = Math.random()
    let first: vec3 | null = null
    let slot = 0
    for (let j = 0; j < count; j++) {
      while (slot < POOL && this.discs[slot].life > 0) slot++
      if (slot >= POOL) break
      const at = Math.min(segs - 0.001, this.pileAt(c.ring, start) * segs)
      const k = Math.min(segs - 1, Math.floor(at))
      const f = at - k
      const mix = (a: number[]) => a[k] + (a[k + 1] - a[k]) * f
      const open = mix(line.fade)
      if (open < MIN_OPEN) continue
      // inside the wall: between the crest's foot and its top edge
      const tx = mix(line.x)
      const tz = mix(line.z)
      const x = mix(line.bx) + (tx - mix(line.bx)) * START_HEIGHT
      const z = mix(line.bz) + (tz - mix(line.bz)) * START_HEIGHT
      const away = Math.sqrt(tx * tx + tz * tz)
      if (away < 0.001) continue
      // out along the surface, thrown a little to either side
      const yaw = ((Math.random() - 0.5) * 2 * (c.ring ? CONE_WALL_DEG : CONE_LEVEL_DEG) * Math.PI) / 180
      const ox = tx / away
      const oz = tz / away
      const dx = ox * Math.cos(yaw) + oz * Math.sin(yaw)
      const dz = oz * Math.cos(yaw) - ox * Math.sin(yaw)
      const elev = (between(range[0], range[1], Math.random()) * Math.PI) / 180
      const d = this.discs[slot]
      d.age = 0
      d.life = Math.max(FADE_IN_SEC * 2, between(p.lifeMinSec, p.lifeMaxSec, Math.random()))
      d.x = x
      const height = Math.max(0, mix(line.y) - FLOOR_CM)
      d.y = FLOOR_CM + height * START_HEIGHT
      d.emergeCm = Math.max(EMERGE_MIN_CM, Math.min(EMERGE_MAX_CM, height * EMERGE_SHARE))
      d.z = z
      d.dx = dx
      d.dz = dz
      // a stronger hit throws further
      d.speed = between(p.speedMinCm, p.speedMaxCm, 0.5 * Math.random() + 0.5 * q.energy)
      d.lift = Math.sin(elev)
      d.out = Math.cos(elev)
      d.band = this.pickBand(bands)
      d.level = bands[d.band]
      const bandSize = between(p.sizeMinCm, p.sizeMaxCm, 1 - d.band / Math.max(1, bands.length - 1))
      d.size = bandSize * (1 + SIZE_JITTER * (2 * Math.random() - 1))
      d.phase = Math.random() * 2 * Math.PI
      d.bright = (0.5 + 0.5 * q.energy) * open * alpha
      const reach = d.speed * DRAG_SEC * d.out
      const end = c.spatial(c.anchor.x, c.anchor.z, c.anchor.x + x + dx * reach, c.anchor.z + z + dz * reach)
      d.endOpen = Math.min(1, end / Math.max(0.001, open))
      d.color = this.bandColor(p, d.band, bands.length)
      if (!first) first = d.color
    }
    return first
  }

  /**
   * Call once per frame, after the strips have been drawn.
   * @param crest a strip's top edge, or null while it is not showing
   * @param alpha anchor-level alpha (1 live, fading to 0 when stale)
   * @param eye the viewer's head, anchor-local
   * @param bands the audio bands, low to high, 0..1
   * @param down which way gravity pulls, anchor-local unit vector (straight in on a table; down the wall on a wall)
   */
  update(p: BokehParams, c: StripContext, crest: (rung: number) => CrestLine | null, alpha: number, eye: vec3, bands: number[], down: vec3) {
    const dt = c.dt
    this.sinceWave += dt
    if (!p.enabled) {
      this.pending = []
      for (const d of this.discs) d.life = 0
      this.obj.enabled = false
      return
    }
    for (const q of this.pending) q.wait -= dt
    const due = this.pending.filter((q) => q.wait <= 0)
    if (due.length > 0) {
      this.pending = this.pending.filter((q) => q.wait > 0)
      for (const q of due) {
        const line = crest(q.rung)
        if (!line) continue
        const color = this.birth(p, c, q, line, alpha, bands)
        if (color && this.standIn) this.tint(color)
      }
    }

    const mb = this.mb
    if (!mb) return
    let any = false
    let changed = false
    const s = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let n = 0; n < this.discs.length; n++) {
      const d = this.discs[n]
      if (d.life <= 0) continue
      changed = true
      d.age += dt
      if (d.age >= d.life) {
        d.life = 0
        for (let k = 0; k < 4; k++) mb.setVertexInterleaved(n * 4 + k, [0, 0, 0, 0, 0, 0, 0, 0, 0])
        continue
      }
      any = true
      const heard = bands[d.band]
      const sec = heard > d.level ? RISE_SEC : FALL_SEC
      d.level = heard + (d.level - heard) * Math.exp((-dt * SETTLE) / sec)
      const pushed = 1 - Math.exp(-d.age / DRAG_SEC) // how much of the push has happened
      const travel = d.speed * DRAG_SEC * pushed
      // the sway starts from nothing, and widens a little while its band is loud
      const sway = p.swayCm * (0.7 + 0.6 * d.level) * smooth(d.age / 0.5) * Math.sin(d.phase + (d.age / Math.max(0.5, p.swaySec)) * 2 * Math.PI)
      const late = Math.max(0, d.age - SINK_FROM_SEC)
      const sink = Math.max(0, p.sinkCm) * late * smooth(late / SINK_EASE_SEC)
      const along = travel * d.out
      const x = d.x + d.dx * along + d.dz * sway + down.x * sink
      const y = Math.max(FLOOR_CM, d.y + Math.min(Math.max(0, p.liftMaxCm), travel * d.lift) + down.y * sink)
      const z = d.z + d.dz * along - d.dx * sway + down.z * sink

      // quick soft fade in, long soft fade out
      const left = 1 - Math.max(0, d.age - FADE_IN_SEC) / (d.life - FADE_IN_SEC)
      // unseen inside the fan, then it shows and grows as it comes out through its face
      const emerge = smooth(travel / d.emergeCm)
      const envelope = smooth(d.age / FADE_IN_SEC) * emerge * left * left
      const toEye = new vec3(eye.x - x, eye.y - y, eye.z - z)
      const near = smooth((toEye.length - NEAR_GONE_CM) / (NEAR_FULL_CM - NEAR_GONE_CM))
      const stop = 1 + (d.endOpen - 1) * pushed
      const a = p.brightness * d.bright * envelope * near * stop * (QUIET_BRIGHT + (1 - QUIET_BRIGHT) * d.level) * alpha

      const half = (d.size * (EMERGE_SIZE + (1 - EMERGE_SIZE) * emerge) * (1 + p.audioSwell * (2 * d.level - 1))) / 2
      // a square facing the viewer. The disc is round, so how it is turned doesn't show
      let right = vec3.up().cross(toEye)
      if (right.length < 0.001) right = vec3.right()
      right = right.normalize().uniformScale(half)
      const up = toEye.cross(right).normalize().uniformScale(half)
      s[5] = d.color.x
      s[6] = d.color.y
      s[7] = d.color.z
      s[8] = Math.max(0, Math.min(1, a))
      for (let k = 0; k < 4; k++) {
        const i = k % 2 === 0 ? -1 : 1
        const j = k < 2 ? -1 : 1
        s[0] = x + right.x * i + up.x * j
        s[1] = y + right.y * i + up.y * j
        s[2] = z + right.z * i + up.z * j
        s[3] = k % 2
        s[4] = k < 2 ? 0 : 1
        mb.setVertexInterleaved(n * 4 + k, s)
      }
    }
    if (changed) mb.updateMesh()
    this.obj.enabled = any
  }

  /** The stand-in shader takes its colour from its own parameters. */
  private tint(c: vec3) {
    const rgba = new vec4(c.x, c.y, c.z, 1)
    const pass = this.mat.mainPass as any
    pass.tailColor = rgba
    pass.leadColor = rgba
    pass.hotColor = rgba
    pass.shimmerColor = rgba
    pass.baseColor = rgba
  }
}
