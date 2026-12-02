// Done criterion 4: two anchors placed in sequence. See InterferenceFlow.ts for what is (and is not yet) checked.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { interferenceFlow } from "./InterferenceFlow"
import { getMain } from "./RipplesLeafHelpers"

@component
export class C4TwoAnchorInterferenceScenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4", -14, 0, 14, 0, 20000) // 28 cm apart, side by side
  }
}
