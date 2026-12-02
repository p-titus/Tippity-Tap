// Reworked rung look: rungs start invisible, fade in over ~1.4 s, and peak alpha never exceeds 0.3 (additive display).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { activeRungs, getMain, log, planePoint, prepare, restore, rungAlpha, rungObjects } from "./RipplesLeafHelpers"

@component
export class RungAlphaFadeInScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 60)
    try {
      const r = main.simulateTap(planePoint(main, 0, 0))
      const first = activeRungs(main, r.anchorId)[0]
      const a0 = rungAlpha(first)
      expect(a0, "rung alpha at release").toBe(0)
      await sleep(300)
      const a03 = rungAlpha(first)
      await sleep(1300)
      const a16 = rungAlpha(first)
      log("C(look) first rung alpha: t=0 " + a0 + ", t~0.3s " + a03.toFixed(3) + ", t~1.6s " + a16.toFixed(3))
      expect(a16 > a03, "rung fades in (" + a03 + " -> " + a16 + ")").toBe(true)
      expect(a16 > 0.05, "rung becomes visible after fade-in (" + a16 + ")").toBe(true)

      // peak alpha over several seconds, at default brightness and at the slider maximum
      for (const br of [0.2, 0.3]) {
        main.brightness = br
        let peak = 0
        for (let i = 0; i < 60; i++) {
          for (const rung of rungObjects(main, r.anchorId)) peak = Math.max(peak, rungAlpha(rung))
          if (i === 30) main.simulateTap(planePoint(main, 2, 0))
          await sleep(50)
        }
        log("C(look) brightness " + br + ": peak rung alpha " + peak.toFixed(3))
        expect(peak <= 0.3 + 1e-4, "peak rung alpha capped at 0.3 (brightness " + br + ": " + peak + ")").toBe(true)
        expect(peak > 0.03, "rungs are visible at brightness " + br).toBe(true)
      }
    } finally {
      main.brightness = 0.2
      restore(main)
    }
  }
}
