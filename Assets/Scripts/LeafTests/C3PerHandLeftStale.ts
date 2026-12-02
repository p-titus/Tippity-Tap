// Criterion 3, per-hand anchors (roles reversed): left anchor goes stale while right is kept alive.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { getMain } from "./RipplesLeafHelpers"
import { perHandFlow } from "./PerHandFlow"

@component
export class C3PerHandLeftStaleScenario extends Scenario {
  async run(): Promise<void> {
    await perHandFlow(getMain(), "left", "right")
  }
}
