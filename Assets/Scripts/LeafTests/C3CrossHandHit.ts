// New rule (b): a tap from the OTHER hand within tolerance of a live anchor becomes a hit on that anchor (nearest wins);
// no new anchor is created; lastTapResult.distanceCm is that nearest anchor's distance.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

@component
export class C3CrossHandHitScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 60)
    try {
      const find = (id: number) => main.getAnchors().filter((x) => x.id === id)[0]
      // left anchor L; right tap 6 cm away -> hit on L
      const L = main.simulateTap(planePoint(main, -10, 0), "left")
      expect(L.kind).toBe("new")
      await sleep(200)
      let new0 = main.newAnchorCount
      const r1 = main.simulateTap(planePoint(main, -10 + 6, 0), "right")
      log("C3 cross right-near-L " + JSON.stringify(r1) + " lastTapResult " + JSON.stringify(main.lastTapResult))
      expect(r1.kind, "right tap 6 cm from the left anchor").toBe("hit")
      expect(r1.anchorId).toBe(L.anchorId)
      expect(Math.abs(r1.distanceCm - 6) < 0.01, "distanceCm = nearest anchor distance").toBe(true)
      expect(main.lastTapResult.anchorId).toBe(L.anchorId)
      expect(main.newAnchorCount, "no new anchor created by the other hand").toBe(new0)
      expect(main.anchorCount).toBe(1)
      expect(find(L.anchorId).hits).toBe(1)
      expect(find(L.anchorId).hand, "anchor stays the left hand's").toBe("left")

      // right hand makes its own anchor far away (30 cm > tolerance from L)
      const R = main.simulateTap(planePoint(main, 20, 0), "right")
      expect(R.kind, "right tap 30 cm from L").toBe("new")
      expect(main.anchorCount).toBe(2)

      // left tap 7 cm from R (L is 30 cm away): hit on R, not a new left anchor
      new0 = main.newAnchorCount
      const r2 = main.simulateTap(planePoint(main, 20 - 7, 0), "left")
      log("C3 cross left-near-R " + JSON.stringify(r2))
      expect(r2.kind, "left tap 7 cm from the right anchor").toBe("hit")
      expect(r2.anchorId).toBe(R.anchorId)
      expect(Math.abs(r2.distanceCm - 7) < 0.01).toBe(true)
      expect(main.newAnchorCount).toBe(new0)
      expect(main.anchorCount).toBe(2)

      // nearest wins: right tap 4 cm from L while the right hand's own anchor R is 34 cm away -> hit on L, distance 4
      const hitsL = find(L.anchorId).hits
      const r3 = main.simulateTap(planePoint(main, -10 - 4, 0), "right")
      log("C3 cross right-near-L (own anchor far) " + JSON.stringify(r3))
      expect(r3.kind).toBe("hit")
      expect(r3.anchorId, "nearest anchor, not the hand's own").toBe(L.anchorId)
      expect(Math.abs(r3.distanceCm - 4) < 0.01).toBe(true)
      expect(find(L.anchorId).hits).toBe(hitsL + 1)

      // and a tap beyond tolerance of BOTH anchors is new
      const r4 = main.simulateTap(planePoint(main, 5, 15), "left")
      log("C3 cross left far from both " + JSON.stringify(r4))
      expect(r4.kind, "13 cm+ from every live anchor").toBe("new")
    } finally {
      restore(main)
    }
  }
}
