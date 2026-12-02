# Bokeh shader: build recipe (for you to build in Lens Studio)

Status: for you to build. No shader has been written by Claude. All defaults are proposals for you to tune.
Node and input names follow your other recipes. If one differs on screen, trust the screen and tell me.

## What it draws
One round disc per square: a soft edge, an even body and a slightly brighter rim, like an out-of-focus point of light.
The disc is drawn by the shader, so no texture is needed and it takes the ripple's colour cleanly.

## Set up
1. Make a new graph shader and material, both named **Bokeh**.
2. Material settings: **Blend Mode** Add, **Depth Write** off, **Two Sided** on (the script also sets these).
3. When it is ready, drag the material into **RipplesMain > Bokeh > Bokeh Material**, then restart the preview (it is
   read when an anchor is made). Until then a stand-in shows the discs as soft streaks in one warm colour.

## What the script hands the shader

| Where | Meaning |
|---|---|
| Surface UV Coord (Index 0) | 0 to 1 across and up each square |
| Surface Color `rgb` | this disc's colour (the strip's crest colour, slightly whitened) |
| Surface Color `a` | how bright this disc is right now: fades and audio are already in it |

Size, drift and sway are all done by the script.

## Parameters to create
**Float Parameter** nodes, **Group** `Bokeh`, with **Enable Min** and **Enable Max** ticked.

| Title | Script Name | Default | Min | Max | What it does |
|---|---|---|---|---|---|
| Edge Softness | `edgeSoftness` | 0.25 | 0.02 | 1 | 0.02 = crisp disc, 1 = soft all over |
| Body Level | `bodyLevel` | 0.65 | 0 | 1 | brightness of the middle; 1 = no rim |
| Rim Start | `rimStart` | 0.55 | 0 | 0.95 | where the middle begins to brighten into the rim |
| Glow | `glow` | 1 | 0 | 2 | overall strength |

## The graph
**CAPITALS** name a node's output. A number means: type it into that input and leave it unconnected.

| Step | Node | Connect | Result |
|---|---|---|---|
| 1 | **Surface UV Coord** (**Index** 0) | | UV |
| 2 | **Distance** | A = UV, B = 0.5, 0.5 | FROM CENTRE |
| 3 | **Multiply** | A = FROM CENTRE, B = 2 | RADIUS (0 centre, 1 edge) |
| 4 | **One Minus** | A = `edgeSoftness` | EDGE START |
| 5 | **Smoothstep** | A = EDGE START, B = 1, Ratio = RADIUS | OUTSIDE |
| 6 | **One Minus** | A = OUTSIDE | DISC |

Check: connect DISC to the **Shader** node's **Color (Pixel)**. You should see white discs with black corners.

| Step | Node | Connect | Result |
|---|---|---|---|
| 7 | **Smoothstep** | A = `rimStart`, B = 1, Ratio = RADIUS | RIM |
| 8 | **Mix** | A = `bodyLevel`, B = 1, Ratio = RIM | BODY |
| 9 | **Multiply** | A = DISC, B = BODY | SHAPE |
| 10 | **Surface Color** | | VERTEX |
| 11 | **Swizzle** (**Swizzle** = `rgb`) | A = VERTEX | COLOUR |
| 12 | **Swizzle** (**Swizzle** = `a`) | A = VERTEX | BRIGHTNESS |
| 13 | **Multiply** | A = BRIGHTNESS, B = SHAPE | LIT |
| 14 | **Multiply** | A = LIT, B = `glow` | ALPHA |
| 15 | **Split Vector** | Value = COLOUR | RED, GREEN, BLUE (first three outputs) |
| 16 | **Construct Vector** (four values) | RED, GREEN, BLUE, ALPHA | OUT |
| 17 | **Shader** | Color (Pixel) = OUT | |

Do not multiply the colour by ALPHA: Add blending already does that.

## Sliders (RipplesMain, group **Bokeh**)

| Slider | Default |
|---|---|
| Count Min / Max (per strip) | 3 / 6 |
| Size Min / Max (cm) | 0.4 / 1.2 |
| Life Min / Max (seconds) | 1 / 2 |
| Speed Min / Max (cm per second) | 1.5 / 3 |
| Lift Max (cm) | 3 |
| Sway (cm) / Sway Time (seconds) | 0.3 / 2.5 |
| Audio Swell | 0.25 |
| Brightness | 1 |
| Whiteness | 0.3 |

## Tests
| Try | Expect |
|---|---|
| Tap a wall | round discs leave the star's edges, drift a few cm, sway and fade |
| Tap a table | the same from the fan's crest, rising gently |
| `edgeSoftness` 0.05, then 0.8 | crisp bokeh, then soft haze |
| `bodyLevel` 0.3 | ring-like discs |
| **Use Bokeh** off | strips only |
| Move your head close to a ripple | discs fade out within about 35 cm |
