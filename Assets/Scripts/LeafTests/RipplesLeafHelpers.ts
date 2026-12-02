// Shared helpers for the Ripples LEAF scenarios. Test-only: reads RipplesMain's TEST SURFACE, never edits Lens code.
import { expect } from "Leaf.lspkg/Utils/common/Expect"
import { findSceneObjectByName, findSceneObjectsByName, sleep } from "Leaf.lspkg/Utils/common/Utils"
import { RipplesMain } from "../RipplesMain"

export const TAG = "[RIPPLES-LEAF] "
export const RUNG_POOL = 14 // RipplesMain.rungPool (private, observed from source)

export function log(s: string) {
  print(TAG + s)
}

export function getMain(): RipplesMain {
  const host = findSceneObjectByName("Ripples")
  if (!host) throw new Error("SceneObject 'Ripples' not found")
  const main = host.getComponent(RipplesMain.getTypeName()) as RipplesMain
  if (!main || isNull(main)) throw new Error("RipplesMain component not found on 'Ripples'")
  return main
}

export function planePoint(main: RipplesMain, dx: number, dz: number): vec3 {
  const c = main.getPlaneCenter()
  return new vec3(c.x + dx, c.y, c.z + dz)
}

export async function waitFor(cond: () => boolean, timeoutMs: number, stepMs: number = 50): Promise<boolean> {
  let waited = 0
  while (waited <= timeoutMs) {
    if (cond()) return true
    await sleep(stepMs)
    waited += stepMs
  }
  return cond()
}

/** Make the scene clean (no anchors, incl. fading ones) then set the stale time for the test. */
export async function prepare(main: RipplesMain, staleSec: number): Promise<void> {
  await waitFor(() => !isNull(main.tapSurface) && !isNull(main.runtimeRoot), 5000)
  await sleep(800) // RipplesMain builds colliders/interactable/pools in OnStartEvent
  main.staleTimeSec = 2
  const clean = await waitFor(() => main.visibleAnchorCount === 0, 8000)
  expect(clean, "leftover anchors did not clear before the test").toBe(true)
  main.staleTimeSec = staleSec
}

export function restore(main: RipplesMain) {
  main.staleTimeSec = 10
  main.anchorToleranceCm = 12
}

export function rungObjects(main: RipplesMain, anchorId: number): SceneObject[] {
  const out: SceneObject[] = []
  for (let n = 0; n < RUNG_POOL; n++) {
    const hits = findSceneObjectsByName("Anchor" + anchorId + "_Rung" + n, main.runtimeRoot)
    if (hits.length > 0 && !isNull(hits[0])) out.push(hits[0])
  }
  return out
}

export function activeRungs(main: RipplesMain, anchorId: number): SceneObject[] {
  return rungObjects(main, anchorId).filter((o) => o.enabled)
}

/** Flat (XZ) distance in cm. */
export function flat(a: vec3, b: vec3): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2)
}

/** Seconds since this anchor last released a rung (reads RipplesMain's private clock; test-only). */
export function secondsSinceRelease(main: RipplesMain, anchorId: number): number {
  const m = main as any
  const a = m.anchors.filter((x: any) => x.id === anchorId)[0]
  return a ? m.t - a.lastReleaseT : -1
}

/** Wait (polling every 20 ms) until the anchor has been quiet for > gap seconds, so a beat release is not rate-limited. */
export async function waitReleaseGap(main: RipplesMain, anchorId: number, gap: number = 0.45): Promise<void> {
  const ok = await waitFor(() => secondsSinceRelease(main, anchorId) > gap, 3000, 20)
  expect(ok, "anchor " + anchorId + " never became quiet for " + gap + " s").toBe(true)
}

/** Alpha of a rung's material (the rung is one ribbon mesh, child 0 of the rung object), or -1 when the ribbon is not built yet. */
export function rungAlpha(rung: SceneObject): number {
  if (rung.getChildrenCount() === 0) return -1
  const rmv = rung.getChild(0).getComponent("Component.RenderMeshVisual") as RenderMeshVisual
  return rmv.mainMaterial.mainPass.baseColor.w
}

/** The glow of one anchor as drawn this frame, or null when that anchor has gone. */
export function anchorGlow(main: RipplesMain, anchorId: number) {
  const g = main.getAnchorGlows().filter((x) => x.anchorId === anchorId)
  return g.length > 0 ? g[0] : null
}

/**
 * World-space points along the centre line of every lit rung of an anchor (the coarse 9-point arc each rung keeps for
 * the ribbon mesh follows the same arc). One array per active rung; rungs not laid out yet are skipped.
 */
export function rungArcWorldPoints(main: RipplesMain, anchorId: number): vec3[][] {
  const m = main as any
  const a = m.anchors.filter((x: any) => x.id === anchorId)[0]
  const out: vec3[][] = []
  if (!a) return out
  for (const r of a.vis.rungs) {
    if (!r.active || !r.obj || !r.obj.enabled || r.poly.length < 4) continue
    const pts: vec3[] = []
    for (let i = 0; i + 1 < r.poly.length; i += 2) pts.push(new vec3(a.pos.x + r.poly[i], a.pos.y, a.pos.z + r.poly[i + 1]))
    out.push(pts)
  }
  return out
}
