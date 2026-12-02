// Done criterion 3: a far tap creates a new anchor.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3FarTapMakesNewAnchorScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      const a = main.simulateTap(planePoint(main, -25, 10)) // both taps are clear of the obstacles
      await sleep(300)
      const new0 = main.newAnchorCount
      const live0 = main.anchorCount
      let created = 0
      const unsub = main.onAnchorCreated.add(() => created++)
      const f = main.simulateTap(planePoint(main, 20, 10)) // ~45 cm away
      unsub()
      log("C3 far result " + JSON.stringify(f))
      expect(f.kind, "far tap").toBe("new")
      expect(f.anchorId).not.toBe(a.anchorId)
      expect(f.distanceCm > main.anchorToleranceCm, "reported distance > tolerance").toBe(true)
      expect(main.newAnchorCount).toBe(new0 + 1)
      expect(main.anchorCount).toBe(live0 + 1)
      expect(created).toBe(1)
      expect(findSceneObjectByName("Anchor" + f.anchorId, main.runtimeRoot)).not.toBeNull()
    } finally {
      restore(main)
    }
  }
}
