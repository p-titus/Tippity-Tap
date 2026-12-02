import { scenariosIndex } from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import { ScenarioMetadata } from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import { C1TapSetsAnchorAndRungsScenario } from "./Criterion1Scenarios"
import { C1AudioAnalysisChangesScenario } from "./C1AudioAnalysisChanges"
import { C1AudioSourceIsFileScenario } from "./C1AudioSourceIsFile"
import { C2GlowRingExistsScenario } from "./Criterion2Scenarios"
import { C2BeatTapIncrementsScenario } from "./C2BeatTapIncrements"
import { C3HitWithinToleranceScenario } from "./Criterion3Scenarios"
import { C3FarTapMakesNewAnchorScenario } from "./C3FarTapMakesNewAnchor"
import { C3ToleranceSliderScenario } from "./C3ToleranceSlider"
import { C3StaleThenFadeThenRemovedScenario } from "./C3StaleFadeRemoved"
import { C3TapKeepsAnchorAliveScenario } from "./C3TapKeepsAnchorAlive"
import { C3PerHandRightStaleScenario } from "./C3PerHandRightStale"
import { C3PerHandLeftStaleScenario } from "./C3PerHandLeftStale"
import { C4TwoAnchorInterferenceScenario } from "./Criterion4And5Scenarios"
import { C3Spacing5to11Scenario } from "./C3Spacing5to11"
import { C3CrossHandHitScenario } from "./C3CrossHandHit"
import { C3SpacingInvariantScenario } from "./C3SpacingInvariant"
import { RungReleaseOnBeatAndHitScenario } from "./RungReleaseOnBeatAndHit"
import { GlowAndRungGeometryScenario } from "./GlowAndRungGeometry"
import { RungAlphaFadeInScenario } from "./RungAlphaFadeIn"
import { C4CloseSideBySideScenario } from "./C4CloseSideBySide"
import { C4InLineScenario } from "./C4InLine"
import { C4Side20Scenario } from "./C4Side20"
import { C4InLine20Scenario } from "./C4InLine20"
import { C4Side12Scenario } from "./C4Side12"
import { C4DiagonalScenario } from "./C4Diagonal"
import { RealHandPinchOnPlaneScenario } from "./RealTapScenario"
import { RealObjectScenario } from "./RealObjectScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    { id: "c1-tap-sets-anchor-and-rungs", typename: C1TapSetsAnchorAndRungsScenario.getTypeName() },
    { id: "c1-audio-analysis-changes", typename: C1AudioAnalysisChangesScenario.getTypeName() },
    { id: "c1-audio-source-is-file", typename: C1AudioSourceIsFileScenario.getTypeName() },
    { id: "c2-glow-ring-exists", typename: C2GlowRingExistsScenario.getTypeName() },
    { id: "c2-beat-tap-increments", typename: C2BeatTapIncrementsScenario.getTypeName() },
    { id: "c3-hit-within-tolerance", typename: C3HitWithinToleranceScenario.getTypeName() },
    { id: "c3-far-tap-new-anchor", typename: C3FarTapMakesNewAnchorScenario.getTypeName() },
    { id: "c3-tolerance-slider", typename: C3ToleranceSliderScenario.getTypeName() },
    { id: "c3-stale-fade-removed", typename: C3StaleThenFadeThenRemovedScenario.getTypeName() },
    { id: "c3-tap-keeps-anchor-alive", typename: C3TapKeepsAnchorAliveScenario.getTypeName() },
    { id: "c3-per-hand-right-stale", typename: C3PerHandRightStaleScenario.getTypeName() },
    { id: "c3-per-hand-left-stale", typename: C3PerHandLeftStaleScenario.getTypeName() },
    { id: "c3-spacing-5-to-11-cm-is-hit", typename: C3Spacing5to11Scenario.getTypeName() },
    { id: "c3-cross-hand-hit", typename: C3CrossHandHitScenario.getTypeName() },
    { id: "c3-spacing-invariant", typename: C3SpacingInvariantScenario.getTypeName() },
    { id: "rung-release-on-beat-and-hit", typename: RungReleaseOnBeatAndHitScenario.getTypeName() },
    { id: "glow-radius-and-rung-start", typename: GlowAndRungGeometryScenario.getTypeName() },
    { id: "rung-alpha-fade-in-and-cap", typename: RungAlphaFadeInScenario.getTypeName() },
    { id: "c4-close-side-by-side", typename: C4CloseSideBySideScenario.getTypeName() },
    { id: "c4-in-line", typename: C4InLineScenario.getTypeName() },
    { id: "c4-side-20cm", typename: C4Side20Scenario.getTypeName() },
    { id: "c4-in-line-20cm", typename: C4InLine20Scenario.getTypeName() },
    { id: "c4-side-12-5cm", typename: C4Side12Scenario.getTypeName() },
    { id: "c4-diagonal-25cm", typename: C4DiagonalScenario.getTypeName() },
    { id: "c4-two-anchor-interference", typename: C4TwoAnchorInterferenceScenario.getTypeName() },
    { id: "real-hand-pinch-on-plane", typename: RealHandPinchOnPlaneScenario.getTypeName() },
    { id: "real-object-on-level-surface", typename: RealObjectScenario.getTypeName() },
  ]
}
