// New rule (a): a tap 5..11 cm from a live anchor (tolerance 12) is a hit, never a new anchor. Just beyond 12 cm it is new.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3Spacing5to11Scenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 60)
    try {
      expect(main.anchorToleranceCm).toBe(12)
      const a = main.simulateTap(planePoint(main, -10, 0))
      expect(a.kind).toBe("new")
      await sleep(200)
      const offsets: number[][] = [[5, 0], [0, 6], [-7, 0], [0, -8], [6, 6] /* 8.49 */, [-9, 4] /* 9.85 */, [11, 0], [0, -11], [-7.8, 7.8] /* 11.03 */]
      for (const o of offsets) {
        const d = Math.sqrt(o[0] * o[0] + o[1] * o[1])
        const new0 = main.newAnchorCount
        const live0 = main.anchorCount
        const hits0 = main.hitCount
        const r = main.simulateTap(planePoint(main, -10 + o[0], o[1]))
        log("C3 spacing tap " + d.toFixed(2) + " cm -> " + JSON.stringify(r))
        expect(r.kind, "tap " + d.toFixed(2) + " cm from the anchor must be a hit").toBe("hit")
        expect(r.anchorId).toBe(a.anchorId)
        expect(Math.abs(r.distanceCm - d) < 0.01, "distanceCm " + r.distanceCm + " vs " + d).toBe(true)
        expect(main.newAnchorCount, "no new anchor").toBe(new0)
        expect(main.anchorCount).toBe(live0)
        expect(main.hitCount).toBe(hits0 + 1)
      }
      // just outside the tolerance: a new anchor
      const new1 = main.newAnchorCount
      const far = main.simulateTap(planePoint(main, -10 + 12.5, 0))
      expect(far.kind, "12.5 cm is outside tolerance 12").toBe("new")
      expect(main.newAnchorCount).toBe(new1 + 1)
    } finally {
      restore(main)
    }
  }
}
