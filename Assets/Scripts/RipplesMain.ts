// RipplesMain - orchestration: tap input (SIK, mouse in preview) on real surfaces found by World Query, or on the
// imaginary table plane (Use Real Surfaces off), anchor logic (new / hit / stale), ripple emission driven by
// RipplesAudioAnalysis. Mostly horizontal surfaces get fans, vertical and mostly vertical ones get rings.
// @inputs: tapSurface (PLACEHOLDER_Plane), runtimeRoot, templates (PLACEHOLDER_*), audio analysis, tunables.
// Must not: create UI (there is none), write shaders/meshes. All visuals are built-in primitives.
// Testable state: see the "TEST SURFACE" section (anchorCount, anchor positions, stale flags, hit events, counters).
import Event from "SpectaclesInteractionKit.lspkg/Utils/Event"
import { Interactable } from "SpectaclesInteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import { InteractorInputType, InteractorTriggerType } from "SpectaclesInteractionKit.lspkg/Core/Interactor/Interactor"
import { SIK } from "SpectaclesInteractionKit.lspkg/SIK"
import { RipplesAudioAnalysis } from "./RipplesAudioAnalysis"
import { RipplesSourcePicker } from "./RipplesSourcePicker"
import { RipplesObstacle } from "./RipplesObstacle"
import { RealObject, RealObjects, SurfaceProbe } from "./RipplesSurfaceProbe"
import { WaveField } from "./RipplesWaveField"
import { Surface } from "./RipplesSurface"
import { Sampler, ScanSettings, SurfaceScan, worldSampler } from "./RipplesScan"
import { AnchorVisual, AudioFeed, pushAudio, RippleShape, StripSpec, stripSpecFromTemplate, VisualParams } from "./RipplesAnchorVisual"
import { AnchorGlowParams, AnchorGlowState } from "./RipplesAnchorGlow"

const WorldQueryModule = require("LensStudio:WorldQueryModule") as WorldQueryModule

const SURFACE_LIFT_CM = 0.4 // ripples sit this far off a real surface so they are not swallowed by it
// A tap is hit-tested along several stretches of its ray (start, end in cm; 1000 cm is how far a tap reaches),
// each started on the ray and also a nudge to either side of it. In the preview a single hit test can miss a
// surface that is plainly there, mostly floors and tables seen from above, while a slightly different one finds it.
const SURFACE_STRETCHES_CM = [[0, 150], [0, 200], [0, 300], [0, 400], [0, 600], [0, 1000], [30, 300], [60, 300]]
const SURFACE_NUDGES_CM = [0, 0.5, -0.5]
const SAME_SURFACE_DOT = 0.7 // two taps belong to the same surface only if their normals are within about 45 degrees
// A surface this close to level (within 10 degrees) is treated as exactly level, and gets objects, edges and the crash.
const STEADY_NORMAL_REACH_CM = 15 // hits this close to the tap's hit take part in its averaged normal
const STEADY_NORMAL_DOT = Math.cos((20 * Math.PI) / 180) // and only if they face within about 20 degrees of it
const LEVEL_DOT = Math.cos((10 * Math.PI) / 180)
const UPRIGHT_Y = Math.sin((10 * Math.PI) / 180) // a surface within this of vertical is treated as exactly vertical
const SAME_PLANE_CM = 3 // a wall or slope tap this close to a known surface's plane shares its coordinates
const MAX_TAP_BLOCKING_CM = 25 // a tap on top of a found object up to this size does nothing; bigger things stay tappable
const WAVE_CELL_CM = 2 // cell size of the wave field
const WAVE_MARGIN_CM = 8 // the wave field reaches this far past the outermost rung
const TABLE_OBSTACLE_HEIGHT_CM = 5 // how high a table obstacle looks to the scan
const RIM_THRESHOLD = 0.75 // how far into the run-up a wave goes before it counts as an obstacle contact

export interface AnchorInfo {
  id: number
  hand: string
  x: number
  y: number
  z: number
  stale: boolean
  secondsSinceTap: number
  hits: number
  alpha: number
  shape: string // "fan" or "ring"
}

/** A wave has run up the rim of an obstacle. Fired once per rung excitation. Bubbles (later) subscribe to this. */
export interface ObstacleContact {
  anchorId: number
  rung: number // 0-based rung index within the anchor's ladder
  x: number // world position of the deepest contact point (y = plane height)
  y: number
  z: number
  energy: number // 0..1 energy of the tap or beat that lit the rung
  rim: number // 0..1 how far up the rim the wave has run
  color: vec3 // the rung's current colour
}

/** One anchor's glow as it is being drawn: where it is (world), and its state. */
export interface AnchorGlowInfo extends AnchorGlowState {
  anchorId: number
  x: number
  y: number
  z: number
}

export interface TapResult {
  kind: "new" | "hit" | "ignored"
  anchorId: number
  distanceCm: number
}

class Anchor {
  id = 0
  hand = ""
  pos = vec3.zero()
  normal: vec3 | null = null // out of the real surface; null = on the table plane
  lastTapT = 0
  hits = 0
  stale = false
  alpha = 1
  lastReleaseT = -10
  spot = vec3.zero() // the tapped point in its surface's coordinates (see vis.surface)
  probe: SurfaceProbe | null = null // the finished probe of that surface: where its edges are
  field: WaveField | null = null // how its wave gets round obstacles (Use Wave Field)
  fieldVersion = -1 // the VisualParams.geomVersion the field was built for
  vis!: AnchorVisual
  scan: SurfaceScan | null = null // how far its waves can go (Use Scan)
  scanRevision = 0 // the scan.revision its ripple geometry was built for
}

/** A tap that was not on a beat when it landed. */
interface EarlyTap {
  t: number
  anchor: Anchor
  force: number
}

@component
export class RipplesMain extends BaseScriptComponent {
  @ui.label('<span style="color: #60A5FA;">RipplesMain - taps, anchors, ripples</span>')
  @ui.separator

  @ui.group_start("References")
  @input
  @hint("PLACEHOLDER_Plane: the imaginary tap surface (gets a SIK Interactable + collider).")
  tapSurface!: SceneObject

  @input
  @hint("Parent for runtime-created anchor visuals (RipplesRuntime).")
  runtimeRoot!: SceneObject

  @input
  @hint("PLACEHOLDER_StripTemplate: built-in plane primitive; each rung is a chain of these thin flat strips.")
  stripTemplate!: SceneObject

  @input
  @allowUndefined
  @hint("Head/camera object. Ripples travel away from it, along the horizontal direction to each anchor. Falls back to the world origin.")
  userHead: SceneObject

  @input
  @hint("Audio playback + analysis.")
  analysis!: RipplesAudioAnalysis

  @input
  @allowUndefined
  @hint("The audio source pills. A press on a pill is not a tap on the surface. Leave empty if there are no pills.")
  sourcePicker: RipplesSourcePicker

  @input
  @allowUndefined
  @hint("Parent of the obstacle objects (each child carries a RipplesObstacle script). Leave empty for no obstacles.")
  obstacleRoot: SceneObject
  @ui.group_end

  @ui.separator
  @ui.group_start("Real surfaces")
  @input
  @hint("On: tap any real surface (World Query) and the table, its outline and the obstacles are hidden. Off: the table plane as before (the LEAF tests need this off). Read at start.")
  useRealSurfaces: boolean = true

  @input
  @widget(new SliderWidget(40, 200, 5))
  @hint("Max Tap Reach (cm): taps on real surfaces farther than this from the head are ignored, because a hand could not reach them.")
  maxTapReachCm: number = 90

  @input
  @widget(new SliderWidget(20, 70, 1))
  @hint("Ring Angle (degrees from horizontal): surfaces tilted this much or more get rings; flatter ones get fans.")
  ringAngleDeg: number = 45

  @input
  @allowUndefined
  @hint("Extra table objects to hide while Use Real Surfaces is on (the plane outline). The tap plane and obstacles are hidden anyway.")
  tableDecor: SceneObject[]

  @ui.separator
  @ui.label("Real objects (level surfaces only: ripples fade at edges and meet objects as they do on the table)")
  @input
  @hint("After a new anchor on a level surface, look for objects and edges round it. Off = ripples ignore them.")
  useObjectProbe: boolean = true

  @input
  @widget(new SliderWidget(3, 8, 0.5))
  @hint("Probe Spacing (cm): distance between the points tested. Smaller finds smaller objects but takes more hit tests.")
  probeSpacingCm: number = 5

  @input
  @widget(new SliderWidget(2, 24, 1))
  @hint("Probes Per Frame: hit tests started each frame. Higher = objects appear sooner, more work per frame.")
  probesPerFrame: number = 8

  @input
  @widget(new SliderWidget(0.8, 4, 0.1))
  @hint("Object Min Height (cm): a hit this far above the anchor's surface counts as an object.")
  objectMinHeightCm: number = 1.5

  @input
  @widget(new SliderWidget(2, 10, 0.5))
  @hint("Edge Drop (cm): a hit this far below the anchor's surface counts as an edge.")
  edgeDropCm: number = 3
  @ui.group_end

  @ui.separator
  @ui.group_start("Scan and sweep")
  @input
  @hint("On: after a new anchor a sweep line scans outwards and ripples stop where it meets something. Replaces the object probe, wave field, strip shadow and crash. Probe Spacing, Probes Per Frame, Object Min Height and Edge Drop still apply. Applies to new anchors.")
  useScan: boolean = true

  @input
  @widget(new SliderWidget(0, 10, 0.5))
  @hint("Wave Wrap (cm): how far a wave spills round the edge of an obstacle into the blocked side. 0 = none.")
  waveWrapCm: number = 3

  @input
  @widget(new SliderWidget(0, 10, 0.5))
  @hint("Stop Feather (cm): how far before an obstacle or edge a wave starts to melt away. Higher = softer, with a wider gap.")
  stopFeatherCm: number = 4

  @input
  @widget(new SliderWidget(0, 4, 0.25))
  @hint("Stop Past (cm): how far past its stop a wave has faded out completely.")
  stopPastCm: number = 1

  @input
  @widget(new SliderWidget(0.2, 3, 0.1))
  @hint("Sweep Min (seconds): the sweep line never arrives sooner than this.")
  sweepMinSec: number = 0.6

  @input
  @widget(new SliderWidget(0.5, 5, 0.1))
  @hint("Sweep Max (seconds): the scan stops waiting here; anything still unknown counts as open.")
  sweepMaxSec: number = 1.5
  @ui.group_end

  @ui.separator
  @ui.group_start("Wave strips")
  @input
  @hint("On: each rung is one strip (a flat foot with an audio-driven crest) in place of the ribbons and blocks, and walls show stars. Off: ribbons, blocks and rings. Applies to new anchors.")
  useStrips: boolean = false

