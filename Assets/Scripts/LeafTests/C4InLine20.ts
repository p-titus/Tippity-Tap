// Criterion 4 geometry: anchors 20 cm apart, in line along the ripple direction (Z; user at origin, ripples travel toward -Z).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4InLine20Scenario extends Scenario {
  async run(): Promise<void> {
    await interferenceFlow(getMain(), "C4inline20", 0, 10, 0, -10, 20000)
  }
}
