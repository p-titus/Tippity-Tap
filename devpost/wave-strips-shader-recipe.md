# Wave Strips shader: soft ribbons (changes to your pillar graph)

Status: for you to build. No shader has been written or changed by Claude. The new default values below are
proposals for you to tune.
Node, input and property names are as listed in this Lens Studio install. If one differs on screen, trust the screen
and tell me.

This edits your existing **WaveStrips** graph. The script now draws each crest as one continuous wall, so the
rounded caps, top discs and side light go away, and a soft top edge with a thin bright line is added.

## What it draws
A faint pool of light, a wall that brightens upwards then fades out softly at the top, and a thin glowing line just
under the top edge. Only that line brightens on a beat.

## What the script hands the shader

| Node | Split Vector output | Name | Meaning |
|---|---|---|---|
| Surface UV Coord, Index 0 | 1st | **ACROSS** | 0 inner edge of the foot, 0.5 crest base, 1 crest top |
| Surface UV Coord, Index 0 | 2nd | **AUDIO** | the smoothed audio value there, 0 to 1 |
| Surface Color | rgb | **STRIP COLOUR** | this strip's colour |
| Surface Color | a | **FADE** | strip brightness, including edge, obstacle and end fades |

Surface UV Coord Index 1 is used again by the colour steps at the end (band position).

## Step 1: delete
| Old steps | Nodes |
|---|---|
| 2 | the **Surface UV Coord** (Index 1) and its **Split Vector** (SIDE, CAP) |
| 5 to 12 | the whole rounded shape (IS DISC to PILLAR MASK) |
| 19a to 19e | the side light |
| 24 | TOP BEAT |
| parameters | `softness`, `sideLeft`, `sideRight` |

## Step 2: new parameters
**Float Parameter** nodes, **Group** `Wave Strips`, with **Enable Min** and **Enable Max** ticked.

| Title | Script Name | Default | Min | Max |
|---|---|---|---|---|
| Line Height | `rimHeight` | 0.85 | 0.5 | 0.95 |
| Line Width | `rimWidth` | 0.08 | 0.02 | 0.3 |
| Line Brightness | `rimBright` | 0.8 | 0 | 1 |

## Step 3: soft top and line
**CAPITALS** name a node's output. A number means: type it into that input and leave it unconnected.
HEIGHT is the output of your old step 17.

| Step | Node | Connect | Result |
|---|---|---|---|
| A | **Smoothstep** | A = `rimHeight`, B = 1.0, Ratio = HEIGHT | TOP |
| B | **One Minus** | A = TOP | TOP FADE |
| C | **Subtract** | A = HEIGHT, B = `rimHeight` | OFFSET |
| D | **Abs** | A = OFFSET | DISTANCE (0 on the line) |
| E | **Smoothstep** | A = 0, B = `rimWidth`, Ratio = DISTANCE | AWAY |
| F | **One Minus** | A = AWAY | LINE |

## Step 4: reconnect

| Step | Node | Connect | Result |
|---|---|---|---|
| G | old step 20 **Mix** | change **B** to BODY (old step 18) | SHAPE |
| H | **Multiply** | A = SHAPE, B = TOP FADE | SOFT SHAPE |
| I | **Multiply** | A = LINE, B = `rimBright` | GLOW LINE |
| J | **Add** | A = SOFT SHAPE, B = GLOW LINE | SUM |
| K | old step 21 **Multiply**: replace it with **Clamp** | A = SUM, Min = 0, Max = 1 | COVERAGE |
| L | **Multiply** | A = BEAT (old step 23), B = LINE | LINE BEAT |
| M | old step 25 **Add** | change **A** to LINE BEAT (B stays 1.0) | FLASH |

Check that old step 28 still reads A = FADE, B = COVERAGE. Steps 22, 26, 27, 29 and 30 are unchanged.

## Material values
| Parameter | Value | Why |
|---|---|---|
| `beatBoost` | 0.4 | a gentler beat glow (yours is 1.08) |
| `footAmount` | 0.8 | bolder strips (approved 2026-11-28) |
| `baseBright` | 0.75 | bolder strips (approved 2026-11-28) |

**Blend Mode**: set by the script (premultiplied alpha). **Depth Write**: off. **Two Sided**: on. Tap a new spot after changing parameters.

## Tests (tap a table, then a wall)
| Try | Expect |
|---|---|
| `rimBright` 0 | a soft wall that dissolves at the top |
| `rimWidth` 0.02 | a fine, crisp line |
| `rimWidth` 0.2 | a wide, hazy glow |
| `rimHeight` 0.6 | a long soft fade above the line |
| `beatBoost` 2 | only the line flashes on beats (set back to 0.4) |
| `baseBright` 1 | the wall is evenly lit below the line |

## Motion sliders (RipplesMain, group **Wave strips** unless noted)
| Slider | Value | Effect |
|---|---|---|
| Crest Rise | 0.08 | higher = softer attack |
| Crest Fall | 0.45 | higher = calmer |
| Crest Min / Max | 0.8 / 3.5 | the range of movement |
| Travel Delay (blocks group) | 0.09 | how fast a swell travels outward |

## Colour: height gradient with an edge colour (approved 2026-11-28)
Height sets the colour through three colours. Towards the treble (the ends of a fan) it leans to one Edge Colour.
Brightness still follows each band through Min and Max Brightness. Default colours are proposals.

