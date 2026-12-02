// Done criterion 2: debugForceBeat then tap increments beatTapCount, and the anchor glow answers more strongly than to a
// beat alone, then settles.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { anchorGlow, getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C2BeatTapIncrementsScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      const an = main.analysis
      const b0 = main.beatTapCount
      const beats0 = an.beatCount
      an.debugForceBeat()
      expect(an.beatCount).toBe(beats0 + 1)
      const r = main.simulateTap(planePoint(main, 0, 5)) // same frame as the forced beat
      expect(main.beatTapCount, "beatTapCount after beat+tap").toBe(b0 + 1)
      let peak = 0
      let hit = 0
      for (let i = 0; i < 8; i++) {
        await sleep(30)
        const g = anchorGlow(main, r.anchorId)!
        peak = Math.max(peak, g.alpha)
        hit = Math.max(hit, g.hitAmount)
      }
      log("C2 on-beat tap glow peak " + peak.toFixed(3) + " hit amount " + hit.toFixed(2))
      expect(hit > 0.5, "the on-beat pulse is running").toBe(true)
      expect(peak > main.glowTapBrightness, "brighter than an off-beat tap (" + peak + ")").toBe(true)
      await sleep((main.glowHitRiseSec + main.glowHitFadeSec) * 1000 + 100)
      expect(anchorGlow(main, r.anchorId)!.hitAmount, "the on-beat pulse has ended").toBe(0)
    } finally {
      restore(main)
    }
  }
}
