// Criterion 3, per-hand anchors: right anchor goes stale while left is kept alive.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { perHandFlow } from "./PerHandFlow"

@component
export class C3PerHandRightStaleScenario extends Scenario {
  async run(): Promise<void> {
    await perHandFlow(getMain(), "right", "left")
  }
}
