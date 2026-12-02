// New rule (c): after any taps, every pair of live anchors is at least anchorToleranceCm apart.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, planePoint, prepare, restore } from "./RipplesLeafHelpers"
import { RipplesMain } from "../RipplesMain"

function minPairDistance(main: RipplesMain): number {
  const live = main.getAnchors().filter((a) => !a.stale)
  let m = 1e9
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      m = Math.min(m, Math.sqrt((live[i].x - live[j].x) ** 2 + (live[i].z - live[j].z) ** 2))
    }
  }
  return m
}

@component
export class C3SpacingInvariantScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    await prepare(main, 120)
    try {
      let seed = 12345
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296
        return seed / 4294967296
      }
      const hands = ["mouse", "left", "right"]
      for (const tol of [12, 25]) {
        main.anchorToleranceCm = tol
        let news = 0
        let hits = 0
        let worst = 1e9
        for (let i = 0; i < 40; i++) {
          const r = main.simulateTap(planePoint(main, (rnd() - 0.5) * 76, (rnd() - 0.5) * 46), hands[Math.floor(rnd() * 3)])
          expect(r.kind === "new" || r.kind === "hit", "in-plane taps are never ignored").toBe(true)
          if (r.kind === "new") news++
          else hits++
          const m = minPairDistance(main)
          worst = Math.min(worst, m)
          expect(m >= tol - 1e-4, "tolerance " + tol + ": two live anchors are only " + m + " cm apart after tap " + i).toBe(true)
          if (i % 8 === 7) await sleep(20)
        }
        log("C3 spacing invariant tol=" + tol + ": 40 taps -> " + news + " new, " + hits + " hits, closest live pair " + (worst > 1e8 ? "n/a" : worst.toFixed(2)) + " cm, live now " + main.anchorCount)
        expect(news >= 2, "the run must create several anchors to be meaningful").toBe(true)
        expect(hits >= 1, "and some hits").toBe(true)
        expect(main.anchorCount <= 4, "max 4 live anchors").toBe(true)
      }
    } finally {
      restore(main)
    }
  }
}
