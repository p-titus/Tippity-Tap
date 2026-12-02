// Done criterion 3: tapping within tolerance keeps the anchor alive (resets the stale timer).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3TapKeepsAnchorAliveScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 2)
    try {
      const r = main.simulateTap(planePoint(main, 0, 0))
      for (let i = 0; i < 4; i++) {
        await sleep(1000)
        const h = main.simulateTap(planePoint(main, 1, 1))
        expect(h.kind).toBe("hit")
      }
      expect(main.anchorCount, "anchor stays live while tapped every 1 s (stale 2 s)").toBe(1)
      expect(main.getAnchors()[0].id).toBe(r.anchorId)
    } finally {
      restore(main)
    }
  }
}
