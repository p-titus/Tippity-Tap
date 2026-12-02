// RipplesFilament - plain class (not a component): the thin line of light of ONE anchor, used while Use Strips and Use
// Filament are on. It runs along the top edge of the outermost lit wave strip (all round a star, along a fan), flashes as a
// new tap or beat reaches that strip, and fades with it.
// ONE additive ribbon per anchor, turned to face the viewer, using a copy of the rung material (the learner's RippleRung
// shader). That shader takes its colour from its own colour parameters, so the script sets all of them to the filament's
// colour: the wave strip material's Top Colour (the colour at the crest) pushed towards white.
// Crackle: the line is jittered sideways with jagged noise that changes a few times a second (like a Noise SOP on a line).
// The treble sets how far, it is strongest at a star's tips (a fan's ends), and quiet passages leave the line smooth.
// Must not: decide anchor logic or audio analysis. AnchorVisual says which strip it follows.

import { CrestLine } from "./RipplesStrips"

export interface FilamentParams {
  enabled: boolean
  widthCm: number // the ribbon; the shader's soft edges take up much of it
  whiten: number // 0 = the strip's colour, 1 = white
  brightness: number // 1 = the shader's full alpha
  crackleCm: number // farthest the line is jittered sideways, at full treble. 0 = smooth
  crackleRate: number // new jitter shapes per second
  crackleTips: number // 0 = the same all along, 1 = only at the tips (a star) or ends (a fan)
}

const SUBDIVIDE = 4 // filament stations per strip station: curved through them, and fine enough for the crackle
const CORE_AT = 0.5 // the shader's brightest line, across the ribbon: the middle
const REST = 0.6 // brightness between flashes, as a share of the flash
const FLASH_SEC = 0.35 // about how long a flash takes to settle
const EASE_SEC = 0.06 // smoothing, and the fade in when the filament moves to another strip
// The RippleRung shader fades u below 0.15 and above 0.75. The strip's own end fades travel in the vertex alpha, so u
// stays between those and runs up and back again (no seam on a star).
const U_MIN = 0.2
const U_MAX = 0.7
// Crackle: two layers of jagged noise, [distance between its corners (cm), share of the jitter]
const CRACKLE_LAYERS = [[2, 0.7], [0.8, 0.3]]
const TURN_FULL = 0.3 // a turn with this cosine (about 70 degrees) or sharper narrows the ribbon all the way...
const TURN_MIN_WIDTH = 0.15 // ...to this share of its width
const TREBLE_FROM_BAND = 5 // the treble = the average of the audio bands from this one up
const TREBLE_QUIET = 0.15 // treble below this leaves the line smooth...
const TREBLE_FULL = 0.7 // ...and at this the jitter is at its farthest
const TREBLE_RISE_SEC = 0.05
const TREBLE_FALL_SEC = 0.25

/** A repeatable pseudo-random number, -1..1. */
function random(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return (v - Math.floor(v)) * 2 - 1
}

/** Jagged noise, -1..1, at `along` (0..1) of a line with `corners` straight pieces; its two ends meet. */
function jagged(along: number, corners: number, seed: number): number {
  const at = along * corners
  const i = Math.floor(at)
  const a = random(i % corners, seed)
  const b = random((i + 1) % corners, seed)
  return a + (b - a) * (at - i)
}

/** A point of a Catmull-Rom curve between p1 and p2. */
function curve(p0: number, p1: number, p2: number, p3: number, f: number): number {
  return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)))
}

