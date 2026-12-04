# AetherOre physics and animation

[Guide index](Index.md) · [Scene files](Scene-files.md) · [.rdt job packs](RDT-pack-format.md) · [AP rendering](AP-rendering.md)

AetherOre evaluates mathematical pose expressions and keyframes in .phy files. The shared animation executor applies those poses to scene objects and the scene eye and renders stills or frame sequences. It is a programmable motion evaluator, not a general numerical physics integrator.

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

The WebApp camera dialog samples an open or closed flightpath with duration independent of output FPS. For actual camera animation import a .phy file with a camera track. Both CLI and WebApp evaluate it at the same absolute time. For example, a fixed-position rotating eye:

~~~json
{
  "version": 1,
  "timeline": {"fps": 24, "duration": 8},
  "parameters": {"omega": 0.7853981633974483},
  "camera": {
    "from": [0, 3, 0],
    "forward": ["sin(omega*t)", 0, "cos(omega*t)"],
    "cameraUp": [0, 1, 0]
  }
}
~~~

Use from plus exactly one of to (target position) or forward (direction). These three-component channels, cameraUp and referenceUp accept constants, scalar expression vectors or keyframes. Roll is an optional scalar constant/expression in radians. cameraUp is explicit and must be perpendicular to forward; do not combine it with referenceUp or roll. Default reference is world +Y. The common camera resolver produces a rigid view matrix and applies it to the current camera, including after resolution changes. Camera FOV animation, entity-relative references, arbitrary typed matrix/vector expressions and light tracks remain outstanding. Shape poses retain their original baseline-relative composition M0 × T × Rz × Ry × Rx × H × S.

WebApp **Render & play animation** retains numbered PNGs, replays at the requested FPS and allows scrubbing and ZIP download, including completed frames after interruption. Session-local preview is capped at 128 MiB of encoded frame data and 240 frames; export larger jobs to a folder/cloud destination. ZIP export is not encoded video. In Node use --batch for the frame sequence, then optional --stitch MANIFEST.json OUTPUT.mp4 for FFmpeg. Frame times are index/FPS; a duration of 8 seconds at 24 FPS produces 192 frames (0–191), not an extra duplicate endpoint. See [CLI](CLI.md), [cloud credentials](Cloud-credentials.md), and [pack format](RDT-pack-format.md).

