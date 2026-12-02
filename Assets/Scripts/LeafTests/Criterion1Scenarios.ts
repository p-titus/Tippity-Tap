// Done criterion 1: tap sets an anchor and rungs exist. (One component class per file.)
// Reworked build: rungs are created lazily, start invisible (alpha 0) and fade in over ~1.4 s; one is released on the tap,
// more on detected beats (min 0.4 s gap) and by a 2.5 s idle release. So: >= 1 rung at once, >= 2 within 4 s.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName } from "Leaf.lspkg/Utils/common/Utils"
import { activeRungs, getMain, log, planePoint, prepare, restore, rungAlpha, waitFor } from "./RipplesLeafHelpers"

@component
export class C1TapSetsAnchorAndRungsScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      expect(findSceneObjectByName("PLACEHOLDER_Plane")).not.toBeNull()
      const before = main.anchorCount
      const newBefore = main.newAnchorCount
      const tapsBefore = main.tapCount
      const r = main.simulateTap(planePoint(main, -12, 0))
      expect(r.kind, "first tap should create an anchor").toBe("new")
      expect(main.anchorCount, "anchorCount").toBe(before + 1)
      expect(main.newAnchorCount).toBe(newBefore + 1)
      expect(main.tapCount).toBe(tapsBefore + 1)
      expect(main.getAnchors().length).toBe(main.visibleAnchorCount)
      const pos = main.getAnchorPositions()[0]
      expect(Math.abs(pos.x - (main.getPlaneCenter().x - 12)) < 0.01, "anchor x at tap").toBe(true)

      const anchorObj = findSceneObjectByName("Anchor" + r.anchorId, main.runtimeRoot)
      expect(anchorObj, "runtime object Anchor<id> exists").not.toBeNull()
      // a rung is released on the tap itself, and starts invisible
      const first = activeRungs(main, r.anchorId)
      expect(first.length, "one rung released by the tap").toBe(1)
      expect(rungAlpha(first[0]), "rung starts invisible (alpha 0)").toBe(0)
      // more rungs follow (beats, or the 2.5 s idle release)
      const ok = await waitFor(() => activeRungs(main, r.anchorId).length >= 2, 4000)
      const n = activeRungs(main, r.anchorId).length
      log("C1 active rungs for anchor " + r.anchorId + ": " + n)
      expect(ok, "expected >= 2 active rungs within 4 s (beat or idle release), got " + n).toBe(true)
    } finally {
      restore(main)
    }
  }
}
