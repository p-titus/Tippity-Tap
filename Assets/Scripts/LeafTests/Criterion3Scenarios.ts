// Done criterion 3: hit within tolerance.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3HitWithinToleranceScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      main.anchorToleranceCm = 12 // set here so the test does not depend on the scene's slider
      const a = main.simulateTap(planePoint(main, -15, 0))
      expect(a.kind).toBe("new")
      await sleep(600)
      const hits0 = main.hitCount
      const new0 = main.newAnchorCount
      const live0 = main.anchorCount
      const vis0 = main.visibleAnchorCount
      let hitEvents = 0
      const unsub = main.onAnchorHit.add(() => hitEvents++)
      const h = main.simulateTap(planePoint(main, -15 + 3, 2)) // ~3.6 cm away, tolerance 12
      unsub()
      log("C3 hit result " + JSON.stringify(h))
      expect(h.kind, "tap within tolerance").toBe("hit")
      expect(h.anchorId).toBe(a.anchorId)
      expect(main.hitCount).toBe(hits0 + 1)
      expect(main.newAnchorCount, "no new anchor").toBe(new0)
      expect(main.anchorCount).toBe(live0)
      expect(main.visibleAnchorCount).toBe(vis0)
      expect(hitEvents).toBe(1)
      // ripples not overwritten: same anchor object and its rungs still alive
      expect(findSceneObjectByName("Anchor" + a.anchorId, main.runtimeRoot)).not.toBeNull()
      expect(main.getAnchors()[0].hits).toBe(1)
    } finally {
      restore(main)
    }
  }
}