  @input
  @allowUndefined
  @hint("Your wave strip shader material. Empty = the ribbon material, as a stand-in. Read when an anchor is created.")
  stripMaterial: Material

  @input
  @widget(new SliderWidget(0.5, 6, 0.25))
  @hint("Strip Foot (cm): how far the flat part trails back from the leading edge.")
  stripFootCm: number = 2.5

  @input
  @widget(new SliderWidget(0, 3, 0.1))
  @hint("Crest Min (cm): crest height where the band is silent, on the first strip.")
  crestMinCm: number = 0.8

  @input
  @widget(new SliderWidget(0.5, 10, 0.25))
  @hint("Crest Max (cm): crest height where the band is at full level, on the first strip.")
  crestMaxCm: number = 6

  @input
  @widget(new SliderWidget(0.5, 1, 0.01))
  @hint("Fan Crest Falloff: on fans, each strip further out has a crest this much as tall as the one before. Higher = taller outer crests.")
  fanCrestFalloff: number = 0.88

  @input
  @widget(new SliderWidget(0.5, 1, 0.01))
  @hint("Star Crest Falloff: the same for wall stars.")
  starCrestFalloff: number = 0.8

  @input
  @widget(new SliderWidget(0.02, 0.45, 0.01))
  @hint("Fan End Fade: the share of a fan strip, at each end, over which its light fades out. Lower = the edge line reads closer to the tips.")
  fanEndFade: number = 0.08

  @input
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Fan End Height: a fan crest's height at its two ends, as a share of its height in the middle. 1 = no taper.")
  fanEndHeight: number = 0.05

  @input
  @widget(new SliderWidget(0.3, 3, 0.05))
  @hint("Fan Taper Shape: the curve from the middle of a fan down to its ends. 1 = about half height midway; higher = a narrower peak; lower = a broader one.")
  fanTaperShape: number = 1

  @input
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Fan Centre Swell: how much the overall loudness lifts the middle of a fan, never past Crest Max. 0 = the bands alone.")
  fanCentreSwell: number = 0.35

  @input
  @widget(new SliderWidget(0, 60, 1))
  @hint("Fan Lean (degrees): how far each fan crest leans outwards from straight up. The base stays where it is; the top edge moves out. 0 = upright. Small steps are subtle. Tap a new spot after changing it.")
  fanLeanDeg: number = 20

  @input
  @widget(new SliderWidget(0, 3, 0.05))
  @hint("Overlap Glow: where strips from two different tap points cross, their light rises by up to this much (1.5 = two and a half times as bright). 0 = no change.")
  overlapGlow: number = 1.5

  @input
  @widget(new SliderWidget(1, 2, 0.05))
  @hint("Overlap Swell: where strips from two different tap points cross, their crests rise to at most this multiple of their height. 1 = no change.")
  overlapSwell: number = 1.5

  @input
  @widget(new SliderWidget(0.5, 8, 0.25))
  @hint("Overlap Width (cm): strips this close to each other count as crossing, fully so when they meet. Wider = a broader knot.")
  overlapWidthCm: number = 3

  @input
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Fan End Foot: the width of a fan's flat foot at its ends, as a share of its width in the middle. 1 = even width.")
  fanEndFoot: number = 0.25

  @input
  @widget(new SliderWidget(0.3, 1, 0.01))
  @hint("Fan Start Width: how wide the first strips of a fan are, as a share of its full width. 0.45 = as before (narrow and pointy at the start); 1 = as wide near the tap as at the far end. Tap a new spot after changing it.")
  fanStartWidth: number = 0.45

  @input
  @widget(new SliderWidget(2, 14, 1))
  @hint("Star Rungs: how many strips a wall star has, which sets its size. Fans use the whole ladder. Tap a new spot after changing it.")
  starRungs: number = 8

  @input
  @widget(new SliderWidget(0, 75, 1))
  @hint("Ring Crest Lean (degrees): wall crests lean this far outwards so their height shows head-on. 0 = straight out from the wall. Fans stay upright.")
  ringCrestLeanDeg: number = 45

  @input
  @widget(new SliderWidget(3, 12, 1))
  @hint("Star Points: petals of the wall flower, one audio band each (8 = exactly one per band; other numbers spread the bands round). Bass at the bottom.")
  starPoints: number = 5

  @input
  @widget(new SliderWidget(0, 0.6, 0.01))
  @hint("Star Depth (petal notch): how far the notches between petals sit in from the petal tops. 0 = a plain circle, 0.2 = a daisy, 0.4 = a clover.")
  starDepth: number = 0.3

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Star Sharpness (notch shape): 0 = soft, scalloped petals, 1 = round petals pinched to a point between them.")
  starSharpness: number = 0.7

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Star Tip Fade: how far the outer strips dissolve at their tips. The inner strips stay crisp. 0 = no fade.")
  starTipFade: number = 0.7

  @input
  @widget(new SliderWidget(0, 4, 0.1))
  @hint("Star Push (cm): how far the star's outline moves outwards where the music is at full level, on the first strip. 0 = the outline stays still.")
  starPushCm: number = 2.5

  @input
  @widget(new SliderWidget(0, 0.5, 0.01))
  @hint("Crest Rise (seconds): about how long the crest takes to rise to a louder level. Lower = snappier on taps and beats.")
  crestRiseSec: number = 0.08

  @input
  @widget(new SliderWidget(0, 1.5, 0.05))
  @hint("Crest Fall (seconds): about how long the crest takes to settle to a quieter level. Higher = calmer.")
  crestFallSec: number = 0.45

  @input
  @label("Travel Delay (s)")
  @widget(new SliderWidget(0, 0.3, 0.01))
  @hint("Travel Delay (seconds): each strip further out shows the audio from this much earlier, so the music visibly travels outward. 0 = every rung shows the same audio.")
  blockTravelDelaySec: number = 0.08

  @input
  @widget(new SliderWidget(0.6, 2.5, 0.1))
  @hint("Band Contrast: how far each audio band stands out from the average of all of them, along a strip. Higher = loud and quiet parts differ more, and the crest changes more. 0.6 = the earlier fixed value.")
  bandContrast: number = 1.5

  @input
  @label("Neighbor Blend")
  @widget(new SliderWidget(0, 0.25, 0.01))
  @hint("Neighbor Blend: how much of each audio band comes from each of its two neighbors. Lower keeps bands more distinct. 0.25 = the earlier fixed value.")
  neighbourBlend: number = 0.15

  @input
  @widget(new SliderWidget(0, 90, 1))
  @hint("Strip Hue Shift (degrees): the strip material's colours rotate up to this far, one way when the bass leads and the other when the treble does, eased over about a second. 0 = the material's colours stay fixed.")
  stripHueShiftDeg: number = 35

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Strip Loudness Boost: the material's Max Brightness and Edge Amount rise by up to this share with the overall level. Quiet passages settle back. 0 = off.")
  stripLoudnessBoost: number = 0.25

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Strip Saturation: the strip colours gain up to this much saturation as the music gets louder. 0 = off.")
  stripSaturation: number = 0.3
  @ui.group_end


  @ui.separator
  @ui.group_start("Filament")
  @input
  @hint("On: a thin line of light runs along the top edge of the outermost lit strip. It flashes as a tap or beat reaches that strip and fades with it. Needs Use Strips. Uses the ribbon material (your rung shader).")
  useFilament: boolean = true

  @input
  @widget(new SliderWidget(0.1, 2, 0.05))
  @hint("Filament Width (cm): the ribbon's width. The shader's soft edges take up much of it.")
  filamentWidthCm: number = 0.5

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Filament Whiteness: 0 = the strip material's Top Colour, 1 = white.")
  filamentWhiten: number = 0.6

  @input
  @widget(new SliderWidget(0, 2, 0.05))
  @hint("Filament Brightness.")
  filamentBrightness: number = 1

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Crackle (cm): the farthest the filament is jittered sideways, at full treble. Quiet passages stay smooth. 0 = always smooth.")
  crackleCm: number = 0.6

  @input
  @widget(new SliderWidget(0, 30, 1))
  @hint("Crackle Rate: new jitter shapes per second. 0 = the shape holds still. Lower is calmer.")
  crackleRate: number = 15

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Crackle At Tips: 0 = the same all along the line, 1 = only at a star's tips or a fan's ends.")
  crackleTips: number = 0.7
  @ui.group_end

  @ui.separator
  @ui.group_start("Tip rays")
  @input
  @hint("On: a straight, soft ray fades in at every tip of a wall star when a tap or a strong beat's wave arrives. Needs Use Strips. Uses the ribbon material (your rung shader).")
  useTipRays: boolean = true

  @input
  @widget(new SliderWidget(3, 12, 0.5))
  @hint("Ray Length (cm): from where a ray starts, inside the tip, to its end.")
  rayLengthCm: number = 7

  @input
  @widget(new SliderWidget(0, 5, 0.5))
  @hint("Ray Inset (cm): how far inside the tip a ray starts, which hides the join.")
  rayInsetCm: number = 2

  @input
  @widget(new SliderWidget(0.3, 3, 0.1))
  @hint("Ray Width (cm): the ribbon's width up to the tip. It tapers to a fine end. The shader's soft edges take up much of it.")
  rayWidthCm: number = 1.5

  @input
  @widget(new SliderWidget(0, 2, 0.05))
  @hint("Ray Brightness.")
  rayBrightness: number = 1

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Ray Whiteness: 0 = the strip material's Top Colour, 1 = white.")
  rayWhiten: number = 0.5

  @input
  @widget(new SliderWidget(0.03, 0.5, 0.01))
  @hint("Ray Rise (seconds): about how long a ray takes to appear.")
  rayRiseSec: number = 0.1

  @input
  @widget(new SliderWidget(0.2, 1.5, 0.05))
  @hint("Ray Fade (seconds): about how long a ray takes to fade away.")
  rayFadeSec: number = 0.6

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Ray Beat Strength: how strong a beat must be to light the rays. 0 = every beat, 1 = only the biggest. Taps always do.")
  rayBeatStrength: number = 0.4
  @ui.group_end

  @ui.separator
  @ui.group_start("Bokeh")
  @input
  @hint("On: soft discs leave the top edge of each strip a new tap or beat reaches, drift a few cm, sway and fade. Needs Use Strips.")
  useBokeh: boolean = true

  @input
  @allowUndefined
  @hint("Your bokeh material (see devpost/bokeh-shader-recipe.md). Empty = a soft stand-in. Read when an anchor is created.")
  bokehMaterial: Material

