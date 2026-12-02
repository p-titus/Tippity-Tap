// RipplesStrips - plain class (not a component): the "wave strips" of ONE anchor, which replace its rung ribbons and audio
// blocks while Use Strips is on. Each rung is one strip: a flat foot on the surface and a crest on its leading edge whose
// height follows the 8 audio bands. Every crest is one continuous wall. Fans: upright, mirrored (low bands in the
// middle), tapered by a bell curve to low, narrow ends, with the overall loudness lifting the middle. Rings / stars: a fan wrapped round: leaning outward, mirrored left and right (low bands at the
// top, high at the bottom), with the whole outline also pushing outwards with the audio. The star's points are only its
// shape, so there can be any number of them. On walls the star is a flower: one rounded petal per audio band (the bass
// petal at the bottom, the bands climbing round the circle), with a notch between petals whose depth is a slider.
// The heights are smoothed so the music swells rather than jumps: along the crest (neighbouring bands blend) and over
// time (a separate rise and fall time, like a Lag CHOP). Band Contrast then sets how far each band stands from the
// overall level (below 1 pulls it in, above 1 pushes it out).
// ONE mesh per anchor (one draw call) holds every rung, rewritten on the CPU while rungs are lit.
// The SCRIPT owns shape, height and per-vertex brightness; the learner's shader owns how that looks
// (contract in devpost/wave-strips-shader-recipe.md):
//   texture0.x = across the strip: 0 inner edge of the foot, 0.5 leading edge, 1 top of the crest
//   texture0.y = the (smoothed) audio value there (0..1)
//   texture1.x = which band is there: 0 the lowest .. 1 the highest (fans: middle to ends; flowers: round the circle from
//                the bottom petal).  texture1.y = 0
//   color.rgb  = the rung's colour,  color.a = how bright that vertex is (rung level, edge / obstacle and end fades)
// Must not: decide anchor logic or audio analysis. AnchorVisual says which rungs are lit.

export interface StripParams {
  enabled: boolean // read when an anchor is created
  material: Material | null // the learner's wave strip material; null = the ribbon's material
  footCm: number // how far the foot trails back from the leading edge
  minCrestCm: number // crest height where the band is silent (first rung)
  maxCrestCm: number // crest height where the band is at full level (first rung)
  fanFalloff: number // fans: each rung further out is this much as tall as the one before
  starFalloff: number // the same for rings / stars
  fanEndFade: number // fraction of a fan strip, at each end, over which its light fades out
  fanEndHeight: number // a fan crest's height at its ends, as a share of the same crest in the middle
  fanTaper: number // shape of the bell from middle to ends: higher = a narrower peak
  fanSwell: number // how much of the room left above the crest the overall level fills in the middle (0 = none)
  fanEndFoot: number // a fan foot's width at its ends, as a share of its width in the middle
  fanStartWidth: number // how wide the first strips of a fan are, as a share of its full width (the width then grows to 1 at full radius)
  overlapGlow: number // where strips of two anchors cross, their light rises by up to this much (0 = no change)
  overlapSwell: number // ...and their crests rise to up to this multiple of their height (1 = no change)
  overlapWidthCm: number // strips this close count as crossing; fully so when they meet
  starRungs: number // rings / stars use only this many rungs of the ladder, which sets their size
  leanDeg: number // ring / star crests lean this far outwards from straight up
  fanLeanDeg: number // fan crests lean this far outwards from straight up (their base stays put)
  starPoints: number // points of the star that replaces the ring on walls
  starDepth: number // petal notch depth: 0 = a circle; 0.3 = the notches sit 30% of the radius in from the petal tops
  starSharpness: number // notch shape: 0 = soft, scalloped; 1 = pinched to a point between round petals
  starTipFade: number // how far the outer strips of a star fade out at their tips (0 = not at all, 1 = fully)
  starPushCm: number // ring / star outline moves this far outwards where the band is at full level (first rung)
  riseSec: number // the crest takes about this long to rise to a louder level
  fallSec: number // ...and about this long to settle to a quieter one
  travelDelaySec: number // each rung further out shows the audio from this much earlier
  neighbourBlend: number // how much of each band comes from each of its two neighbours (0 = none)
  bandContrast: number // multiplies each band's difference from the average of all bands (1 = unchanged)
  hueShiftDeg: number // the material's colours rotate up to this far: one way when bass leads, the other when treble does (0 = off)
  loudnessBoost: number // maxBrightness and edgeAmount rise by up to this share with the overall level (0 = off)
  energySaturation: number // colours gain up to this much saturation as the music gets louder (0 = off)
}

/** What AnchorVisual knows about the anchor while its strips are drawn. */
export interface StripContext {
  dirAngle: number // the anchor's forward direction on its surface
  ring: boolean
  sectorDeg: number
  archCm: number
  maxRadiusCm: number
  anchor: vec3 // the anchor, in its surface's coordinates
  geomVersion: number
  dt: number // seconds since the last frame
  spatial: (ax: number, az: number, x: number, z: number) => number
  others: MeetLine[] // lit strips of other anchors on the same surface, as they were drawn last frame
}

