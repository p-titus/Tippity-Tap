// Criterion 4 geometry probe: anchors 16 cm apart in line along the ripple direction (one behind the other, away from the user).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { interferenceFlow } from "./InterferenceFlow"

@component
export class C4InLineScenario extends Scenario {
  async run(): Promise<void> {
    // user is at the world origin looking toward -Z: +z offset is nearer the user, -z is farther
    await interferenceFlow(getMain(), "C4inline", 0, 8, 0, -8, 15000)
  }
}
