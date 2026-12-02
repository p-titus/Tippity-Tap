// Done criterion 1: audio analysis values change over time.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C1AudioAnalysisChangesScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      const an = main.analysis
      const beats0 = an.beatCount
      let minL = 9,
        maxL = -9,
        minLo = 9,
        maxLo = -9,
        minMi = 9,
        maxMi = -9,
        minHi = 9,
        maxHi = -9
      const sources: { [k: string]: boolean } = {}
      for (let i = 0; i < 80; i++) {
        // 80 x 50 ms = 4 s
        minL = Math.min(minL, an.level)
        maxL = Math.max(maxL, an.level)
        minLo = Math.min(minLo, an.low)
        maxLo = Math.max(maxLo, an.low)
        minMi = Math.min(minMi, an.mid)
        maxMi = Math.max(maxMi, an.mid)
        minHi = Math.min(minHi, an.high)
        maxHi = Math.max(maxHi, an.high)
        sources[an.source] = true
        await sleep(50)
      }
      log(
        "C1 analysis over 4s: level[" + minL.toFixed(3) + ".." + maxL.toFixed(3) + "] low[" + minLo.toFixed(3) + ".." + maxLo.toFixed(3) +
          "] mid[" + minMi.toFixed(3) + ".." + maxMi.toFixed(3) + "] high[" + minHi.toFixed(3) + ".." + maxHi.toFixed(3) +
          "] beats+" + (an.beatCount - beats0) + " sources=" + Object.keys(sources).join(","),
      )
      const spread = Math.max(maxL - minL, maxLo - minLo, maxMi - minMi, maxHi - minHi)
      expect(spread > 0.005, "audio analysis values did not change over 4 s (spread " + spread + ")").toBe(true)
    } finally {
      restore(main)
    }
  }
}
