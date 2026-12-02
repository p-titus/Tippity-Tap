// Shared flow for the two-anchor geometry scenarios (criterion 4). Anchors are placed one after the other, as with one mouse.
// The interference nodes are gone and the meeting-wave seam that replaces them is NOT built yet, so this only checks that
// both ladders light, stay live together and clear cleanly. Criterion 4's interaction itself is currently untested.
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { RipplesMain } from "../RipplesMain"
import { activeRungs, log, planePoint, prepare, restore, waitFor } from "./RipplesLeafHelpers"

export async function interferenceFlow(main: RipplesMain, label: string, ax: number, az: number, bx: number, bz: number, ms: number): Promise<void> {
  await prepare(main, 120)
  try {
    const a = main.simulateTap(planePoint(main, ax, az))
    expect(a.kind).toBe("new")
    await sleep(1500)
    const b = main.simulateTap(planePoint(main, bx, bz))
    expect(b.kind, "second anchor is far enough to be new").toBe("new")
    expect(main.anchorCount).toBe(2)
    let both = 0
    for (let t = 0; t < ms; t += 100) {
      const na = activeRungs(main, a.anchorId).length
      const nb = activeRungs(main, b.anchorId).length
      if (na > 0 && nb > 0) both++
      if (t % 5000 === 0) log(label + " t=" + t + "ms rungsA=" + na + " rungsB=" + nb)
      await sleep(100)
    }
    expect(both > 0, label + ": both ladders were lit at the same time").toBe(true)

    main.staleTimeSec = 2
    const cleared = await waitFor(() => main.visibleAnchorCount === 0, 8000)
    expect(cleared, "both anchors stale and removed").toBe(true)
  } finally {
    restore(main)
  }
}