  @input
  @widget(new SliderWidget(1, 12, 1))
  @hint("Count Min: Discs in one puff for a barely-registering hit.")
  bokehCountMin: number = 6

  @input
  @widget(new SliderWidget(1, 20, 1))
  @hint("Count Max: Discs in one puff for a full tap or a strong beat. One anchor shows at most 96.")
  bokehCountMax: number = 12

  @input
  @widget(new SliderWidget(0.1, 2, 0.1))
  @hint("Size Min (cm): The treble discs, the smallest.")
  bokehSizeMinCm: number = 0.5

  @input
  @widget(new SliderWidget(0.2, 3, 0.1))
  @hint("Size Max (cm): The bass discs, the largest. Each disc is also up to a quarter bigger or smaller.")
  bokehSizeMaxCm: number = 1.8

  @input
  @widget(new SliderWidget(0.4, 6, 0.1))
  @hint("Life Min (seconds): The shortest-lived discs.")
  bokehLifeMinSec: number = 2.5

  @input
  @widget(new SliderWidget(0.4, 6, 0.1))
  @hint("Life Max (seconds): The longest-lived discs.")
  bokehLifeMaxSec: number = 4

  @input
  @widget(new SliderWidget(0, 20, 0.5))
  @hint("Speed Min (cm per second): Slowest push at the moment of the puff. Drag stops the push within about 0.3 seconds, so a disc travels about 0.3 times its speed.")
  bokehSpeedMinCm: number = 8

  @input
  @widget(new SliderWidget(0, 20, 0.5))
  @hint("Speed Max (cm per second): Fastest push. A stronger tap or beat pushes harder.")
  bokehSpeedMaxCm: number = 16

  @input
  @widget(new SliderWidget(0, 10, 0.5))
  @hint("Lift Max (cm): A disc never rises more than this off the surface after the puff. On walls, this is towards you.")
  bokehLiftMaxCm: number = 5

  @input
  @widget(new SliderWidget(0, 3, 0.1))
  @hint("Sink (cm per second): How fast a disc sinks with gravity once the push has slowed. On a wall it drifts down the wall. 0 = hangs in the air.")
  bokehSinkCm: number = 0.8

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Sway (cm): How far a disc sways to each side. A little wider while its band is loud.")
  bokehSwayCm: number = 0.3

  @input
  @widget(new SliderWidget(1, 6, 0.1))
  @hint("Sway Time (seconds): Time for one sway there and back. Longer is calmer.")
  bokehSwaySec: number = 2.5

  @input
  @widget(new SliderWidget(0, 0.6, 0.05))
  @hint("Audio Swell: How much its audio band changes a disc's size. 0 = steady.")
  bokehAudioSwell: number = 0.25

  @input
  @widget(new SliderWidget(0, 2, 0.05))
  @hint("Brightness: Bokeh brightness.")
  bokehBrightness: number = 1

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Whiteness: 0 = the band's colour (Low, Mid and High Color above), 1 = white. Raise it if the blues look faint.")
  bokehWhiten: number = 0.3
  @ui.group_end


  @ui.separator
  @ui.group_start("Anchor glow")
  @input
  @allowUndefined
  @hint("Your anchor glow material (see devpost/anchor-glow-shader-recipe.md). Empty = a plain square placeholder.")
  anchorGlowMaterial: Material

  @input
  @label("Radius (cm)")
  @widget(new SliderWidget(1, 10, 0.25))
  @hint("Radius of the glow at rest. The sizes below multiply it.")
  glowRestRadiusCm: number = 4

  @input
  @label("Rest Brightness")
  @widget(new SliderWidget(0, 0.5, 0.01))
  @hint("Opacity between pulses while the anchor is live. 0 = dark.")
  glowRestBrightness: number = 0.1

  @ui.label("Beat")
  @input
  @label("Beat Brightness")
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Opacity at the top of the pulse for a beat.")
  glowBeatBrightness: number = 0.25

  @input
  @label("Beat Size")
  @widget(new SliderWidget(1, 2.5, 0.05))
  @hint("Radius at the top of the pulse for a beat, as a multiple of Radius.")
  glowBeatSize: number = 1.1

  @input
  @label("Beat Rise (s)")
  @widget(new SliderWidget(0.01, 0.4, 0.01))
  @hint("Seconds to reach the top for a beat.")
  glowBeatRiseSec: number = 0.06

  @input
  @label("Beat Fade (s)")
  @widget(new SliderWidget(0.1, 2, 0.05))
  @hint("Seconds to settle back after a beat.")
  glowBeatFadeSec: number = 0.35

  @ui.label("Tap")
  @input
  @label("Tap Brightness")
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Opacity at the top of the pulse for a tap off the beat.")
  glowTapBrightness: number = 0.55

  @input
  @label("Tap Size")
  @widget(new SliderWidget(1, 2.5, 0.05))
  @hint("Radius at the top of the pulse for a tap off the beat, as a multiple of Radius.")
  glowTapSize: number = 1.25

  @input
  @label("Tap Rise (s)")
  @widget(new SliderWidget(0.01, 0.4, 0.01))
  @hint("Seconds to reach the top for a tap off the beat.")
  glowTapRiseSec: number = 0.05

  @input
  @label("Tap Fade (s)")
  @widget(new SliderWidget(0.1, 2, 0.05))
  @hint("Seconds to settle back after a tap off the beat.")
  glowTapFadeSec: number = 0.6

  @ui.label("On-beat Tap")
  @input
  @label("On-beat Tap Brightness")
  @widget(new SliderWidget(0, 1, 0.01))
  @hint("Opacity at the top of the pulse for a tap on the beat.")
  glowHitBrightness: number = 0.9

  @input
  @label("On-beat Tap Size")
  @widget(new SliderWidget(1, 2.5, 0.05))
  @hint("Radius at the top of the pulse for a tap on the beat, as a multiple of Radius.")
  glowHitSize: number = 1.5

  @input
  @label("On-beat Tap Rise (s)")
  @widget(new SliderWidget(0.01, 0.4, 0.01))
  @hint("Seconds to reach the top for a tap on the beat.")
  glowHitRiseSec: number = 0.05

  @input
  @label("On-beat Tap Fade (s)")
  @widget(new SliderWidget(0.1, 2, 0.05))
  @hint("Seconds to settle back after a tap on the beat.")
  glowHitFadeSec: number = 0.9
  @ui.group_end

  @ui.separator
  @ui.group_start("Settings")
  @input
  @widget(new SliderWidget(4, 30, 0.5))
  @hint("The hit/new distance (cm). A tap within it of a live anchor is a hit; beyond it is a new anchor. Live anchors are always at least this far apart.")
  anchorToleranceCm: number = 12

  @input
  @widget(new SliderWidget(2, 60, 0.5))
  @hint("Seconds without a tap before an anchor goes stale and fades.")
  staleTimeSec: number = 10

  @input
  @widget(new SliderWidget(3, 12, 0.5))
  @hint("Even distance (cm) between rungs of the fixed ladder.")
  rungSpacingCm: number = 6

  @input
  @widget(new SliderWidget(1, 6, 0.25))
  @hint("How many rungs a barely-registering tap or beat still lights (a full-strength one lights them all).")
  minReachRungs: number = 2

  @input
  @widget(new SliderWidget(0, 0.3, 0.01))
  @hint("Beat Window Early (seconds): a tap this long or less BEFORE a beat counts as on the beat. It responds at once as a light tap and is boosted when the beat arrives.")
  beatEarlySec: number = 0.12

  @input
  @widget(new SliderWidget(0, 0.3, 0.01))
  @hint("Beat Window Late (seconds): a tap this long or less AFTER a beat counts as on the beat.")
  beatLateSec: number = 0.15

  @input
  @widget(new SliderWidget(0.2, 0.8, 0.05))
  @hint("Energy of a light tap that is NOT on a beat (0..1). In the preview every click has the same force, so this is what 'light' means. An on-beat tap is always full energy.")
  lightTapEnergy: number = 0.45

  @input
  @widget(new SliderWidget(0.2, 0.9, 0.05))
  @hint("Energy of the weakest beat (0..1). Stronger beats go up to 1.")
  beatEnergyMin: number = 0.5

  @input
  @widget(new SliderWidget(0.6, 1, 0.01))
  @hint("Brightness multiplier per rung going outwards: rung n is this^(n-1) as bright as rung 1.")
  brightnessFalloff: number = 0.85

  @input
  @widget(new SliderWidget(0.01, 0.25, 0.01))
  @hint("Seconds between one rung lighting and the next (the light-up sweep, near to far).")
  sweepDelaySec: number = 0.06

  @input
  @widget(new SliderWidget(0.03, 0.5, 0.01))
  @hint("Seconds for a rung to rise to full brightness. Keep this much shorter than the cooldown.")
  attackSec: number = 0.12

  @input
  @widget(new SliderWidget(0.4, 8, 0.1))
  @hint("Cooldown: seconds for the nearest rung to fade out after the last tap or beat (no tap, no beat).")
  cooldownSec: number = 2.2

  @input
  @widget(new SliderWidget(0.15, 1, 0.05))
  @hint("The outermost rung cools in this fraction of the nearest rung's time, so outer rungs fade first.")
  outerCoolFactor: number = 0.4

  @input
  @widget(new SliderWidget(0, 0.4, 0.01))
  @hint("Rest Level: how faint a glow every rung keeps once it has cooled, for as long as its anchor is live, so ripples never fully vanish and a beat swells from this instead of popping in from nothing. Rung n holds this x Brightness Falloff^n. 0 = rungs go out as before.")
  restLevel: number = 0.12

  @input
  @widget(new SliderWidget(1, 20, 0.5))
  @hint("Width (cm) of the soft fade at the edge of the plane. Rungs never hard-cut.")
  planeEdgeFeatherCm: number = 6

  @input
  @widget(new SliderWidget(1, 4, 0.25))
  @hint("How far (cm) a rung runs into an obstacle before it erodes softly away.")
  obstacleRunUpCm: number = 2.5

  @ui.separator
  @input
  @widget(new SliderWidget(0.03, 1, 0.01))
  @hint("Master brightness. Scales the peak opacity of every ripple (additive display: higher = more visible, but too high washes out).")
  brightness: number = 0.2

  @input
  @widget(new SliderWidget(0.05, 1, 0.01))
  @hint("Max Ripple Opacity: hard ceiling on any rung's opacity, whatever the brightness.")
  maxRippleOpacity: number = 0.3

  @ui.separator
  @ui.label("Colour (owned by this script; the RippleRung material colour is overwritten every frame and unused)")
  @input
  @widget(new ColorWidget())
  @hint("Colour when low (bass) energy dominates.")
  lowColor: vec3 = new vec3(1.0, 0.35, 0.5)

