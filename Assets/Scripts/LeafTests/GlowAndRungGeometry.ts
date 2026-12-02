// Rule (e): the anchor glow never grows past its on-beat size, and no rung centre line starts inside the glow at rest.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { anchorGlow, flat, getMain, log, planePoint, prepare, restore, rungArcWorldPoints } from "./RipplesLeafHelpers"

@component
export class GlowAndRungGeometryScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 60)
    try {
      const an = main.analysis
      an.debugForceBeat()
      const r = main.simulateTap(planePoint(main, 0, 0)) // beat tap: glow swells to its largest
      const anchorPos = main.getAnchorPositions()[0]
      await sleep(100)
      let maxGlow = 0
      let minStrip = 1e9
      let sampled = 0
      for (let i = 0; i < 90; i++) {
        // ~4.5 s: several rungs (tap, beats, idle) from first release onward
        if (i === 20) main.simulateTap(planePoint(main, 3, 0)) // a hit releases another rung mid-run
        maxGlow = Math.max(maxGlow, anchorGlow(main, r.anchorId)!.radiusCm)
        for (const arc of rungArcWorldPoints(main, r.anchorId)) {
          const pts = arc.filter((p) => flat(p, anchorPos) > 0.01) // skip rungs not laid out yet
          if (pts.length < 8) continue
          sampled++
          for (const p of pts) minStrip = Math.min(minStrip, flat(p, anchorPos))
        }
        await sleep(50)
      }
      log("C(e) max anchor glow radius " + maxGlow.toFixed(2) + " cm; nearest rung strip centre to the anchor " + minStrip.toFixed(2) + " cm (" + sampled + " rung samples)")
      const limit = main.glowRestRadiusCm * main.glowHitSize
      expect(maxGlow > 1, "the glow has a radius").toBe(true)
      expect(maxGlow <= limit + 0.01, "the glow stays within its on-beat size (" + maxGlow + " of " + limit + ")").toBe(true)
      expect(sampled > 10, "enough rung samples to be meaningful").toBe(true)
      expect(minStrip > main.glowRestRadiusCm, "rungs start outside the glow at rest (nearest strip " + minStrip + ")").toBe(true)
    } finally {
      restore(main)
    }
  }
}
