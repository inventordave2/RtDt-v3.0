# AetherOre physics and animation

[Guide index](Index.md) · [Scene files](Scene-files.md) · [.rdt job packs](RDT-pack-format.md) · [AP rendering](AP-rendering.md)

AetherOre evaluates mathematical pose expressions and keyframes in .phy files. The shared animation executor applies those poses to scene objects and renders stills or frame sequences. It is a programmable motion evaluator, not a general numerical physics integrator.

## Try Orbit Studio

Open the [WebApp](https://inventordave2.github.io/RtDt-v3.0/webapp.html), choose the repository scene collection and **Orbit Studio**, then load the scene. Its [formula animation](../samples/orbit/orbit-formula.phy) is referenced by the scene and should load automatically. Use the animation/timeline controls to sample poses or export frames.

For a reproducible 192-frame job select **RtDt pack (.rdt)** and the featured Orbit Studio pack. Set a small preview size for interactive use; the pack specifies 160 × 90, 24 FPS, frames 0–191 (eight seconds of output). Expand the animation export tools and export a ZIP.

Node equivalents:

~~~sh
node cli.js --scene-file samples/orbit.scene --phy samples/orbit/orbit-formula.phy --frame 12 --width 160 --height 90 --output orbit-frame.png
node cli.js --scene-file samples/orbit.scene --phy samples/orbit/orbit-formula.phy --batch --start-frame 0 --end-frame 7 --width 160 --height 90 --destination zip --zip-file orbit-preview.zip
node cli.js --job samples/orbit.rdt
~~~

## Write a motion file

Example JSON .phy:

~~~json
{
  "version": 1,
  "timeline": {"fps": 24, "duration": 8},
  "parameters": {"radius": 3, "speed": 0.8},
  "objects": [
    {
      "id": "0",
      "motion": {
        "position": ["radius * (cos(t * speed) - 1)", "0.5 * sin(t * 2)", "radius * sin(t * speed)"],
        "rotation": [0, "t * speed", 0]
      }
    }
  ]
}
~~~

The identifier refers to a scene object binding; t is time in seconds. Rotation uses radians. Parameters can be reused in expressions; do not redefine reserved variables such as t. The parser supports declarative JSON and the supported YAML subset. Expressions are parsed rather than executed as arbitrary JavaScript.

Motion values can also be keyframes, for example:

~~~json
"rotation": [
  {"time": 0, "value": [0, 0, 0]},
  {"time": 8, "value": [0, 3.141592653589793, 0]}
]
~~~

The engine interpolates poses between keys. See the bundled sample for the complete file.

## Native and AP expression modes

Conventional expressions use binary64. Decimal-string parameter values can promote evaluation to AP; an explicit `precision: "decimal"` and `places` setting can also select AP. Use the seven supported AP operators and preserve decimal inputs in strings.

For example, the following .phy document subtracts a large offset before returning a small position:

~~~json
{
  "version": 1,
  "precision": "decimal",
  "places": 124,
  "parameters": {"x": "100000000000000000000.25"},
  "objects": [
    {
      "id": "0",
      "motion": {"position": ["x - 100000000000000000000", 0, 0]}
    }
  ]
}
~~~

The result of that expression is 0.25, without losing the fraction through early binary64 conversion. The AP subset includes addition, subtraction, multiplication, division, sqrt, log2 and log10. Do not assume native trigonometric functions are AP implementations.

The ordinary animation path converts completed pose values to binary64 transforms; overflow and nonzero underflow are rejected. It is not yet an end-to-end AP animated renderer. The scientific AP still path is separate and does not accept .phy animation tracks.

## Camera and output

The WebApp camera dialog includes the flightpath sampler: supply path points and a frame rate, create the path, choose a time and sample the camera position. This is separate from the object-motion example above.

Batch outputs are numbered PNGs plus a manifest, saved as ZIP, folder or configured cloud destination. See [cloud credentials](Cloud-credentials.md) and [pack format](RDT-pack-format.md). For performance and regression commands see [Benchmarking](Benchmarking.md).
