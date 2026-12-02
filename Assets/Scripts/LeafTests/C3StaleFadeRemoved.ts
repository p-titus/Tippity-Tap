// Done criterion 3: untouched anchor goes stale (anchorCount drops, onAnchorStale fires), fades 1.5 s, is removed.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore, waitFor } from "./RipplesLeafHelpers"

@component
export class C3StaleThenFadeThenRemovedScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 2)
    try {
      expect(main.staleTimeSec).toBe(2)
      const stale0 = main.staleCount
      let staleEvents = 0
      const unsub = main.onAnchorStale.add(() => staleEvents++)
      const r = main.simulateTap(planePoint(main, 0, 0))
      expect(main.anchorCount).toBe(1)
      // goes stale after ~2 s without a tap
      const wentStale = await waitFor(() => main.anchorCount === 0, 4000)
      expect(wentStale, "anchorCount should drop to 0 within 4 s").toBe(true)
      expect(main.staleCount).toBe(stale0 + 1)
      expect(staleEvents, "onAnchorStale fired").toBe(1)
      // still visible, fading
      const info = main.getAnchors().filter((x) => x.id === r.anchorId)[0]
      log("C3 stale info " + JSON.stringify(info))
      expect(info, "stale anchor still present while fading").not.toBeNull()
      expect(info.stale).toBe(true)
      expect(info.alpha < 1, "alpha fading").toBe(true)
      // removed after the 1.5 s fade
      const removed = await waitFor(() => main.visibleAnchorCount === 0, 3000)
      expect(removed, "anchor removed after fade").toBe(true)
      await sleep(100)
      expect(findSceneObjectByName("Anchor" + r.anchorId, main.runtimeRoot), "runtime object destroyed").toBeNull()
      unsub()
    } finally {
      restore(main)
    }
  }
}
