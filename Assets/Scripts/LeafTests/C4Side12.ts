// Criterion 4 geometry: anchors 12.5 cm apart (just outside the 12 cm tolerance), side by side.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4Side12Scenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4side12", -6.25, 0, 6.25, 0, 20000)
  }
}
