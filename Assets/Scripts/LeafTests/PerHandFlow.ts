// Per-hand anchor flow (criterion 3 anchor rules), updated for the reworked spacing rule:
// a hand's tap within tolerance of ITS latest live anchor is a hit; a tap by ANY hand within tolerance of ANY live anchor
// is a hit on the nearest one (no new anchor is ever created that close). Beyond tolerance of every live anchor => new.
// X = the hand whose anchor is allowed to go stale; Y = the other hand, kept alive by taps.
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { RipplesMain } from "../RipplesMain"
import { log, planePoint, prepare, restore } from "./RipplesLeafHelpers"

export async function perHandFlow(main: RipplesMain, X: string, Y: string): Promise<void> {
  const T = "PH[" + X + " stale, " + Y + " alive] "
  await prepare(main, 2)
  try {
    const Yp = planePoint(main, -20, 0)
    const Xp = planePoint(main, 20, 0)
    const find = (id: number) => main.getAnchors().filter((a) => a.id === id)[0]

    // (a) Y anchor, then X anchor far away (40 cm > tolerance); both live
    const y1 = main.simulateTap(Yp, Y)
    const x1 = main.simulateTap(Xp, X)
    log(T + "(a) y1=" + JSON.stringify(y1) + " x1=" + JSON.stringify(x1) + " anchorCount=" + main.anchorCount)
    expect(y1.kind, "(a) first " + Y + " tap").toBe("new")
    expect(x1.kind, "(a) first " + X + " tap, 40 cm from the other hand's anchor").toBe("new")
    expect(main.anchorCount, "(a) anchorCount with one anchor per hand").toBe(2)
    expect(find(y1.anchorId).hand).toBe(Y)
    expect(find(x1.anchorId).hand).toBe(X)

    // (b) X tap near X anchor = hit. Y tap within tolerance of X's anchor: NOT a new anchor, a hit on X's anchor
    // (reworked rule; previously this made a new Y anchor).
    await sleep(300)
    const xh = main.simulateTap(planePoint(main, 23, 2), X)
    log(T + "(b) X near X anchor: " + JSON.stringify(xh))
    expect(xh.kind, "(b) " + X + " tap near own anchor").toBe("hit")
    expect(xh.anchorId).toBe(x1.anchorId)
    const newBefore = main.newAnchorCount
    const yx = main.simulateTap(planePoint(main, 22, 1), Y) // 2.2 cm from X's anchor, 42 cm from Y's own
    log(T + "(b) Y near X anchor: " + JSON.stringify(yx) + " xHits now " + find(x1.anchorId).hits)
    expect(yx.kind, "(b) other hand within tolerance of X's anchor is a hit, not a new anchor").toBe("hit")
    expect(yx.anchorId, "(b) the hit lands on X's anchor").toBe(x1.anchorId)
    expect(main.newAnchorCount, "(b) no new anchor created").toBe(newBefore)
    expect(find(x1.anchorId).hits, "(b) X anchor counted both hits").toBe(2)
    expect(find(y1.anchorId).hits, "(b) Y anchor untouched").toBe(0)
    expect(main.anchorCount).toBe(2)

    // (c) keep Y's anchor alive while X's anchor goes stale (last tapped in (b)) and fades out
    let yHits = find(y1.anchorId).hits
    let guard = 0
    while (find(x1.anchorId) && guard < 12) {
      await sleep(1000)
      guard++
      const h = main.simulateTap(planePoint(main, -19, 1), Y)
      expect(h.kind, "(c) keep-alive tap by " + Y).toBe("hit")
      expect(h.anchorId).toBe(y1.anchorId)
      yHits++
    }
    log(T + "(c) X anchor gone after " + guard + " s; Y info " + JSON.stringify(find(y1.anchorId)))
    expect(find(x1.anchorId), "(c) X anchor stale + faded + removed").toBe(undefined)
    expect(find(y1.anchorId) && !find(y1.anchorId).stale, "(c) Y anchor still live").toBe(true)
    expect(find(y1.anchorId).hits).toBe(yHits)
    const staleBefore = main.staleCount
    const xn = main.simulateTap(planePoint(main, 21, 0), X) // the old X spot; Y's live anchor is 40 cm away
    log(T + "(c) X tap at old X spot: " + JSON.stringify(xn) + " Y hits " + yHits + " -> " + find(y1.anchorId).hits)
    expect(xn.kind, "(c) X tap near a stale/gone own anchor, with no live anchor within tolerance, creates a NEW anchor").toBe("new")
    expect(main.lastTapResult.kind).toBe("new")
    expect(xn.anchorId).not.toBe(x1.anchorId)
    expect(xn.anchorId).not.toBe(y1.anchorId)
    expect(find(xn.anchorId).hand).toBe(X)
    expect(find(y1.anchorId).hits, "(c) Y anchor untouched by X's tap").toBe(yHits)
    expect(find(y1.anchorId).stale).toBe(false)
    expect(main.staleCount, "(c) tap staled nothing").toBe(staleBefore)
    expect(main.anchorCount, "(c) Y and new X live").toBe(2)

    // Y tap near its own anchor still hits Y (X's new anchor is 40 cm away, does not intercept)
    const yh = main.simulateTap(planePoint(main, -18, 0), Y)
    log(T + "(c) Y tap near Y anchor: " + JSON.stringify(yh))
    expect(yh.kind).toBe("hit")
    expect(yh.anchorId).toBe(y1.anchorId)
  } finally {
    restore(main)
  }
}
