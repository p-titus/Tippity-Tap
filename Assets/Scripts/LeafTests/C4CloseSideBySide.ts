// Criterion 4 geometry probe: anchors 14 cm apart side by side (just beyond the 12 cm tolerance).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4CloseSideBySideScenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4close", -7, 0, 7, 0, 15000)
  }
}
