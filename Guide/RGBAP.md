# RGBAP images: view, inspect, convert

[Guide index](Index.md) · [AP rendering](AP-rendering.md) · [CLI](CLI.md)

RGBAP is RtDt's packed arbitrary-bit-depth RGB image format. It is independent of display hardware. The original channel integers remain exact; a conventional preview or PNG/JPEG/BMP export reduces precision.

## View in the WebApp

1. Open [RtDt WebApp](https://inventordave2.github.io/RtDt-v3.0/webapp.html).
2. Expand **Scientific AP rendering (experimental)** below the viewport.
3. Choose **Open RGBAP image**, then select your file. The viewport shows an 8-bit-per-channel preview.
4. Click a pixel to inspect its exact stored R, G and B integers. Coordinates start at (0,0), top left.
5. Select **Export viewed image** format and click the export button. Select RGBAP to preserve the original bytes.
6. Click **Return to native viewport** to resume ordinary rendering.

The scientific sample and AP scene render controls also open their output in the viewer. The file picker accepts .rgbap and .rgbp names, but the contents must be valid RGBAP v1. The canonical extension is .rgbap.

## Desktop viewer and converter (Node.js)

From the repository root:

~~~sh
npm install
node cli.js --rgbap-info render.rgbap
node cli.js --rgbap-info render.rgbap 8 8
node cli.js --rgbap-view render.rgbap
~~~

The viewer generates a temporary 24-bit BMP and requests the OS default viewer: Windows registered handler, Linux `xdg-open`, macOS `open`. It does not implement a separate native GUI. On a headless system or without an available viewer, convert to a file and open it elsewhere. The command prints the preview path; temporary files are retained for manual opening and can be removed after viewing.

### Change colour depth and spatial resolution

~~~sh
node cli.js --rgbap-view render.rgbap --depth 5,6,5
node cli.js --rgbap-view render.rgbap --size 640x480
node cli.js --rgbap-convert render.rgbap reduced.rgbap --depth 16 --size 640x480
node cli.js --rgbap-convert render.rgbap preview.bmp --depth 5,6,5 --size 320x240
node cli.js --rgbap-convert render.rgbap preview.png
node cli.js --rgbap-convert render.rgbap preview.jpg
~~~

`--depth N` sets N bits **per channel**; `--depth R,G,B` sets each channel independently. `--size WIDTHxHEIGHT` specifies actual output dimensions (nearest-neighbour sampling, no aspect-ratio preservation unless dimensions are proportional). Both are optional and leave the respective source setting unchanged when omitted.

| Depth argument | RGB bit widths | Bits per pixel |
| --- | --- | --- |
| `5,6,5` | 5/6/5 | 16 |
| `8` | 8/8/8 | 24 |
| `10` | 10/10/10 | 30 |
| `16` | 16/16/16 | 48 |
| `24` | 24/24/24 | 72 |
| `48,64,96` | 48/64/96 | 208 |
| `128` | 128/128/128 | 384 |

A depth filter quantises a channel to the selected number of levels, then conventional output maps it to eight display bits. A filtered RGB565 BMP is therefore a **24-bit BMP containing simulated RGB565 colours**, not a packed 16-bit BMP. To preserve the chosen packed bit widths, save as .rgbap. Increasing the bit width cannot recover lost information; increasing spatial dimensions cannot create new scene detail. Re-render the original scene for additional geometric sampling.

| Output | Stored data |
| --- | --- |
| .rgbap / .rgbp | Original bytes without options, otherwise transformed arbitrary-bit RGB |
| .png | 8-bit RGBA, opaque alpha; lossless at the exported precision |
| .bmp | Conventional RGB24 |
| .jpg / .jpeg | Lossy JPEG, eight-bit channels |

Choose a different destination filename to protect the source. Custom depth and size filters are currently exposed by the CLI, not interactive WebApp controls. RGBAP is not yet a general scene texture import format.

## Format reference (RGBAP v1)

The file begins with ASCII `RTDT-RGBAP 1` and LF, then a single ASCII JSON metadata line and LF, followed immediately by packed binary pixels. Example metadata:

~~~json
{"width":16,"height":16,"channelBits":{"r":24,"g":24,"b":24},"order":"RGB","packing":"msb-first","encoding":"linear-unsigned-normalized","places":124}
~~~

Pixels are row-major, top to bottom and left to right, R then G then B. Each unsigned channel is packed most significant bit first. There is no per-pixel or per-row padding; only the final unused low bits of the last byte are zero. There is no alpha channel in v1. A channel code v at depth n represents linear intensity v/(2^n−1). The preview maps this directly to the nearest 8-bit code; no calibrated monitor profile, tone mapping or HDR transfer function is applied.

Channel depths are independent (1–10,000 bits); the implementation caps images at four million pixels and payload at 64 MiB. The metadata's places field records rendering precision and does not become a new rendering precision during conversion.

### Shared JavaScript API

[Module source](../rtdt_rgbap.js): `decode(bytes)`, `encode(header,pixels)`, `pixel(image,x,y)`, `preview(image)`, `pixels8(image)`, `transform(image,{width,height,channelBits})`.

Use exact decimal strings for channel integers when calling encode. Decode retains the packed input byte view; treat it as read-only. Pixel inspection returns decimal strings. Transform uses exact integer requantisation and creates new packed bytes. Preview returns a conventional RGBA byte array. Node and the browser use the same arithmetic with BigInt acceleration or the portable fallback. The [Node desktop adapter](../rtdt_rgbap_node.js) handles file output and viewer launching.

A future native C or high-bit-depth device adapter could consume the same v1 data without changing the renderer or format. Actual display capability remains device-specific.
