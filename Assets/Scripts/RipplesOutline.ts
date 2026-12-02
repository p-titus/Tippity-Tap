// RipplesOutline - plain class (not a component): the footprint of an object of any shape, made from the places it was
// seen. Nearby places are joined by thick lines (so the shape hugs them and has no gaps), which gives a signed distance
// to the footprint, and the outline at any stand-off is traced from that distance.
// All positions are [x, z] in the object's own frame (cm).
// Must not: draw anything, or know about anchors, rungs or the probe.

const TRACE_CELL_CM = 0.75 // grid the outline is traced on
const TRACE_BLOCK = 4 // trace cells skipped or worked out together
const FAR_CM = 8 // further than this outside the bounding box, the box distance is close enough
const CACHE_CELL_CM = 0.75 // distances are worked out at the corners of this grid, once each, and blended in between

/** A closed outline: points in order (angle increasing from +x towards +z) and the distance along it to each. */
export interface Loop {
  x: number[]
  z: number[]
  at: number[]
  length: number
}

export class Outline {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
  private segs: number[][] = [] // [ax, az, bx, bz]
  private loops: { [off: string]: Loop } = {}
  private corners = new Map<number, number>()

  /**
   * @param points places the object was seen
   * @param linkCm places this close together are joined
   * @param radiusCm how far the footprint reaches beyond the places and the lines joining them
   */
  constructor(points: number[][], linkCm: number, readonly radiusCm: number) {
    for (let i = 0; i < points.length; i++) {
      const [ax, az] = points[i]
      this.segs.push([ax, az, ax, az])
      for (let j = i + 1; j < points.length; j++) {
        const [bx, bz] = points[j]
        const l2 = (ax - bx) ** 2 + (az - bz) ** 2
        // not needed if a third place lies between them (inside the circle that has this line across it): the two
        // shorter lines by way of it cover the same ground, and every line costs time
        if (l2 <= linkCm * linkCm && !points.some((c) => (c[0] - ax) * (c[0] - bx) + (c[1] - az) * (c[1] - bz) < -1e-6)) {
          this.segs.push([ax, az, bx, bz])
        }
      }
    }
    const xs = points.map((p) => p[0])
    const zs = points.map((p) => p[1])
    this.minX = Math.min(...xs) - radiusCm
    this.maxX = Math.max(...xs) + radiusCm
    this.minZ = Math.min(...zs) - radiusCm
    this.maxZ = Math.max(...zs) + radiusCm
  }

  /** Signed distance (cm) from the footprint edge: negative inside, positive outside. */
  distance(x: number, z: number): number {
    const ox = Math.max(this.minX - x, 0, x - this.maxX)
    const oz = Math.max(this.minZ - z, 0, z - this.maxZ)
    const box = Math.sqrt(ox * ox + oz * oz)
    if (box > FAR_CM) return box
    const u = x / CACHE_CELL_CM
    const v = z / CACHE_CELL_CM
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    return (
      (this.corner(i, j) * (1 - a) + this.corner(i + 1, j) * a) * (1 - b) +
      (this.corner(i, j + 1) * (1 - a) + this.corner(i + 1, j + 1) * a) * b
    )
  }

  private corner(i: number, j: number): number {
    const key = (j + 4096) * 8192 + (i + 4096)
    let d = this.corners.get(key)
    if (d === undefined) {
      d = this.exact(i * CACHE_CELL_CM, j * CACHE_CELL_CM)
      this.corners.set(key, d)
    }
    return d
  }

  /** The distance worked out against every segment: slow, so only used to fill the cache. */
  private exact(x: number, z: number): number {
    let best = 1e18
    for (const s of this.segs) {
      const vx = s[2] - s[0]
      const vz = s[3] - s[1]
      const l2 = vx * vx + vz * vz
      let t = l2 > 0 ? ((x - s[0]) * vx + (z - s[1]) * vz) / l2 : 0
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const dx = x - s[0] - vx * t
      const dz = z - s[1] - vz * t
      const d = dx * dx + dz * dz
      if (d < best) best = d
    }
    return Math.sqrt(best) - this.radiusCm
  }

  /** Is (x, z) inside the footprint? Much cheaper than distance() for the many places well away from it. */
  contains(x: number, z: number): boolean {
    return x > this.minX && x < this.maxX && z > this.minZ && z < this.maxZ && this.distance(x, z) < 0
  }

  /** Outward unit normal [x, z] at a place near the outline. */
  normal(x: number, z: number): number[] {
    const e = CACHE_CELL_CM / 2
    const gx = this.distance(x + e, z) - this.distance(x - e, z)
    const gz = this.distance(x, z + e) - this.distance(x, z - e)
    const l = Math.sqrt(gx * gx + gz * gz)
    return l > 1e-6 ? [gx / l, gz / l] : [1, 0]
  }

  /** The longest outline `off` cm outside the footprint (worked out once per stand-off). */
  loop(off: number): Loop {
    const key = off.toFixed(2)
    let l = this.loops[key]
    if (!l) {
      l = this.trace(off)
      this.loops[key] = l
    }
    return l
  }