export class Filament {
  private obj: SceneObject
  private mat: Material
  private mb: MeshBuilder | null = null
  private stations = 0
  private rung = -1 // the strip it is on
  private serial: number[] = [] // per rung: the last excitation it flashed for
  private shown = 0 // eased presence
  private flash = 0
  private treble = 0 // eased, 0..1 of the full jitter
  private clock = 0
  private line: { at: vec3; fade: number }[] = [] // the jittered centre line as last drawn
  color: vec3 = vec3.one() // the colour as last drawn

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
    m.mainPass.frustumCullMin = new vec3(-120, -2, -120)
    m.mainPass.frustumCullMax = new vec3(120, 20, 120)
    ;(m.mainPass as any).coreWidth = CORE_AT
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial = m
    this.mat = m
    this.obj.enabled = false
  }

  get material(): Material {
    return this.mat
  }

  private build(stations: number) {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "color", components: 4 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const verts: number[] = []
    for (let k = 0; k < stations * 2; k++) verts.push(0, 0, 0, 0, 0, 1, 1, 1, 0)
    mb.appendVerticesInterleaved(verts)
    const idx: number[] = []
    for (let k = 0; k < stations - 1; k++) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2)
    mb.appendIndices(idx)
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh = mb.getMesh()
    mb.updateMesh()
    this.mb = mb
    this.stations = stations
  }

  /** True while there is a filament to start something from. */
  get visible(): boolean {
    return this.obj.enabled
  }

  /** The point `along` (0..1) the filament as last drawn, anchor-local, with the fade there. */
  pointAt(along: number): { at: vec3; fade: number } {
    return this.line[Math.round(Math.max(0, Math.min(1, along)) * (this.line.length - 1))]
  }

  /** No strip is lit, or the filament is switched off. */
  hide() {
    this.obj.enabled = false
    this.rung = -1
    this.shown = 0
    this.flash = 0
  }

  /**
   * Call once per frame while a strip is lit.
   * @param rung the strip it follows, with that rung's `serial` and `fresh` (true: the wave has only just reached it)
   * @param line that strip's top edge, anchor-local
   * @param closed true: the line goes all round (a star)
   * @param presence 0..1 how strongly that rung is showing
   * @param eye the viewer's head, anchor-local
   * @param stripColor the colour the strip shows at its crest
   * @param bands the audio bands, low to high, 0..1
   * @param points a star's points (its tips are where the crackle is strongest)
   */
  draw(dt: number, p: FilamentParams, rung: number, serial: number, fresh: boolean, line: CrestLine, closed: boolean, presence: number, eye: vec3, stripColor: vec3, bands: number[], points: number) {
    if (rung !== this.rung) {
      this.rung = rung
      this.shown = 0
    }
    if (fresh && this.serial[rung] !== serial) {
      this.serial[rung] = serial
      this.flash = 1
    }
    this.shown = presence + (this.shown - presence) * Math.exp((-dt * 2.3) / EASE_SEC) // no jumps when a rung is lit again
    const level = this.shown * (REST + (1 - REST) * this.flash)
    this.flash *= Math.exp((-dt * 2.3) / FLASH_SEC)

    const segs = line.x.length - 1
    const stations = segs * SUBDIVIDE + 1
    if (!this.mb || this.stations !== stations) this.build(stations)
    const mb = this.mb as MeshBuilder
    // station k of the strip; past an end a fan repeats its end, a star carries on round
    const at = (k: number) => (closed ? ((k % segs) + segs) % segs : Math.max(0, Math.min(segs, k)))
    const px: number[] = []
    const py: number[] = []
    const pz: number[] = []
    const pa: number[] = []
    for (let n = 0; n < stations; n++) {
      const k = Math.min(segs - 1, Math.floor(n / SUBDIVIDE))
      const f = n / SUBDIVIDE - k
      const i0 = at(k - 1)
      const i1 = at(k)
      const i2 = at(k + 1)
      const i3 = at(k + 2)
      px.push(curve(line.x[i0], line.x[i1], line.x[i2], line.x[i3], f))
      py.push(curve(line.y[i0], line.y[i1], line.y[i2], line.y[i3], f))
      pz.push(curve(line.z[i0], line.z[i1], line.z[i2], line.z[i3], f))
      pa.push(line.fade[i1] + (line.fade[i2] - line.fade[i1]) * f)
    }
    let high = 0
    for (let b = TREBLE_FROM_BAND; b < bands.length; b++) high += bands[b] / (bands.length - TREBLE_FROM_BAND)
    const wanted = Math.max(0, Math.min(1, (high - TREBLE_QUIET) / (TREBLE_FULL - TREBLE_QUIET)))
    const sec = wanted > this.treble ? TREBLE_RISE_SEC : TREBLE_FALL_SEC
    this.treble = wanted + (this.treble - wanted) * Math.exp((-dt * 2.3) / sec)
    const amount = p.crackleCm * this.treble
    this.clock += dt * p.crackleRate
    const shape = Math.floor(this.clock) // a new jitter shape each time this goes up
    let length = 0
    for (let n = 1; n < stations; n++) length += Math.hypot(px[n] - px[n - 1], py[n] - py[n - 1], pz[n] - pz[n - 1])
    const corners = CRACKLE_LAYERS.map(([cm]) => Math.max(2, Math.round(length / cm)))
    const nPoints = Math.max(3, Math.round(points))
    const tips = Math.max(0, Math.min(1, p.crackleTips))
    const half = p.widthCm / 2
    const sides: vec3[] = [] // across the smooth line, towards the viewer's left or right
    let side = vec3.right()
    const last = stations - 1
    for (let n = 0; n < stations; n++) {
      const a = closed && n === 0 ? last - 1 : Math.max(0, n - 1)
      const b = closed && n === last ? 1 : Math.min(last, n + 1)
      const tangent = new vec3(px[b] - px[a], py[b] - py[a], pz[b] - pz[a])
      const across = tangent.cross(new vec3(eye.x - px[n], eye.y - py[n], eye.z - pz[n]))
      if (across.length > 0.0001) side = across.normalize()
      sides.push(side)
    }
    // At a star's sharp tip the ribbon would be wider than the turn and fold over itself (a bright knot in additive
    // light), so it narrows to a point where the line turns hard.
    const widths: number[] = []
    for (let n = 0; n < stations; n++) {
      let turn = 1 // the cosine of the sharpest turn between this station's side and its neighbours' within one strip station
      for (let k = -SUBDIVIDE; k <= SUBDIVIDE; k++) {
        const m = closed ? (n + k + last) % last : Math.max(0, Math.min(last, n + k))
        turn = Math.min(turn, sides[n].dot(sides[m]))
      }
      widths.push(Math.max(TURN_MIN_WIDTH, Math.min(1, (turn - TURN_FULL) / (1 - TURN_FULL))))
    }
    // jitter only after every side has been worked out from the smooth line
    this.line.length = stations
    for (let n = 0; n < stations; n++) {
      side = sides[n]
      const along = n / last
      // 0..1: how near a tip. A star has one at station 0 and every 1 / points from there; a fan's tips are its two ends
      const tip = closed ? 0.5 + 0.5 * Math.cos(2 * Math.PI * nPoints * along) : Math.abs(along * 2 - 1)
      let noise = 0
      for (let k = 0; k < CRACKLE_LAYERS.length; k++) noise += CRACKLE_LAYERS[k][1] * jagged(along, corners[k], shape + k * 0.37)
      const push = amount * noise * (1 - tips + tips * tip * tip) * pa[n]
      const x = px[n] + side.x * push
      const y = py[n] + side.y * push
      const z = pz[n] + side.z * push
      this.line[n] = { at: new vec3(x, y, z), fade: pa[n] }
      const w = half * widths[n]
      const u = U_MIN + (U_MAX - U_MIN) * (1 - Math.abs(along * 2 - 1))
      mb.setVertexInterleaved(2 * n, [x - side.x * w, y - side.y * w, z - side.z * w, u, 0, 1, 1, 1, pa[n]])
      mb.setVertexInterleaved(2 * n + 1, [x + side.x * w, y + side.y * w, z + side.z * w, u, 1, 1, 1, 1, pa[n]])
    }
    mb.updateMesh()

    const w = Math.max(0, Math.min(1, p.whiten))
    const c = stripColor.add(vec3.one().sub(stripColor).uniformScale(w))
    this.color = c
    const rgba = new vec4(c.x, c.y, c.z, 1)
    const pass = this.mat.mainPass as any
    pass.tailColor = rgba
    pass.leadColor = rgba
    pass.hotColor = rgba
    pass.shimmerColor = rgba
    pass.baseColor = new vec4(c.x, c.y, c.z, p.brightness * level)
    this.obj.enabled = p.brightness * level > 0.002
  }
}
