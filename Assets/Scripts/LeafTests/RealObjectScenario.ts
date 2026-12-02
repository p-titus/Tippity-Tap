// Real surfaces: an object standing on a level surface is found by the probe and treated like a table obstacle.
// The preview room has nothing suitable on its table, so World Query is stood in for by a simulated table with a mug.
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario"
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { getMain, log, prepare, restore, waitFor } from "./RipplesLeafHelpers"

const MUG_AHEAD_CM = 25
const MUG_RADIUS_CM = 4
const MUG_HEIGHT_CM = 10

/** Hit tests against a table (60 wide, 10 behind to 40 ahead of `at`), a floor 40 cm below it, and an upright mug. */
function simulatedRoom(at: vec3): HitTestSession {
  const mug = new vec3(at.x, at.y, at.z - MUG_AHEAD_CM)
  const hitTest = (a: vec3, b: vec3, done: (hit: any) => void) => {
    const d = b.sub(a)
    let best = 2
    const meet = (s: number, ok: boolean) => {
      if (ok && s > 0 && s <= 1 && s < best) best = s
    }
    const point = (s: number) => a.add(d.uniformScale(s))
    const fromMug = (p: vec3) => Math.sqrt((p.x - mug.x) ** 2 + (p.z - mug.z) ** 2)
    if (d.y !== 0) {
      let s = (at.y - a.y) / d.y // table top
      meet(s, Math.abs(point(s).x - at.x) < 30 && point(s).z - at.z < 10 && point(s).z - at.z > -40)
      s = (at.y - 40 - a.y) / d.y // floor
      meet(s, true)
      s = (at.y + MUG_HEIGHT_CM - a.y) / d.y // top of the mug
      meet(s, fromMug(point(s)) < MUG_RADIUS_CM)
    }
    // side of the mug
    const ox = a.x - mug.x
    const oz = a.z - mug.z
    const A = d.x * d.x + d.z * d.z
    const B = 2 * (ox * d.x + oz * d.z)
    const disc = B * B - 4 * A * (ox * ox + oz * oz - MUG_RADIUS_CM * MUG_RADIUS_CM)
    if (A > 0 && disc > 0) {
      const s = (-B - Math.sqrt(disc)) / (2 * A)
      meet(s, point(s).y >= at.y && point(s).y <= at.y + MUG_HEIGHT_CM)
    }
    done(best <= 1 ? { position: point(best), normal: vec3.up() } : null)
  }
  return { hitTest, start: () => {}, stop: () => {}, reset: () => {} } as any as HitTestSession
}

@component
export class RealObjectScenario extends Scenario {
  async run(): Promise<void> {
    const main = getMain()
    const m = main as any
    await prepare(main, 30)
    const session = m.hitSession
    const obstacles = m.obstacles
    const tolerance = main.anchorToleranceCm
    try {
      const head = main.userHead ? main.userHead.getTransform().getWorldPosition() : vec3.zero()
      const at = head.add(new vec3(0, -40, -50))
      const mug = new vec3(at.x, at.y, at.z - MUG_AHEAD_CM)
      m.hitSession = simulatedRoom(at)
      main.anchorToleranceCm = 8
      const contacts = main.contactCount
      const first = main.simulateSurfaceTap(at, vec3.up())
      expect(first.kind).toBe("new")
      // results arrive while the probe runs: wait for the finished one before judging the footprint
      expect(await waitFor(() => m.probes.length === 0, 6000), "the probe finishes").toBe(true)
      expect(main.getRealObjects().length > 0, "the probe finds the mug").toBe(true)
      const found = main.getRealObjects()
      log("real objects " + JSON.stringify(found))
      expect(found.length).toBe(1)
      const off = Math.sqrt((found[0].x - mug.x) ** 2 + (found[0].z - mug.z) ** 2)
      expect(off < 4, "footprint is on the mug (" + off + " cm off)").toBe(true)
      expect(found[0].sizeCm >= 6 && found[0].sizeCm <= 16, "footprint size " + found[0].sizeCm).toBe(true)
      const probe = m.anchors[0].probe
      expect(probe.edge(at.x, at.z - 35), "on the table").toBe(1)
      expect(probe.edge(at.x + 20, at.z - 45), "past the far edge (to one side: the mug hides the edge behind it)").toBe(0)
      const onTop = main.simulateSurfaceTap(mug.add(new vec3(0, MUG_HEIGHT_CM, 0)), vec3.up())
      expect(onTop.kind, "a tap on top of the mug").toBe("ignored")
      // the wave runs into the mug and crashes
      let crashed = false
      for (let i = 0; i < 12 && !crashed; i++) {
        main.simulateSurfaceTap(at, vec3.up())
        crashed = await waitFor(() => {
          const blocks = findSceneObjectByName("CrashBlocks", main.runtimeRoot)
          return !!blocks && blocks.enabled
        }, 600, 20)
      }
      expect(crashed, "crash blocks stand round the mug").toBe(true)
      expect(await waitFor(() => main.contactCount > contacts, 3000), "a rung reaches the mug").toBe(true)
      main.staleTimeSec = 2
      expect(await waitFor(() => main.visibleAnchorCount === 0 && main.getRealObjects().length === 0, 8000), "the object goes with its anchor").toBe(true)
    } finally {
      main.staleTimeSec = 2
      await waitFor(() => main.visibleAnchorCount === 0, 8000)
      m.hitSession = session
      m.obstacles = obstacles
      restore(main)
      main.anchorToleranceCm = tolerance
    }
  }
}