/** A lit strip of one anchor, for another anchor on the same surface to cross. Surface coordinates. */
export interface MeetLine {
  x: number[] // leading edge, one entry per station
  z: number[]
  cx: number // the anchor it belongs to
  cz: number
  rmin: number // nearest and farthest the edge gets from that anchor
  rmax: number
  presence: number // 0..1: how much of its height it has now
}

const FAN_SEGS = 48
const RING_SEGS = 96
const MIN_SEGS_PER_POINT = 10 // round petals need more vertices than pointed tips
const ACROSS = 3 // vertices per station: inner foot, leading edge, crest top
const FLOOR_Y = 0.05 // cm above the surface plane
const SWELL_SEC = 0.25 // a new crest takes about this long to grow to full height
const SETTLE = 2.3 // time constants in "about this long" (90% of the way there)
const TIP_CLUSTER = 0 // stations stay evenly spaced round a flower (was crowded towards the tips on pointed stars)
const TIP_FADE_REACH = 0.45 // the tip fade starts this share of the way from a tip to the dip
const SOFTEN_STATIONS = 2 // the stop fade is smoothed over this many stations to each side
const DARK_BELOW = 0.15 // near a stop, light is fully out once the stop fade is this low
const STOP_HOLD = 0.7 // a crest keeps at least this share of its height as it fades into a stop
const STOP_REST = 0.35 // ...and settles to this audio level, so it holds still there
const STAR_DIP = 0.7 // the notch between two petals keeps this share of its neighbouring petals' level

const FAINT_ALPHA = 0.15 // a settled strip dimmer than this (opacity) is redrawn only every other frame: its motion is hard to see
const HUE_SMOOTH_SEC = 0.9 // the colour drift follows the music this slowly: no flicker, no colour cycling
const LEAN_AVG_SEC = 6 // what counts as the song's usual balance
const LEAN_GAIN = 3 // how far a change in balance pushes the hue (the balance moves by a few tenths at most)
const LEVEL_GAIN = 1.6 // mean band level is modest even in loud music
const LEVEL_RISE_SEC = 0.15 // loudness lift: a gentle rise...
const LEVEL_FALL_SEC = 0.6 // ...and a slower fall
const MUSIC_COLOURS = ["bottomColour", "middleColour", "topColour", "edgeColour"]
const MEET_RISE_SEC = 0.12 // where strips cross, the effect builds up this fast...
const MEET_FALL_SEC = 0.5 // ...and lets go this slowly, so a moving crossing glides

/** Distance from (px, pz) to the nearest point of a polyline. */
function polylineDistance(px: number, pz: number, xs: number[], zs: number[]): number {
  let best = 1e18
  for (let k = 0; k < xs.length - 1; k++) {
    const ax = xs[k]
    const az = zs[k]
    const bx = xs[k + 1] - ax
    const bz = zs[k + 1] - az
    const len2 = bx * bx + bz * bz
    let t = len2 > 1e-9 ? ((px - ax) * bx + (pz - az) * bz) / len2 : 0
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const dx = px - (ax + bx * t)
    const dz = pz - (az + bz * t)
    const d2 = dx * dx + dz * dz
    if (d2 < best) best = d2
  }
  return Math.sqrt(best)
}

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

/** Segments round a star: a whole even number per point, so every tip and dip falls on a vertex. */
export function starSegments(points: number): number {
  const n = Math.max(3, Math.round(points))
  let per = Math.max(MIN_SEGS_PER_POINT, Math.round(RING_SEGS / n))
  if (per % 2 === 1) per++
  return n * per
}

/** 0 at a tip .. 1 at a dip, for a point `along` (0..1) round a star that starts on a tip. */
function fromTip(along: number, points: number): number {
  const f = along * points - Math.floor(along * points)
  return 1 - Math.abs(1 - 2 * f)
}

/** The flower's radius at angle `a` (from +Z towards +X) as a fraction of its petal-top radius. One petal points forward. */
export function starScale(a: number, dirAngle: number, points: number, depth: number, sharpness: number): number {
  const n = Math.max(3, Math.round(points))
  const t = fromTip((a - dirAngle) / (2 * Math.PI), n)
  const round = (1 - Math.cos(Math.PI * t)) / 2 // level at the petal top and in the notch: scalloped
  const pointed = 1 - Math.cos((Math.PI * t) / 2) // level at the petal top, still sloping in the notch: a pinch
  const s = Math.max(0, Math.min(1, sharpness))
  return 1 - depth * (round + (pointed - round) * s)
}

/**
 * Where round a star (0..1, from a tip) the station at `along` goes: crowded towards the tips as they sharpen, so the
 * points stay crisp with no more vertices. Tips and dips stay where they were.
 */
export function starAlong(along: number, points: number, sharpness: number): number {
  const n = Math.max(3, Math.round(points))
  const i = Math.floor(along * n)
  const f = along * n - i
  const t = Math.pow(1 - Math.abs(1 - 2 * f), 1 + TIP_CLUSTER * Math.max(0, Math.min(1, sharpness)))
  return (i + (f < 0.5 ? t / 2 : 1 - t / 2)) / n
}