  @input
  @widget(new ColorWidget())
  @hint("Colour when mid energy dominates.")
  midColor: vec3 = new vec3(0.3, 1.0, 0.7)

  @input
  @widget(new ColorWidget())
  @hint("Colour when high (treble) energy dominates.")
  highColor: vec3 = new vec3(0.45, 0.6, 1.0)

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Dominant", "dominant"), new ComboBoxItem("Blend", "blend")]))
  @hint("Dominant: the loudest band picks the colour. Blend: average all three (tends toward gray).")
  colourMode: string = "dominant"

  @input
  @widget(new SliderWidget(1, 8, 0.25))
  @hint("Dominant mode: higher = the loudest band wins more clearly. 1 = plain blend.")
  dominance: number = 4

  @input
  @widget(new SliderWidget(0.5, 2, 0.05))
  @hint("Saturation: pushes the colour away from gray. 1 = unchanged.")
  saturation: number = 1.3

  @input
  @widget(new SliderWidget(0.05, 1, 0.05))
  @hint("Seconds the colour takes to ease to a new hue (stops flicker).")
  colourSmoothingSec: number = 0.25

  @input
  @widget(new SliderWidget(15, 60, 1))
  @hint("Half-angle (degrees) of the forward sector the rungs spread across.")
  sectorDeg: number = 38

  @input
  @widget(new SliderWidget(-90, 90, 1))
  @hint("Extra rotation (degrees) added to the away-from-user direction. 0 = straight away from the user.")
  directionOffsetDeg: number = 0

  @input
  @widget(new SliderWidget(0, 10, 0.25))
  @hint("How much the ends of each rung lag behind its centre (cm): the gentle arch.")
  archCm: number = 3.5

  @input
  @widget(new SliderWidget(0.3, 3, 0.1))
  @hint("Thickness (cm) of the flat strips that make up each rung.")
  stripThicknessCm: number = 0.9

  @ui.group_end

  @ui.separator
  @ui.group_start("Legacy (does nothing while Scan and Strips are on)")
  @ui.label("Straight shadow: Scan off and Wave Field off (Feather also shapes the splash)")
  @input
  @widget(new SliderWidget(0, 0.4, 0.01))
  @hint("How much the interruption behind an obstacle widens with distance (0 = exactly the obstacle's width).")
  shadowWiden: number = 0.12

  @input
  @widget(new SliderWidget(1, 8, 0.5))
  @hint("Softness (cm) of the edges of the interruption behind an obstacle. The soft edge lies outside the obstacle's width, which stays dark.")
  shadowFeatherCm: number = 3

  @ui.separator
  @ui.label("Wave field (waves bend round obstacles and fill back in behind them): Scan off")
  @input
  @hint("On: each wave takes the shortest way round obstacles, so it lags and bends behind them, and its shadow follows their real shape. Off: straight rungs with the strip shadow above.")
  useWaveField: boolean = false

  @input
  @widget(new SliderWidget(0, 4, 0.1))
  @hint("Wave Bend: how far a rung hangs back behind an obstacle. 1 = true to the distance travelled, 0 = no bending, higher exaggerates it.")
  waveBend: number = 1

  @input
  @widget(new SliderWidget(0.5, 8, 0.25))
  @hint("Wave Shadow (cm): extra travel round an obstacle at which the shadow is darkest. Smaller = a darker, longer shadow; larger = it fills back in sooner.")
  waveShadowCm: number = 2

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Wave Shadow Floor: brightness left in the darkest part of the shadow (0 = none, 1 = no shadow).")
  waveShadowFloor: number = 0.15

  @ui.separator
  @ui.label("Obstacle splash (a wave brightens where it meets an obstacle): Scan and Strips off")
  @input
  @widget(new SliderWidget(0, 4, 0.05))
  @hint("Splash Gain: extra brightness at the contact, as a multiple of the rung's own brightness (0 = no splash, 1.5 = 2.5x as bright).")
  splashGain: number = 1.5

  @input
  @widget(new SliderWidget(0.05, 1, 0.01))
  @hint("Splash Max Opacity: ceiling on a splashing rung's opacity. Max Ripple Opacity still caps the rest of the rung.")
  splashMaxOpacity: number = 0.6

  @input
  @widget(new SliderWidget(1, 10, 0.5))
  @hint("Splash Width (cm): how far out from the obstacle's edge the brightening reaches (never inside it or in its shadow). Also how early the crash starts to rise.")
  splashWidthCm: number = 3.5

  @input
  @widget(new SliderWidget(0.1, 2, 0.05))
  @hint("Splash Duration (seconds): how long the brightening lasts after a rung lights. It never outlasts the rung's own cooldown.")
  splashSec: number = 0.6

  @input
  @widget(new SliderWidget(0, 1, 0.05))
  @hint("Splash Energy Influence: 0 = every splash is full strength; 1 = a light tap splashes in proportion to its energy, a strong beat splashes fully.")
  splashEnergyInfluence: number = 1
  @ui.group_end

  // plane size (cm) used for bounds-checking taps
  private planeWidthCm = 80
  private planeDepthCm = 50
  private readonly maxAnchors = 4
  private readonly rungPool = 14
  private readonly minReleaseGapSec = 0.3
  private readonly fadeSec = 1.5
  private readonly glowRadiusCm = 3.5
  private readonly firstRungCm = 4 // distance of rung 1 from the anchor; it sets how big every star and fan starts (was 6.9)
  private smoothedColor = new vec3(0.5, 0.8, 1)

  private hitSession: HitTestSession | null = null // set only while tapping real surfaces
  private pressed: any[] = [] // interactors that were triggering last frame
  private t = 0
  private nextId = 1
  private anchors: Anchor[] = []
  private earlyTaps: EarlyTap[] = [] // off-beat taps that a beat arriving right after can still boost
  private stripSpec!: StripSpec
  private vparams!: VisualParams
  private geomKey = "" // see updateGeomVersion
  private nextSurfaceId = 1
  private found: RealObject[] = [] // this frame's copy of the real objects, in the same order as `obstacles`
  private obstacles: RipplesObstacle[] = [] // table obstacles, or every real object found
  private active: RipplesObstacle[] = [] // the ones the anchor being drawn can meet
  private drawing: Anchor | null = null // the anchor whose geometry is being built
  private realObjects!: RealObjects
  private probes: SurfaceProbe[] = [] // waiting or running, one at a time, the last one first
  private scanSettings: ScanSettings = { stepCm: 3, perFrame: 8, minHeightCm: 1.5, dropCm: 3, minSweepSec: 0.6, maxSweepSec: 1.5, wrapCm: 3, featherCm: 4, pastCm: 1 }
  private planeCx = 0
  private planeCz = 0
  private currentColor = new vec3(0.5, 0.8, 1)
  private audioFeed: AudioFeed = {
    level: 0,
    low: 0,
    mid: 0,
    high: 0,
    beatPulse: 0,
    bands: [0, 0, 0, 0, 0, 0, 0, 0],
    bandsAgo: (s, out) => this.analysis.getBandsAgo(s, out),
  } // reused every frame, fed to the shaders
  private planeY = 0

  // ================= TEST SURFACE (read by LEAF scenarios) =================
  readonly onAnchorCreated = new Event<AnchorInfo>()
  readonly onAnchorHit = new Event<AnchorInfo>()
  readonly onAnchorStale = new Event<AnchorInfo>()
  /** A wave has run up an obstacle's rim (see RIM_THRESHOLD). Not used by anything yet: the future bubbles' trigger. */
  readonly onObstacleContact = new Event<ObstacleContact>()
  contactCount = 0
  lastContact: ObstacleContact | null = null
  tapCount = 0
  hitCount = 0
  newAnchorCount = 0
  staleCount = 0
  beatTapCount = 0 // taps that landed on a beat
  lastTapResult: TapResult | null = null

