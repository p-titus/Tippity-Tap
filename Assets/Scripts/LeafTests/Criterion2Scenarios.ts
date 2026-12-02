// Done criterion 2: each anchor has one soft glow. A tap makes it swell where the ANCHOR is; a hit within tolerance
// feeds the same glow and does not move it.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { anchorGlow, flat, getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C2GlowRingExistsScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      const tap1 = planePoint(main, 5, 0)
      const first = main.simulateTap(tap1)
      await sleep(150)
      const g1 = anchorGlow(main, first.anchorId)
      expect(g1, "the new anchor has a glow").not.toBeNull()
      expect(flat(new vec3(g1!.x, g1!.y, g1!.z), tap1) < 0.5, "glow centred on the anchor").toBe(true)
      expect(g1!.alpha > main.glowRestBrightness, "brighter than at rest after the tap (" + g1!.alpha + ")").toBe(true)
      await sleep(1500)
      const tap2 = planePoint(main, 5 + Math.min(8, main.anchorToleranceCm * 0.7), 0)
      const res = main.simulateTap(tap2)
      expect(res.kind, "second tap is a hit on the anchor").toBe("hit")
      await sleep(100)
      expect(main.getAnchorGlows().length, "still one glow").toBe(1)
      const g2 = anchorGlow(main, first.anchorId)
      expect(flat(new vec3(g2!.x, g2!.y, g2!.z), tap1) < 0.5, "the glow stays at the anchor").toBe(true)
      log("C2 anchor glow alpha after hit " + g2!.alpha.toFixed(3) + " radius " + g2!.radiusCm.toFixed(2))
    } finally {
      restore(main)
    }
  }
}