/** A drawn strip's top edge, anchor-local, one entry per station. `fade` is the edge, obstacle and end fade (0..1). */
export interface CrestLine {
  x: number[]
  y: number[]
  z: number[]
  fade: number[]
  u: number[] // where along the strip each station is (-1..1): which band it shows (see fanBand)
  bx: number[] // where the crest stands on the surface (its leading edge): the foot of the wall the top edge belongs to
  bz: number[]
}

/** Where a strip's stations are: fixed until the geometry changes. */
interface StripPlaces {
  version: number
  radius: number
  x: number[] // leading edge
  z: number[]
  ix: number[] // inner edge of the foot
  iz: number[]
  ox: number[] // unit direction away from the anchor (the way a ring crest leans)
  oz: number[]
  pos: number[] // flowers: 0..1 round the flower from the forward petal
  band: number[] // flowers: 0..1 which band is there (see starBandPos); 0 on fans
  u: number[] // -1..1 along a fan; round a ring, 0 at the top .. 1 at the bottom, the same on both sides
  fade: number[] // 0..1 how far the leading edge is clear of an edge or obstacle
  innerFade: number[]
  tip: number[] // 0..1 opacity left by the star's tip fade (1 everywhere on a fan)
  topFade: number[] // the same for the crest top, which can lean out further than the leading edge
  end: number[] // 0..1 a fan's light fade at its two ends (1 everywhere on a ring)
  sx: number[] // leading edge in surface coordinates (what other anchors compare against)
  sz: number[]
  rmin: number
  rmax: number
  bell: number[] // 1 in the middle of a fan .. 0 at its ends (0 everywhere on a ring)
  height: number[] // crest height multiplier from the fan taper (1 everywhere on a ring)
  goal?: { [key: string]: number[] } // while the strip is easing to a new shape: where each eased list is heading
}

const EASE_PLACES_SEC = 0.4 // a strip takes this long to reach a new shape when a scan result or an obstacle changes it
const EASE_KEYS = ["x", "z", "ix", "iz", "fade", "innerFade", "topFade"]

/**
 * Soften station-to-station jumps in a strip's edge / obstacle fade: each station takes the lowest of its neighbourhood,
 * then those are averaged over no wider a stretch. Nothing ends up brighter than it was, so no light is carried past a
 * stop. `closed`: the first and last stations are the same place (rings).
 */
function softenFade(f: number[], closed: boolean): number[] {
  const n = f.length
  const at = (v: number[], k: number) => v[closed ? (k + 2 * (n - 1)) % (n - 1) : Math.max(0, Math.min(n - 1, k))]
  let out = f.map((v, k) => {
    for (let d = -SOFTEN_STATIONS; d <= SOFTEN_STATIONS; d++) v = Math.min(v, at(f, k + d))
    return v
  })
  for (let pass = 0; pass < SOFTEN_STATIONS; pass++) {
    const from = out
    out = from.map((v, k) => (at(from, k - 1) + 2 * v + at(from, k + 1)) / 4)
  }
  return out
}

/** How much light is left for a stop fade: it dims faster than the fade, and is fully out before the fade is. */
const stopLight = (fade: number) => smooth((fade - DARK_BELOW) / (1 - DARK_BELOW))

/** One step of a one-pole lag from `from` towards `to`, covering about 90% of the way in `sec`. */
function lag(from: number, to: number, dt: number, sec: number): number {
  return sec <= 0 ? to : to + (from - to) * Math.exp((-dt * SETTLE) / sec)
}

/**
 * The height along a fan at u = -1..1, mirrored: the lowest band in the middle, the highest at both ends.
 * A Catmull-Rom curve through the 8 bands, so the crest bends smoothly instead of kinking at each band.
 * `closed`: round a ring the two halves also meet at the highest band, so mirror there too and the crest is level.
 */
export function fanBand(bands: number[], u: number, closed: boolean): number {
  const last = bands.length - 1
  const pos = Math.min(1, Math.abs(u)) * last
  const i = Math.min(last - 1, Math.floor(pos))
  const f = pos - i
  const p0 = bands[Math.abs(i - 1)] // mirrored in the middle, so the crest is level there
  const p1 = bands[i]
  const p2 = bands[i + 1]
  const p3 = bands[i + 2 <= last ? i + 2 : closed ? 2 * last - (i + 2) : last]
  const v = p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)))
  return Math.max(0, Math.min(1, v))
}

/** The petal at the bottom of the flower (the bass one): the one opposite the forward petal. */
function bottomPetal(points: number): number {
  return Math.round(Math.max(3, Math.round(points)) / 2)
}

/** Which band petal `j` shows, 0 (lowest, at the bottom) .. 1 (highest), climbing round the flower. */
function petalBand(j: number, n: number): number {
  return (((j - bottomPetal(n)) % n) + n) % n / Math.max(1, n - 1)
}

/** Where on the band scale (0..1) `pos` (0..1 round the flower from the forward petal) falls: blends between neighbouring petals. */
export function starBandPos(pos: number, points: number): number {
  const n = Math.max(3, Math.round(points))
  const p = pos * n
  const k = Math.floor(p)
  const w = smooth(p - k)
  const a = petalBand(k % n, n)
  const b = petalBand((k + 1) % n, n)
  return a + (b - a) * w
}

