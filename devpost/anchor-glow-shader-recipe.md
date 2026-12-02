# Anchor Glow shader: build recipe (for you to build in Lens Studio)

Status: for you to build. No shader has been written by Claude. All colours and defaults are proposals for you to tune.
Node, input and property names are as listed in this Lens Studio install. If one differs on screen, trust the screen
and tell me.

## What it draws
One soft round glow, feathered to nothing at its rim, with a colour gradient from the centre to the edge. The script
decides how bright and how big it is; the shader decides its shape and colour.

## Set up
1. Make a new graph shader and material, both named **AnchorGlow**.
2. Material settings: **Blend Mode** Add, **Depth Write** off, **Two Sided** on (the script also sets these).
3. When it is ready, drag the material into **RipplesMain > Anchor glow > Anchor Glow Material**. Until then the glow is
   a plain square.

## What the script hands the shader

| Script Name | Type | Meaning |
|---|---|---|
| `baseColor` | Color Parameter | rgb = the current audio colour, a = how bright the glow is right now |
| `beatAmount` | Float Parameter | 0 to 1: how far into a beat pulse the glow is (spare) |
| `tapAmount` | Float Parameter | 0 to 1: the same for an off-beat tap (spare) |
| `hitAmount` | Float Parameter | 0 to 1: the same for an on-beat tap |

`beatPulse` and `audioLevel`, `audioLow`, `audioMid`, `audioHigh` are also sent, if you want them later.

## Parameters to create
**Group** `Anchor Glow` on all of them. On the Float Parameters, tick **Enable Min** and **Enable Max**.

**Color Parameter** nodes:

| Title | Script Name | Default RGB (0 to 1) | Looks like |
|---|---|---|---|
| Centre Colour | `centreColour` | 1.0, 0.85, 0.75 | warm pale peach |
| Edge Colour | `edgeColour` | 0.9, 0.35, 0.9 | orchid pink |
| Hit Colour | `hitColour` | 1.0, 1.0, 1.0 | white |
| Base Colour | `baseColor` | 0.5, 0.8, 1.0, alpha 1 | overwritten by the script |

**Float Parameter** nodes:

| Title | Script Name | Default | Min | Max | What it does |
|---|---|---|---|---|---|
| Softness | `softness` | 2.0 | 0.5 | 6 | higher = tighter core, longer feather |
| Edge Reach | `edgeReach` | 0.8 | 0.1 | 1 | how far out the edge colour is fully reached |
| Audio Tint | `audioTint` | 0 | 0 | 1 | 0 = your gradient, 1 = the audio colour |
| Hit Warmth | `hitWarmth` | 0 | 0 | 1 | how far an on-beat tap shifts to Hit Colour (0 = off) |
| Hit Amount | `hitAmount` | 0 | 0 | 1 | overwritten by the script |

## The graph
**CAPITALS** name a node's output. A number means: type it into that input and leave it unconnected.

### 1. The feathered shape

| Step | Node | Connect | Result |
|---|---|---|---|
| 1 | **Surface UV Coord** (**Index** 0) | | UV |
| 2 | **Distance** | A = UV, B = 0.5, 0.5 | FROM CENTRE |
| 3 | **Multiply** | A = FROM CENTRE, B = 2 | RADIUS (0 centre, 1 rim) |
| 4 | **One Minus** | A = RADIUS | INSIDE |
| 5 | **Clamp** | A = INSIDE, Min = 0, Max = 1 | CLEAN |
| 6 | **Pow** | A = CLEAN, Exponent = `softness` | SHAPE |

Check: connect SHAPE to the **Shader** node's **Color (Pixel)**. You should see a soft round spot with black corners.

### 2. The colour gradient

| Step | Node | Connect | Result |
|---|---|---|---|
| 7 | **Smoothstep** | A = 0, B = `edgeReach`, Ratio = RADIUS | OUTWARD |
| 8 | **Mix** | A = `centreColour`, B = `edgeColour`, Ratio = OUTWARD | GRADIENT |
| 9 | **Swizzle** (**Swizzle** = `rgb`) | A = GRADIENT | GRADIENT RGB |
| 10 | **Swizzle** (**Swizzle** = `rgb`) | A = `baseColor` | AUDIO RGB |
| 11 | **Mix** | A = GRADIENT RGB, B = AUDIO RGB, Ratio = `audioTint` | TINTED |
| 12 | **Multiply** | A = `hitAmount`, B = `hitWarmth` | HIT RATIO |
| 13 | **Swizzle** (**Swizzle** = `rgb`) | A = `hitColour` | HIT RGB |
| 14 | **Mix** | A = TINTED, B = HIT RGB, Ratio = HIT RATIO | COLOUR |

### 3. Output

| Step | Node | Connect | Result |
|---|---|---|---|
| 15 | **Swizzle** (**Swizzle** = `a`) | A = `baseColor` | BRIGHTNESS |
| 16 | **Multiply** | A = BRIGHTNESS, B = SHAPE | ALPHA |
| 17 | **Split Vector** | Value = COLOUR | RED, GREEN, BLUE (first three outputs) |
| 18 | **Construct Vector** (four values) | RED, GREEN, BLUE, ALPHA | OUT |
| 19 | **Shader** | Color (Pixel) = OUT | |

Do not multiply the colour by ALPHA: Add blending already does that.

## Sliders (RipplesMain, group **Anchor glow**)

| State | Brightness | Size | Rise (s) | Fade (s) |
|---|---|---|---|---|
| Rest | 0.10 | 1 | | |
| Beat | 0.25 | 1.1 | 0.06 | 0.35 |
| Tap | 0.55 | 1.25 | 0.05 | 0.6 |
| On-beat tap | 0.90 | 1.5 | 0.05 | 0.9 |

**Radius (cm)** is 4. A feathered shape looks smaller and fainter than the plain square, so you may want to raise
**Radius** or **Rest Brightness** once the shader is on.

## Tests
| Try | Expect |
|---|---|
| Tap once and wait | a faint glow that breathes with each beat, gone when the anchor goes stale |
| Tap between beats, then on a beat | the second is clearly brighter and bigger |
| `softness` 0.5, then 6 | a flat, wide disc; then a small core with a long haze |
| `audioTint` 1 | one colour that follows the music |
| `hitWarmth` 0.8 | on-beat taps flash towards white |
| Tap a wall | the glow lies flat on the wall |
