// RipplesAnchorGlow - plain class (not a component): the soft glow at ONE anchor.
// One flat square lying on the surface, faintly lit while the anchor is live. Beats, taps and on-beat taps each send a
// pulse through it: brighter and a little bigger, up quickly and down slowly. Pulses never add up: the strongest wins.
// The soft feathered look and the colour gradient come from the learner's shader (Anchor Glow Material on RipplesMain).
// The shader gets: baseColor (rgb = current audio colour, a = glow brightness), beatPulse and the audio values, and
// beatAmount, tapAmount, hitAmount (0..1: how far into each kind of pulse the glow is).
// Must not: decide what counts as a tap or a beat. RipplesMain calls pulse().

export type GlowKind = "beat" | "tap" | "hit"

export interface GlowPulse {
  brightness: number // 0..1 opacity at the top of the pulse
  size: number // radius multiplier at the top of the pulse
  riseSec: number
  fadeSec: number
}

export interface AnchorGlowParams {
  material: Material | null // the learner's glow material; null = the ring template's material (a plain square)
  radiusCm: number // radius at rest
  restBrightness: number // opacity between pulses
  beat: GlowPulse
  tap: GlowPulse // a tap off the beat
  hit: GlowPulse // a tap on the beat
}

export interface AnchorGlowState {
  level: number // brightness before the anchor's own fade
  alpha: number // opacity being drawn
  radiusCm: number // radius being drawn
  beatAmount: number
  tapAmount: number
  hitAmount: number
}

const KINDS: GlowKind[] = ["beat", "tap", "hit"]
const LIFT_CM = 0.2 // above the surface, in the anchor's frame

interface PulseState {
  amount: number // 0..1 position in the pulse envelope
  from: number // amount when it was last started
  age: number // seconds since then; negative = idle
  strength: number // brightness multiplier (harder taps are a bit brighter)
}

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

export class AnchorGlow {
  private obj: SceneObject
  private mat: Material
  private pulses: { [k: string]: PulseState } = {}
  private state: AnchorGlowState = { level: 0, alpha: 0, radiusCm: 0, beatAmount: 0, tapAmount: 0, hitAmount: 0 }

  constructor(parent: SceneObject, name: string, template: Material) {
    this.obj = global.scene.createSceneObject(name)
    this.obj.setParent(parent)
    this.obj.getTransform().setLocalPosition(new vec3(0, LIFT_CM, 0))
    // one flat quad: half-extent 1, UV 0..1, scaled to the glow radius
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "texture0", components: 2 },
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    mb.appendVerticesInterleaved([-1, 0, -1, 0, 0, 1, 0, -1, 1, 0, 1, 0, 1, 1, 1, -1, 0, 1, 0, 1])
    mb.appendIndices([0, 3, 2, 0, 2, 1]) // CCW seen from above (+Y): up-facing
    const rmv = this.obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = mb.getMesh()
    mb.updateMesh()
    this.mat = template.clone()
    this.mat.mainPass.blendMode = BlendMode.Add
    this.mat.mainPass.depthWrite = false
    this.mat.mainPass.twoSided = true
    rmv.mainMaterial = this.mat
    this.obj.enabled = false // until the first update sets its brightness and size
    for (const k of KINDS) this.pulses[k] = { amount: 0, from: 0, age: -1, strength: 1 }
  }

  /** Start a pulse from wherever that kind of pulse is now, so a repeat never dips first. */
  pulse(kind: GlowKind, strength: number = 1) {
    const s = this.pulses[kind]
    s.strength = s.age < 0 ? strength : Math.max(s.strength, strength)
    s.from = s.amount
    s.age = 0
  }

  /**
   * @param alpha the anchor's own alpha (1 live, fading to 0 when stale)
   * @param color the current audio colour
   */
  update(dt: number, p: AnchorGlowParams, alpha: number, color: vec3, audio: (mat: Material) => void) {
    let level = p.restBrightness
    let grow = 0
    for (const k of KINDS) {
      const s = this.pulses[k]
      if (s.age < 0) continue
      const g = p[k]
      s.age += dt
      if (s.age < g.riseSec) {
        s.amount = s.from + (1 - s.from) * smooth(s.age / g.riseSec)
      } else {
        const x = (s.age - g.riseSec) / Math.max(0.05, g.fadeSec)
        if (x >= 1) {
          s.amount = 0
          s.age = -1
          continue
        }
        s.amount = (1 - x) * (1 - x)
      }
      level = Math.max(level, p.restBrightness + (g.brightness * s.strength - p.restBrightness) * s.amount)
      grow = Math.max(grow, (g.size - 1) * s.amount)
    }
    const a = Math.max(0, Math.min(1, level * alpha))
    const radius = p.radiusCm * (1 + grow)
    const st = this.state
    st.level = level
    st.alpha = a
    st.radiusCm = radius
    st.beatAmount = this.pulses.beat.amount
    st.tapAmount = this.pulses.tap.amount
    st.hitAmount = this.pulses.hit.amount
    this.obj.enabled = a > 0.002
    this.obj.getTransform().setLocalScale(vec3.one().uniformScale(radius))
    this.mat.mainPass.baseColor = new vec4(color.x, color.y, color.z, a)
    audio(this.mat)
    const pass = this.mat.mainPass as any
    pass.beatAmount = st.beatAmount
    pass.tapAmount = st.tapAmount
    pass.hitAmount = st.hitAmount
  }

  get info(): AnchorGlowState {
    return this.state
  }
}