| Node | Split Vector output | Name | Meaning |
|---|---|---|---|
| Surface UV Coord, Index 1 | 1st | **BAND** | 0 lowest band (middle of a fan, top of a wall star), 1 highest (a fan's ends, bottom of a star) |

**Color Parameter** nodes, **Group** `Wave Strips`:

| Title | Script Name | Default RGB (0 to 1) | Looks like |
|---|---|---|---|
| Bottom Colour | `bottomColour` | 0.35, 0.2, 1.0 | blue violet |
| Middle Colour | `middleColour` | 0.9, 0.35, 0.9 | orchid pink |
| Top Colour | `topColour` | 1.0, 0.85, 0.75 | warm pale peach |
| Edge Colour | `edgeColour` | 0.2, 0.8, 1.0 | sky blue |

**Float Parameter** nodes, **Group** `Wave Strips`, with **Enable Min** and **Enable Max** ticked:

| Title | Script Name | Default | Min | Max |
|---|---|---|---|---|
| Middle Height | `middleHeight` | 0.45 | 0.1 | 0.9 |
| Edge Amount | `edgeAmount` | 0.6 | 0 | 1 |

HEIGHT is the **Clamp** that follows the Multiply by 2.

| Step | Node | Connect | Result |
|---|---|---|---|
| 1 | **Smoothstep** | A = 0, B = `middleHeight`, Ratio = HEIGHT | LOWER RISE |
| 2 | **Mix** | A = `bottomColour`, B = `middleColour`, Ratio = LOWER RISE | LOWER |
| 3 | **Smoothstep** | A = `middleHeight`, B = 1.0, Ratio = HEIGHT | UPPER RISE |
| 4 | **Mix** | A = LOWER, B = `topColour`, Ratio = UPPER RISE | HEIGHT COLOUR |
| 5 | **Surface UV Coord** (**Index** 1) → **Split Vector** | UV output → Value | 1st output = BAND |
| 6 | **Multiply** | A = BAND, B = `edgeAmount` | EDGE RATIO |
| 7 | **Mix** | A = HEIGHT COLOUR, B = `edgeColour`, Ratio = EDGE RATIO | MIXED |
| 8 | **Swizzle** (**Swizzle** = `rgb`) | MIXED → A | COLOUR |
| 9 | the **Multiply** that feeds the output's colour **Split Vector** | change **A** to COLOUR (B stays brightness) | |

Then delete: Gradient Low, Gradient High, Gradient Start, Gradient End, their Smoothstep and Mix, the Swizzle after that
Mix, Ripple Tint and its Mix, and the Surface Color `rgb` Swizzle. Keep **Surface Color** and its `a` Swizzle, and keep
Brightness Curve and Pow.

## Music-driven colour and cost (script only, 2026-12-01; no shader change)

The script moves the strip material's own colours with the music, so your palette stays the base. Each anchor clones
the material and remembers `bottomColour`, `middleColour`, `topColour`, `edgeColour`, `maxBrightness` and `edgeAmount` as they
are when the anchor is made; every frame it writes eased values back from those. (`RipplesStrips.music()`, called from
`RipplesAnchorVisual` after the strips are drawn.)

Why the 8 mel bands: the `low` / `mid` / `high` levels from RipplesAudioAnalysis are raw RMS and tiny (bass holds almost all
of it), so they cannot drive a colour. The 8 bands are auto-ranged to 0..1. Bass = bands 0-2, treble = bands 6-7.

| Input (RipplesMain, **Wave strips**) | Default | What it does |
|---|---|---|
| Strip Hue Shift (`stripHueShiftDeg`) | 35 | Colours rotate up to this far (about the grey axis): one way when the bass/treble balance leans to bass, the other to treble. The balance is measured against the song's own 6 s average, so a steady groove rests on your base colours and changes in the music push the hue. 0 = off. |
| Strip Loudness Boost (`stripLoudnessBoost`) | 0.25 | `maxBrightness` and `edgeAmount` rise by up to this share with the mean band level (`edgeAmount` capped at 1). 0 = off. |
| Strip Saturation (`stripSaturation`) | 0.3 | Colours gain up to this much saturation with the mean band level. 0 = off. |

Constants at the top of `RipplesStrips.ts`: `HUE_SMOOTH_SEC` 0.9 (hue follows slowly: no flicker), `LEVEL_RISE_SEC` 0.15 /
`LEVEL_FALL_SEC` 0.6, `LEAN_AVG_SEC` 6, `LEAN_GAIN` 3 (raise it if the hue moves too little), `LEVEL_GAIN` 1.6. Material
parameters are written only when they have moved enough to see (hue 0.25 degrees or level 0.01).

Cost: a strip that is settled (showing, geometry unchanged) and dimmer than `FAINT_ALPHA` (0.15 opacity) is redrawn
every other frame, staggered by rung number; the skipped time is added to the next draw so the easing keeps its speed. A
rung that is lit above the threshold draws every frame. At the 2026-12-01 settings (rest level 0.4, falloff 0.85) about
half the strips of a fan sit under the threshold. Wall stars were also cut to 3 rungs (`starRungs`). `FAN_SEGS` (48) is
unchanged: lowering it changes the crest's shape, so judge that by eye with music playing.
