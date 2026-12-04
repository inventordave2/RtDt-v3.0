# Arbitrary-precision rendering

[Guide index](Index.md) · [RGBAP viewing and conversion](RGBAP.md) · [AetherOre physics](AetherOre.md)

RtDt offers a conventional binary64 renderer and an experimental arbitrary-precision (AP) still renderer. Both run in Node.js and the WebApp. Use the conventional renderer for general scenes, OBJ meshes and animation; use the AP renderer for supported scientific scenes requiring higher numerical precision.

## 1. Render the scientific sample

**WebApp:** open [RtDt](https://inventordave2.github.io/RtDt-v3.0/webapp.html), scroll below the main viewport to **Scientific AP rendering (experimental)**, expand it and click **Render scientific sample**. The sample renders into the viewport and exports `render.rgbap`. It is registered in this separate section, not the standard featured-scene dropdown.

**Node.js:** from the repository root:

~~~sh
npm install
node cli.js --ap-scene samples/ap-scientific.scene render.rgbap
node cli.js --rgbap-view render.rgbap
~~~

The [scientific sample](../samples/ap-scientific.scene) uses 16 × 16 pixels, 124 decimal places and RGB24/24/24 (72 bits per pixel). These are sample settings, not requirements.

## 2. Choose three independent precisions

| Setting | Meaning |
| --- | --- |
| `places` | Absolute decimal fixed-point resolution for AP calculations; default 124 |
| `render.width`, `render.height` | Spatial image resolution in pixels |
| `render.channelBits.r/g/b` | Independently configurable unsigned colour-channel widths |

For instance, 24/24/24 gives 72 bits per pixel, 5/6/5 gives 16, and 48/64/96 gives 208. None is a prescribed hardware format. Display conversion happens after rendering and does not constrain the geometry or original image.

The implementation currently allows 1–10,000 decimal places and 1–10,000 bits per channel, up to four million pixels and a 64 MiB packed payload. Check the combined size: payload bytes = ceil(width × height × (R bits + G bits + B bits) / 8). A 1920 × 1080 image with 208 bits per pixel needs 53,913,600 payload bytes.

Render precision must be at least ceil(maximum channel depth × 0.30103) decimal places. This is a representation floor, not an error guarantee; geometry may need considerably more precision.

## 3. Create your own AP scene

Save this complete example as `scientific.scene`:

~~~json
{
  "version": 1,
  "name": "Scientific sphere",
  "precision": "decimal",
  "places": 124,
  "render": {
    "width": 64,
    "height": 64,
    "channelBits": {"r": 48, "g": 64, "b": 96}
  },
  "camera": {
    "from": ["0", "0", "-5"],
    "to": ["0", "0", "0"],
    "up": ["0", "1", "0"],
    "halfView": "0.5"
  },
  "light": {
    "position": ["-3", "3", "-5"],
    "intensity": ["1", "1", "1"]
  },
  "background": ["0.02", "0.03", "0.05"],
  "objects": [
    {
      "type": "sphere",
      "position": ["0", "0", "0"],
      "scale": ["1", "1", "1"],
      "color": ["0.6", "0.3", "0.9"],
      "material": {
        "ambient": "0.1",
        "diffuse": "0.8",
        "specular": "0.1",
        "shininess": 32
      }
    }
  ]
}
~~~

Keep decimal coordinates and material values in quotes to avoid premature binary64 rounding. Dimensions, channel widths, version, places and integer shininess are JSON integers. `halfView` is tan(FOV/2), not an angle in degrees.

In the WebApp select the AP scene file and click **Render and export RGBAP**. In Node use `node cli.js --ap-scene scientific.scene scientific.rgbap`. Change resolution or channel depths in the scene, not in the native render dialog.

## 4. Mathematical implementation

[AP mathematics](../rtdt_ap_math.js) provides ADD, SUB and MUL exactly; DIV, SQRT, LOG2 and LOG10 round to configurable decimal places (default 124). Supported public rounding modes are `round` (nearest, ties away from zero), `truncate` (towards zero), `round-up` (towards positive infinity), and `round-down` (towards negative infinity).

Native BigInt accelerates exact integer arithmetic when available; a dependency-free decimal-string integer fallback supports runtimes without it. LOG2 and LOG10 use successive square roots of the base, multiplying accepted roots and adding their binary fractional exponents. Root bounds are cached by base and working precision, with adaptive precision and certified rounding.

The [AP renderer](../rtdt_ap_render.js) uses persistent fixed-point integers for vectors, camera rays, intersections, normals, point-light shading and output quantisation. Its internal rounding is nearest, ties away from zero; changing the public AP math rounding mode does not change this renderer's policy.

## 5. Scope and troubleshooting

- Supported geometry: spheres and planes, position and per-axis scale, point lighting and shadows, ambient/diffuse/specular shading. Unsupported fields are rejected.
- Not yet supported on the AP still path: OBJ meshes, cubes, arbitrary matrix transforms, textures, reflection/refraction, BVH, full AP animation or .rdt job integration.
- AP expression evaluation in AetherOre is a separate feature; it currently converts poses to native binary64 for the ordinary renderer.
- AP rendering is synchronous. Start with a small image, particularly without BigInt.
- A vector can underflow or become degenerate at insufficient fixed-point precision. Increase places or reconsider coordinate scale. Arbitrary precision does not prove correct rounding of every geometric intersection or shaded pixel.
- RGBAP files are display-independent. Use the [viewer/converter guide](RGBAP.md) to inspect exact pixels and make ordinary images.

See [benchmarking](Benchmarking.md) for measured workloads and verification; the AP renderer is experimental, not a certified scientific solver.
