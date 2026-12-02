// RipplesObstacle - footprint of ONE obstacle lying on the tap plane: a circle or rectangle, or for a real object found
// with Use Wave Field on, any outline (see RipplesOutline.ts).
// The footprint is read from the outline children (circle: farthest child from the centre = radius;
// rectangle: farthest child along x / z = half width / half depth), so editing the outline in the scene
// edits the footprint. Rotation and position of this object are honoured; do not scale it.
// Owns: the maths for "how much of a wave survives at this point" (run-up into the obstacle, shadow behind it).
// Must not: draw anything (the outline is plain scene objects) or know about anchors / rungs.

import { Outline } from "./RipplesOutline"

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x))
  return c * c * (3 - 2 * c)
}

const SHADOW_ONSET_CM = 1.5 // the shadow reaches full strength this far behind the obstacle's centre (no hard step at its sides)

@component
export class RipplesObstacle extends BaseScriptComponent {
  @ui.label('<span style="color: #60A5FA;">RipplesObstacle - footprint of one obstacle</span>')
  @ui.separator

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Circle", "circle"), new ComboBoxItem("Rectangle", "rect")]))
  @hint("Footprint shape. Size is measured from the outline children, so just edit the outline.")
  shape: string = "circle"

  // footprint in this object's local units (cm)
  radius = 4
  halfX = 6
  halfZ = 3
  private outline: Outline | null = null // set: the footprint is this instead of the circle or rectangle
  private outlineSerial = 0
  private inv: mat4 = mat4.identity()
  private worldY = 0
  revision = 0 // goes up whenever refresh() finds the footprint moved, turned or changed: cached geometry is then stale
  private last: number[] = []

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.measure())
  }

  /** Measure the footprint from the outline children (safe to call more than once). */
  measure() {
    let r = 0
    let hx = 0
    let hz = 0
    const n = this.sceneObject.getChildrenCount()
    for (let i = 0; i < n; i++) {
      const p = this.sceneObject.getChild(i).getTransform().getLocalPosition()
      r = Math.max(r, Math.sqrt(p.x * p.x + p.z * p.z))
      hx = Math.max(hx, Math.abs(p.x))
      hz = Math.max(hz, Math.abs(p.z))
    }
    if (r > 0) {
      this.radius = r
      this.halfX = hx
      this.halfZ = hz
    }
    this.refresh()
  }

  /** Call once per frame before using the maths below (the obstacle may have been moved). */
  refresh() {
    const t = this.sceneObject.getTransform()
    this.inv = t.getInvertedWorldTransform()
    this.worldY = t.getWorldPosition().y
    // the footprint as numbers: where the local origin and axes land in the world, plus the shape and size
    const w = t.getWorldTransform()
    const o = w.multiplyPoint(vec3.zero())
    const ex = w.multiplyPoint(new vec3(1, 0, 0))
    const ez = w.multiplyPoint(new vec3(0, 0, 1))
    const now = [o.x, o.z, ex.x, ex.z, ez.x, ez.z, this.shape === "rect" ? 1 : 0, this.radius, this.halfX, this.halfZ, this.outlineSerial]
    if (now.some((v, i) => !(Math.abs(v - this.last[i]) < 1e-4))) {
      this.last = now
      this.revision++
    }
  }

  /** Give the obstacle an outline of any shape, or null to go back to the circle / rectangle. Call refresh() after. */
  setOutline(outline: Outline | null) {
    if (outline === this.outline) return
    this.outline = outline
    this.outlineSerial++
  }

  private toLocal(x: number, z: number): vec3 {
    return this.inv.multiplyPoint(new vec3(x, this.worldY, z))
  }

  /** Signed distance (cm) from the footprint edge: negative inside, positive outside. */
  signedDistance(x: number, z: number): number {
    const p = this.toLocal(x, z)
    if (this.outline) return this.outline.distance(p.x, p.z)
    if (this.shape === "rect") {
      const qx = Math.abs(p.x) - this.halfX
      const qz = Math.abs(p.z) - this.halfZ
      const ox = Math.max(qx, 0)
      const oz = Math.max(qz, 0)
      return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0)
    }
    return Math.sqrt(p.x * p.x + p.z * p.z) - this.radius
  }

  contains(x: number, z: number): boolean {
    if (!this.outline) return this.signedDistance(x, z) < 0
    const p = this.toLocal(x, z)
    return this.outline.contains(p.x, p.z)
  }

  /** Point and outward normal (local x, z, nx, nz) at distance s along the outline pushed outwards by `off` cm. */
  private outlinePoint(s: number, off: number): number[] {
    if (this.outline) return this.outline.pointAt(s, off)
    if (this.shape !== "rect") {
      const r = this.radius + off
      const a = s / r
      return [Math.cos(a) * r, Math.sin(a) * r, Math.cos(a), Math.sin(a)]
    }
    // rounded rectangle: four straight sides joined by quarter circles of radius `off`
    const hx = this.halfX
    const hz = this.halfZ
    const q = (Math.PI / 2) * off
    const per = 4 * (hx + hz) + 4 * q
    let t = ((s % per) + per) % per
    // [centre x, centre z, side direction x, z, normal angle, side length]
    const sides: number[][] = [
      [hx, 0, 0, 1, 0, 2 * hz],
      [0, hz, -1, 0, Math.PI / 2, 2 * hx],
      [-hx, 0, 0, -1, Math.PI, 2 * hz],
      [0, -hz, 1, 0, -Math.PI / 2, 2 * hx],
    ]
    for (const [cx, cz, dx, dz, ang, len] of sides) {
      const nx = Math.cos(ang)
      const nz = Math.sin(ang)
      if (t <= len) {
        const k = t - len / 2
        return [cx + dx * k + nx * off, cz + dz * k + nz * off, nx, nz]
      }
      t -= len
      if (t <= q) {
        const a = ang + (q > 0 ? (t / q) * (Math.PI / 2) : 0)
        return [cx + (dx * len) / 2 + Math.cos(a) * off, cz + (dz * len) / 2 + Math.sin(a) * off, Math.cos(a), Math.sin(a)]
      }
      t -= q
    }
    return [hx + off, -hz, 1, 0]
  }

  /** Length (cm) of the outline pushed outwards by `off` cm. */
  private outlineLength(off: number): number {
    if (this.outline) return this.outline.loop(off).length
    return this.shape === "rect" ? 4 * (this.halfX + this.halfZ) + 2 * Math.PI * off : 2 * Math.PI * (this.radius + off)
  }

  /**
   * 0..1 "splash" brightening at world point (x, z): strongest at the footprint edge on the side facing the anchor,
   * falling softly to 0 widthCm outside it. It wraps round the sides (the wave splashes up AROUND the obstacle),
   * easing off over `feather` cm to nothing at the obstacle's centre line. Always 0 inside the footprint and
   * anywhere the shadow can be. Only a weight: the caller scales it by tap/beat energy.
   */
  splash(ax: number, az: number, x: number, z: number, widthCm: number, feather: number): number {
    const d = this.signedDistance(x, z)
    const w = Math.max(0.1, widthCm)
    if (d < 0 || d >= w) return 0
    const band = 1 - smooth(d / w)
    const A = this.toLocal(ax, az)
    const tc = Math.sqrt(A.x * A.x + A.z * A.z)
    if (tc < 0.5) return band
    const P = this.toLocal(x, z)
    const dtp = ((P.x - A.x) * -A.x + (P.z - A.z) * -A.z) / tc - tc // distance beyond the obstacle centre, away from the anchor
    const fe = Math.max(0.1, feather)
    return band * (1 - smooth((dtp + fe) / fe))
  }

  /**
   * 0..1 how far into the footprint (as a fraction of the run-up distance) world point (x, z) is; 0 outside.
   * This is "how far up the rim the wave has run". It is the hook for the future bubbles (see RipplesMain.onObstacleContact).
   */
  rimDepth(x: number, z: number, runUpCm: number): number {
    const d = this.signedDistance(x, z)
    return d < 0 ? Math.min(1, -d / Math.max(0.1, runUpCm)) : 0
  }

  /**
   * How much of a wave survives at world point (x, z) for a wave travelling from the anchor (ax, az).
   * 1 = untouched, 0 = gone.
   *  - run-up: a wave may enter the footprint by runUpCm, then erodes softly to nothing.
   *  - shadow: see shadow() below.
   */
  factor(ax: number, az: number, x: number, z: number, runUpCm: number, widen: number, feather: number): number {
    const d = this.signedDistance(x, z)
    let f = 1
    if (d < 0) f *= 1 - smooth(-d / Math.max(0.1, runUpCm))
    if (f <= 0) return 0
    return f * this.shadow(ax, az, x, z, widen, feather)
  }

  /**
   * How much of a wave survives the interruption behind the obstacle, as seen from the anchor (ax, az).
   * 1 = not shadowed, 0 = fully dark. The dark core is the obstacle's full width (widening with distance by `widen`);
   * the soft edge (feather, cm) lies entirely OUTSIDE that core.
   */
  shadow(ax: number, az: number, x: number, z: number, widen: number, feather: number): number {
    const A = this.toLocal(ax, az)
    const P = this.toLocal(x, z)
    const tc = Math.sqrt(A.x * A.x + A.z * A.z)
    if (tc < 0.5) return 1
    const ux = -A.x / tc
    const uz = -A.z / tc
    const vx = P.x - A.x
    const vz = P.z - A.z
    const tp = vx * ux + vz * uz
    const dtp = tp - tc
    if (dtp <= 0) return 1
    const s = Math.abs(vx * uz - vz * ux)
    const hw = this.shape === "rect" ? this.halfX * Math.abs(uz) + this.halfZ * Math.abs(ux) : this.radius
    const inner = hw + widen * dtp
    const open = smooth((s - inner) / Math.max(0.1, feather))
    return 1 - smooth(dtp / SHADOW_ONSET_CM) * (1 - open)
  }
}
