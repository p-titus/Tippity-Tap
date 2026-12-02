// Done criterion 3: the tolerance input (slider, 4..30 cm, default 12) decides hit vs new.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3ToleranceSliderScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      main.anchorToleranceCm = 4 // slider minimum
      main.simulateTap(planePoint(main, 0, 0))
      await sleep(200)
      const new0 = main.newAnchorCount
      const r1 = main.simulateTap(planePoint(main, 6, 0)) // 6 cm > 4 cm tolerance
      expect(r1.kind, "6 cm with tolerance 4").toBe("new")
      expect(main.newAnchorCount).toBe(new0 + 1)
      main.anchorToleranceCm = 20
      const hits0 = main.hitCount
      const r2 = main.simulateTap(planePoint(main, 6 + 17, 0)) // 17 cm from the latest anchor, tolerance 20
      expect(r2.kind, "17 cm with tolerance 20").toBe("hit")
      expect(main.hitCount).toBe(hits0 + 1)
    } finally {
      restore(main)
    }
  }
}