/**
 * A flower's audio level at `pos` (0..1 round it from the forward petal). `petals[j]` is petal j's own band level;
 * the notches between two petals settle a little lower than both.
 */
export function starBand(petals: number[], pos: number, points: number): number {
  const n = Math.max(3, Math.round(points))
  const p = pos * n
  const k = Math.floor(p)
  const f = p - k
  const a = petals[k % n]
  const b = petals[(k + 1) % n]
  const w = smooth(f)
  const tipness = smooth(Math.abs(1 - 2 * f))
  return (a + (b - a) * w) * (STAR_DIP + (1 - STAR_DIP) * tipness)
}

/** A fan's bell curve at u = -1..1: 1 in the middle, easing to 0 at both ends. Higher `shape` = a narrower peak. */
export function fanBell(u: number, shape: number): number {
  return Math.pow(0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.abs(u))), Math.max(0.1, shape))
}

/** A fan strip's leading edge at `along` (0..1, one end to the other): the same arch as RipplesAnchorVisual.buildGeom. */
export function fanPoint(along: number, radius: number, dirAngle: number, sectorDeg: number, archCm: number, maxRadiusCm: number, startWidth = 0.45) {
  const fx = Math.sin(dirAngle)
  const fz = Math.cos(dirAngle)
  const lx = Math.cos(dirAngle)
  const lz = -Math.sin(dirAngle)
  const spread = startWidth + (1 - startWidth) * Math.min(1, radius / maxRadiusCm)
  const halfW = radius * Math.sin((sectorDeg * Math.PI) / 180) * spread
  const curve = 0.4 + 0.6 * Math.min(1, radius / maxRadiusCm)
  const u = along * 2 - 1
  const fwd = radius - archCm * u * u * curve
  return { x: fx * fwd + lx * halfW * u, z: fz * fwd + lz * halfW * u }
}

export class WaveStrips {
  private obj: SceneObject
  private mat: Material
  private mb: MeshBuilder | null = null
  private segs = 0
  private rungVerts = 0
  private places: (StripPlaces | null)[] = []
  private shown: boolean[] = [] // the mesh holds a visible strip for that rung
  private bands: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
  private target: number[] = [0, 0, 0, 0, 0, 0, 0, 0]
  private eased: number[][] = [] // per rung: the smoothed bands its crest is showing
  private swell: number[] = [] // per rung: the smoothed height multiplier
  private scratch: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  private changed = false
  private crests: CrestLine[] = [] // per rung: its top edge as last drawn
  private tips: number[] = [] // stars: this frame's level of each point group
  private baseColours: { [name: string]: vec4 } | null = null // the material's own colours, as they were when this anchor was made
  private baseMaxBright = -1
  private baseEdgeAmount = -1
  private tick = 0 // frames finished: staggers which faint rungs redraw
  private owed: number[] = [] // per rung: seconds of frames skipped since it was last drawn
  private leanAvg = NaN // seeded from the first frame
  private hueTilt = 0 // -1 (bass leads) .. 1 (treble leads), smoothed
  private musicLevel = 0 // overall level, smoothed
  private lastHue = 1e9
  private lastLevel = 1e9
  private meet: number[][] = [] // per rung, per station: how much another anchor's strip crosses it here (smoothed, 0..1)

  constructor(parent: SceneObject, name: string, baseMat: Material, private rungs: number) {
    this.obj = global.scene.createSceneObject(name)
    this.obj.setParent(parent)
    this.obj.createComponent("Component.RenderMeshVisual")
    const m = baseMat.clone()
    m.mainPass.blendMode = BlendMode.PremultipliedAlphaAuto // solid rather than glowing: see the index order in build()
    m.mainPass.depthWrite = false
    m.mainPass.twoSided = true
    // vertices move and the first upload is all zeros: cull against a fixed box (anchor-local cm), not the mesh bounds
    m.mainPass.frustumCullMode = FrustumCullMode.UserDefinedAABB
    m.mainPass.frustumCullMin = new vec3(-120, -2, -120)
    m.mainPass.frustumCullMax = new vec3(120, 20, 120)
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial = m
    this.mat = m
    this.obj.enabled = false
  }

  get material(): Material {
    return this.mat
  }

  /** Work the strip positions out again on the next draw. */
  reshape() {
    this.places = []
  }

