# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.6.1] - 2026-12-25

### Fixed

- `color-space/ocio`: a space that is not a camera's (CIE XYZ, Rec.709, P3-D65, Rec.2020, Adobe RGB, ProPhoto and the other working and display RGB, 27 in all) adapts to the ACES white by Bradford, as the Academy's Studio config does. It used CAT02, which put Linear Rec.709, P3-D65 and Rec.2020 0.35 to 0.40% from the Studio colorspaces of the same names (codes from 0 up). Camera gamuts and logs keep CAT02, V-Gamut and REDWideGamutRGB Bradford. `npm test` now runs the 25 colorspaces both configs carry against the Studio config OpenColorIO 2.6.0 builds in: 20 the same to 1e-10, five within 7e-5 for a cause it pins ([docs/formula-verification.md](docs/formula-verification.md#opencolorio-config-against-the-academys-studio-config)).
- `lms.matrix.CAT97`: the third row's middle entry is -0.0469 (Fairchild 2001, Eq. 2), not -0.00469; equal-energy white (100, 100, 100) came out as (100, 100, 104.2) ([#74](https://github.com/colorjs/color-space/issues/74), found by Navjot Singh).
- `lms.matrix.SS2000`: the S column is 0.0786283 and 0.516835, the inverse of the CIE 170-2 matrix, not 0.0722496 and 0.516573. No default conversion uses either matrix.

## [3.6.0] - 2026-11-10

### Added

- `color-space/util` exports `interpolate` (CSS Color 4 interpolation of two coordinates: any hue wheel, every hue arc, a missing hue taken from the other end) and `clamp`.
- `css.js` exports its `PREDEF`, `PCT` and `ANGLE` tables.
- `mcp.js` exports `TOOLS` and `call(name, args)`, the tool table and its runner.
- The site registers the MCP tools through WebMCP (`document.modelContext`), plus `show`: a space's dossier or a color, on the page.
- `conformance.json` describes its rows (`fields`) and the spaces they use (`spaces`: channels, range, white); 59 rows for the spaces other libraries share, from CSS Color 4 and CSS Color HDR, web-platform-tests, Ottosson's Oklab table, Adobe RGB (1998), ITU-R BT.2087 and BT.2124; [docs/conformance.md](docs/conformance.md) says how to run it against any library.
- `color-space/ocio` exports `config()`: every exact space as one OpenColorIO 2.0 config, loaded and validated by OpenColorIO 2.6; also `npx color-space ocio` and https://color-space.io/color-space.ocio. Gamma 2.2 Rec.709, Rec.1886 Rec.709 and Rec.1886 Rec.2020 join `colorspace()`, 58 spaces in all.

### Changed

- The D50–D65 Bradford matrices are derived from the two whites and equal CSS Color 4's printed ones (they were 8e-8 off). Every D50 space (`lab`, `lchab`, `xyz-d50`, `prophoto`, Best, Beta, ColorMatch, Don 4, ECI, Ekta Space, Wide Gamut RGB) moves a little: across sRGB, L\* by up to 5e-6 and a\*, b\* by up to 4e-5. White is `lab(100 0 0)` to 1e-11.
- `util.mix` takes `increasing` and `decreasing` hue arcs and a missing hue (NaN); `longer` between equal hues is the full turn, as CSS Color 4 defines it.

### Fixed

- Okhsv, Okhsl and Okhwb read every pure blue (0, 0, b) off its cusp: Okhsv S 108.74, Okhsl S 103 where Ottosson's code, colorjs.io and culori read 100. The GLSL and WGSL chunks took either branch in float32; they agree now.
- `conformance.json`: the Okhsl and Okhsv rows credited to Ottosson's reference code held the library's own values; they are now computed by his code and colorjs.io 0.7.1, each named.

## [3.5.0] - 2026-10-19

### Added

- 16 spaces, 221 in all: CIECAM16 (CIE 248:2022), CIECAM97s (CIE 131-1998), ACES 2.0 JMh, Hellwig 2022 with the Helmholtz–Kohlrausch lightness, Helmlab MetricSpace, log-compressed OSA-UCS (Oleari 2009), Cubehelix (d3's three-channel space), display-referred Rec. 709 and Rec. 2020 (BT.1886, γ 2.4) and sRGB (γ 2.2), YyCxCz, the Poirson–Wandell opponent space of S-CIELAB, Venice S-Gamut3 and S-Gamut3.Cine, ADX10 and ADX16.
- `color-space/conformance.json`: the cited reference conversions, each with its source, link and kind, for any library's tests.
- `color-space/ocio`: `colorspace(space)`, a space as an OpenColorIO 2 colorspace from native transforms only, to ACES2065-1 or CIE XYZ D65; 55 spaces, checked against the library to 1e-6 and loaded by OpenColorIO 2.6.
- `gamuts.js` exports `whites` (the specs' white xy) and `matrix` (SMPTE RP 177); data.json carries each gamut's RGB → XYZ matrix and its inverse.
- Primaries for 34 camera-log spaces (`@gamut`); new gamuts S-Gamut3.Cine, Cinema Gamut, Apple Wide Gamut, F-Gamut C, Kinefinity Wide Gamut.

### Changed

- `color(rec2020 …)` parses to and formats from `rec2020-display` (CSS Color 4's BT.1886 γ 2.4), at 5 decimals; it decoded to `rec2020-linear` before.

### Fixed

- hdr-CIELAB and hdr-IPT add the 0.02 lightness offset of Fairchild & Wyble 2010 (L and I rise by 0.02).
- Coloroid A=24 takes the printed limit color; it was rebuilt from a misprinted ȳλ, 0.0136 off in xy.
- XYB's B channel is named Blue − Y, the form it holds.

## [3.4.0] - 2026-10-18

### Added

- `color-space/util`: the tools the atlas uses – `parse` and `format` CSS colors, `mix` in any space, `gamut` (the tightest of sRGB, P3, Rec. 2020), `visible`, `deltaE` (CIEDE2000, ΔEOK), `contrast` (WCAG 2.2), `cvd` (protanopia, deuteranopia, tritanopia) – each over a space id and its conventional values.

### Changed

- The spaces' numeric helpers move to `math.js`; `color-space/util.js` still exports them.
- DCDM is tagged as a gamma encoding (its 1/2.6 power), not a log one.

## [3.0.0] - 2026-07-20

### Breaking Changes

- **Channel-range corrections** *(entry corrected 2026-07 — it originally claimed v2 normalized all spaces to 0–1; it did not: v2 already used conventional ranges — rgb 0–255, hsl 0–360/0–100/0–100, cmyk 0–100, ycbcr 16–235 — and those are unchanged)*. Five spaces rescaled to conventional form: `hsm` and `tsl` (were all-0–1), `hsi`/`hcy`/`hsp` third channel 0–255 → 0–100 (`hsp` also no longer rounds its outputs). Declared bounds made truthful where the v2 metadata understated the formula (`lab` a/b ±125, `luv` ±215, …) — metadata only, outputs identical. Spaces new in v3 adopt CSS conventions: predefined-RGB (P3, Rec.2020, A98-RGB, ProPhoto) are 0–1 per the CSS `color()` function; OKLab/OKLCh/OKLrab/OKLrch native 0–1 / ±0.4 (`oklch.rgb(0.65, 0.25, 180)` ≡ CSS `oklch(0.65 0.25 180)`); JzAzBz/JzCzHz and ICtCp native (Jz/I 0–1, az/bz/Ct/Cp ±0.5), matching colorjs.io / Safdar 2017 / BT.2100.
- **Flat channel arguments**: conversions take individual arguments — `rgb.lab(10, 20, 30)` — not an array `rgb.lab([10, 20, 30])`. (The array call returns as the batch form — see Added.)
- **Space object shape change**: `.min`, `.max`, `.channel`, and `.alias` properties removed from space objects; replaced by `.range`.
- **Lab/LCHab are now D50** (ICC/CSS convention; v2 lab was D65). `lab-d65` added for the v2-equivalent display-native Lab.
- **`ciecam` (`cam`) removed** — the v2 one-way stub is superseded by the full bidirectional `ciecam02`.
- **`cubehelix` removed** — a colormap (a single fraction painted to a color), not a color space you convert between; out of scope (README "What it isn't"). No replacement.
- rec2100-pq / rec2100-hlg ship hyphenated *(corrected 2026-07: previously listed as a rename — the unhyphenated files existed only in unreleased dev builds, never in a published v2)*.

See [docs/migration.md](docs/migration.md) for the v2→v3 upgrade path, verified against the v2.3.2 source.

### Added

- GLSL/WGSL shader chunks for all 161 graph spaces, including LUT-backed Munsell. A chunk is pure data (`{ name, deps, edges, code }`, like three.js `ShaderChunk`); `color-space/gl` is the engine that composes it — the engine imports the data, never the reverse. Import the spaces you convert and name the conversion: `glsl(oklch, 'rgb')` → `vec3 oklch_rgb(vec3 c)`, the scalar library's shape one level down (cf. `oklch.rgb(l, c, h)`). `glsl(oklch)` bundles both directions; `glsl(oklch, p3)` routes a pair through their shared ancestor.
- Lean by default: a per-space import brings only its own dependency chain (~5 kB minified), not the ~200 kB catalog — and stays pure data (`oklch.code` is its raw GLSL for hand-embedding), so importing a chunk never drags the composer along. Byte-identical to the full catalog.
- Full-catalog tier `color-space/gl/all` routes any space by name — `glsl('rgb', 'oklch')` — for runtime `from`/`to` strings.
- Multi-conversion shaders: `glsl([[a,b], [c,d], …])` emits every entry with shared chunks deduped — paint in one space, gamut-test in another, one source.
- WGSL for WebGPU, mechanically translated from the same chunks (`wgsl(oklch)` lean, `color-space/gl/wgsl` by name).
- GL differential suite: every edge evaluated as JS in float64 against the scalar library (`test/gl.js`), all 590 generated GLSL sources compiled on WebGL2 (`test/gl-gpu.html`), and all 590 translated WGSL sources grammar-parsed in CI (`test/wgsl.js`) plus live WebGPU validation when available.
- Complete reference coverage — all 161 graph spaces pinned to either the colorjs.io differential suite or a cited authoritative value (134 points), each entry carrying its source URL (`test/bonafide.js`).
- Integrity sweep: every composed pair callable as bare functions (catches `this`-bound conversion hops).
- `meta.wiki` — the canonical Wikipedia article per space (90 spaces; per-anchor verified), from a new `@wiki` JSDoc tag.
- `meta.year` / `meta.by` / `meta.use` — provenance (when the space was introduced, by whom) and usage domain + current status for 139 spaces, from new `@year`/`@by`/`@use` JSDoc tags (cross-checked against each file's cited references).
- `color-space/wasm` default export mirroring the scalar API: `space.oklch.rgb(l, c, h)` for scalars, `space.rgb.oklch(buf)` for whole buffers — an `alloc()`'d buffer converts in place (zero-copy), any other array-like returns a converted copy.
- `color-space/lut`: any conversion as a `.cube` LUT — `cube(space.slog3, space.rec709)` — for DaVinci Resolve, Premiere, Final Cut, OBS, ffmpeg. Channelwise pairs (pure transfer curves, e.g. rec709→rgb) auto-emit LUT_1D_SIZE 4096; cross-channel pairs emit LUT_3D_SIZE 33 by default (17/33/65 Resolve convention). Every header carries the measured deviation of the interpolated lattice against the direct conversion at random off-lattice points (median + max, fractions of full scale), so the file states its own accuracy.
- LUT differential suite against the scalar library plus an end-to-end ffmpeg check: the generated `.cube` applied to a float frame by ffmpeg itself must reproduce the library (`test/lut.js`, `test/lut-ffmpeg.js`).
- Shaper LUTs — `cube(from, to, { shaper: true })` prepends the conversion's own tone diagonal as a 1D shaper (Resolve-flavor combined LUT_1D+LUT_3D cube; Resolve/OCIO read it): measured, a shaped 33³ beats a plain 65³ for camera-log → display at ⅙ the size (logc4→rec2020 4.1e-3 vs 5.7e-3); super-range clips at the shaper.
- `color-space/icc` — `profile(space.p3)` emits compact ICC v2 matrix+TRC display profiles for representable RGB working spaces; other bounded 1–4 channel spaces use sampled AToB/BToA CLUT profiles. Matrix colorants/TRCs derive mechanically from the space conversions and Bradford-adapt to the D50 PCS; output is pinned to Lindbloom/IEC values and host-verified through macOS ColorSync (`test/icc.js`, `test/icc-colorsync.js`).
- `color-space/data.json` — the registry as one language-neutral artifact: per-space metadata + conventional ranges, conversion-graph edges, gamut primaries, CIE whitepoints, the CIE 1931 2° color-matching functions, and the cited conformance triples the suite pins to (`npm run data`; registry-drift test-pinned like meta.js).
- `color-space-mcp` CLI (shipped by the `color-space` package) — zero-dependency MCP server over stdio JSON-RPC exposing `convert`/`space`/`spaces`/`cube`; driven end-to-end by `test/mcp.js`.
- Source-only repo, generated site — the website stages into `_site/` (`npm run landing` → `scripts/build-site.js`: web/ sources + runtime modules with root-relative imports + prerendered catalog, a per-space reference page each, sitemap/robots/llms) and deploys via GitHub Actions (`pages.yml`, full suite as the deploy gate); `web/` holds the site source, `docs/` only markdowns. Generated package artifacts (`data.json`, `types/*.d.ts`, `dist/`, `wasm/binary.js`) are produced by `prepare`; `prepublishOnly` rebuilds and runs source plus packed-consumer checks before publication.
- **Batch calling form on the JS hubs** — every wired pair now also takes an interleaved array-like of pixels and returns a new `Float64Array`: `space.rgb.oklch(pixels)`, for all 161 spaces. Stride follows each space's channel count (`rgb→cmyk` maps 3n→4n, `kelvin→rgb` 1n→3n), trailing params (ycbcr `kb`/`kr`) reach every pixel, and a batch of one is exactly the v2 calling convention — `rgb.lab([50, 50, 50])` is legal again. Batch ≡ scalar pinned bit-for-bit across every pair (`test/batch.js`).
- `color-space/lite` — the compact hub: exactly the WASM-covered 27 spaces (rgb/lrgb/xyz, OKLab family, CIE Lab/Luv + DIN99, HDR, camera logs) in plain JS, ~9 kB gzipped vs the catalog's ~55 kB. Same registry shape, both calling forms, `register()` included — the three hubs (`color-space`, `/lite`, `/wasm`) interchange conversion calls freely (wasm is the bare kernel: `range`/metadata/`register` live on the JS hubs); parity with the wasm space list is test-pinned.
- **WASM scalar kernels are true multi-value exports** — each edge is `rgb_lrgb(r, g, b) → (r′, g′, b′)` (jz multi-value; i64 f64-bit lanes mapped by the `jz:i64exp` custom section), so the module's ABI mirrors the scalar API and scalar calls never touch the working buffer. Batch loops destructure the same kernels per pixel — each formula exists exactly once in `wasm/batch.js` — and the two forms are pinned bit-identical on every pair.
- Migration guide rewritten from verified `v2.3.2` source diffs ([docs/migration.md](docs/migration.md)); linked from the README. The previous guide's central claim — "v2 normalized everything to 0–1" — was false (see the channel-range correction above), and its ×255 conversion recipes would have double-scaled correct v2 code.
- Identity conversions — `space.rgb.rgb(…)`, scalar and batch, on all three hubs (MCP `convert` included).
- Machine-readable loss semantics — `data.spaces.<name>.loss` (`projective` / `lookup` / `quantized`) + `lossNote` tag the inherently non-invertible nodes: kelvin, cct-duv, maxwell, wavelength, gray, rg, cmyk, munsell, acesproxy.
- `cct-duv`, preserving both dimensions of near-white chromaticity as correlated colour temperature plus signed CIE 1960 uv distance; projective at conventional Y=100.
- Explicit legal-range Y′CbCr spaces for BT.601 525-line (SMPTE-C), BT.601 625-line (PAL/EBU), BT.709, and BT.2020 non-constant-luminance, fixing primaries, transfer, coefficients, and range in each id.
- Human-LMS `maxwell` graph space for fixed-observer trichromatic receptor-catch chromaticity.
- Exact TypeScript declarations for every public export: fixed per-space scalar arities, graph batch overloads, WASM, all GL/WGSL entry points, ICC, LUT, MCP, utilities, transfers, CIE constants, whitepoints, and gamuts. NodeNext and Bundler resolution are checked against the packed package.
- Graph-based conversion wiring: shortest-path routing means any space can reach any other; `din99o`, `oklrab`, `oklrch`, and `jzczhz` are now reachable from all other spaces.
- `lab-d65` space for D65-illuminant Lab (display-native, distinct from ICC/CSS D50 Lab).
- Full TypeScript types regenerated and verified tsc-strict clean.
- 29 spaces differentially validated against colorjs.io.
- NaN guards for achromatic/black edge cases across `hsi`, `osaucs`, `lchuv`, `cam16`, and more.

### Changed

- Trailing params on composed paths bind to the target edge when the source edge is not parametric — `space.hsl.ycbcr(h, s, l, kb, kr)` now honors `kb`/`kr` (they were silently dropped); source-side params behave as before.
- Hubs own shallow copies of the space objects — loading one hub no longer rewires another. `register(space, reverse)` now requires explicit forward and reverse connections, rejects duplicate/reserved/disconnected registrations, and copies instead of mutating either input.
- Wiring runs one BFS per source instead of one per pair — full-catalog import ~3× faster, peak memory roughly halved.
- `kelvin` inverse is the CCT definition itself (nearest Planckian-locus point in CIE 1960 uv, Krystek locus): exact round-trip over the whole 1000–25000 K range (the previous McCamy cubic drifted ~4800 K at 25000 K); JS and GLSL in lockstep.
- Scalar calls fail fast on missing channels — `space.rgb.hsl(255, 0)` throws instead of returning NaNs. WASM additionally validates names, arity, strides, integer counts, active allocations, and destination capacity before touching memory.
- `types/index.d.ts` no longer declares named per-space exports that never existed at runtime; `ColorSpace.range` is required, `Convert` accepts the real trailing-param types (numbers, an lms matrix, a uvw illuminant).

- `meta.js` folded into `data.json` — one metadata artifact instead of two overlapping ones: `data.spaces` carries everything `meta` did plus `neighbors`, and the file adds gamuts/whitepoints/CMFs/conformance. `import meta from 'color-space/meta.js'` → `import data from 'color-space/data.json' with { type: 'json' }`; the site fetches the same file (one generator, `npm run data`).
- Space modules moved from the repo root into `spaces/` (one file per space) — the root now holds only the hubs and tools (`index`/`lite`/`hub`/`lut`/`icc`/`mcp`/`wasm` + shared `util`/`transfers`/`whitepoints`/`cie`/`gamuts`). **Public paths are unchanged**: the exports map routes `color-space/oklch.js` (and `color-space/oklch`) to `spaces/oklch.js`, and every root module keeps its exact-key export — pinned by the exports-map integrity test.

- **icacb**: PQ now encodes against the 203 cd/m² media white (ITU-R BT.2100/BT.2408), matching ictcp/jzazbz/izazbz — SDR white lands at I ≈ 0.58 like ICtCp instead of deep in the PQ toe. colour-science's `XYZ_to_ICaCb` (1 unit = 1 cd/m²) differs by exactly that scaling.
- **macboyn**: `l` range tightened to [0.4, 1] — the spectrum locus spans l 0.433–0.963 (CVRL Smith-Pokorny MB table; s verified against the same table: peak 1.002 at 405 nm, so [0, 1] is the canonical peak-unity scaling).
- **macboyn, xyy, uv, rg**: achromatic (black) inputs now sit at the white/neutral chromaticity instead of a diagram corner — black carries no chromaticity, and every chromaticity inverts to black at zero luminance.

### Fixed

- Benchmark/test libraries are development-only rather than `optionalDependencies`; a normal install now has zero transitive packages.
- Packed-consumer checks cover every exact export plus NodeNext/Bundler types, and the tarball includes the changelog and docs without the stale nested `types/package.json`.
- `yuv`/`yiq` → rgb no longer clamp to 0–1 (JS and GLSL) — out-of-gamut values pass through, per the library-wide rule.
- README no longer claims alpha pass-through (channels only) or blanket lossless round-trips (lossy nodes are tagged).
- Benchmark fed color-space 0–1 rgb values where it expects 0–255 — competitors got the intended color, this library got near-black. RGB→HEX is now omitted for color-space instead of timing a no-op; timings warm up, consume outputs, and report the median of seven samples.
- MCP version and space counts derive from `package.json` and the live registry instead of hard-coded literals; initialization negotiates the protocol version the server actually implements instead of echoing unknown client versions. The CLI now resolves npm's `.bin` symlink before its direct-execution check, so the installed `color-space-mcp` executable actually starts.
- Composed conversions routed through `rgb.xyb` or `coloroid.xyy` threw (`this` lost in graph composition).
- 15 dead or mis-attributed `@see` citations: ACES encodings paths, Ottosson colorpicker anchors, DIN99d/Coloroid DOIs, Xerox YES attribution, colour-science doc pages, freieFarbe atlas, Leica L-Log manual, DIN99 wiki.
- **oklab**: corrected sRGB linearization (fix also propagates to oklch, okhsl, okhsv).
- **rec2020**: BT.2020 OETF now canonical.
- **hcy**: reimplemented as Chilliant luma-HCY (was incorrect).
- **tsl, hcl, labh, yuv, jzczhz, yiq, acescg, gray, uvw, cam16**: confirmed-correct conversions.
- Fixed `lrgb` → `sRGB` linearization bug (regression from 2.x; closes #65).

### Notes

- Coloroid's corrected Nemcsics limit-color table and A=70/T=70/V=60 reference value are pinned; fractional hue grades interpolate along the polygon and round-trip exactly in-domain.

## [2.3.2] - 2024-xx-xx

### Fixed

- Fixed bug in linear sRGB → sRGB conversion (#65).

## [2.3.1] - 2024-xx-xx

### Added

- TypeScript type declarations added (`index.d.ts`).
- Minimal `lrgb` (linear sRGB) space.
- `oklab` RGB conversions.

## [2.3.0] - 2024-xx-xx

### Added

- `hsm` (Hue–Saturation–Mix) space.
- Space metadata (`meta`) field.

### Fixed

- Removed rounding from conversion outputs.

## [2.2.0] - 2024-xx-xx

### Added

- Expanded TypeScript declarations across all spaces.
- Type declaration references in package exports.

## [2.1.2] - 2023-xx-xx

### Added

- Type declaration references on all modules.

## [2.1.1] - 2023-xx-xx

### Fixed

- Fixed `coloroid` typo.

## [2.1.0] - 2023-xx-xx

### Added

- JSDoc-generated TypeScript types (`color-space.d.ts`).

## [2.0.1] - 2022-xx-xx

### Fixed

- `tsl`: L now normalized to 1.
- Simplified HSL formula.
- Added tests.

## [2.0.0] - 2022-xx-xx

Initial 2.x release.

---

[Unreleased]: https://github.com/colorjs/color-space/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/colorjs/color-space/compare/v2.3.2...v3.0.0
[2.3.2]: https://github.com/colorjs/color-space/compare/v2.3.1...v2.3.2
[2.3.1]: https://github.com/colorjs/color-space/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/colorjs/color-space/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/colorjs/color-space/compare/v2.1.2...v2.2.0
[2.1.2]: https://github.com/colorjs/color-space/compare/v2.1.1...v2.1.2
[2.1.1]: https://github.com/colorjs/color-space/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/colorjs/color-space/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/colorjs/color-space/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/colorjs/color-space/compare/v1.0.0...v2.0.0
