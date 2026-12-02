// New rule (d): rungs are released on a detected beat (min 0.4 s gap) while an anchor is live, and on every tap or hit.
// Counts are read in the same synchronous block as the action, so a natural beat cannot interleave.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { activeRungs, getMain, log, planePoint, prepare, restore, waitFor, waitReleaseGap } from "./RipplesLeafHelpers"

@component
export class RungReleaseOnBeatAndHitScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 60)
    try {
      const an = main.analysis
      const count = (id: number) => activeRungs(main, id).length

      // tap releases one rung immediately
      const a = main.simulateTap(planePoint(main, -10, 0))
      expect(count(a.anchorId), "new anchor: tap releases a rung").toBe(1)

      // a beat inside the 0.4 s release gap does NOT release another rung (same frame as the tap)
      const nGap = count(a.anchorId)
      an.debugForceBeat()
      expect(count(a.anchorId), "beat within 0.4 s of the last release is rate-limited").toBe(nGap)

      // after the gap, a beat releases exactly one rung
      await waitReleaseGap(main, a.anchorId)
      const n0 = count(a.anchorId)
      an.debugForceBeat()
      const n1 = count(a.anchorId)
      log("C(d) rungs before beat " + n0 + " after " + n1)
      expect(n1, "debugForceBeat while the anchor is live releases one rung").toBe(n0 + 1)

      // a hit releases a rung, even right after a release (taps are never rate-limited)
      await sleep(100)
      const h0 = count(a.anchorId)
      const hit = main.simulateTap(planePoint(main, -10 + 4, 0))
      expect(hit.kind).toBe("hit")
      const h1 = count(a.anchorId)
      expect(h1, "hit releases one rung").toBe(h0 + 1)
      const hit2 = main.simulateTap(planePoint(main, -10 + 3, 2))
      expect(hit2.kind).toBe("hit")
      expect(count(a.anchorId), "back-to-back hit releases another").toBe(h1 + 1)
      log("C(d) rungs after two hits " + count(a.anchorId))

      // beats do nothing for a stale anchor
      main.staleTimeSec = 2
      const wentStale = await waitFor(() => main.anchorCount === 0, 5000)
      expect(wentStale, "anchor went stale").toBe(true)
      const s0 = count(a.anchorId)
      an.debugForceBeat()
      expect(count(a.anchorId), "no rung released for a stale anchor").toBe(s0)
    } finally {
      restore(main)
    }
  }
}
