---
status: approved
---

# Design brief: Tippity Tap (formerly Specs Ripples)

<!-- Filled in by plan-lens from the learner's interview. Values the learner didn't choose are marked (default). -->

## The one spatial moment
Someone sits at a desk, a café table, a bus seat or their kitchen table, listening to music, and taps along on the surface in front of them. Each tap sets a soft glowing anchor, and audio-reactive ripples fan out from it horizontally, away from the user, like rungs of a ladder the music travels through. It should feel like hitting the High Striker at a carnival, tapping a still pond, and playing a light-up game from the 1990s, like a pressure-sensitive piano key.

## Why it belongs on glasses
- Uses: draws in the world (ripples sit on real surfaces: desk, table, knees, a wall as you walk past); leaves your body free (eyes up, hands tapping, no phone in hand).
- Why it's better than the phone or laptop version: the music visibly moves through the surface you're touching, at real scale, wherever you are. No screen, no UI, just tapping.

## Product or overlay
- Type: product. The ripples are the experience.
- What the real version would sense: any real surface found by World Query; the real microphone as the audio source; later, real obstacles (mug, box) rising more than 1 to 2 cm above the surface.
- Stand-in for the preview (this version):
  - One imaginary horizontal plane at table height with a slight outline, sized to fit the Specs field of view (default: about 80 cm wide by 50 cm deep, about 70 to 90 cm in front of the user, just below eye level, at table height). Keep it obvious in the scene.
  - Audio: two short looped mp3 tracks in `Assets/Audio/` (`HHD_LoveAndLoss_Mix_01.mp3`, `HHD_Room_Mix_01.mp3`) stand in for the microphone. Microphone input is built too, but the preview may not support it, so the mp3s must always work.
  - Test obstacles (a circle and a rectangle on the plane) stand in for real objects. The wave crashing against them is in progress (2026-11-26): see `obstacle-3d-notes.md`.
  - Vertical surfaces and the fuller virtual scene were deferred. Real surfaces, including walls, were added on 2026-11-26 (see the update below).

## Update 2026-11-26: real surfaces
- World Query does work in the preview. Ripples can now be tapped onto real surfaces in the preview room. Details and commit status: `real-surfaces-notes.md`.
- Learner's decision: vertical and mostly vertical surfaces get rings; horizontal and mostly horizontal surfaces get fans.
- The imaginary plane and obstacles are still available by turning Use Real Surfaces off.
- This replaces the notes elsewhere in this brief that defer vertical surfaces or say World Query can't be used in the preview. Curved-surface wrapping is still not built.
- Update 2026-11-27: real-object and edge detection is built (preview only, not confirmed on a real object in a preview room). A scan-and-sweep replacement for it, which also turns off the crash, is committed but not fully checked. This replaces the notes elsewhere in this brief that say real obstacles are deferred or can't be recognised.

## Where things live
- Where the user is looking during the main task: down and ahead at the surface they are tapping, with ripples travelling horizontally away from them so they use the narrow view (about 37° tall by 32° wide).
- Imaginary plane: table height, arm's length, outlined slightly (see above).
- Tap glow: a soft glowing ring just outside the tapped location. It pulses brighter when in sync with a beat.
- Anchor: set on the surface where the first tap lands, one per hand per surface.
- Ripples: slightly arched, fanning out a bit, forming a ladder of rungs. Mostly 2D, with a slight 3D wave in the first few ripples out.
- Nothing is attached to the user's head or view. Everything stays put in the world (cybersickness).

## Hands and input
- Poke / tap on the surface (mouse click in the preview). No UI buttons at all.
- Taps can come from one finger, two fingers, or the whole hand. In the real version, momentum decides how forceful the tap is, and harder, faster taps are slightly brighter. This is built in but feel unproven, because a mouse click always lands with the same force.
- Anchor rules (same for both hands):
  - Each hand has at most one anchor per surface.
  - A tap within a tolerance of the existing anchor is a "hit" on that anchor. It feeds the ripple ladder and does not create a new anchor or overwrite the ripples. The tolerance is an inspector slider (default: 8 cm).
  - A tap far outside the tolerance with that hand creates a new anchor, as if the user changed seat.
  - Anchors go stale fairly quickly without tapping (default: 10 seconds, also an inspector value).
  - A slight glow and pulse on the first rung when the anchor is hit: to be decided later.
- Voice: none.

## When things show
- Tap glow and ripples: appear on a tap and respond to the audio while the anchor is live. They fade out when the anchor goes stale.
- The outline of the plane: always visible in the preview as a stand-in, to be removed for real surfaces.
- If something needs attention out of view: none.

## Done criteria
Each one can be checked in Lens Studio's preview, using one mouse as one hand.
1. Clicking the imaginary plane while a fallback track plays sets an anchor, and glowing ripples fan out horizontally from it. Their brightness, colour and intensity change with the audio analysis.
2. Each tap makes a satisfying soft glow ring around the tapped spot, with an extra pulse when it lands on a beat.
3. Clicking again within the tolerance of the anchor (set by the inspector slider) does not create a new anchor or overwrite the ripples. Clicking far away creates a new anchor. Leaving it untouched makes the anchor go stale and fade.
4. Ripples from two anchors that overlap interfere with each other in natural, fun ways. In the preview, one mouse sets anchors one at a time, so this is checked with two anchors placed one after the other.
5. Stretch goal: a slight vertical audio-analysis visualisation is visible in the waves.

## Out of scope
- Real obstacles (mug, box) and rising bubbles (about 40 cm fade-out). Deferred. The crash against the test obstacles is now in scope (in progress).
- The fuller virtual scene (knees and the like). Surfaces and walls in the preview room are now in (2026-11-26).
- Any UI buttons or menus.
- Recording, identifying or following people.

## Risks and open questions
- Hand momentum, force-based brightness and one-, two-finger or whole-hand taps can't be tried with a mouse. Built in, feel unproven.
- Two hands can't be shown in the preview because one mouse is one hand. The second hand is built identically, but the demo is checked with one hand and counts as feel unproven.
- The microphone may not work in the preview, so the mp3 fallbacks must always work.
- Real obstacles can't yet be recognised. Real surfaces from World Query work in the preview (2026-11-26); a single hit test can miss, so each tap runs several. Device behaviour is unknown.
- To decide later: the glow and pulse on the first rung; what the virtual scene contains.
- Performance, comfort, avoiding cybersickness, wonder, magic and ease of use are design rules for the whole build, not extras.

## Creative control (hard rules for CLAD)
- The learner makes all creative and aesthetic decisions.
- Do not write any shader or create any mesh without first going over every detail with the learner and getting their explicit sign-off.
- The learner builds shaders themselves, alone or following clear step-by-step node-graph recipes that use the exact node and attribute names as they appear in Lens Studio. When a shader is needed, give that recipe and do not write the shader.
- Include optimisation, comfort, no cybersickness, wonder, magic and ease of use as built-in design rules from the start, with no UI buttons.

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Use WASD to move, Q and E to go down and up, and right-drag (or hold Shift) to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources
