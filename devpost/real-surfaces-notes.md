# Real surfaces: session notes (2026-11-26)

> **Status (2026-11-27):** on branch `real-surfaces`, surfaces, real objects, edges, the wave field, the reach limit and walls are committed (`46acc09`, `6ca28d8`). Scan and sweep is committed (`142972e` first scan module, then the code that uses it) but not fully checked. The branch had not been pushed to GitHub when this was written.
> `Use Scan` is on in the scene, so parts of the sections below describe behaviour that applies only with it off. See "Scan and sweep".
>
> LEAF run of 2026-11-26 (after the object work) in table mode: 20 of 27 passed, including the new `real-object-on-level-surface`. The 7 failing ones are the same as before and expect older behaviour or settings: `c1-tap-sets-anchor-and-rungs` and `rung-release-on-beat-and-hit` (one rung per tap), `c1-audio-source-is-file` (source is now `room`), `c3-spacing-5-to-11-cm-is-hit` (tolerance 12), `c3-spacing-invariant` (a tap was ignored), `rung-alpha-fade-in-and-cap`, `c2-beat-tap-increments` (glow growth per sample).

## Goal
Walk through a room, tap different things, and watch the music make ripples. Only the Lens Studio preview and a mouse are available (no device).

## Learner's decisions
- Vertical and mostly vertical surfaces get **rings**. Horizontal and mostly horizontal surfaces get **fans**.
- Ladder size: leave as is for now.
- 10 s stale time and 4 anchors: keep.

## Stages
| Stage | What | Status |
|---|---|---|
| 0 | Test whether World Query works in the preview | Done. It works in Interactive Preview ("Sunlit Room") with mouse clicks, on floor, tables, walls and a curved lamp. |
| 1 | Ripples lying flat on any surface, fan or ring | Done, checked in preview. |
| 2 | Ripples that follow curved surfaces (several hit tests per anchor) | Not built. |
| 3 | Real objects on level surfaces behave like the table obstacles; ripples stop at edges | Built 2026-11-26. Simulated room only; see below. |

## How it works now
- `Use Real Surfaces` (on): World Query takes the taps. The virtual table, its outline and the virtual obstacles are hidden. Objects found on real surfaces are used instead. If World Query fails to start, the table mode is used.
- `Use Real Surfaces` (off): the old table mode. Needed for the LEAF tests. The switch is read when the Lens starts.
- `Ring Angle` (45): surfaces tilted this much or more from flat get rings. Ceilings count as flat. 45 was chosen by CLAD, not by the learner. Slider 20 to 70.
- A second tap counts as a hit only on a surface facing a similar way (within about 45 degrees) and within the anchor tolerance.
- Code: `RipplesMain.ts` (taps, surface frame, shape choice), `RipplesAnchorVisual.ts` (ring geometry), `RipplesBlocks.ts` (blocks round the ring).

## Real objects and edges
- Code: `RipplesSurfaceProbe.ts`. After a new anchor on a surface within 10 degrees of level, hit tests are aimed from the head over the ripple area, 5 cm apart, 8 per frame. Takes about 1 to 2 s.
- A point 1.5 cm or more above the surface is an object (up to 60 cm high). A point 3 cm or more below is an edge: ripples fade there and do not come back. No result changes nothing.
- Each object gets a rough circle or rectangle and then uses the same code as the table obstacles: run-up, shadow, splash, crash, rung and block clearance. Taps on an object are ignored if it is 25 cm or smaller.
- At most 6 objects. They are removed with their anchor.
- Inspector group "Real objects": on/off, spacing, probes per frame, minimum height, edge drop.
- Not covered: walls and slopes; objects within 8 cm of the tap; a large or irregular raised area whose rough shape covers the tap point is dropped (seen once in the preview: a raised area about 86 cm wide).
- Not confirmed: a real object in a preview room. The preview room's table has nothing small on it. Some raised areas the probe saw in the preview were rejected, and it is not known whether that was correct.

