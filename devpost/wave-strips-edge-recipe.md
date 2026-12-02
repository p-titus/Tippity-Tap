# Wave Strips shader: soft leading edge (changes to your WaveStrips graph)

Status: for you to build. Claude has not edited any shader. Default values are proposals for you to tune.
Written against the WaveStrips graph as saved on 2026-11-30. Node and input names are as listed in this Lens Studio
install. If one differs on screen, trust the screen.

**Before you start:** duplicate **WaveStrips** (graph and material) in the Asset Browser, or commit, so you can go back.

## What it draws
- A bright edge at the top of the crest, fading to nothing over a few screen pixels on its outer side.
- A glow that falls away from the edge, continuing faintly through the foot towards the anchor.
- The edge is stronger where the audio is louder.

## Names used below

| Name | Where it comes from in your graph |
|---|---|
| **ACROSS** | Surface UV Coord (Index 0) → Split Vector, 1st output |
| **RAW HEIGHT** | the **Multiply** by 2 that follows the **Subtract** 0.5 (before the Clamp) |
| **HEIGHT** | the **Clamp** after that Multiply |
| **LOUD** | the **Pow** (AUDIO, `brightnessCurve`) |
| **FADE** | Surface Color → Swizzle `a` |

## Step 1: parameters
**Float Parameter** nodes, **Group** `Wave Strips`, with **Enable Min** and **Enable Max** ticked.

| Title | Script Name | Default | Min | Max | New? |
|---|---|---|---|---|---|
| Feather Pixels | `featherPx` | 2.5 | 1 | 6 | new |
| Core Pixels | `minCorePx` | 3 | 1 | 10 | new |
| Tail Amount | `tailAmount` | 0.45 | 0 | 1 | new |
| Tail Curve | `tailCurve` | 2 | 0.5 | 5 | new |
| Edge Rest | `edgeRest` | 0.35 | 0 | 1 | new |
| Rim Width | `rimWidth` | 0.3 | 0.02 | **0.5** | change Max, set value |
| Rim Brightness | `rimBright` | 1.0 | 0 | 1 | set value |

## Step 2: build the edge
**CAPITALS** name a node's output. A number means: type it into that input and leave it unconnected.

| Step | Node | Connect | Result |
|---|---|---|---|
| 1 | **FWidth** | A = RAW HEIGHT | PIXEL (how much height one screen pixel covers) |
| 2 | **Multiply** | A = PIXEL, B = `featherPx` | FEATHER RAW |
| 3 | **Clamp** | A = FEATHER RAW, Min = 0.001, Max = 0.4 | FEATHER |
| 4 | **Multiply** | A = PIXEL, B = `minCorePx` | CORE MIN |
| 5 | **Max** | A = `rimWidth`, B = CORE MIN | CORE WIDE |
| 6 | **Min** | A = CORE WIDE, B = 0.5 | CORE |
| 7 | **One Minus** | A = FEATHER | EDGE AT |
| 8 | **Subtract** | A = EDGE AT, B = CORE | GLOW START |
| 9 | **Smoothstep** | A = GLOW START, B = EDGE AT, Ratio = HEIGHT | GLOW |
| 10 | **Smoothstep** | A = EDGE AT, B = 1.0, Ratio = HEIGHT | OUTSIDE |
| 11 | **One Minus** | A = OUTSIDE | OUTER |

## Step 3: tail, audio and coverage

| Step | Node | Connect | Result |
|---|---|---|---|
| 12 | **Pow** | A = ACROSS, Exponent = `tailCurve` | TAIL CURVE |
| 13 | **Multiply** | A = TAIL CURVE, B = `tailAmount` | TAIL |
| 14 | **Mix** | A = `edgeRest`, B = 1.0, Ratio = LOUD | EDGE LEVEL |
| 15 | **Multiply** | A = GLOW, B = `rimBright` | EDGE SHAPE |
| 16 | **Multiply** | A = EDGE SHAPE, B = EDGE LEVEL | EDGE |
| 17 | **Max** | A = TAIL, B = EDGE | PROFILE |
| 18 | **Multiply** | A = PROFILE, B = OUTER | COVERAGE |

## Step 4: reconnect

| Step | Node | Change |
|---|---|---|
| 19 | the **Multiply** with A = FADE (it feeds the output's alpha) | B = COVERAGE |
| 20 | the **Multiply** with A = the `beatPulse` x `beatBoost` result | change **B** to GLOW |

## Step 5: delete the old shape

| Delete | Which one |
|---|---|
| **Smoothstep** | A = `rimHeight`, B = 1.0 |
| **One Minus** | the one after it (TOP FADE) |
| **Subtract** | HEIGHT minus `rimHeight` |
| **Abs** | after that Subtract |
| **Smoothstep** | A = 0, B = `rimWidth` (replaced by steps 5 to 9) |
| **One Minus** | the one after it (LINE) |
| **Multiply** | LINE x `rimBright` |
| **Add** | soft shape + glow line |
| **Clamp** | after that Add |
| **Multiply** | body x TOP FADE |
| **Mix** | foot / body, Ratio from the 0.49 to 0.51 Smoothstep |
| **Smoothstep** | A = 0.49, B = 0.51 |
| **Mix** | A = `baseBright`, B = 1.0 |
| **Multiply** | foot Smoothstep x `footAmount` |
| **Smoothstep** | A = 0, B = 0.5, Ratio = ACROSS |
| parameters | `rimHeight`, `baseBright`, `footAmount` |

Optional tidy-up (already unused): `gradientStart`, `gradientEnd` and their **Smoothstep**.

Keep: HEIGHT, the colour steps, Surface Color, `brightnessCurve` and its Pow, the min / max brightness Mix, and the
beat flash nodes. **Blend Mode** is set by the script.

## Material values to start from

| Parameter | Value |
|---|---|
| `minBrightness` | 0.35 |
| `maxBrightness` | 1.0 |
| `brightnessCurve` | 2.0 |
| `beatBoost` | 0.4 |

## Tests (tap a new spot after changing parameters)

| Try | Expect |
|---|---|
| `featherPx` 6, then 1 | a visibly soft outer side, then a nearly hard one (use about 2 to 3) |
| `rimWidth` 0.05 | a fine edge that stays at least `minCorePx` wide |
| `rimWidth` 0.5 | a broad glow |
| `tailAmount` 0 | edges only, nothing reaching back to the anchor |
| `tailCurve` 4 | the tail hugs the edge; 1 reaches further back |
| `edgeRest` 1, then 0 | an even edge, then quiet parts of the edge disappearing |
| Move closer and further | the outer softness stays about the same number of pixels |
| **Use Filament** off | the outermost strip's own edge, without the extra line over it |

If the edge shimmers, raise `minCorePx` first, then `featherPx`.