  private build(segs: number) {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
      { name: "color", components: 4 },
      { name: "texture1", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const rungVerts = (segs + 1) * ACROSS
    const verts: number[] = []
    for (let k = 0; k < this.rungs * rungVerts; k++) verts.push(0, FLOOR_Y, 0, 0, 0, 0, 0, 0, 0, 0, 0)
    mb.appendVerticesInterleaved(verts)
    const idx: number[] = []
    // outermost rung first: strips are see-through without depth writes, so the nearer ones must be drawn last, on top
    for (let r = this.rungs - 1; r >= 0; r--) {
      for (let k = 0; k < segs; k++) {
        const a = r * rungVerts + k * ACROSS
        const b = a + ACROSS
        // foot, then crest
        for (let j = 0; j < ACROSS - 1; j++) idx.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j)
      }
    }
    mb.appendIndices(idx)
    ;(this.obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh = mb.getMesh()
    mb.updateMesh()
    this.mb = mb
    this.segs = segs
    this.rungVerts = rungVerts
    this.places = []
    this.shown = []
  }

  private layOut(i: number, sp: StripParams, c: StripContext, radius: number): StripPlaces {
    const q: StripPlaces = { version: c.geomVersion, radius, x: [], z: [], ix: [], iz: [], ox: [], oz: [], pos: [], band: [], u: [], fade: [], innerFade: [], tip: [], topFade: [], end: [], bell: [], height: [], sx: [], sz: [], rmin: 1e9, rmax: 0 }
    // the inner strips stay crisp and the outer ones dissolve: the fade grows with the square of the way out
    const count = Math.max(1, Math.min(this.rungs, Math.round(sp.starRungs)))
    const outward = count > 1 ? Math.min(1, i / (count - 1)) : 1
    const tipFade = Math.max(0, Math.min(1, sp.starTipFade)) * outward * outward
    const fx = Math.sin(c.dirAngle)
    const fz = Math.cos(c.dirAngle)
    const lx = Math.cos(c.dirAngle)
    const lz = -Math.sin(c.dirAngle)
    const spread = sp.fanStartWidth + (1 - sp.fanStartWidth) * Math.min(1, radius / c.maxRadiusCm)
    const halfW = radius * Math.sin((c.sectorDeg * Math.PI) / 180) * spread
    const curve = 0.4 + 0.6 * Math.min(1, radius / c.maxRadiusCm)
    const endFade = (along: number) => smooth(Math.min(along, 1 - along) / Math.max(0.01, sp.fanEndFade))
    const spatial = (x: number, z: number) => c.spatial(c.anchor.x, c.anchor.z, c.anchor.x + x, c.anchor.z + z)
    // how far out the crest top can lean at full height
    const overhang = sp.maxCrestCm * Math.pow(c.ring ? sp.starFalloff : sp.fanFalloff, i) * Math.sin(((c.ring ? sp.leanDeg : sp.fanLeanDeg) * Math.PI) / 180)
    for (let k = 0; k <= this.segs; k++) {
      const along = k / this.segs
      let x: number
      let z: number
      let ox: number // away from the anchor
      let oz: number
      let u: number
      let r = 0
      if (c.ring) {
        // station 0 is the top (forward); on a wall seen from the front, increasing k runs clockwise
        const round = starAlong(along, sp.starPoints, sp.starSharpness)
        const a = c.dirAngle - round * 2 * Math.PI
        r = radius * starScale(a, c.dirAngle, sp.starPoints, sp.starDepth, sp.starSharpness)
        ox = Math.sin(a)
        oz = Math.cos(a)
        x = ox * r
        z = oz * r
        u = 1 - Math.abs(1 - 2 * round)
      } else {
        u = along * 2 - 1
        const at = fanPoint(along, radius, c.dirAngle, c.sectorDeg, c.archCm, c.maxRadiusCm, sp.fanStartWidth)
        x = at.x
        z = at.z
        const dfwd = -2 * c.archCm * u * curve
        const tx = fx * dfwd + lx * halfW
        const tz = fz * dfwd + lz * halfW
        const tl = Math.sqrt(tx * tx + tz * tz) || 1
        ox = -tz / tl
        oz = tx / tl
      }
      const bell = c.ring ? 0 : fanBell(u, sp.fanTaper)
      const narrow = c.ring ? 1 : sp.fanEndFoot + (1 - sp.fanEndFoot) * bell
      const foot = Math.min(sp.footCm, (c.ring ? r : radius) * 0.8) * narrow
      const ix = x - ox * foot
      const iz = z - oz * foot
      const end = c.ring ? 1 : endFade(along)
      q.x.push(x)
      q.z.push(z)
      q.sx.push(c.anchor.x + x)
      q.sz.push(c.anchor.z + z)
      const away = Math.sqrt(x * x + z * z)
      q.rmin = Math.min(q.rmin, away)
      q.rmax = Math.max(q.rmax, away)
      q.ix.push(ix)
      q.iz.push(iz)
      q.ox.push(ox)
      q.oz.push(oz)
      q.u.push(u)
      q.pos.push(c.ring ? starAlong(along, sp.starPoints, sp.starSharpness) : 0)
      q.band.push(c.ring ? starBandPos(starAlong(along, sp.starPoints, sp.starSharpness), sp.starPoints) : 0)
      // a ring can push outwards: fade by wherever it could reach, so the push never carries light past a stop
      const push = c.ring ? sp.starPushCm * Math.pow(sp.starFalloff, i) : 0
      const reachFade = (px: number, pz: number) => Math.min(spatial(px, pz), push > 0 ? spatial(px + ox * push, pz + oz * push) : 1)
      const edge = reachFade(x, z)
      q.end.push(end)
      q.bell.push(bell)
      q.height.push(c.ring ? 1 : sp.fanEndHeight + (1 - sp.fanEndHeight) * bell)
      q.fade.push(edge)
      q.innerFade.push(reachFade(ix, iz))
      q.topFade.push(overhang > 0 ? Math.min(edge, reachFade(x + ox * overhang, z + oz * overhang)) : edge)
      const near = c.ring ? smooth(1 - fromTip(starAlong(along, sp.starPoints, sp.starSharpness), Math.max(3, Math.round(sp.starPoints))) / TIP_FADE_REACH) : 0
      q.tip.push(1 - tipFade * near)
    }
    const soft = (f: number[]) => softenFade(f, c.ring)
    q.fade = soft(q.fade)
    q.innerFade = soft(q.innerFade)
    q.topFade = soft(q.topFade)
    return q
  }

  /** One frame of a strip easing towards its new shape. Done once every value is within a hair of where it is going. */
  private easePlaces(q: StripPlaces, dt: number) {
    const goal = q.goal as { [key: string]: number[] }
    const f = 1 - Math.exp((-dt * SETTLE) / EASE_PLACES_SEC)
    let far = 0
    for (const key of EASE_KEYS) {
      const cur = (q as any)[key] as number[]
      const to = goal[key]
      for (let k = 0; k < cur.length; k++) {
        cur[k] += (to[k] - cur[k]) * f
        far = Math.max(far, Math.abs(to[k] - cur[k]))
      }
    }
    if (far < 0.01) {
      for (const key of EASE_KEYS) (q as any)[key] = goal[key]
      q.goal = undefined
    }
  }

  /** Move rung i's smoothed bands and height one frame towards the music. A rung that was out starts flat. */
  private ease(i: number, sp: StripParams, dt: number, gain: number, bandsAgo: (s: number, out: number[]) => void) {
    bandsAgo(i * sp.travelDelaySec, this.bands)
    const nb = this.bands.length
    let mean = 0
    for (let b = 0; b < nb; b++) mean += this.bands[b] / nb
    for (let b = 0; b < nb; b++) {
      const lower = this.bands[Math.max(0, b - 1)]
      const higher = this.bands[Math.min(nb - 1, b + 1)]
      const blended = this.bands[b] * (1 - 2 * sp.neighbourBlend) + (lower + higher) * sp.neighbourBlend
      this.target[b] = mean + (blended - mean) * sp.bandContrast
    }
    const fresh = !this.shown[i]
    if (!this.eased[i]) this.eased[i] = this.target.slice()
    const e = this.eased[i]
    for (let b = 0; b < nb; b++) e[b] = fresh ? this.target[b] : lag(e[b], this.target[b], dt, this.target[b] > e[b] ? sp.riseSec : sp.fallSec)
    this.swell[i] = lag(fresh ? 0 : this.swell[i], gain, dt, SWELL_SEC)
  }

  /**
   * Write rung i. Call once per frame while it is lit.
   * @param alpha material-style opacity of this rung (0..1)
   * @param gain 0..1 crest height multiplier (how far through its light-up the rung is, and the anchor's fade)
   */
  draw(i: number, sp: StripParams, c: StripContext, radius: number, color: vec3, alpha: number, gain: number, bandsAgo: (s: number, out: number[]) => void) {
    const segs = c.ring ? starSegments(sp.starPoints) : FAN_SEGS
    if (!this.mb || this.segs !== segs) this.build(segs)
    const mb = this.mb as MeshBuilder
    let q = this.places[i]
    // faint strips that are settled and unchanged: every other frame is enough (the time owed goes into the next draw)
    const settled = this.shown[i] && !!q && q.version === c.geomVersion && q.radius === radius && !q.goal
    if (settled && alpha < FAINT_ALPHA) {
      this.owed[i] = (this.owed[i] || 0) + c.dt
      if (((this.tick + i) & 1) === 0) return
    }
    const realDt = c.dt
    c.dt = realDt + (this.owed[i] || 0)
    this.owed[i] = 0
    if (!q || q.version !== c.geomVersion || q.radius !== radius) {
      const old = q
      q = this.layOut(i, sp, c, radius)
      // a strip that is showing eases from what is on screen to its new shape, so a scan result never makes it jump
      if (old && this.shown[i] && old.x.length === q.x.length) {
        const goal: { [key: string]: number[] } = {}
        for (const key of EASE_KEYS) {
          goal[key] = (q as any)[key]
          ;(q as any)[key] = (old as any)[key].slice()
        }
        q.goal = goal
      }
      this.places[i] = q
    }
    if (q.goal) this.easePlaces(q, c.dt)
    this.ease(i, sp, c.dt, gain, bandsAgo)
    const bands = this.eased[i]
    const lean = ((c.ring ? sp.leanDeg : sp.fanLeanDeg) * Math.PI) / 180
    const up = Math.cos(lean)
    const out = Math.sin(lean)
    const scale = Math.pow(c.ring ? sp.starFalloff : sp.fanFalloff, i) * this.swell[i]
    let level = 0
    for (let b = 0; b < bands.length; b++) level += bands[b] / bands.length
    // flowers: one band per petal, the lowest at the bottom, climbing round the circle (with 8 petals and 8 bands, exactly one each)
    const nPts = Math.max(3, Math.round(sp.starPoints))
    if (c.ring) for (let j = 0; j < nPts; j++) this.tips[j] = fanBand(bands, petalBand(j, nPts), false)
    const crossing = this.crossing(i, sp, c, q, segs)
    const s = this.scratch
    s[5] = color.x
    s[6] = color.y
    s[7] = color.z
    let crest = this.crests[i]
    if (!crest || crest.x.length !== segs + 1) crest = this.crests[i] = { x: [], y: [], z: [], fade: [], u: [], bx: [], bz: [] }
    for (let k = 0; k <= segs; k++) {
      const top = q.topFade[k]
      const meet = crossing ? crossing[k] : 0
      const lit = 1 + Math.max(0, sp.overlapGlow) * meet // brighter where strips cross
      s[10] = meet
      // near a stop the crest stops following the music
      const audio = c.ring ? starBand(this.tips, q.pos[k], sp.starPoints) : fanBand(bands, q.u[k], false)
      const v = STOP_REST + (audio - STOP_REST) * top
      const end = q.end[k]
      const edgeLight = alpha * stopLight(q.fade[k]) * end * q.tip[k]
      const topLight = stopLight(top) * end * q.tip[k]
      const base = i * this.rungVerts + k * ACROSS
      s[4] = v
      s[9] = c.ring ? q.band[k] : Math.abs(q.u[k])
      const push = c.ring ? sp.starPushCm * v * scale * q.fade[k] : 0
      const px = q.ox[k] * push
      const pz = q.oz[k] * push
      // inner edge of the foot
      s[0] = q.ix[k] + px
      s[1] = FLOOR_Y
      s[2] = q.iz[k] + pz
      s[3] = 0
      s[8] = Math.min(1, alpha * stopLight(q.innerFade[k]) * end * q.tip[k] * lit)
      mb.setVertexInterleaved(base, s)
      // leading edge
      s[0] = q.x[k] + px
      s[2] = q.z[k] + pz
      s[3] = 0.5
      s[8] = Math.min(1, edgeLight * lit)
      mb.setVertexInterleaved(base + 1, s)
      // crest top: near a stop the light goes and the shape mostly stays, so it never flattens into a thin bright sliver
      // the overall level lifts a fan's middle towards full height, never past it
      const lifted = v + (1 - v) * Math.max(0, Math.min(1, sp.fanSwell * level)) * q.bell[k] * top
      const h = (sp.minCrestCm + (sp.maxCrestCm - sp.minCrestCm) * lifted) * scale * (STOP_HOLD + (1 - STOP_HOLD) * top) * q.height[k] * (1 + (Math.max(1, sp.overlapSwell) - 1) * meet)
      s[0] = q.x[k] + px + q.ox[k] * h * out
      s[1] = FLOOR_Y + h * up
      s[2] = q.z[k] + pz + q.oz[k] * h * out
      s[3] = 1
      s[8] = Math.min(1, alpha * topLight * lit)
      mb.setVertexInterleaved(base + 2, s)
      crest.x[k] = s[0]
      crest.u[k] = q.u[k]
      crest.bx[k] = q.x[k] + px
      crest.bz[k] = q.z[k] + pz
      crest.y[k] = s[1]
      crest.z[k] = s[2]
      crest.fade[k] = topLight // whatever follows the top edge dissolves with it
    }
    c.dt = realDt
    this.shown[i] = true
    this.changed = true
  }

  /**
   * How much another anchor's lit strips cross each station of rung i (0..1, smoothed), or null if nothing crosses it.
   * Cheap: a station is only measured against the strips whose distance band from their own anchor it falls in.
   */
  private crossing(i: number, sp: StripParams, c: StripContext, q: StripPlaces, segs: number): number[] | null {
    const width = Math.max(0.1, sp.overlapWidthCm)
    let eased = this.meet[i]
    const active = (sp.overlapGlow > 0 || sp.overlapSwell > 1) && c.others.length > 0
    if (!eased || eased.length !== segs + 1) eased = this.meet[i] = new Array(segs + 1).fill(0)
    let any = false
    for (let k = 0; k <= segs; k++) {
      let target = 0
      if (active) {
        const px = q.sx[k]
        const pz = q.sz[k]
        for (const o of c.others) {
          if (o.presence < 0.05) continue
          const d = Math.sqrt((px - o.cx) * (px - o.cx) + (pz - o.cz) * (pz - o.cz))
          if (d < o.rmin - width || d > o.rmax + width) continue
          const near = 1 - polylineDistance(px, pz, o.x, o.z) / width
          if (near > 0) target = Math.max(target, smooth(near) * Math.min(1, o.presence))
        }
      }
      const e = eased[k]
      eased[k] = lag(e, target * this.swell[i], c.dt, target > e ? MEET_RISE_SEC : MEET_FALL_SEC)
      if (eased[k] > 0.002) any = true
      else eased[k] = 0
    }
    return any ? eased : null
  }

  /** This anchor's lit strips, for other anchors on the same surface to cross. */
  lines(anchor: vec3): MeetLine[] {
    const out: MeetLine[] = []
    for (let i = 0; i < this.places.length; i++) {
      const q = this.places[i]
      if (!q || !this.shown[i] || !(this.swell[i] > 0.05)) continue
      out.push({ x: q.sx, z: q.sz, cx: anchor.x, cz: anchor.z, rmin: q.rmin, rmax: q.rmax, presence: this.swell[i] })
    }
    return out
  }

  /** Rung i's top edge, or null while it is not showing. */
  crest(i: number): CrestLine | null {
    return this.shown[i] ? this.crests[i] : null
  }

  /** Rung i has gone out: collapse its strip. */
  hide(i: number) {
    if (!this.shown[i] || !this.mb) return
    const s = [0, FLOOR_Y, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let k = i * this.rungVerts; k < (i + 1) * this.rungVerts; k++) this.mb.setVertexInterleaved(k, s)
    this.shown[i] = false
    this.meet[i] = []
    this.changed = true
  }

  /**
   * Move the material's own colours with the music, from the colours it had when this anchor was made (so the learner's
   * palette stays the base). Hue turns one way when bass leads and the other when treble does; the overall level lifts
   * brightness and saturation. Everything is eased, and nothing is written until it has moved enough to see.
   */
  music(sp: StripParams, bands: number[], dt: number) {
    if (!this.obj.enabled) return
    const pass = this.mat.mainPass as any
    if (!this.baseColours) {
      const b: { [name: string]: vec4 } = {}
      for (const n of MUSIC_COLOURS) {
        const v = pass[n]
        if (v && v.x !== undefined) b[n] = new vec4(v.x, v.y, v.z, v.w !== undefined ? v.w : 1)
      }
      this.baseColours = b
      this.baseMaxBright = typeof pass.maxBrightness === "number" ? pass.maxBrightness : -1
      this.baseEdgeAmount = typeof pass.edgeAmount === "number" ? pass.edgeAmount : -1
    }
    // the 8 mel bands are auto-ranged to 0..1 (the low/mid/high levels are raw and tiny): bass = bands 0-2, treble = 6-7
    const lowE = (bands[0] + bands[1] + bands[2]) / 3
    const highE = (bands[6] + bands[7]) / 2
    let level = 0
    for (let b = 0; b < 8; b++) level += bands[b] / 8
    // measured against a slow average, so a steady song rests on the material's own colours and the colour moves
    // when the balance changes (a bass drop pulls one way, a bright passage the other)
    const lean = highE - lowE
    this.leanAvg = isNaN(this.leanAvg) ? lean : lag(this.leanAvg, lean, dt, LEAN_AVG_SEC)
    const tilt = Math.max(-1, Math.min(1, (lean - this.leanAvg) * LEAN_GAIN))
    this.hueTilt = lag(this.hueTilt, tilt, dt, HUE_SMOOTH_SEC)
    this.musicLevel = lag(this.musicLevel, Math.max(0, Math.min(1, level * LEVEL_GAIN)), dt, level * LEVEL_GAIN > this.musicLevel ? LEVEL_RISE_SEC : LEVEL_FALL_SEC)
    const hue = this.hueTilt * sp.hueShiftDeg
    const lvl = this.musicLevel
    if (Math.abs(hue - this.lastHue) < 0.25 && Math.abs(lvl - this.lastLevel) < 0.01) return
    this.lastHue = hue
    this.lastLevel = lvl
    // hue turn about the grey axis
    const r = (hue * Math.PI) / 180
    const c = Math.cos(r)
    const s = Math.sin(r)
    const k = 1 / 3
    const q = Math.sqrt(k)
    const m00 = c + (1 - c) * k
    const m01 = (1 - c) * k - q * s
    const m02 = (1 - c) * k + q * s
    const m10 = (1 - c) * k + q * s
    const m11 = c + (1 - c) * k
    const m12 = (1 - c) * k - q * s
    const m20 = (1 - c) * k - q * s
    const m21 = (1 - c) * k + q * s
    const m22 = c + (1 - c) * k
    const sat = 1 + Math.max(0, sp.energySaturation) * lvl
    for (const n of MUSIC_COLOURS) {
      const b = this.baseColours[n]
      if (!b) continue
      let x = m00 * b.x + m01 * b.y + m02 * b.z
      let y = m10 * b.x + m11 * b.y + m12 * b.z
      let z = m20 * b.x + m21 * b.y + m22 * b.z
      const g = x * 0.3 + y * 0.59 + z * 0.11
      x = Math.max(0, g + (x - g) * sat)
      y = Math.max(0, g + (y - g) * sat)
      z = Math.max(0, g + (z - g) * sat)
      pass[n] = b.w === 1 ? new vec3(x, y, z) : new vec4(x, y, z, b.w)
    }
    const lift = 1 + Math.max(0, sp.loudnessBoost) * lvl
    if (this.baseMaxBright >= 0) pass.maxBrightness = this.baseMaxBright * lift
    if (this.baseEdgeAmount >= 0) pass.edgeAmount = Math.min(1, this.baseEdgeAmount * lift)
  }

  /** Call once per frame after every rung has been drawn or hidden. */
  finish(color: vec3) {
    this.tick++
    const any = this.shown.some((v) => v)
    this.obj.enabled = any
    if (!this.changed || !this.mb) return
    this.changed = false
    this.mb.updateMesh()
    // for a stand-in material that ignores vertex colour; the wave strip shader takes its colour from the vertices
    this.mat.mainPass.baseColor = new vec4(color.x, color.y, color.z, 1)
  }
}