## Scan and sweep (2026-11-27, committed)
Written from the code. Preview check results are listed at the end of this section.
- Switch: `Use Scan` (on by default and in the scene). Applies to new anchors. It replaces the object probe, wave field, strip shadow and crash. The crash is off in table mode too.
- `RipplesScan.ts`: spokes about 12 degrees apart go out from the anchor, starting 8 cm from it. The first obstacle (raised) or edge (low) on a spoke sets how far ripples go that way. A second blocked place beside it is needed, so one noisy hit does nothing. No result counts as open.
- Real surfaces use World Query hit tests aimed from the head. Table mode reads the test obstacles instead.
- A new anchor's ripples wait for the scan, then leave on the next beat, or after 0.5 s at most.
- A sweep line (`drawSweep()` in `RipplesAnchorVisual.ts`) grows with the scan, stays where it meets something (brighter on an obstacle, dimmer on an edge) and fades when done.
- Waves fade over Obstacle Run-up past a stop. Beside an obstacle some spills into the blocked side (Wave Wrap). Nothing spills past an edge.
- Sliders (group "Scan and sweep"): Wave Wrap cm (3), Sweep Min seconds (0.6), Sweep Max seconds (1.5). Probe Spacing, Probes Per Frame, Object Min Height, Edge Drop and Obstacle Run-up still apply.
- With real surfaces on, turning `Use Object Probe` off also turns the scan off.
- Learner's approval not recorded: the sweep line (a new ribbon mesh using the rung material setup), its width, opacity and fade values (`SWEEP_*` constants), and the slider defaults.
- Checked 2026-11-27 (compile passed; headless Interactive Preview, Sunlit Room, one tap each):
  - Level surface (cabinet top below a leaning frame): scan 0.99 s, 125 places, 7 of 10 spokes stopped (29 to 38 cm). Sweep line faint and broken on the light wood.
  - Wall beside the frame: scan 1.12 s, 365 places, 10 of 30 spokes stopped (17 to 35 cm). Sweep ring caught at the frame; ripples stopped at it.
  - Both launches came about 0.5 s after the scan (the fallback). A short empty gap shows between the sweep fading and the ripples starting.
- Not checked: edges (drops), launch on a beat, table mode, slopes, LEAF tests, frame rate, device.

## Audio loop fix (2026-11-27)
- Seen: audio samples stopped, the restart of the Room loop threw `AudioTrack is empty`, and no further retry ran, so ripples got no more beats until the preview was reloaded. Possible cause, not confirmed: the external drive was unreachable around then.
- Fix (`RipplesAudioAnalysis.ts`, `playLoop()`): a failed start is caught, logged and retried about every 1.5 s.
- Checked in preview with a simulated failure. Not checked with a real drive dropout.

## Wave field (2026-11-27, committed in 46acc09; off when Use Scan is on)
- Switch: `Use Wave Field` (off by default). Off = the behaviour described above.
- `RipplesWaveField.ts`: per anchor, a 2 cm grid of shortest travel distances round obstacles. Rungs and blocks hang back where the way round is longer, and dim there. Replaces the strip shadow.
- `RipplesOutline.ts`: with the switch on, real objects keep the outline of their raised hits instead of a circle or rectangle. Objects already found keep their old shape.
- Sliders: Wave Bend (1), Wave Shadow cm (2), Wave Shadow Floor (0.15). These defaults were chosen by CLAD and need the learner's approval.
- Checked in preview: table mode (circle and rectangle bend and shadow); a simulated L-shaped object on real-surface code (outline and crash follow it).
- Not checked: real World Query hits, several anchors on real objects, walls and slopes (not covered), LEAF tests (plugin was not available), device.
- Cost: building one anchor's field took about 29 ms in preview with one object. It rebuilds when obstacles or shape settings change.

## Visual choices that need the learner's approval
No shader was changed. These change how the existing ribbon mesh and blocks are laid out:
- A ring is the existing rung ribbon bent into a full circle, with 48 segments (fans use 24).
- The ribbon's UV runs 0.2 to 0.7 and back round the ring, so the shader's end fade leaves no gap.
- Ripples sit 0.4 cm above the surface.
- On walls, the low-frequency bands are at the top of the ring.
- With Blocks Per Rung at 8, rings look octagonal. A higher value would make them rounder.

## Preview quirk: missed taps
A single World Query `hitTest` along the mouse ray often returned nothing on floors and tables seen from above. Whether it hit depended on where the tested stretch started and ended, and on a 0.5 cm sideways nudge of its start. Hits that did come back agreed with each other.
- Fix: `castAtSurfaces()` runs 24 variants per tap and uses the nearest hit.
- After the fix, 12 of 12 floor and table taps registered.
- Not known: whether the device behaves the same way. Performance cost not measured.

## Checked in preview
- Fan: coffee table and the area around it. A repeat tap on the same spot counted as a hit.
- Ring: door wall, back wall, curved lamp (the ring lies flat against the tapped point).
- LEAF, table mode: `c4-two-anchor-interference` and `real-hand-pinch-on-plane` passed.
- LEAF, table mode: `c3-hit-within-tolerance` failed (expects tolerance 12, scene has 7.5).
- LEAF, table mode: `c3-far-tap-new-anchor` failed (its first tap landed on an obstacle and was ignored).

## Not checked
- Sloped surfaces and ceilings.
- Real objects with real World Query results (only the simulated table and mug).
- Frame rate.
- Anything on a device.