  /** The point and outward normal [x, z, nx, nz] at distance s along the outline `off` cm out. */
  pointAt(s: number, off: number): number[] {
    const l = this.loop(off)
    const n = l.x.length
    const t = ((s % l.length) + l.length) % l.length
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (l.at[mid] <= t) lo = mid
      else hi = mid - 1
    }
    const next = (lo + 1) % n
    const end = next === 0 ? l.length : l.at[next]
    const k = end > l.at[lo] ? (t - l.at[lo]) / (end - l.at[lo]) : 0
    const x = l.x[lo] + (l.x[next] - l.x[lo]) * k
    const z = l.z[lo] + (l.z[next] - l.z[lo]) * k
    const nm = this.normal(x, z)
    return [x, z, nm[0], nm[1]]
  }

  /** "Marching squares": find where the distance crosses `off` on a grid, then join the crossings into loops. */
  private trace(off: number): Loop {
    const c = TRACE_CELL_CM
    const pad = off + 2 * c
    const x0 = this.minX - pad
    const z0 = this.minZ - pad
    const nx = Math.ceil((this.maxX + pad - x0) / c) + 1
    const nz = Math.ceil((this.maxZ + pad - z0) / c) + 1
    // only the sign matters away from the outline: a block of places whose middle is further from it than the block
    // reaches all take the middle's value
    const v: number[] = []
    const B = TRACE_BLOCK
    const clear = (B / 2 + 1) * c * Math.SQRT2
    for (let bj = 0; bj < nz; bj += B) {
      for (let bi = 0; bi < nx; bi += B) {
        const mid = this.distance(x0 + (bi + B / 2) * c, z0 + (bj + B / 2) * c) - off - 1e-5
        const far = Math.abs(mid) > clear
        for (let j = bj; j < Math.min(nz, bj + B); j++) {
          for (let i = bi; i < Math.min(nx, bi + B); i++) {
            v[j * nx + i] = far ? mid : this.distance(x0 + i * c, z0 + j * c) - off - 1e-5
          }
        }
      }
    }
    const px: number[] = []
    const pz: number[] = []
    const links: number[][] = []
    const byEdge: { [key: number]: number } = {}
    // the crossing on the grid edge from (i, j) going along x (dir 0) or z (dir 1)
    const crossing = (i: number, j: number, dir: number): number => {
      const key = (j * nx + i) * 2 + dir
      let id = byEdge[key]
      if (id === undefined) {
        const a = v[j * nx + i]
        const b = v[(j + (dir === 1 ? 1 : 0)) * nx + i + (dir === 0 ? 1 : 0)]
        const t = a / (a - b)
        id = px.length
        px.push(x0 + (i + (dir === 0 ? t : 0)) * c)
        pz.push(z0 + (j + (dir === 1 ? t : 0)) * c)
        links.push([])
        byEdge[key] = id
      }
      return id
    }
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i] < 0
        const b = v[j * nx + i + 1] < 0
        const d = v[(j + 1) * nx + i + 1] < 0
        const e = v[(j + 1) * nx + i] < 0
        const hits: number[] = [] // going round the cell
        if (a !== b) hits.push(crossing(i, j, 0))
        if (b !== d) hits.push(crossing(i + 1, j, 1))
        if (d !== e) hits.push(crossing(i, j + 1, 0))
        if (e !== a) hits.push(crossing(i, j, 1))
        for (let k = 0; k + 1 < hits.length; k += 2) {
          links[hits[k]].push(hits[k + 1])
          links[hits[k + 1]].push(hits[k])
        }
      }
    }
    const seen: boolean[] = []
    let best: Loop = { x: [this.maxX + off], z: [(this.minZ + this.maxZ) / 2], at: [0], length: 1 }
    let longest = 0
    for (let start = 0; start < px.length; start++) {
      if (seen[start]) continue
      const ids: number[] = []
      let cur = start
      while (cur >= 0) {
        seen[cur] = true
        ids.push(cur)
        let next = -1
        for (const q of links[cur]) {
          if (!seen[q]) {
            next = q
            break
          }
        }
        cur = next
      }
      if (ids.length < 3) continue
      let area = 0
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k]
        const q = ids[(k + 1) % ids.length]
        area += px[p] * pz[q] - px[q] * pz[p]
      }
      if (area < 0) ids.reverse()
      const loop: Loop = { x: [], z: [], at: [], length: 0 }
      for (let k = 0; k < ids.length; k++) {
        const p = ids[k]
        const q = ids[(k + 1) % ids.length]
        loop.x.push(px[p])
        loop.z.push(pz[p])
        loop.at.push(loop.length)
        loop.length += Math.sqrt((px[q] - px[p]) ** 2 + (pz[q] - pz[p]) ** 2)
      }
      if (loop.length > longest) {
        longest = loop.length
        best = loop
      }
    }
    return best
  }
}