  /** Number of anchors that are live (not stale). */
  get anchorCount(): number {
    return this.anchors.filter((a) => !a.stale).length
  }
  /** Anchors still on screen including fading stale ones. */
  get visibleAnchorCount(): number {
    return this.anchors.length
  }
  get anchorToleranceInput(): number {
    return this.anchorToleranceCm
  }
  /** Simulate a tap on a real surface at a world point with that surface normal. */
  simulateSurfaceTap(position: vec3, normal: vec3, hand: string = "mouse", force: number = 1): TapResult {
    return this.handleTap(position, hand, force, normal.normalize())
  }
  /** The real objects found so far (footprint size and world position on their surface). */
  getRealObjects(): { x: number; y: number; z: number; sizeCm: number; shape: string }[] {
    return (this.realObjects ? this.realObjects.list : []).map((o) => {
      // an obstacle's transform holds surface coordinates
      const p = o.surface.toWorld(o.shape.getSceneObject().getTransform().getWorldPosition())
      return { x: p.x, y: p.y, z: p.z, sizeCm: o.size, shape: o.shape.shape }
    })
  }
  getAnchors(): AnchorInfo[] {
    return this.anchors.map((a) => this.info(a))
  }
  getAnchorPositions(): vec3[] {
    return this.anchors.map((a) => a.pos)
  }
  /** The glow of every anchor, as drawn this frame. */
  getAnchorGlows(): AnchorGlowInfo[] {
    const out: AnchorGlowInfo[] = []
    for (const a of this.anchors) {
      const g = a.vis.glowState
      if (!g) continue
      const p = a.vis.toWorld(vec3.zero())
      out.push({ anchorId: a.id, x: p.x, y: p.y, z: p.z, level: g.level, alpha: g.alpha, radiusCm: g.radiusCm, beatAmount: g.beatAmount, tapAmount: g.tapAmount, hitAmount: g.hitAmount })
    }
    return out
  }
  /** World-space centre of the tap plane (cm). */
  getPlaneCenter(): vec3 {
    return this.tapSurface.getTransform().getWorldPosition()
  }
  /**
   * Simulate a tap (same code path as a SIK trigger). worldPos is projected onto the plane.
   * force 0..1: harder taps are slightly brighter (mouse is always 1).
   */
  simulateTap(worldPos: vec3, hand: string = "mouse", force: number = 1): TapResult {
    return this.handleTap(worldPos, hand, force)
  }
  // =========================================================================

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.update(getDeltaTime()))
  }

  private onStart() {
    const refs: [string, any][] = [
      ["tapSurface", this.tapSurface],
      ["runtimeRoot", this.runtimeRoot],
      ["stripTemplate", this.stripTemplate],
      ["analysis", this.analysis],
    ]
    for (const [n, v] of refs) {
      if (!v) {
        print("[RipplesMain] ERROR: required input '" + n + "' is not wired")
        return
      }
    }
    this.stripTemplate.enabled = false
    this.stripSpec = stripSpecFromTemplate(this.stripTemplate)
    const pc = this.tapSurface.getTransform().getWorldPosition()
    this.planeY = pc.y
    this.planeCx = pc.x
    this.planeCz = pc.z
    if (this.useRealSurfaces) this.startRealSurfaces()
    if (this.obstacleRoot && !this.hitSession) {
      for (let i = 0; i < this.obstacleRoot.getChildrenCount(); i++) {
        const o = this.obstacleRoot.getChild(i).getComponent(RipplesObstacle.getTypeName()) as RipplesObstacle
        if (o) {
          o.measure()
          this.obstacles.push(o)
        }
      }
    }
    this.vparams = {
      geomVersion: 0,
      spacingCm: this.rungSpacingCm,
      firstRadiusCm: this.firstRungCm, // rung 1 sits just outside the resting glow
      maxRadiusCm: this.planeDepthCm,
      rungCount: this.computeRungCount(),
      sectorDeg: this.sectorDeg,
      archCm: this.archCm,
      stripThicknessCm: this.stripThicknessCm,
      brightness: this.brightness,
      maxAlpha: this.maxRippleOpacity,
      glow: this.glowParams(),
      glowRadiusCm: this.glowRadiusCm,
      minReachRungs: this.minReachRungs,
      brightnessFalloff: this.brightnessFalloff,
      sweepDelaySec: this.sweepDelaySec,
      attackSec: this.attackSec,
      cooldownSec: this.cooldownSec,
      outerCoolFactor: this.outerCoolFactor,
      restLevel: this.restLevel,
      spatial: (ax, az, x, z) => this.spatialFactor(ax, az, x, z),
      splash: (ax, az, x, z) => this.splashAt(ax, az, x, z),
      lag: (ax, az, x, z) => this.lagAt(ax, az, x, z),
      rimDepth: (x, z) => this.rimAt(x, z),
      splashGain: this.splashGain,
      splashMaxAlpha: this.splashMaxOpacity,
      splashSec: this.splashSec,
      splashEnergyInfluence: this.splashEnergyInfluence,
      strips: {
        enabled: this.useStrips,
        material: this.stripMaterial ? this.stripMaterial : null,
        footCm: this.stripFootCm,
        minCrestCm: this.crestMinCm,
        maxCrestCm: this.crestMaxCm,
        fanFalloff: this.fanCrestFalloff,
        starFalloff: this.starCrestFalloff,
        fanEndFade: this.fanEndFade,
        fanEndHeight: this.fanEndHeight,
        fanLeanDeg: this.fanLeanDeg,
        fanTaper: this.fanTaperShape,
        fanSwell: this.fanCentreSwell,
        fanEndFoot: this.fanEndFoot,
        fanStartWidth: this.fanStartWidth,
        overlapGlow: this.overlapGlow,
        overlapSwell: this.overlapSwell,
        overlapWidthCm: this.overlapWidthCm,
        starRungs: this.starRungs,
        leanDeg: this.ringCrestLeanDeg,
        starPoints: this.starPoints,
        starDepth: this.starDepth,
        starSharpness: this.starSharpness,
        starTipFade: this.starTipFade,
        starPushCm: this.starPushCm,
        riseSec: this.crestRiseSec,
        fallSec: this.crestFallSec,
        travelDelaySec: this.blockTravelDelaySec,
        neighbourBlend: this.neighbourBlend,
        bandContrast: this.bandContrast,
        hueShiftDeg: this.stripHueShiftDeg,
        loudnessBoost: this.stripLoudnessBoost,
        energySaturation: this.stripSaturation,
      },
      filament: {
        enabled: this.useFilament,
        widthCm: this.filamentWidthCm,
        whiten: this.filamentWhiten,
        brightness: this.filamentBrightness,
        crackleCm: this.crackleCm,
        crackleRate: this.crackleRate,
        crackleTips: this.crackleTips,
      },
      rays: {
        enabled: this.useTipRays,
        lengthCm: this.rayLengthCm,
        insetCm: this.rayInsetCm,
        widthCm: this.rayWidthCm,
        brightness: this.rayBrightness,
        whiten: this.rayWhiten,
        riseSec: this.rayRiseSec,
        fadeSec: this.rayFadeSec,
        beatEnergy: this.beatEnergyMin + (1 - this.beatEnergyMin) * this.rayBeatStrength,
      },
      bokeh: {
        enabled: this.useBokeh,
        material: this.bokehMaterial ? this.bokehMaterial : null,
        countMin: this.bokehCountMin,
        countMax: this.bokehCountMax,
        sizeMinCm: this.bokehSizeMinCm,
        sizeMaxCm: this.bokehSizeMaxCm,
        lifeMinSec: this.bokehLifeMinSec,
        lifeMaxSec: this.bokehLifeMaxSec,
        speedMinCm: this.bokehSpeedMinCm,
        speedMaxCm: this.bokehSpeedMaxCm,
        liftMaxCm: this.bokehLiftMaxCm,
        sinkCm: this.bokehSinkCm,
        swayCm: this.bokehSwayCm,
        swaySec: this.bokehSwaySec,
        audioSwell: this.bokehAudioSwell,
        brightness: this.bokehBrightness,
        whiten: this.bokehWhiten,
        lowColor: this.lowColor,
        midColor: this.midColor,
        highColor: this.highColor,
      },
      eye: () => (this.userHead ? this.userHead.getTransform().getWorldPosition() : vec3.zero()),
    }
    this.realObjects = new RealObjects(this.runtimeRoot)
    if (!this.hitSession) this.setUpTablePlane()
    this.analysis.onBeat.add(() => {
      // a beat excites the fixed ladder of every live anchor (rate-limited): stronger beats reach further
      const energy = this.beatEnergyMin + (1 - this.beatEnergyMin) * this.analysis.beatStrength
      this.boostEarlyTaps()
      for (const a of this.anchors) {
        if (a.stale) continue
        a.vis.pulseGlow("beat")
        if (this.t - a.lastReleaseT >= this.minReleaseGapSec) this.exciteAnchor(a, energy)
      }
    })
  }

  /** A beat has arrived: taps made just before it become on-beat taps (full energy, extra glow). */
  private boostEarlyTaps() {
    for (const e of this.earlyTaps) {
      if (this.t - e.t > this.beatEarlySec || e.anchor.stale || this.anchors.indexOf(e.anchor) < 0) continue
      const energy = this.tapEnergy(true, e.force)
      this.beatTapCount++
      e.anchor.vis.pulseGlow("hit", this.tapStrength(e.force))
      this.exciteAnchor(e.anchor, energy, true)
    }
    this.earlyTaps = []
  }

  /** On a beat = strong (full reach, extra glow); off a beat = light (short reach). Harder taps are a bit brighter. */
  private tapEnergy(onBeat: boolean, force: number): number {
    return (onBeat ? 1 : this.lightTapEnergy) * this.tapStrength(force)
  }

  /** Harder taps are a bit brighter. A mouse click is always full force. */
  private tapStrength(force: number): number {
    return 0.75 + 0.25 * force
  }

  private glowParams(): AnchorGlowParams {
    return {
      material: this.anchorGlowMaterial ? this.anchorGlowMaterial : null,
      radiusCm: this.glowRestRadiusCm,
      restBrightness: this.glowRestBrightness,
      beat: { brightness: this.glowBeatBrightness, size: this.glowBeatSize, riseSec: this.glowBeatRiseSec, fadeSec: this.glowBeatFadeSec },
      tap: { brightness: this.glowTapBrightness, size: this.glowTapSize, riseSec: this.glowTapRiseSec, fadeSec: this.glowTapFadeSec },
      hit: { brightness: this.glowHitBrightness, size: this.glowHitSize, riseSec: this.glowHitRiseSec, fadeSec: this.glowHitFadeSec },
    }
  }

  /**
   * The coordinates for a tap on a real surface. Level surfaces use the world's. A wall or slope shares the coordinates
   * of a live anchor on the same plane, so both see the same objects and crash; otherwise it gets its own.
   */
  private surfaceAt(p: vec3, normal: vec3, shape: RippleShape): Surface {
    if (normal.y > LEVEL_DOT) return Surface.WORLD
    // walls are upright: taking the small tilt out of the measured normal keeps the probe's heights true further out
    const n = Math.abs(normal.y) < UPRIGHT_Y ? new vec3(normal.x, 0, normal.z).normalize() : normal
    for (const a of this.anchors) {
      const s = a.vis.surface
      if (s !== Surface.WORLD && s.normal.dot(n) > LEVEL_DOT && Math.abs(s.toSurface(p).y) < SAME_PLANE_CM) return s
    }
    return new Surface(this.nextSurfaceId++, p, this.surfaceRotation(p, n, shape))
  }

  /** The table plane's own tap input: a collider and SIK Interactable the size of the plane. */
  private setUpTablePlane() {
    // size the tap collider to the plane
    const sc = this.tapSurface.getTransform().getWorldScale()
    const col = this.tapSurface.createComponent("Physics.ColliderComponent") as ColliderComponent
    const shape = Shape.createBoxShape()
    shape.size = new vec3(this.planeWidthCm / Math.max(sc.x, 0.0001), 4 / Math.max(sc.y, 0.0001), this.planeDepthCm / Math.max(sc.z, 0.0001))
    col.shape = shape
    const inter = this.tapSurface.createComponent(Interactable.getTypeName()) as Interactable
    inter.onTriggerStart.add((e) => this.onTrigger(e))
  }

  // ---------- real surfaces ----------
  /** Start World Query and hide the table stand-in. If it fails, the table stays. */
  private startRealSurfaces() {
    try {
      const options = HitTestSessionOptions.create()
      options.filter = false // every tap is a separate place: no smoothing between hits
      this.hitSession = WorldQueryModule.createHitTestSessionWithOptions(options)
      this.hitSession.start()
    } catch (e) {
      this.hitSession = null
      print("[RipplesMain] ERROR: World Query did not start, using the table plane: " + e)
      return
    }
    this.tapSurface.enabled = false
    if (this.obstacleRoot) this.obstacleRoot.enabled = false
    for (const o of this.tableDecor || []) if (o) o.enabled = false
    this.createEvent("OnDestroyEvent").bind(() => (this.hitSession as HitTestSession).stop())
  }

  /** Each new pinch / click casts that interactor's ray at the real world. */
  private pollSurfaceTaps() {
    const now: any[] = []
    for (const it of SIK.InteractionManager.getInteractorsByType(InteractorInputType.All) as any[]) {
      if (!it.isActive() || it.currentTrigger === InteractorTriggerType.None) continue
      now.push(it)
      if (this.pressed.indexOf(it) >= 0) continue
      if (this.sourcePicker && this.sourcePicker.ownsInteractor(it)) continue // pressing a source pill, not the surface
      const from = it.startPoint as vec3 | null
      const dir = it.direction as vec3 | null
      if (!from || !dir) continue
      const hand = this.handName(it)
      this.castAtSurfaces(from, dir.normalize(), hand)
    }
    this.pressed = now
  }

  /** Hit-tests the tap's ray in several slightly different ways and uses the nearest surface any of them meets. */
  private castAtSurfaces(from: vec3, dir: vec3, hand: string) {
    let side = dir.cross(vec3.up())
    if (side.length < 0.001) side = vec3.right() // pointing straight up or down
    side = side.normalize().cross(dir).normalize() // at right angles to the ray
    let nearest: WorldQueryHitTestResult | null = null
    const hits: WorldQueryHitTestResult[] = []
    let waiting = SURFACE_STRETCHES_CM.length * SURFACE_NUDGES_CM.length
    const onResult = (hit: WorldQueryHitTestResult) => {
      if (hit) hits.push(hit)
      if (hit && (!nearest || hit.position.distance(from) < nearest.position.distance(from))) nearest = hit
      if (--waiting > 0) return
      if (!nearest) {
        this.lastTapResult = { kind: "ignored", anchorId: -1, distanceCm: -1 }
        return
      }
      const head = this.userHead ? this.userHead.getTransform().getWorldPosition() : from
      const away = nearest.position.distance(head)
      if (away > this.maxTapReachCm) {
        this.lastTapResult = { kind: "ignored", anchorId: -1, distanceCm: -1 }
        return
      }
      // the anchor keeps this normal for life, so it is the average of the hits that agree, not one noisy hit
      this.handleTap(nearest.position, hand, 1, this.steadyNormal(nearest, hits))
    }
    for (const [start, end] of SURFACE_STRETCHES_CM) {
      for (const nudge of SURFACE_NUDGES_CM) {
        const a = from.add(dir.uniformScale(start)).add(side.uniformScale(nudge))
        ;(this.hitSession as HitTestSession).hitTest(a, from.add(dir.uniformScale(end)), onResult)
      }
    }
  }

  /** The surface normal at `main`, averaged with the other hits close by that face about the same way. */
  private steadyNormal(main: WorldQueryHitTestResult, hits: WorldQueryHitTestResult[]): vec3 {
    const n0 = main.normal.normalize()
    let sum = vec3.zero()
    for (const h of hits) {
      const n = h.normal.normalize()
      if (h.position.distance(main.position) <= STEADY_NORMAL_REACH_CM && n.dot(n0) >= STEADY_NORMAL_DOT) sum = sum.add(n)
    }
    return sum.length > 0.001 ? sum.normalize() : n0
  }

  private handName(interactor: any): string {
    if (interactor.inputType === InteractorInputType.LeftHand) return "left"
    if (interactor.inputType === InteractorInputType.RightHand) return "right"
    return "mouse"
  }

  private shapeFor(normal: vec3): RippleShape {
    const tilt = (Math.acos(Math.min(1, Math.abs(normal.y))) * 180) / Math.PI // 0 = floor or ceiling, 90 = wall
    return tilt >= this.ringAngleDeg ? "ring" : "fan"
  }

  /** The anchor's frame on a surface: +Y out of it, +Z along it (fan: away from the user; ring: up the wall). */
  private surfaceRotation(p: vec3, normal: vec3, shape: RippleShape): quat {
    const head = this.userHead ? this.userHead.getTransform().getWorldPosition() : vec3.zero()
    let want = shape === "ring" ? vec3.up() : new vec3(p.x - head.x, 0, p.z - head.z)
    if (want.length < 1) want = new vec3(0, 0, -1) // tapped straight below or above the head
    let along = want.sub(normal.uniformScale(want.dot(normal)))
    if (along.length < 0.001) along = normal.cross(vec3.right())
    return quat.lookAt(along.normalize(), normal)
  }

  /** Rungs that fit in the plane's depth at the current spacing (capped by the pool). */
  private computeRungCount(): number {
    const first = this.firstRungCm
    return Math.max(1, Math.min(this.rungPool, Math.floor((this.planeDepthCm - first) / Math.max(1, this.rungSpacingCm)) + 1))
  }

  /**
   * 0..1 survival of a wave at world (x, z) travelling from an anchor at (ax, az):
   * soft fade into the plane edge (never a hard cut), then run-up into / shadow behind any obstacle.
   */
  private spatialFactor(ax: number, az: number, x: number, z: number): number {
    let f = this.edgeFade(x, z)
    if (f <= 0) return 0
    const scan = this.drawing ? this.drawing.scan : null
    if (scan) return f * scan.survival(x - ax, z - az)
    const field = this.field()
    for (const o of this.active) {
      f *= field ? this.runUp(o, x, z) : o.factor(ax, az, x, z, this.obstacleRunUpCm, this.shadowWiden, this.shadowFeatherCm)
      if (f <= 0) return 0
    }
    return field ? f * this.waveShade(field, x - ax, z - az) : f
  }

  /** The wave field of the anchor being drawn, or null when waves travel straight. */
  private field(): WaveField | null {
    return this.useWaveField && this.drawing ? this.drawing.field : null
  }

  /** 0..1 survival of a wave running up into obstacle o: fades over the run-up distance. */
  private runUp(o: RipplesObstacle, x: number, z: number): number {
    const d = o.signedDistance(x, z)
    return d < 0 ? 1 - this.smooth(-d / Math.max(0.1, this.obstacleRunUpCm)) : 1
  }

  /** 0..1 brightness left at offset (x, z) from the anchor after getting round obstacles. 1 inside them (run-up rules there). */
  private waveShade(field: WaveField, x: number, z: number): number {
    const d = field.detour(x, z)
    if (d < 0) return 1
    return 1 - (1 - this.waveShadowFloor) * this.smooth(d / Math.max(0.1, this.waveShadowCm))
  }

  /** How far towards the anchor the wave aimed at (x, z) is held back. */
  private lagAt(ax: number, az: number, x: number, z: number): number {
    const field = this.field()
    return field ? field.lag(x - ax, z - az, this.waveBend) : 0
  }

  /** Build or refresh anchor a's wave field for the obstacles it can meet (this.active). */
  private updateField(a: Anchor, vp: VisualParams) {
    if (a.fieldVersion === vp.geomVersion) return
    a.fieldVersion = vp.geomVersion
    a.field = null
    if (!this.useWaveField || this.active.length === 0) return
    const ap = a.vis.at
    const reach = vp.firstRadiusCm + (this.computeRungCount() - 1) * this.rungSpacingCm + WAVE_MARGIN_CM
    const field = new WaveField(reach, WAVE_CELL_CM, (x, z) => this.isInside(ap.x + x, ap.z + z))
    if (field.blockedCount > 0) a.field = field
  }

  /** 0..1 fade at the edge of the surface: the table plane's edge, or the edges the probe found on a real one. */
  private edgeFade(x: number, z: number): number {
    if (this.hitSession) return this.drawing && this.drawing.probe ? this.drawing.probe.edge(x, z) : 1
    const edge = Math.min(this.planeWidthCm / 2 - Math.abs(x - this.planeCx), this.planeDepthCm / 2 - Math.abs(z - this.planeCz))
    return this.smooth(edge / Math.max(0.1, this.planeEdgeFeatherCm))
  }

  /**
   * 0..1 splash weight at (x, z): the strongest of any obstacle's facing-edge brightening. One obstacle's splash is
   * removed inside another obstacle and dimmed by another's shadow.
   */
  private splashAt(ax: number, az: number, x: number, z: number): number {
    let best = 0
    for (const o of this.active) {
      let s = o.splash(ax, az, x, z, this.splashWidthCm, this.shadowFeatherCm)
      for (const other of this.active) {
        if (other === o || s <= 0) continue
        if (other.contains(x, z)) s = 0
        else if (!this.field()) s *= other.shadow(ax, az, x, z, this.shadowWiden, this.shadowFeatherCm)
      }
      best = Math.max(best, s)
    }
    const field = this.field()
    // the splash is on the facing side, so in the wave field only places the wave had to go round to reach lose it
    return field && best > 0 ? best * this.waveShade(field, x - ax, z - az) : best
  }

  /** Is (x, z) inside one of the obstacles the anchor being drawn can meet? */
  private isInside(x: number, z: number): boolean {
    for (const o of this.active) if (o.contains(x, z)) return true
    return false
  }

  /** 0..1 how far (x, z) is into the nearest-in obstacle, as a fraction of the run-up distance. */
  private rimAt(x: number, z: number): number {
    let r = 0
    for (const o of this.active) r = Math.max(r, o.rimDepth(x, z, this.obstacleRunUpCm))
    return r
  }

  /** Fire onObstacleContact once per rung excitation when a lit rung has run far enough up an obstacle's rim. */
  private checkContacts(a: Anchor) {
    if (this.active.length === 0) return
    const rungs = a.vis.rungs
    for (let i = 0; i < rungs.length; i++) {
      const r = rungs[i]
      if (!r.active || r.contactSerial === r.serial) continue
      if (r.rim < RIM_THRESHOLD || r.level - r.rest < 0.1) continue
      r.contactSerial = r.serial
      this.contactCount++
      const at = a.vis.surface.toWorld(new vec3(r.contactX, a.normal ? a.spot.y : this.planeY, r.contactZ))
      const info: ObstacleContact = { anchorId: a.id, rung: i, x: at.x, y: at.y, z: at.z, energy: r.bright, rim: r.rim, color: r.color }
      this.lastContact = info
      this.onObstacleContact.invoke(info)
    }
  }

  private smooth(x: number): number {
    const c = Math.max(0, Math.min(1, x))
    return c * c * (3 - 2 * c)
  }

  // ---------- input ----------
  private onTrigger(e: any) {
    const it = e.interactor
    const hand = this.handName(it)
    let p: vec3 | null = it.targetHitPosition
    if (!p && it.startPoint && it.direction) {
      const d = it.direction as vec3
      if (Math.abs(d.y) > 1e-4) {
        const s = (this.planeY - it.startPoint.y) / d.y
        if (s > 0) p = it.startPoint.add(d.uniformScale(s))
      }
    }
    if (!p) {
      return
    }
    this.handleTap(p, hand, 1)
  }

  /** @param normal out of the real surface that was tapped; null = a tap on the table plane */
  private handleTap(worldPos: vec3, hand: string, force: number, normal: vec3 | null = null): TapResult {
    const c = this.getPlaneCenter()
    const p = normal ? worldPos : new vec3(worldPos.x, this.planeY, worldPos.z)
    if (!normal && (Math.abs(p.x - c.x) > this.planeWidthCm / 2 || Math.abs(p.z - c.z) > this.planeDepthCm / 2)) {
      this.lastTapResult = { kind: "ignored", anchorId: -1, distanceCm: -1 }
      return this.lastTapResult
    }
    for (const o of normal ? [] : this.obstacles) {
      o.refresh()
      if (o.contains(p.x, p.z)) {
        // a tap on top of an obstacle does nothing (it is not a surface you can tap)
        this.lastTapResult = { kind: "ignored", anchorId: -1, distanceCm: -1 }
        return this.lastTapResult
      }
    }
    if (normal && this.realObjects && this.realObjects.isOnTop(p, this.objectMinHeightCm, MAX_TAP_BLOCKING_CM)) {
      this.lastTapResult = { kind: "ignored", anchorId: -1, distanceCm: -1 }
      return this.lastTapResult
    }
    this.tapCount++
    const onBeat = this.analysis.secondsSinceBeat() < this.beatLateSec
    if (onBeat) this.beatTapCount++
    // `force` (device only) scales the energy a little, like a piano key.
    const energy = this.tapEnergy(onBeat, force)

    // latest live anchor of this hand, and nearest live anchor of ANY hand
    const tol = this.anchorToleranceCm
    let mine: Anchor | null = null
    let nearest: Anchor | null = null
    let nearestD = 1e9
    for (const a of this.anchors) {
      if (a.stale || !a.normal !== !normal) continue
      if (normal && a.normal && normal.dot(a.normal) < SAME_SURFACE_DOT) continue // another surface
      if (a.hand === hand) mine = a
      const dd = this.tapDistance(p, a)
      if (dd < nearestD) {
        nearestD = dd
        nearest = a
      }
    }
    let target: Anchor | null = null
    let flat = 0
    if (mine) {
      flat = this.tapDistance(p, mine)
      if (flat <= tol) target = mine
    }
    // spacing rule: never create a new anchor within tolerance of ANY live anchor; treat as a hit on the nearest
    if (!target && nearest && nearestD <= tol) {
      target = nearest
      flat = nearestD
    }
    // a new anchor and its glow lie on whatever was tapped
    const glowAt = normal ? p.add(normal.uniformScale(SURFACE_LIFT_CM)) : p
    const glowShape = target ? target.vis.shape : normal ? this.shapeFor(normal) : "fan"
    const surface = target ? target.vis.surface : normal ? this.surfaceAt(p, normal, glowShape) : Surface.WORLD
    if (target) {
      target.lastTapT = this.t
      target.hits++
      this.hitCount++
      target.vis.pulseGlow(onBeat ? "hit" : "tap", this.tapStrength(force))
      if (!onBeat) this.earlyTaps.push({ t: this.t, anchor: target, force })
      this.exciteAnchor(target, energy, true)
      const res: TapResult = { kind: "hit", anchorId: target.id, distanceCm: flat }
      this.onAnchorHit.invoke(this.info(target))
      this.lastTapResult = res
      return res
    }
    // new anchor (the hand's previous anchor keeps rippling until it goes stale)
    const live = this.anchors.filter((a) => !a.stale)
    if (live.length >= this.maxAnchors) this.removeAnchor(live[0])
    const a = new Anchor()
    a.id = this.nextId++
    a.hand = hand
    a.pos = p
    a.lastTapT = this.t
    a.vis = new AnchorVisual(this.runtimeRoot, "Anchor" + a.id, this.stripTemplate, this.stripSpec, this.rungPool)
    a.normal = normal
    const offset = (this.directionOffsetDeg * Math.PI) / 180
    a.spot = surface.toSurface(p)
    a.vis.shape = glowShape
    a.vis.addGlow(this.vparams.glow, (this.stripTemplate.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mainMaterial)
    if (this.useStrips) a.vis.useStrips(this.vparams.strips, this.vparams.bokeh.material)
    if (normal && surface !== Surface.WORLD) {
      a.vis.setSurface(glowAt, surface)
      // forward on this surface (fan: away from the user; ring: up the wall), measured in the surface's coordinates
      const f = surface.directionToSurface(this.surfaceRotation(p, surface.normal, glowShape).multiplyVec3(new vec3(0, 0, 1)))
      a.vis.dirAngle = Math.atan2(f.x, f.z) + offset
    } else {
      // the table, or a level real surface: both use world coordinates
      a.vis.setPosition(normal ? p.add(vec3.up().uniformScale(SURFACE_LIFT_CM)) : p)
      // "away from the user": horizontal direction from the head/camera to the anchor (about -Z here)
      const head = this.userHead ? this.userHead.getTransform().getWorldPosition() : vec3.zero()
      let dx = p.x - head.x
      let dz = p.z - head.z
      if (dx * dx + dz * dz < 1) {
        dx = 0
        dz = -1
      }
      a.vis.dirAngle = Math.atan2(dx, dz) + offset
    }
    this.anchors.push(a)
    if (this.useScan) this.startScan(a)
    else if (normal && this.hitSession && this.useObjectProbe) this.startProbe(a)
    this.newAnchorCount++
    a.vis.pulseGlow(onBeat ? "hit" : "tap", this.tapStrength(force))
    if (!onBeat) this.earlyTaps.push({ t: this.t, anchor: a, force })
    this.exciteAnchor(a, energy, true)
    const result: TapResult = { kind: "new", anchorId: a.id, distanceCm: mine ? p.distance(mine.pos) : -1 }
    this.onAnchorCreated.invoke(this.info(a))
    this.lastTapResult = result
    return result
  }

  /** Start scanning how far a new anchor's waves can go. Its ripples leave at once and stop as places are found. */
  private startScan(a: Anchor) {
    if (this.hitSession && !this.useObjectProbe) return
    this.updateScanSettings()
    const vp = this.vparams
    const ring = a.vis.shape === "ring"
    const reach = vp.firstRadiusCm + (a.vis.rungCountFor(vp) - 1) * this.rungSpacingCm
    // a little wider than the fan itself, so its ends are covered
    const halfAngle = ring ? Math.PI : Math.atan2(Math.sin((this.sectorDeg * Math.PI) / 180), 0.7)
    // a ring scans all round, so it looks at twice as many places per frame to finish in about the same time
    const settings = ring ? this.ringScanSettings() : this.scanSettings
    a.scan = new SurfaceScan(this.samplerFor(a), a.spot, a.vis.dirAngle, halfAngle, reach, settings)
  }

  private ringScanSettings(): ScanSettings {
    const s = this.scanSettings
    // reads the shared settings live, with twice the places per frame
    return Object.create(s, { perFrame: { get: () => s.perFrame * 2 } }) as ScanSettings
  }

  private updateScanSettings() {
    const s = this.scanSettings
    s.stepCm = this.probeSpacingCm
    s.perFrame = this.probesPerFrame
    s.minHeightCm = this.objectMinHeightCm
    s.dropCm = this.edgeDropCm
    s.minSweepSec = this.sweepMinSec
    s.maxSweepSec = Math.max(this.sweepMinSec, this.sweepMaxSec)
    s.wrapCm = this.waveWrapCm
    s.featherCm = this.stopFeatherCm
    s.pastCm = this.stopPastCm
  }

  /** How the scan looks at a place: World Query on real surfaces, the obstacles on the table. */
  private samplerFor(a: Anchor): Sampler {
    if (this.hitSession) {
      const head = () => (this.userHead ? this.userHead.getTransform().getWorldPosition() : vec3.zero())
      // a camera looks along its -Z
      const view = () => (this.userHead ? this.userHead.getTransform().forward.uniformScale(-1) : vec3.forward().uniformScale(-1))
      return worldSampler(this.hitSession, a.vis.surface, head, view)
    }
    return (aim, done) => {
      const raised = this.obstacles.some((o) => o.contains(aim.x, aim.z))
      done(raised ? aim.add(new vec3(0, TABLE_OBSTACLE_HEIGHT_CM, 0)) : aim)
    }
  }

  /** Advance anchor a's scan and sweep line, and reshape its ripples when a stop is found. */
  private runScan(a: Anchor, dt: number, vp: VisualParams, audio: AudioFeed) {
    const scan = a.scan
    if (!scan) return
    if (!scan.done) {
      scan.step(dt)
    }
    if (scan.revision !== a.scanRevision) {
      a.scanRevision = scan.revision
      a.vis.reshape()
    }
    a.vis.drawSweep(dt, vp, scan, a.alpha, this.currentColor, audio, (x, z) => this.edgeFade(x, z))
  }

  /** Look for objects and edges round a new anchor on a real surface (runs over the next frames). */
  private startProbe(a: Anchor) {
    const vp = this.vparams
    const reach = vp.firstRadiusCm + (a.vis.rungCountFor(vp) - 1) * this.rungSpacingCm
    const ring = a.vis.shape === "ring"
    // a ring probes all round, so it tests twice as many places per frame to finish in about the same time
    const settings = { spacingCm: this.probeSpacingCm, perFrame: this.probesPerFrame * (ring ? 2 : 1), minHeightCm: this.objectMinHeightCm, dropCm: this.edgeDropCm }
    const head = () => (this.userHead ? this.userHead.getTransform().getWorldPosition() : vec3.zero())
    // a camera looks along its -Z
    const view = () => (this.userHead ? this.userHead.getTransform().forward.uniformScale(-1) : vec3.forward().uniformScale(-1))
    this.probes.push(new SurfaceProbe(this.hitSession as HitTestSession, a.id, a.vis.surface, a.spot, a.vis.dirAngle, ring ? 180 : this.sectorDeg, reach, settings, head, view))
  }

  private runProbes(dt: number) {
    const probe = this.probes[this.probes.length - 1] // the newest tap first; older ones carry on afterwards
    if (!probe) return
    probe.step(dt)
    if (!probe.due()) return
    if (probe.done) this.probes.pop()
    const a = this.anchors.filter((x) => x.id === probe.anchorId)[0]
    if (!a) return
    a.probe = probe
    const found = this.realObjects.add(probe)
    if (probe.dropCount !== probe.dropsApplied) {
      probe.dropsApplied = probe.dropCount
      this.vparams.geomVersion++ // edges shape the ripples: rebuild them
    }
    if (!probe.done && found === 0) return
  }

  /** Tap-to-anchor distance: along the table, or straight-line on real surfaces. */
  private tapDistance(p: vec3, a: Anchor): number {
    return a.normal ? p.distance(a.pos) : Math.sqrt((p.x - a.pos.x) ** 2 + (p.z - a.pos.z) ** 2)
  }

  // ---------- per-frame ----------
  private audioColor(dt: number): vec3 {
    const an = this.analysis
    const k = this.colourMode === "dominant" ? this.dominance : 1
    const wl = Math.pow(an.low, k)
    const wm = Math.pow(an.mid, k)
    const wh = Math.pow(an.high, k)
    const sum = wl + wm + wh
    if (sum < 1e-4) return this.smoothedColor // silence: hold the last colour
    let c = this.lowColor.uniformScale(wl / sum).add(this.midColor.uniformScale(wm / sum)).add(this.highColor.uniformScale(wh / sum))
    const g = c.x * 0.3 + c.y * 0.59 + c.z * 0.11 // push away from gray
    const cl = (v: number) => Math.max(0, Math.min(1, v))
    c = new vec3(cl(g + (c.x - g) * this.saturation), cl(g + (c.y - g) * this.saturation), cl(g + (c.z - g) * this.saturation))
    const t = Math.min(1, dt / Math.max(0.01, this.colourSmoothingSec))
    this.smoothedColor = this.smoothedColor.add(c.sub(this.smoothedColor).uniformScale(t))
    return this.smoothedColor
  }

  /** A tap or beat lights the anchor's fixed ladder with this energy (0..1); colour is captured now. */
  private exciteAnchor(a: Anchor, energy: number, fromTap: boolean = false) {
    a.lastReleaseT = this.t
    a.vis.excite(energy, this.vparams, this.currentColor, fromTap)
  }

  private update(dt: number) {
    if (!this.vparams) return
    this.t += dt
    this.earlyTaps = this.earlyTaps.filter((e) => this.t - e.t <= this.beatEarlySec)
    if (this.hitSession) {
      this.pollSurfaceTaps()
      this.realObjects.outlines = this.useWaveField // applies to objects fitted from now on
      this.runProbes(dt)
      this.found = this.realObjects.list.slice()
      this.obstacles = this.found.map((o) => o.shape)
    }
    const vp = this.vparams
    vp.spacingCm = this.rungSpacingCm
    vp.rungCount = this.computeRungCount()
    vp.maxRadiusCm = this.planeDepthCm
    vp.brightness = this.brightness
    vp.maxAlpha = this.maxRippleOpacity
    vp.glow = this.glowParams()
    vp.sectorDeg = this.sectorDeg
    vp.archCm = this.archCm
    vp.stripThicknessCm = this.stripThicknessCm
    vp.minReachRungs = this.minReachRungs
    vp.brightnessFalloff = this.brightnessFalloff
    vp.sweepDelaySec = this.sweepDelaySec
    vp.attackSec = this.attackSec
    vp.cooldownSec = this.cooldownSec
    vp.outerCoolFactor = this.outerCoolFactor
    vp.restLevel = this.restLevel
    vp.splashGain = this.splashGain
    vp.splashMaxAlpha = this.splashMaxOpacity
    vp.splashSec = this.splashSec
    vp.splashEnergyInfluence = this.splashEnergyInfluence
    const st = vp.strips
    st.enabled = this.useStrips
    st.footCm = this.stripFootCm
    st.minCrestCm = Math.min(this.crestMinCm, this.crestMaxCm)
    st.maxCrestCm = Math.max(this.crestMinCm, this.crestMaxCm)
    st.fanFalloff = this.fanCrestFalloff
    st.starFalloff = this.starCrestFalloff
    st.fanEndFade = this.fanEndFade
    st.fanEndHeight = this.fanEndHeight
    st.fanLeanDeg = this.fanLeanDeg
    st.fanTaper = this.fanTaperShape
    st.fanSwell = this.fanCentreSwell
    st.fanEndFoot = this.fanEndFoot
    st.fanStartWidth = this.fanStartWidth
    st.overlapGlow = this.overlapGlow
    st.overlapSwell = this.overlapSwell
    st.overlapWidthCm = this.overlapWidthCm
    st.starRungs = this.starRungs
    st.leanDeg = this.ringCrestLeanDeg
    st.starPoints = this.starPoints
    st.starDepth = this.starDepth
    st.starSharpness = this.starSharpness
    st.starTipFade = this.starTipFade
    st.starPushCm = this.starPushCm
    st.riseSec = this.crestRiseSec
    st.fallSec = this.crestFallSec
    st.travelDelaySec = this.blockTravelDelaySec
    st.neighbourBlend = this.neighbourBlend
    st.bandContrast = this.bandContrast
    st.hueShiftDeg = this.stripHueShiftDeg
    st.loudnessBoost = this.stripLoudnessBoost
    st.energySaturation = this.stripSaturation
    const fl = vp.filament
    fl.enabled = this.useFilament
    fl.widthCm = this.filamentWidthCm
    fl.whiten = this.filamentWhiten
    fl.brightness = this.filamentBrightness
    fl.crackleCm = this.crackleCm
    fl.crackleRate = this.crackleRate
    fl.crackleTips = this.crackleTips
    const ry = vp.rays
    ry.enabled = this.useTipRays
    ry.lengthCm = this.rayLengthCm
    ry.insetCm = this.rayInsetCm
    ry.widthCm = this.rayWidthCm
    ry.brightness = this.rayBrightness
    ry.whiten = this.rayWhiten
    ry.riseSec = this.rayRiseSec
    ry.fadeSec = this.rayFadeSec
    ry.beatEnergy = this.beatEnergyMin + (1 - this.beatEnergyMin) * this.rayBeatStrength
    const bo = vp.bokeh
    bo.enabled = this.useBokeh
    bo.countMin = this.bokehCountMin
    bo.countMax = this.bokehCountMax
    bo.sizeMinCm = this.bokehSizeMinCm
    bo.sizeMaxCm = this.bokehSizeMaxCm
    bo.lifeMinSec = this.bokehLifeMinSec
    bo.lifeMaxSec = this.bokehLifeMaxSec
    bo.speedMinCm = this.bokehSpeedMinCm
    bo.speedMaxCm = this.bokehSpeedMaxCm
    bo.liftMaxCm = this.bokehLiftMaxCm
    bo.sinkCm = this.bokehSinkCm
    bo.swayCm = this.bokehSwayCm
    bo.swaySec = this.bokehSwaySec
    bo.audioSwell = this.bokehAudioSwell
    bo.brightness = this.bokehBrightness
    bo.whiten = this.bokehWhiten
    bo.lowColor = this.lowColor
    bo.midColor = this.midColor
    bo.highColor = this.highColor
    for (const o of this.obstacles) o.refresh()
    this.updateGeomVersion(vp)
    this.currentColor = this.audioColor(dt)
    const an = this.analysis
    const audio = this.audioFeed
    audio.level = an.level
    audio.low = an.low
    audio.mid = an.mid
    audio.high = an.high
    audio.beatPulse = an.beatPulse
    for (let b = 0; b < an.numMel; b++) audio.bands[b] = an.bands[b]

    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i]
      if (!a.stale && this.t - a.lastTapT > this.staleTimeSec) {
        a.stale = true
        this.staleCount++
        this.onAnchorStale.invoke(this.info(a))
      }
      if (a.stale) {
        a.alpha -= dt / this.fadeSec
        if (a.alpha <= 0) {
          this.removeAnchor(a)
          continue
        }
      }
      // the obstacles this anchor can meet: all the table's, or those on its own real surface
      this.drawing = a
      // the lit strips of the other anchors on this surface: where they cross this anchor's, the light and crests rise
      a.vis.meetOthers = []
      for (const o of this.anchors) {
        if (o !== a && o.vis.surface === a.vis.surface) for (const line of o.vis.meetLines()) a.vis.meetOthers.push(line)
      }
      // a scanned anchor takes everything from its scan instead
      this.active = a.scan ? [] : !this.hitSession ? this.obstacles : this.realObjects.on(a.vis.surface, a.spot.y).map((o) => o.shape)
      this.updateField(a, vp)
      this.runScan(a, dt, vp, audio)
      // no tap and no beat: nothing re-lights the ladder, so it cools down on its own (outer rungs first)
      a.vis.update(dt, vp, a.alpha, audio, this.currentColor)
      this.checkContacts(a)
    }
  }

  /**
   * Rung ribbons, block layouts and crash reach are cached (they never move). Bump the version when anything that shapes them
   * changes. A new setting that feeds spatialFactor, splashAt, rimAt or the arch must be added to this list.
   */
  private updateGeomVersion(vp: VisualParams) {
    let key = [
      vp.spacingCm,
      vp.maxRadiusCm,
      this.planeWidthCm,
      this.planeDepthCm,
      vp.sectorDeg,
      vp.archCm,
      vp.stripThicknessCm,
      this.planeEdgeFeatherCm,
      this.obstacleRunUpCm,
      this.stopFeatherCm,
      this.stopPastCm,
      this.shadowWiden,
      this.shadowFeatherCm,
      this.splashWidthCm,
      this.waveWrapCm,
      this.useWaveField,
      this.waveBend,
      this.waveShadowCm,
      this.waveShadowFloor,
      vp.strips.footCm,
      vp.strips.starPoints,
      vp.strips.starDepth,
      vp.strips.starSharpness,
      vp.strips.starTipFade,
      vp.strips.starRungs,
      vp.strips.starPushCm,
      vp.strips.starFalloff,
      vp.strips.fanEndFade,
      vp.strips.fanEndHeight,
      vp.strips.fanLeanDeg,
      vp.strips.leanDeg,
      vp.strips.fanTaper,
      vp.strips.fanEndFoot,
      vp.strips.fanStartWidth,
    ].join(",")
    for (const o of this.obstacles) key += "," + o.revision
    if (this.realObjects) key += "," + this.realObjects.version
    if (key === this.geomKey) return
    this.geomKey = key
    vp.geomVersion++
  }

  private removeAnchor(a: Anchor) {
    a.vis.destroy()
    this.probes = this.probes.filter((p) => p.anchorId !== a.id)
    this.realObjects.release(a.id)
    const i = this.anchors.indexOf(a)
    if (i >= 0) this.anchors.splice(i, 1)
  }

  private info(a: Anchor): AnchorInfo {
    return {
      id: a.id,
      hand: a.hand,
      x: a.pos.x,
      y: a.pos.y,
      z: a.pos.z,
      stale: a.stale,
      secondsSinceTap: this.t - a.lastTapT,
      hits: a.hits,
      alpha: a.alpha,
      shape: a.vis.shape,
    }
  }

}
