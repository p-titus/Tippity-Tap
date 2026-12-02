// RipplesWaveField - plain class (not a component): how far a wave from ONE anchor has to travel to reach each place on
// its surface when it must go round obstacles. A square grid of cells centred on the anchor: a cell inside an obstacle
// is blocked, and every other cell gets the length of the shortest way there (straight lines that bend only round
// blocked cells). "Detour" = that length minus the straight-line distance: 0 wherever the anchor can be seen, more in
// the shadow behind an obstacle, and shrinking again further back, as the way round gets nearly straight.
// All positions are offsets from the anchor along world x and z (cm).
// Must not: draw anything, or know about anchors, rungs or obstacles (the caller says which places are blocked).

const UNREACHED = 1e9
export const MAX_DETOUR_CM = 30 // also used for places no wave can get to

export class WaveField {
  readonly blockedCount: number = 0
  private readonly n: number // cells along one side (odd: the anchor sits at the centre of the middle cell)
  private readonly mid: number
  private readonly blocked: boolean[] = []
  private readonly detours: number[] = []

  /**
   * @param reachCm the field covers a circle of this radius round the anchor (outside it the detour is 0)
   * @param cellCm cell size
   * @param isBlocked is the place at offset (x, z) from the anchor inside an obstacle?
   */
  constructor(readonly reachCm: number, readonly cellCm: number, private isBlocked: (x: number, z: number) => boolean) {
    const half = Math.ceil(reachCm / cellCm)
    this.mid = half
    this.n = 2 * half + 1
    const r2 = (half + 0.5) * (half + 0.5)
    let count = 0
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        const di = i - half
        const dj = j - half
        const b = di * di + dj * dj <= r2 && (di !== 0 || dj !== 0) && isBlocked(di * cellCm, dj * cellCm)
        this.blocked.push(b)
        this.detours.push(0)
        if (b) count++
      }
    }
    this.blockedCount = count
    if (count > 0) this.solve(r2)
  }

  /** Is the straight line between two cells clear of blocked cells? */
  private sees(ai: number, aj: number, bi: number, bj: number): boolean {
    const di = bi - ai
    const dj = bj - aj
    const steps = Math.ceil(Math.max(Math.abs(di), Math.abs(dj)) * 2)
    for (let k = 1; k < steps; k++) {
      const i = Math.round(ai + (di * k) / steps)
      const j = Math.round(aj + (dj * k) / steps)
      if (this.blocked[j * this.n + i]) return false
    }
    return true
  }

  /** Shortest ways from the anchor ("Theta*": a Dijkstra search whose paths may run at any angle). */
  private solve(r2: number) {
    const n = this.n
    const total = n * n
    const dist: number[] = []
    const from: number[] = [] // the cell each shortest way last bent at
    const done: boolean[] = []
    for (let c = 0; c < total; c++) {
      dist.push(UNREACHED)
      from.push(-1)
      done.push(false)
    }
    // binary heap of [distance, cell]
    const heapD: number[] = []
    const heapC: number[] = []
    const push = (d: number, c: number) => {
      let k = heapD.length
      heapD.push(d)
      heapC.push(c)
      while (k > 0) {
        const up = (k - 1) >> 1
        if (heapD[up] <= d) break
        heapD[k] = heapD[up]
        heapC[k] = heapC[up]
        k = up
      }
      heapD[k] = d
      heapC[k] = c
    }
    const pop = (): number => {
      const top = heapC[0]
      const d = heapD.pop() as number
      const c = heapC.pop() as number
      const len = heapD.length
      if (len > 0) {
        let k = 0
        while (2 * k + 1 < len) {
          let low = 2 * k + 1
          if (low + 1 < len && heapD[low + 1] < heapD[low]) low++
          if (heapD[low] >= d) break
          heapD[k] = heapD[low]
          heapC[k] = heapC[low]
          k = low
        }
        heapD[k] = d
        heapC[k] = c
      }
      return top
    }
    const start = this.mid * n + this.mid
    dist[start] = 0
    from[start] = start
    push(0, start)
    while (heapD.length > 0) {
      const c = pop()
      if (done[c]) continue
      done[c] = true
      const ci = c % n
      const cj = (c - ci) / n
      const pi = from[c] % n
      const pj = (from[c] - pi) / n
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue
          const i = ci + di
          const j = cj + dj
          if (i < 0 || j < 0 || i >= n || j >= n) continue
          if ((i - this.mid) ** 2 + (j - this.mid) ** 2 > r2) continue
          const next = j * n + i
          if (done[next] || this.blocked[next]) continue
          // no squeezing diagonally between two blocked cells
          if (di !== 0 && dj !== 0 && this.blocked[cj * n + i] && this.blocked[j * n + ci]) continue
          // a straight line from the last bend is the shortest this step could offer: if that is no gain, stop here
          if (dist[from[c]] + Math.sqrt((i - pi) ** 2 + (j - pj) ** 2) * this.cellCm >= dist[next]) continue
          // straight from the last bend if that place can be seen from there, otherwise via this cell
          const straight = this.sees(pi, pj, i, j)
          const bi = straight ? pi : ci
          const bj = straight ? pj : cj
          const d = dist[bj * n + bi] + Math.sqrt((i - bi) ** 2 + (j - bj) ** 2) * this.cellCm
          if (d < dist[next]) {
            dist[next] = d
            from[next] = bj * n + bi
            push(d, next)
          }
        }
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const c = j * n + i
        if (this.blocked[c] || (i - this.mid) ** 2 + (j - this.mid) ** 2 > r2) continue
        const straight = Math.sqrt((i - this.mid) ** 2 + (j - this.mid) ** 2) * this.cellCm
        this.detours[c] = Math.max(0, Math.min(MAX_DETOUR_CM, dist[c] - straight))
      }
    }
  }

  /** Extra distance (cm) the wave travels to reach offset (x, z). -1 inside an obstacle. 0 outside the field. */
  detour(x: number, z: number): number {
    if (this.blockedCount === 0) return 0
    const u = x / this.cellCm + this.mid
    const v = z / this.cellCm + this.mid
    const i = Math.floor(u)
    const j = Math.floor(v)
    if (i < 0 || j < 0 || i >= this.n - 1 || j >= this.n - 1) return 0
    if (this.isBlocked(x, z)) return -1 // the real outline, not the cells: right up to a wall counts as outside
    // blend the surrounding cells, leaving out blocked ones
    const a = u - i
    const b = v - j
    let sum = 0
    let weight = 0
    for (let q = 0; q < 2; q++) {
      for (let p = 0; p < 2; p++) {
        const c = (j + q) * this.n + (i + p)
        if (this.blocked[c]) continue
        const w = (p ? a : 1 - a) * (q ? b : 1 - b)
        sum += this.detours[c] * w
        weight += w
      }
    }
    return weight > 1e-6 ? sum / weight : MAX_DETOUR_CM
  }

  /**
   * How far (cm) towards the anchor the part of a wave aimed at offset (x, z) is held back: the wave has covered the
   * straight-line distance to (x, z), but some of that went into getting round an obstacle. Stops at an obstacle's far
   * wall (the wave never reappears in front of it), and is 0 inside an obstacle (the run-up fade handles that).
   * @param bend 1 = true to the distance travelled; 0 = no bending; above 1 exaggerates it
   */
  lag(x: number, z: number, bend: number): number {
    const full = Math.sqrt(x * x + z * z)
    if (this.blockedCount === 0 || bend <= 0 || full < 0.001) return 0
    const step = this.cellCm / 2
    let prev = full
    let prevOver = 0
    for (let s = full; s > 0; s -= step) {
      const k = s / full
      const d = this.detour(x * k, z * k)
      if (d < 0) return s === full ? 0 : full - prev
      const over = s + d * bend - full // > 0: the wave has not got this far yet
      if (over <= 0) {
        if (s === full) return 0
        // between this step and the one before
        const t = prevOver / (prevOver - over)
        return full - (prev + (s - prev) * t)
      }
      prev = s
      prevOver = over
    }
    return full - prev
  }
}
