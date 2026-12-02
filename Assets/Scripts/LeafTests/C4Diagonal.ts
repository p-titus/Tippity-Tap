// Criterion 4 geometry: anchors about 25 cm apart on a diagonal.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4DiagonalScenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4diag", -9, 9, 9, -9, 20000)
  }
}