## Reach limit and close-range detection (2026-11-27, committed in 6ca28d8)
- Learner's constraint: only surfaces a hand can reach will be tapped.
- Built: `Max Tap Reach` slider (cm from the head, default 90), real surfaces only. Checked in preview: a tap at 71 cm made an anchor; one at 324 cm was ignored.
- No new shader is needed for stopping ripples or the crash.
- Compared World Mesh raycasts with World Query hit tests aimed from the head, 65 to 90 cm away (speaker, wall beside a leaning frame, turntable, flat coffee table).
- Hit tests: flat surfaces read flat and object edges were sharp. They return nothing outside the view or behind objects.
- World Mesh: found the speaker, but showed false bumps and dips on flat surfaces (about 1 to 5 cm) and blurred the turntable and wall. **Decision proposed: use hit tests, not World Mesh.** Learner has not confirmed.
- Preview only. Real depth on a device is likely noisier; not measured.
- Next: extend the hit-test probe, obstacles and crash to walls and slopes (each surface's own frame).

## Walls and slopes (2026-11-27, committed in 6ca28d8)
- Learner approved going ahead with walls. No shader changed; no new kind of mesh (the existing crash blocks are now one mesh per surface).
- `RipplesSurface.ts`: each surface has its own coordinates (along it, and height out of it). Probe, obstacles, wave field and crash do their maths in these. Level surfaces and the table use world coordinates, as before.
- Surfaces within 10 degrees of vertical are treated as exactly vertical. Taps on the same plane (within 3 cm) share objects and crash.
- Rings probe a full circle, with twice the probes per frame. Crash blocks rise straight out of the wall.
- Missed probe points are retried only within 30 degrees of the view direction (applies to level surfaces too). 30 was chosen by CLAD.
- This replaces "Not covered: walls and slopes" above.
- Checked in preview: wall beside the leaning frame (rings stop at the frame, crash along its edge); two anchors on one wall; speaker cabinet top (2 objects, crash seen at one); table plane (crash on the test obstacles).
- Results appear while the search runs (learner approved 2026-11-27): first at about 0.5 s, then at widening intervals (the wait doubles each time), and at the finish. The newest tap is searched first; older searches carry on afterwards.
- Search time in preview: about 4 to 5.5 s per anchor. An interrupted older search finishes later (about 8 s in the last run).
- An object's outline can visibly grow or shift as more of it is found.
- Hitches: each update rebuilds the ripples and takes noticeable time. With two anchors on one wall it measured about 500 to 870 ms before optimisation. After skipping repeat points, caching outline distances, dropping redundant outline lines and skipping empty places when tracing, it measured about 150 to 290 ms early in a search and up to about 700 ms later. The widening intervals (fewer rebuilds) came after these measurements. Spreading a rebuild over several frames is not built.
- Not rechecked after the outline changes: table mode, the simulated L-shaped object.
- Not checked: slopes, ceilings, LEAF tests (LEAF plugin not installed), frame rate, device.
- Risk: on a device a slightly wrong wall normal could read as false objects or edges further from the tap.

## Older next steps
1. Walk round the room in Interactive Preview and judge the fans, rings, objects and edges. Decide on the visual choices above, Ring Angle and Blocks Per Rung.
2. Finish checking scan and sweep in preview (edges, launch on a beat, table mode), then push the branch.
3. Decide whether to update or retire the 7 old failing LEAF tests.
4. Decide whether stage 2 (curved surfaces) fits before the 2026-12-02 finish date.
5. If a device becomes available: check object detection and frame rate there.

## Step 1: instant response, beat timing, travel (2026-11-28, committed)
- Learner tried it: the beats and timing work well.
Replaces the lines above that say a new anchor's ripples wait for the scan and leave on the next beat.
- Ripples leave on the tap. The scan runs alongside, and ripples reshape when it finds a stop.
- Beat timing: a tap up to Beat Window Late (0.15 s) after a beat is on the beat. A tap up to Beat Window Early (0.12 s) before one responds as a light tap, then is boosted when the beat arrives. No beat prediction. Both sliders' defaults need the learner's approval.
- A beat no longer restarts a rung that is waiting or still rising.
- Scene values: Attack 0.41 → 0.1 s, Sweep Delay 0.06 → 0.09 s, Cooldown 5.7 → 1.8 s.
- Checked in headless preview (one wall ring, temporary probe, since removed): rungs lit about 0.1 s after the tap, travelled outward in order, and two early taps were boosted.
- Not checked: how it looks, a level surface, table mode, LEAF tests (plugin not installed), frame rate, device.

## Wave strips (2026-11-28, committed)
- Learner approved: one strip per rung (flat foot, audio-height crest on the leading edge), upright on fans, leaning outward on walls; walls show soft 8-point stars, 25% deep, one band per point, lowest at the top, clockwise.
- Code: `RipplesStrips.ts` (one mesh per anchor), switch `Use Strips` (off by default, applies to new anchors), group "Wave strips". Shader recipe: `wave-strips-shader-recipe.md`.
- Slider defaults chosen by Claude, awaiting approval: foot 2.5 cm, crest 0.3 to 4 cm, falloff 0.85, lean 45 degrees.
- One draw per anchor instead of up to 15, but more vertices are written per frame (750 per fan, 1470 per star, against up to 800 for blocks). Frame rate not measured.
- Checked in headless preview with the stand-in material (temporary probe, since removed): a wall star next to the frame, and a floating fan with the scan off.
- Not built yet: the crest rising at obstacles (strips fade there as before), resizing to the view.
- Not checked: the learner's shader, a real tabletop, table mode, LEAF tests, device.

### Where the 2026-11-28 session ended
- Step 1 is committed. The wave strips were committed later with auto range. The saved scene at that commit has Use Strips off and Audio Source set to Microphone.
- Next (Nov 29): learner tries Use Strips on a wall and a table, approves the slider defaults, builds the shader from `wave-strips-shader-recipe.md`.
- Decision due end of Nov 29: if strips do not look right, add the obstacle rise to the current blocks on Nov 30 instead.
- Open from step 1: the Room track can go about 3 s without a detected beat (try cooldown 2.5 to 3 s); check whether the sweep line helps or clutters; consider segmented crests later.

## Bolder strips and fan-like stars (2026-11-28)
Replaces the star band layout, star depth and point count, blend mode and slider defaults described above.
- Learner approved: premultiplied alpha with outer strips drawn first; fade `1 - x²`; crest holds its height and sinks only when the rung is below 0.4 of its peak; Brightness 1, Max Ripple Opacity 0.85, Brightness Falloff 0.85, Crest Max 6, Crest Falloff 0.8. Material Foot Amount 0.8 and Base Brightness 0.75 are for the learner to set.
- Learner approved: stars are a fan wrapped round (low bands top, high bottom, mirrored), outline pushes out with the audio (new slider Star Push, 2.5 cm), Star Depth 0.1, Star Points 5 (slider 3 to 12 for trying others).
- 0.4 sink point chosen by Claude.
- Checked: compile; one headless preview capture showed a five-point star on the wall next to the frame. Not checked: fans, motion, other point counts, comfort, frame rate, device.

## Matching fan and star size (2026-11-28)
- Learner approved: Star Rungs 8 (about 63 cm across, calculated), Fan End Fade 0.18, Fan Crest Falloff 0.88, Star Crest Falloff 0.8. These replace Crest Falloff. The scan and object probe of a star now reach only as far as its rungs.

- Learner then tuned in the editor and asked to commit: Star Rungs 5, Star Depth 0.21, Star Push 0, Fan Crest Falloff 0.81, Star Crest Falloff 0.73, Fan End Fade 0.18, audio source Microphone. These are the saved values.

## Auto range (2026-11-28, committed)
- Learner approved: the bands adjust themselves, with nothing for the user to set. Noise and talking are not filtered for now.
- `RipplesAutoRange.ts`, built to the learner's TouchDesigner design (Trail CHOP, Math CHOP range, minimum gap, actual level): each band is remapped between its own quiet and loud levels of the last 8 s (5th and 95th percentile, 1.5 dB headroom, soft top, at least 10 dB apart), then multiplied by one shared ceiling, 0.5 to 1, from the 95th percentile of the overall level (-42 to -20 dB, about 1.5 s glide). Half of a moving floor per band (drops at once, rises over 0.6 s) is subtracted and the rest rescaled, and lows fall at rate 10 per second, highs 22; both added after the learner found the strips went flat after about 8 s, chosen by replaying a recording of their two microphone songs. It replaces two earlier versions with average-loudness strength; the measurements below are from the first of those.
- Switch: `Auto Range` on RipplesAudio (on by default). Off = Band Floor and Band Gain as before. Beat detection is unchanged. Blocks and crash read the same bands.
- Measured in headless preview (mp3): between 10th and 90th percentile the bands moved 0.51 to 0.66 on Room and 0.72 to 0.90 on Love and Loss; nothing was above 0.97. Strength was about full on both.
- Microphone before the change: raw bands clipped at the top on the low bands; levels differed by song; mic beats were about 6 in 80 s on one song and 54 in 100 s on another, and room noise or talking also fired beats.
- The learner tried the final version on the microphone and said it looks good.
- Not checked: a quiet song measured from across the room, mp3 tracks with the final settings, crash, frame rate, device.
- Proposed, not built: a second beat method for the microphone; strip movement changes (crest height held while fading, fan end fade, dips between bands, outward edge push, beat jump, peak caps).

