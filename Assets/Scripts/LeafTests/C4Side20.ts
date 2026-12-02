// Criterion 4 geometry: anchors 20 cm apart, side by side.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4Side20Scenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4side20", -10, 0, 10, 0, 20000)
  }
}
