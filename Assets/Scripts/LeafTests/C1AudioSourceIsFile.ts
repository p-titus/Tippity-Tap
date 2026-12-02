// Done criterion 1 (honesty check): is the analysis fed by the real mp3 or by the synthetic fallback clock?
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log } from "./RipplesLeafHelpers"

@component
export class C1AudioSourceIsFileScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await sleep(2500)
    const an = main.analysis
    log("C1 analysis.source = " + an.source + " level=" + an.level.toFixed(3) + " beatCount=" + an.beatCount)
    expect(an.source, "analysis.source (default source Love And Loss mp3)").toBe("loveAndLoss")
  }
}
