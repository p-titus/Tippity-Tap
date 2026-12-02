// Real input path: a simulated SIK right hand pinches the plane's Interactable (not simulateTap).
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { findInteractableByName } from "Leaf.lspkg/Interactors/InteractableUtils"
import { LeafHandInteractor } from "Leaf.lspkg/Interactors/interactor/LeafTwoHandInteractor"
import { getMain, log, prepare, restore } from "./RipplesLeafHelpers"

@component
export class RealHandPinchOnPlaneScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 30)
    try {
      await sleep(1000)
      const plane = findInteractableByName("PLACEHOLDER_Plane")
      expect(plane, "PLACEHOLDER_Plane has a SIK Interactable").not.toBeNull()
      const taps0 = main.tapCount
      const right = LeafHandInteractor.get("right")
      await right.trigger(plane)
      await sleep(500)
      log("C-real tapCount " + taps0 + " -> " + main.tapCount + ", lastTapResult " + JSON.stringify(main.lastTapResult) + ", anchors " + JSON.stringify(main.getAnchors()))
      expect(main.tapCount, "tapCount after real hand pinch").toBe(taps0 + 1)
      expect(main.lastTapResult !== null && main.lastTapResult.kind !== "ignored", "tap landed on plane").toBe(true)
      expect(main.getAnchors()[0].hand, "tap attributed to right hand").toBe("right")
    } finally {
      restore(main)
    }
  }
}
