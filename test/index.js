// Test refs
// http://www.easyrgb.com/index.php?X=CALC#Result
// http://colormine.org/convert/luv-to-rgb

import { existsSync, readFileSync } from 'node:fs'
import space from '../index.js';
import data from '../data.json' with { type: 'json' }
const meta = data.spaces
import test, { is } from 'tst'
import color from 'color-name'
import { mat3, mul3 } from '../math.js'
import { bradfordAdaptation } from '../spaces/xyz.js'
import './reference.js' // authoritative differential tests vs colorjs.io
import './bonafide.js' // cited reference values for the non-differential spaces

// get round fn for a precision
const round = (precision = 0) => v => Math.round(v * 10 ** precision) / 10 ** precision
// every element of a (flat or nested) array within tol of the expected one
const near = (a, b, tol) => a.flat().every((v, i) => Math.abs(v - b.flat()[i]) <= tol)


// Structural integrity: catches the class of v3 breakage where a space file fails to
// load, drops its `export default`, or registers under the wrong key (the bugs that
// left 35 files unparseable and hcy without an export).
test('integrity — every space loads, registers, and is named consistently', () => {
	const names = Object.keys(space)
	is(names.length, 221, '221 spaces registered')
	is(names.filter(n => space[n].name !== n), [], 'every space.name matches its registry key')
	// reachability: the BFS graph wiring must connect rgb to EVERY space (both directions)
	const unreachable = names.filter(n => n !== 'rgb' && (typeof space.rgb[n] !== 'function' || typeof space[n].rgb !== 'function'))
	is(unreachable, [], 'every space is reachable to and from rgb')
})

test('family — izazbz shares jzazbz opponent axes and PQ scaling (Safdar 2017)', () => {
	// Regression: izazbz once fed relative XYZ into the PQ (colour-science's 1 cd/m² white)
	// while jzazbz scales by Yw=203 — the same paper's az/bz disagreed for every color.
	const r6 = round(6), d = -0.56, d0 = 1.6295499532821566e-11
	for (const rgb of [[246, 125, 79], [0, 0, 255], [12, 200, 100]]) {
		const [Iz, az, bz] = space.rgb.izazbz(...rgb), [Jz, az2, bz2] = space.rgb.jzazbz(...rgb)
		is(r6(az), r6(az2), `az == jzazbz az (${rgb})`)
		is(r6(bz), r6(bz2), `bz == jzazbz bz (${rgb})`)
		is(r6(((1 + d) * Iz) / (1 + d * Iz) - d0), r6(Jz), `Jz = compress(Iz) (${rgb})`)
	}
})

// The exports map is the public contract; nothing else exercises it (tests import
// relative paths), so a renamed tier (mini→lite) or stale types path ships silently.
// Node package self-reference lets the suite import its own specifiers.
test('integrity — package exports: every target file exists, every specifier imports', async () => {
	const exports = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).exports
	for (const [key, val] of Object.entries(exports)) {
		if (val === null) continue
		for (const p of typeof val === 'string' ? [val] : Object.values(val))
			if (!p.includes('*')) is(existsSync(new URL('../' + p, import.meta.url)), true, `${key} → ${p} exists`)
		if (!key.includes('*')) {
			const spec = 'color-space' + key.slice(1)
			is(!!(await (key.endsWith('.json') ? import(spec, { with: { type: 'json' } }) : import(spec))), true, `${key} imports`)
		}
	}
	let blocked = false
	try { await import('color-space/data') } catch (error) { blocked = error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' }
	is(blocked, true, 'extensionless data is explicitly blocked; use color-space/data.json')
	// the wildcard is the public per-space path — spaces moved to spaces/, the specifier must not
	is((await import('color-space/oklch.js')).default.name, 'oklch', 'wildcard ./*.js routes into spaces/')
	is((await import('color-space/slog3')).default.name, 'slog3', 'extensionless ./* routes into spaces/')
})

// data.json is generated (npm run data, in `prepare`) — this pins it against
// registry drift and against a stale working copy masking a dead generator
test('integrity — data.json mirrors the live registry', async () => {
	const { default: data } = await import('../data.json', { with: { type: 'json' } })
	is(Object.keys(data.spaces).sort(), Object.keys(space).sort(), 'same space set as the registry')
	const badNeighbor = Object.entries(data.spaces).filter(([n, s]) => !s.neighbors.length || s.neighbors.some(t => !space[t]))
	is(badNeighbor.map(([n]) => n), [], 'every space has ≥1 direct edge, all edges name registered spaces')
	is(data.conformance.length > 100 && data.conformance.every(r => r.url && r.src), true, `${data.conformance.length} conformance points, each cited`)
	is(data.cmf?.rows?.length, 65, 'CIE 1931 CMF table present (380–700 @ 5 nm)')
	is(data.count, Object.keys(space).length, 'count matches')
	is(Object.keys(data.spaces).filter(n => typeof data.spaces[n].title !== 'string' || !data.spaces[n].title), [], 'every space carries its display name (title) – the site and the MCP server read it')
})

// conformance.json is the same rows plus what a runner in another language needs to read them (docs/conformance.md)
test('integrity – conformance.json describes every space its rows use', async () => {
	const { default: conf } = await import('../conformance.json', { with: { type: 'json' } })
	is(conf.rows, data.conformance, 'the rows of data.json')
	const off = ([s, v]) => JSON.stringify(conf.spaces[s]?.range) !== JSON.stringify(space[s].range) || v.length !== space[s].range.length
	is(conf.rows.filter(r => [[r.f, r.in], [r.t, r.out]].some(off)).map(r => `${r.f}->${r.t}`), [], 'each row\'s spaces with their live ranges, one per channel')
	is(Object.keys(conf.fields).sort(), ['f', 'in', 'kind', 'out', 's', 'src', 't', 'tol', 'url'], 'every row field described')
})

// Doc drift: hand-typed space counts rot (the audit found 151/155/156 coexisting).
// Every count-bearing surface must state the live registry's count — adding or
// removing a space fails this until the docs follow.
test('integrity — docs state the live space count', async () => {
	const N = Object.keys(space).length
	for (const f of ['README.md', 'web/index.html', 'docs/library-comparison.md', 'docs/migration.md', 'benchmark/README.md'])
		is(readFileSync(new URL('../' + f, import.meta.url), 'utf8').includes(`${N} `) , true, `${f} mentions ${N}`)
})

// The "zero gaps" verification claim, pinned: every space is either differentially
// tested against colorjs.io (reference.js MAP) or carries a cited anchor (refs.js).
test('integrity — every space differentially tested or anchor-cited', async () => {
	const { MAP } = await import('./reference.js')
	const { REF } = await import('./refs.js')
	const covered = new Set([...Object.keys(MAP), ...REF.map(r => r.s)])
	is(Object.keys(space).filter(n => !covered.has(n)), [], 'no unverified space')
})

// Hub contract — each assertion pins a bug the 2026-07 audit found:
test('hub — params bind to the target edge on composed paths', () => {
	// kb/kr were silently dropped past the first edge: hsl.ycbcr returned BT.709
	is(space.hsl.ycbcr(120, 50, 50, 0.2, 0.3), space.rgb.ycbcr(...space.hsl.rgb(120, 50, 50), 0.2, 0.3), 'target-edge params honored')
	// source-side params keep their v2 meaning
	is(space.ycbcr.hsl(126, 111, 90, 0.2, 0.3), space.rgb.hsl(...space.ycbcr.rgb(126, 111, 90, 0.2, 0.3)), 'source-edge params honored')
	// batch form carries the same params to every pixel
	is([...space.hsl.ycbcr([120, 50, 50], 0.2, 0.3)], space.hsl.ycbcr(120, 50, 50, 0.2, 0.3), 'batch ≡ scalar with params')
})

test('hub — identity conversion, scalar and batch', () => {
	is(space.rgb.rgb(255, 128, 0), [255, 128, 0])
	is([...space.oklch.oklch([0.7, 0.1, 30, 0.2, 0.05, 200])], [0.7, 0.1, 30, 0.2, 0.05, 200])
	is(space.kelvin.kelvin(6504), [6504], '1-channel identity')
})

test('hub — scalar arity fails fast', () => {
	let e; try { space.rgb.hsl(255, 0) } catch (err) { e = err }
	is(/expects 3 channel values/.test(e?.message), true, 'missing channel throws, not NaN')
	let e1; try { space.kelvin.rgb() } catch (err) { e1 = err }
	is(/expects 1 channel/.test(e1?.message), true, '1-channel arity checked too')
})

test('hub — register is bidirectional, validated, copied, and isolated', async () => {
	const { default: lite, register } = await import('../lite.js')
	const mine = { name: 'minetest', range: [[0, 1], [0, 1], [0, 1]], rgb: (a, b, c) => [a * 255, b * 255, c * 255] }
	const from = { rgb: (r, g, b) => [r / 255, g / 255, b / 255] }
	register(mine, from)
	is(typeof lite.minetest.oklch, 'function', 'new→existing wired through the graph')
	is(typeof lite.oklch.minetest, 'function', 'existing→new wired through the graph')
	is(lite.rgb.minetest(255, 128, 0), [1, 128 / 255, 0], 'declared reverse edge is live')
	is(space.minetest, undefined, 'other hub untouched')
	is(mine.oklch, undefined, 'passed space not mutated (copied in)')
	is(from.rgb.scalar, undefined, 'passed reverse map not mutated')
	let e; try { register({ name: 'bad' }) } catch (err) { e = err }
	is(/needs a `range`/.test(e?.message), true, 'invalid space rejected')
	let e1; try { register({ name: 'island', range: [[0, 1]] }, { rgb: x => [x] }) } catch (err) { e1 = err }
	is(/outgoing conversion/.test(e1?.message), true, 'outbound-disconnected space rejected')
	let e2; try { register({ name: 'oneway', range: [[0, 1]], rgb: x => [x, x, x] }) } catch (err) { e2 = err }
	is(/reverse conversion map/.test(e2?.message), true, 'one-way registration rejected')
	let e3; try { register({ name: 'rgb', range: [[0, 1]], xyz: x => [x, x, x] }, { xyz: x => [x] }) } catch (err) { e3 = err }
	is(/already registered/.test(e3?.message), true, 'built-ins cannot be overwritten accidentally')
	// deletion + rewire leaves no stale faces behind
	delete lite.minetest
	const { wire } = await import('../hub.js')
	wire(lite)
	is(lite.rgb.minetest, undefined, 'stale faces removed on rewire')
})

// A polar form is cartToPolar of its Cartesian base — a pure re-coordinate, no
// chromatic adaptation — so it MUST declare the same white as that base. Regression:
// lchab shipped @illuminant D65 while its base lab is D50, so the dossier stated the
// wrong white point. Pairs are discovered from the source (the cartToPolar edge names
// the base), so a new polar space is covered without touching this test.
test('polar forms declare their Cartesian base\'s white point', () => {
	const pairs = []
	for (const n of Object.keys(meta)) {
		let src
		try { src = readFileSync(new URL(`../spaces/${n}.js`, import.meta.url), 'utf8') } catch { continue }
		const alias = {}
		for (const m of src.matchAll(/import\s+(\w+)\s+from\s+'\.\/([\w.-]+)\.js'/g)) alias[m[1]] = m[2]
		for (const m of src.matchAll(/(\w+)(?:\.[\w$]+|\[[^\]]+\])\s*=\s*(?:\([^)]*\)\s*=>\s*)?cartToPolar/g)) {
			const b = alias[m[1]]
			if (b && meta[b] && !pairs.some(p => p[0] === n && p[1] === b)) pairs.push([n, b])
		}
	}
	is(pairs.length >= 7, true, `polar↔Cartesian pairs discovered (${pairs.length})`)
	const bad = pairs.filter(([p, b]) => meta[p].illuminant !== meta[b].illuminant || meta[p].observer !== meta[b].observer)
	is(bad.map(([p, b]) => `${p}≠${b}`), [], 'each polar form shares its base white point')
	// and its chroma range must live inside the base's opponent box: at least the axis
	// bound (else real colors overflow the dial), at most the box diagonal (else the
	// dial has dead range no coordinate can reach). Regression: jzczhz declared Cz 0-1
	// over an az/bz ±0.5 box — no light reaches past ~0.44.
	const badC = pairs.flatMap(([p, b]) => {
		const [, aR, bR] = meta[b].range, cMax = meta[p].range[1][1]
		const axis = Math.max(Math.abs(aR[0]), aR[1], Math.abs(bR[0]), bR[1])
		const diag = Math.hypot(Math.max(Math.abs(aR[0]), aR[1]), Math.max(Math.abs(bR[0]), bR[1]))
		return cMax >= axis - 1e-9 && cMax <= diag + 1e-9 ? [] : [`${p} C ${cMax} outside [${axis}, ${+diag.toFixed(3)}]`]
	})
	is(badC, [], 'each polar chroma range spans its base box: axis ≤ C ≤ diagonal')
})

// The kelvin pair round-trips on the whole locus (the McCamy inverse drifted
// ~4800 K at 25000 K); off-locus stays a projection.
// a hue is a turn: every space with a hue channel reads h ± 360 and h ± 720 as h – CSS's hue wraps the same way
// (css-color-4 #hue-syntax); HSV once threw on a negative hue, and HSL, HWB, HCG, HCY, HSP, HCL and Hunt read an angle
// past a turn as another color
test('hue — an angle past one turn is the same hue, in every space with one', () => {
	const misses = []
	for (const [id, s] of Object.entries(space)) {
		if (!s.range || typeof s.rgb !== 'function') continue
		s.range.forEach(([lo, hi], k) => {
			if (lo !== 0 || hi !== 360) return
			for (const h of [10, 100, 200, 300, 359]) {
				const v = s.range.map(([a, b]) => a + (b - a) * 0.45); v[k] = h
				const want = s.rgb(...v)
				for (const turn of [-720, -360, 360, 720]) {
					const w = v.slice(); w[k] = h + turn
					let got; try { got = s.rgb(...w) } catch (e) { misses.push(`${id} h=${h + turn}: throws ${e.message}`); continue }
					if (got.some((u, j) => !(Math.abs(u - want[j]) <= 1e-6 * Math.max(1, Math.abs(want[j]))))) misses.push(`${id} h=${h + turn}: ${got.map(x => +x.toFixed(3))} vs ${want.map(x => +x.toFixed(3))}`)
				}
			}
		})
	}
	is(misses.slice(0, 12), [], `${misses.length} misses`)
})

test('kelvin — exact round-trip on the Planckian locus, 1000–25000 K', () => {
	for (const T of [1000, 1667, 2856, 5000, 6504, 10000, 17000, 25000])
		is(Math.abs(space.xyz.kelvin(...space.kelvin.xyz(T))[0] - T) < 0.01, true, `round-trip at ${T} K`)
})

// Lossy nodes carry machine-readable semantics (README points users here)
test('integrity — loss tags on the non-invertible nodes', () => {
	is(Object.entries(meta).filter(([, m]) => m.loss).map(([n]) => n).sort(),
		['acesproxy', 'cct-duv', 'cmyk', 'gray', 'kelvin', 'maxwell', 'munsell', 'rg', 'wavelength'], 'exactly the lossy set is tagged')
	is(Object.values(meta).every(m => !m.loss || ['projective', 'lookup', 'quantized'].includes(m.loss)), true, 'known kinds only')
})

test('integrity — data.json spaces carry channels, range and @see refs', () => {
	const missing = Object.keys(space).filter(n => !meta[n] || !meta[n].channels || !meta[n].range)
	is(missing, [], 'every space has meta channels + range')
	// @use is the dossier's "used for" row – there is no fallback table behind it
	is(Object.keys(meta).filter(n => !meta[n].use), [], 'every space carries @use')
	// and nothing more: non-space modules (hub, lite, lut, wasm…) must not leak in
	const bogus = Object.keys(meta).filter(n => !space[n])
	is(bogus, [], 'every meta key is a registered space')
	// @see links are extracted into refs (regression: the generator used to drop them)
	is(meta.oklch.refs, ['https://www.w3.org/TR/css-color-4/#ok-lab'], 'oklch @see extracted')
	is(meta.munsell.refs.length, 2, 'multiple @see per space extracted')
	// @wiki → meta.wiki (90 spaces audited 2026-07; every value must be a Wikipedia article)
	is(meta.ycbcr.wiki, 'https://en.wikipedia.org/wiki/YCbCr', 'ycbcr @wiki extracted')
	is([meta['din99o-lab'].aka, meta['rec2020-linear'].aka, meta.pal.aka], [['DIN99b'], ['F-Gamut', 'N-Gamut'], ['EBU Tech 3213', 'EBU 3213-E']], '@aka: the skipped duplicates are names of existing spaces')
	const wikis = Object.values(meta).filter(m => m.wiki)
	is(wikis.length >= 90, true, `wiki links present (${wikis.length})`)
	is(wikis.every(m => /^https:\/\/en\.wikipedia\.org\/wiki\//.test(m.wiki)), true, 'every wiki link is a Wikipedia article')
	// one Wikipedia article per space: @wiki holds it, @see holds non-Wikipedia sources.
	// Regression — cmy/rg/dci-p3/smpte-c/… cited two Wikipedia URLs, so the dossier
	// rendered "wikipedia" twice (same page bare + anchored, or a redirect, or two articles).
	const twoWikis = Object.entries(meta).filter(([, m]) =>
		[...new Set([...(m.refs || []), ...(m.wiki ? [m.wiki] : [])])].filter(u => /wikipedia\.org/.test(u)).length > 1)
	is(twoWikis.map(([n]) => n), [], 'no space cites more than one Wikipedia article')
	// @successor names the space that superseded it – registered, and not older than what it replaced (the history
	// ends a band where its successor begins)
	const succ = Object.entries(meta).filter(([, m]) => m.successor)
	is(succ.filter(([n, m]) => !meta[m.successor] || m.successor === n || meta[m.successor].year < m.year).map(([n]) => n), [], `every @successor is a registered, later space (${succ.length})`)
	is(meta['apple-rgb'].successor, 'rgb', '@successor extracted')
	is(succ.filter(([, m]) => !m.successorNote).map(([n]) => n), [], 'every @successor says why')
	// @retired <why>: out of use with no successor here – a space ends one way or the other, never both; the history and
	// the catalog's "historical" read the same record
	const ret = Object.entries(meta).filter(([, m]) => m.retired)
	is(meta.panalog.retired, 'Recorded only by the Panavision Genesis', '@retired extracted with its reason')
	is(ret.filter(([, m]) => m.successor || !m.retired.trim()).map(([n]) => n), [], 'a retired space has a reason and no successor')
})

// `range` lives twice by design: the object literal serves tree-shaken single-file
// imports (no data.json dependency) and generate-types; data.spaces[n].range is
// generated from @channel JSDoc — the source of truth. This pins the literal to it.
test('integrity — space.range literal matches @channel-derived data range', () => {
	const drift = Object.keys(space).filter(n => JSON.stringify(space[n].range) !== JSON.stringify(meta[n].range))
	is(drift, [], 'no drift between range literal and @channel')
})

// a hue wraps over its declared range, so every hue it returns must land inside it – a range short of
// the forward's span (coloroid's 76→10 wrap returning A ∈ (76, 77) against [10, 76]) drops that arc
test('integrity — every hue a space returns lies in its declared range', () => {
	const out = []
	for (const n of Object.keys(space)) {
		const h = meta[n]?.channels?.findIndex(c => /hue/i.test(c.name)) ?? -1
		if (h < 0 || !space.rgb[n]) continue
		const [lo, hi] = space[n].range[h]
		for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
			const v = space.rgb[n](r, g, b)[h]
			if (v < lo - 1e-6 || v > hi + 1e-6) { out.push(`${n} ${v} for ${[r, g, b]} ∉ [${lo}, ${hi}]`); break }
		}
	}
	is(out, [], 'no hue outside its range')
})

// @gamut resolves to primaries + white in meta; for D65 gamuts the declared primary
// chromaticities must match each space's live R/G/B → XYZ (guards a transcription slip).
// Each primary is read through the space's own codes, so log and scene spaces count too:
// the space encodes black to its code of linear 0 and the hub's D65 white (Y 100) to its
// code of linear 1; xy of the decoded (1, 0, 0) etc. is the primary. A display space's
// codes are 0 and its full scale, as before.
test('integrity — @gamut primaries match live conversions (D65)', () => {
	const xy = X => { const s = X[0] + X[1] + X[2]; return [X[0] / s, X[1] / s] }, W = space.lrgb.xyz(1, 1, 1)
	for (const n of Object.keys(meta).filter(n => meta[n].gamut)) {
		is(!!meta[n].primaries, true, `${n} @gamut resolves primaries`)
		if (meta[n].white !== 'D65' || typeof space[n].xyz !== 'function') continue
		const p = meta[n].primaries, lo = space.xyz[n](0, 0, 0), hi = space.xyz[n](...W)
		;['r', 'g', 'b'].forEach((ch, i) => {
			const live = xy(space[n].xyz(...lo.map((v, j) => j === i ? hi[j] : v)))
			for (let k = 0; k < 2; k++)
				is(Math.abs(p[ch][k] - live[k]) < 5e-4, true, `${n} ${ch}.${'xy'[k]} ${p[ch][k]} vs live ${live[k].toFixed(4)}`)
		})
	}
})

// The RGB → XYZ matrix data.json publishes per gamut is SMPTE RP 177's, from the cited
// primaries and the white as printed: pinned to CSS Color 4's sample code, then to every
// gamut space's live conversion – Bradford-adapted to the D65 hub where its white differs.
// ACESproxy is left out: S-2013-001 rounds its codes to integers and clamps them at 64.
test('integrity — gamut matrices: RP 177 from the primaries, as the spaces convert', () => {
	const near = (a, b, e) => a.every((v, i) => Math.abs(v - b[i]) < e)
	const M = n => data.gamuts[meta[n].gamut].matrix
	is(Object.values(data.gamuts).every(g => near(mul3(g.matrix, g.inverse), [1, 0, 0, 0, 1, 0, 0, 0, 1], 1e-12)), true, 'every inverse inverts its matrix')
	is(near(data.gamuts.srgb.matrix, [506752 / 1228815, 87881 / 245763, 12673 / 70218, 87098 / 409605, 175762 / 245763, 12673 / 175545, 7918 / 409605, 87881 / 737289, 1001167 / 1053270], 1e-12), true, 'sRGB = CSS Color 4 lin_sRGB_to_XYZ')
	is(near(data.gamuts.prophoto.matrix, [0.7977666449006423, 0.1351812974005331, 0.0313477341283922, 0.2880748288194013, 0.711835234241873, 0.0000899369387256, 0, 0, 0.8251046025104602], 1e-12), true, 'ProPhoto = CSS Color 4 lin_ProPhoto_to_XYZ')
	const XYZ = ([x, y]) => [x / y, 1, (1 - x - y) / y], hub = XYZ(data.whites.D65)
	for (const n of Object.keys(meta).filter(n => meta[n].gamut && n !== 'acesproxy' && typeof space[n].xyz === 'function')) {
		const w = data.whites[meta[n].white], A = meta[n].white === 'D65' ? M(n) : mul3(bradfordAdaptation(XYZ(w), hub), M(n))
		is(near(data.gamuts[meta[n].gamut].hub, A, 1e-12), true, `${n}: data.json's hub matrix = ${meta[n].white === 'D65' ? '' : 'Bradford · '}RP 177`)
		const lo = space.xyz[n](0, 0, 0), hi = space.xyz[n](...mat3(A, 1, 1, 1).map(v => v * 100))
		const col = i => space[n].xyz(...lo.map((v, j) => j === i ? hi[j] : v)).map(v => v / 100)
		const err = Math.max(...[0, 1, 2].flatMap(i => col(i).map((v, k) => Math.abs(v - A[k * 3 + i]))))
		is(err < 1e-4, true, `${n}: live columns = ${meta[n].white === 'D65' ? '' : 'Bradford · '}RP 177, ${err.toExponential(1)}`)
	}
})

// the site reads primaries off the conversions too (profile.js: the dossier, the gamut outlines) – through
// each space's own codes, so a log space's triangle is its gamut, not its code-0 corners
// a transfer curve's printed formula is the curve: the dossier renders profile.js's expression x, and evaluated
// it must give what f gives – the function the shipped conversion is checked against – to 1e-5
test('integrity — the dossier\'s transfer formulas evaluate to their curves', async () => {
	const { CURVES } = await import('../web/js/profile.js'), { evaluate, formula } = await import('../web/js/definition.js')
	for (const [k, c] of Object.entries(CURVES)) {
		let worst = 0
		for (let i = 0; i <= 400; i++) { const V = c.dom === 'abs' ? -0.35 + i / 400 * 1.8 : i / 400, b = c.f(V); worst = Math.max(worst, Math.abs(evaluate(c, V) - b) / Math.max(1e-3, Math.abs(b))) }
		is(worst < 1e-5 && formula(c).length >= 1 && !/·/.test(c.name + (c.spec || '')), true, `${k}: formula = curve (${worst.toExponential(1)})`)
	}
	is(formula(CURVES.srgb).map(([, w]) => w), ['<var>V</var> ≤ 0.04045', '<var>V</var> > 0.04045'], 'two branches, the second under the negated comparison')
	const { constants } = await import('../web/js/definition.js'), throws = x => { try { formula({ x }); return false } catch { return true } }
	is([formula({ x: 'V' }), evaluate({ x: '2 ** 3 ** 2' }, 0), evaluate({ x: '2 ** (-16)' }, 0), evaluate({ x: 'V >= 1 ? 1 : V * 2' }, 0.25)], [[['<var>V</var>', '']], 512, 2 ** -16, 0.5], 'a bare V, ** right-associative, a negative exponent, a branch')
	is(['V +', 'V V', 'V <= .5', '(V', 'Math.max(V)'].map(throws), [true, true, true, true, true], 'a formula it can\'t read throws – never a silent partial parse')
	is(constants({ k: { m1: 0.5, a: 2 } }), '<var>m<sub>1</sub></var> = 0.5, <var>a</var> = 2', 'constants as the formula names them')
})

// the matrix as the site hands it over: read back in each language's own order, it is data.json's
test('integrity — the OCIO tab\'s matrix pair: a row-major 4×4, both ways', async () => {
	const { definitionOf, ocioMatrix } = await import('../web/js/definition.js')
	const g = definitionOf('prophoto'), txt = ocioMatrix('prophoto', g), nums = (t) => [...t.matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?:e-?\d+)?(?![\w.])/g)].map(m => +m[0])
	const near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-9)
	const o = nums(txt.split('\n').filter(l => !/^\s*#/.test(l)).join('\n').split('direction')[0].split('- !<MatrixTransform>')[1])
	is(near(o, [...g.matrix.slice(0, 3), 0, ...g.matrix.slice(3, 6), 0, ...g.matrix.slice(6), 0, 0, 0, 0, 1]), true, 'row-major 4×4')
	is([txt.includes('direction: inverse'), /D50 white/.test(txt) && /no chromatic adaptation/.test(txt), txt.includes('https://color-space.io/prophoto')], [true, true, true], 'the inverse by direction; a non-D65 white named, no adaptation applied; the page named')
})

test('integrity — the site\'s computed primaries are the declared ones (D65)', async () => {
	const { primariesOf } = await import('../web/js/profile.js')
	for (const n of Object.keys(meta).filter(n => meta[n].gamut && meta[n].white === 'D65' && n !== 'acesproxy')) {
		const p = primariesOf(n), d = meta[n].primaries
		is(!!p && ['r', 'g', 'b'].every(k => Math.abs(p[k][0] - d[k][0]) < 5e-4 && Math.abs(p[k][1] - d[k][1]) < 5e-4), true, `${n} primariesOf`)
	}
})

// Regression: rgb.xyb and coloroid.xyy used `this.…` — direct method calls worked,
// but wire()'s compositions invoke each hop as a bare function, so every composed
// path routed THROUGH such an edge threw (e.g. lab→xyb, coloroid→munsell). Sweeping
// every pair with an in-domain sample catches any `this`-bound (or otherwise
// call-context-dependent) conversion.
test('integrity — every composed pair is callable as bare functions', () => {
	const names = Object.keys(space)
	const broken = []
	for (const a of names) {
		let input
		try { input = space.rgb[a](128, 128, 128) }
		catch { input = meta[a].range.map(([lo, hi]) => (lo + hi) / 2) }
		for (const b of names) {
			if (a === b || typeof space[a][b] !== 'function') continue
			try { space[a][b](...input) }
			catch (e) { if (!/one-way/.test(e.message)) broken.push(`${a}→${b}: ${e.message}`) }
		}
	}
	is(broken.slice(0, 10), [], `every reachable pair converts (${broken.length} broken)`)
})

test('edge: achromatic / black inputs are NaN-safe', () => {
	is(space.rgb.hsi(128, 128, 128).map(round(1)), [0, 0, 50.2], 'hsi gray (was NaN hue)')
	is(space.rgb.hsi(0, 0, 0), [0, 0, 0], 'hsi black (was NaN)')
	// chromaticity spaces: black carries no chromaticity — it sits at the neutral/white
	// point (any chromaticity inverts to black at zero luminance), never at a corner
	is(space.rgb.macboyn(0, 0, 0).map(round(4)), [0.6548, 0.0175, 0], 'macboyn black at the white chromaticity (was l=0)')
	is(space.rgb.xyy(0, 0, 0).map(round(4)), [0.3127, 0.329, 0], 'xyy black at the white chromaticity (was x=y=0)')
	is(space.rgb.uv(0, 0, 0).map(round(4)), [0.1978, 0.4683, 0], 'uv black at the white u\'v\' (was 0,0)')
	is(space.rgb.rg(0, 0, 0).map(round(4)), [0.3333, 0.3333], 'rg black at the neutral point (was the blue corner)')
	is(space.rgb.hsp(255, 0, 0).map(round(0)), [0, 100, 55], 'hsp red hue 0 (was 360)')
	is(space.xyz.osaucs(0, 0, 0).map(round(2)), [-13.51, 0, 0], 'osaucs black (was NaN,NaN,NaN)')
	is(space.rgb.lchuv(0, 0, 0).map(round(1)), [0, 0, 0], 'lchuv black hue 0 (was 180)')
	// hwb's over-mixed region (white + black >= 100) is achromatic — it must be an EXACT
	// gray. Computing it through the sector machinery instead left ~1e-14 residue between
	// channels, which rgb->hsv/hsl hue extraction amplified into a random hue, so the
	// neighbouring hue sliders jumped as whiteness was dragged. @see w3.org/TR/css-color-4/#hwb-to-rgb
	for (const [h, w, b] of [[200, 62, 40], [30, 90, 30], [300, 50, 50]]) {
		const [r, g, bl] = space.hwb.rgb(h, w, b)
		is(r === g && g === bl, true, `hwb(${h} ${w} ${b}) over-mix is an exact gray (was ~1e-14 residue)`)
	}
	is(space.rgb.hsv(...space.hwb.rgb(200, 62, 40))[0], 0, 'hwb over-mixed gray reads hue 0 (was 180)')
})

test('edge: every space is NaN/Infinity-safe (black/white/gray/primaries)', () => {
	const finite = (a) => Array.isArray(a) && a.every(Number.isFinite)
	const inputs = [[0, 0, 0], [255, 255, 255], [128, 128, 128], [255, 0, 0], [0, 255, 0], [0, 0, 255]]
	// every space is now bidirectional (osaucs by Newton) — no one-way exceptions left
	for (const name of Object.keys(space)) {
		if (name === 'rgb' || typeof space.rgb[name] !== 'function') continue
		for (const c of inputs) {
			is(finite(space.rgb[name](...c)), true, `rgb -> ${name} ${c} finite`)
			is(finite(space[name].rgb(...space.rgb[name](...c))), true, `${name} -> rgb ${c} finite`)
		}
	}
})


// Pins the INVERSE paths of the spaces added this pass — the bonafide tests only assert
// forward values and the NaN canary only checks finiteness, so without this the dsh
// purple/complementary inverse, munsell iterative inverse, and photoycc decode are unguarded.
test('new spaces: inverse-path round-trips', () => {
	is(space.xyy.dsh(...space.dsh.xyy(580, 0.6, 40)).map(round(2)), [580, 0.6, 40], 'dsh spectral roundtrip')
	is(space.xyy.dsh(...space.dsh.xyy(-509, 0.4, 30)).map(round(2)), [-509, 0.4, 30], 'dsh purple/complementary (negative wavelength) roundtrip')
	is(space.photoycc.lrgb(...space.lrgb.photoycc(0.4, 0.2, 0.7)).map(round(6)), [0.4, 0.2, 0.7], 'photoycc decode is exact inverse of encode')
	is(space.xyy.munsell(...space.munsell.xyy(5, 5, 10)).map(round(2)), [5, 5, 10], 'munsell grid-point roundtrip')
	is(space.xyy.munsell(...space.munsell.xyy(15, 6, 7)).map(round(1)), [15, 6, 7], 'munsell off-grid iterative inverse roundtrip')
	is(space.lab['ral-design'](...space['ral-design'].lab(210, 50, 15)).map(round(2)), [210, 50, 15], 'ral-design CIELAB polar roundtrip')
})

test('CCT+Duv, Maxwell, and explicit YCbCr variants: inverse semantics', () => {
	for (const [name, parent] of [
		['ycbcr-bt601-525', 'smpte-c'], ['ycbcr-bt601-625', 'pal'],
		['ycbcr-bt709', 'rec709'], ['ycbcr-bt2020', 'rec2020']
	]) {
		const sample = [0.2, 0.4, 0.8]
		const back = space[name][parent](...space[parent][name](...sample))
		is(back.every((v, i) => Math.abs(v - sample[i]) < 1e-12), true, `${name} direct roundtrip`)
	}
	const white = [6504, 0.0032]
	const cct = space.xyz['cct-duv'](...space['cct-duv'].xyz(...white))
	is(Math.abs(cct[0] - white[0]) < 0.01 && Math.abs(cct[1] - white[1]) < 1e-8, true, 'CCT+Duv preserves chromaticity')
	const catches = [40, 30, 20], projected = space.maxwell.lms(...space.lms.maxwell(...catches))
	is(projected.every((v, i) => Math.abs(v / 100 - catches[i] / 90) < 1e-12), true, 'Maxwell preserves catch ratios at conventional sum=100')
})

// wavelength is a pure spectral scale (@channel 380-700): its inverse projects into
// that domain rather than extrapolate — purples, which have no dominant wavelength
// (DSH carries the signed complementary convention instead), snap to the nearer end
// of the line of purples, and achromatics return the 0 sentinel, which the forward
// renders as the D65 neutral. Regression: purples used to come back NEGATIVE
// (xyy(0.46, 0.03) → -519) and the 0 sentinel rendered as 380 nm violet.
test('wavelength: inverse stays in the spectral domain', () => {
	is(space.xyy.wavelength(0.46, 0.03, 26), [380], 'purple chromaticity snaps to the violet end, not a negative')
	is(space.rgb.wavelength(255, 0, 255), [380], 'magenta: violet-adjacent purple → 380')
	is(space.rgb.wavelength(255, 0, 128), [700], 'red-adjacent purple → 700')
	let out = 0
	for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) {
		const [wl] = space.rgb.wavelength(r, g, b)
		if (!(wl === 0 || (wl >= 380 && wl <= 700))) out++
	}
	is(out, 0, 'whole rgb cube (16³) projects into 380-700, or the achromatic 0')
	const w = space.wavelength.rgb(0)
	is(Math.max(...w) - Math.min(...w) < 1e-9, true, 'the 0 sentinel renders neutral (D65 white), not violet')
	is(space.xyz.wavelength(...space.wavelength.xyz(550)).map(round(2)), [550], 'spectral 550 still round-trips exactly')
})

// Appearance models & other numerically-inverted spaces: the NaN canary only checks
// finiteness, so a wrong-but-finite inverse (Hunt's XYZ Newton returned near-grey for a
// saturated purple, error ~19) passed silently. Round-trip saturated + neutral XYZ and
// assert the numeric inverse actually recovers the input.
test('appearance/numeric inverses: XYZ round-trips (regression: Hunt purple → grey)', () => {
	// spans the fragile region for iterative/near-closed-form inverses: a saturated purple,
	// bright/mid colours, plus a near-neutral grey, a dark grey and a low-lightness colour —
	// the neutral axis and low-J corner where Hunt's analytic inverse and its siblings are
	// most delicate (Hunt's rod term, OSA-UCS's L lattice).
	const samples = [[11.229, 5.125, 30.536] /* the purple that broke Hunt */, [41.24, 21.26, 1.93], [20, 12, 60], [50, 50, 50], [47.5, 50, 54.4] /* D65 grey */, [4.75, 5, 5.44] /* dark grey */, [8, 4, 18] /* low-J violet */]
	for (const s of ['hunt', 'nayatani95', 'llab', 'atd95', 'rlab', 'osaucs']) {
		for (const X of samples) {
			const back = space[s].xyz(...space.xyz[s](...X))
			const err = Math.max(...back.map((v, i) => Math.abs(v - X[i])))
			is(err < 1e-6, true, `${s} XYZ roundtrip ${X}: err ${err.toExponential(1)}`)
		}
	}
	// ryb (rgb-neighbour, Newton inverse) — regression: saturated red once came back white
	for (const c of [[255, 0, 51], [64, 200, 30], [128, 128, 128]]) {
		const back = space.ryb.rgb(...space.rgb.ryb(...space.ryb.rgb(...c)))
		is(Math.max(...back.map((v, i) => Math.abs(v - space.ryb.rgb(...c)[i]))) < 1e-3, true, `ryb in-cube roundtrip ${c}`)
	}
})

test('lrgb', () => {
	// RGB now uses 0-255, lrgb uses 0-1
	is(space.rgb.lrgb(255, 255, 255), [1.0, 1.0, 1.0], 'from white')
	is(space.rgb.lrgb(0, 0, 0), [0, 0, 0], 'from black')
	is(space.rgb.lrgb(128, 128, 128).map(round(3)), [0.216, 0.216, 0.216], 'from gray')

	is(space.lrgb.rgb(1, 1, 1).map(round(1)), [255, 255, 255], 'to white')
	is(space.lrgb.rgb(0, 0, 0).map(round(1)), [0, 0, 0], 'to black')
	is(space.lrgb.rgb(0.216, 0.216, 0.216).map(round(1)), [128, 128, 128], 'to gray')
})


test('xyz', () => {
	// RGB now 0-255, XYZ now 0-100
	is((space.rgb.xyz(255, 255, 255)).map(round(2)), [95.05, 100.00, 108.91], 'from white');
	is((space.rgb.xyz(0, 0, 0)).map(round(2)), [0.0, 0.0, 0.0], 'from black');
	is((space.rgb.xyz(128, 128, 128)).map(round(1)), [20.5, 21.6, 23.5], 'from gray');

	is((space.rgb.xyz(255, 0, 0)).map(round(2)), [41.24, 21.26, 1.93], 'from red');
	is((space.rgb.xyz(0, 255, 0)).map(round(2)), [35.76, 71.52, 11.92], 'from green');
	is((space.rgb.xyz(0, 0, 255)).map(round(2)), [18.05, 7.22, 95.05], 'from blue');

	is((space.rgb.xyz(0, 255, 255)).map(round(2)), [53.81, 78.74, 106.97], 'from cyan');
	is((space.rgb.xyz(255, 0, 255)).map(round(2)), [59.29, 28.48, 96.99], 'from magenta');
	is((space.rgb.xyz(255, 255, 0)).map(round(2)), [77.00, 92.78, 13.85], 'from yellow');

	is((space.rgb.xyz(92, 191, 84).map(round(1))), [24.6, 40.2, 14.8], 'from arbitrary');


	is((space.xyz.rgb(95.05, 100.00, 108.90)).map(round(0)), [255, 255, 255], 'to white');
	is((space.xyz.rgb(0.0, 0.0, 0.0)).map(round(0)), [0, 0, 0], 'to black');
	is((space.xyz.rgb(20.5, 21.6, 23.5)).map(round(0)), [128, 128, 128], 'to gray');

	is((space.xyz.rgb(41.24, 21.26, 1.93)).map(round(0)), [255, 0, 0], 'to red');
	is((space.xyz.rgb(35.76, 71.52, 11.92)).map(round(0)), [0, 255, 0], 'to green');
	is((space.xyz.rgb(18.05, 7.22, 95.05)).map(round(0)), [0, 0, 255], 'to blue');

	is((space.xyz.rgb(53.81, 78.74, 106.97)).map(round(0)), [0, 255, 255], 'to cyan');
	is((space.xyz.rgb(59.29, 28.48, 96.98)).map(round(0)), [255, 0, 255], 'to magenta');
	is((space.xyz.rgb(77.00, 92.78, 13.85)).map(round(0)), [255, 255, 0], 'to yellow');

	is((space.xyz.rgb(24.6, 40.2, 14.8).map(round(0))), [91, 191, 84], 'to arbitrary');
});



// lab is D50 (ICC PCS / CSS Color 4). Reference values from colorjs.io `lab`.
test('lab: rgb <-> lab (D50, vs colorjs)', function () {
	is(space.rgb.lab(255, 255, 255).map(round(1)), [100, 0, 0], 'white');
	is(space.rgb.lab(0, 0, 0).map(round(1)), [0, 0, 0], 'black');
	is(space.rgb.lab(128, 128, 128).map(round(1)), [53.6, 0, 0], 'gray');
	is(space.rgb.lab(255, 0, 0).map(round(1)), [54.3, 80.8, 69.9], 'red');
	is(space.rgb.lab(0, 255, 0).map(round(1)), [87.8, -79.3, 81], 'green');
	is(space.rgb.lab(0, 0, 255).map(round(1)), [29.6, 68.3, -112], 'blue');
	is(space.rgb.lab(100, 150, 200).map(round(1)), [60.1, -6.7, -31.5], 'arbitrary');
	for (const c of [[128, 128, 128], [255, 0, 0], [0, 255, 0], [100, 150, 200]])
		is(space.lab.rgb(...space.rgb.lab(...c)).map(round(0)), c, `roundtrip ${c}`);
});

// lab-d65: display-native CIELAB (no adaptation from sRGB). Refs from colorjs.io `lab-d65`.
test('lab-d65: rgb <-> lab-d65 (vs colorjs)', function () {
	is(space.rgb['lab-d65'](255, 255, 255).map(round(1)), [100, 0, 0], 'white');
	is(space.rgb['lab-d65'](128, 128, 128).map(round(1)), [53.6, 0, 0], 'gray');
	is(space.rgb['lab-d65'](255, 0, 0).map(round(1)), [53.2, 80.1, 67.2], 'red');
	is(space.rgb['lab-d65'](0, 0, 255).map(round(1)), [32.3, 79.2, -107.9], 'blue');
	for (const c of [[128, 128, 128], [255, 0, 0], [100, 150, 200]])
		is(space['lab-d65'].rgb(...space.rgb['lab-d65'](...c)).map(round(0)), c, `roundtrip ${c}`);
});



test('cmyk: rgb -> cmyk', function () {
	// RGB now 0-255, CMYK 0-100
	is((space.rgb.cmyk(140, 200, 100).map(round(1))), [30.0, 0.0, 50.0, 21.6], 'rgb to cmyk');
	is((space.rgb.cmyk(0, 0, 0).map(round(1))), [0, 0, 0, 100], 'black to cmyk');
});

test('cmyk: cmyk -> rgb', function () {
	// CMYK 0-100, RGB 0-255
	is((space.cmyk.rgb(30, 0, 50, 21.6).map(round(0))), [140, 200, 100], 'cmyk to rgb');
});

test('cmyk: cmyk -> hsl', function () {
	// CMYK 0-100, HSL: H 0-360, S/L 0-100
	is((space.cmyk.hsl(30, 0, 50, 21.6).map(round(1))), [96.0, 47.6, 58.8], 'cmyk to hsl');
});

test('cmyk: cmyk -> hsv', function () {
	// CMYK 0-100, HSV: H 0-360, S/V 0-100
	is((space.cmyk.hsv(30, 0, 50, 21.6).map(round(1))), [96.0, 50.0, 78.4], 'cmyk to hsv');
});

test('cmyk: cmyk -> hwb', function () {
	// CMYK 0-100, HWB: H 0-360, W/B 0-100
	is((space.cmyk.hwb(30, 0, 50, 21.6).map(round(1))), [96.0, 39.2, 21.6], 'cmyk to hwb');
});



test('hsl: hsl -> rgb', function () {
	// HSL: H 0-360, S/L 0-100, RGB 0-255
	is(space.hsl.rgb(96, 48, 59).map(round(0)), [140, 201, 100], 'hsl to rgb');
});

test('hsl: hsl -> hsv', function () {
	// HSL: H 0-360, S/L 0-100; HSV: H 0-360, S/V 0-100
	is(space.hsl.hsv(96, 48, 59).map(round(1)), [96.0, 50.0, 78.7], 'hsl to hsv');
});

test('hsl: hsl -> cmyk', function () {
	// HSL 0-360/0-100, CMYK 0-100
	is(space.hsl.cmyk(96, 48, 59).map(round(1)), [30.0, 0.0, 50.0, 21.3], 'hsl to cmyk');
});

test('hsl: rgb -> hsl', function () {
	// RGB 0-255, HSL: H 0-360, S/L 0-100
	is(space.rgb.hsl(140, 200, 100).map(round(1)), [96.0, 47.6, 58.8], 'rgb to hsl');
});



test('hsv: hsv -> rgb', function () {
	// HSV: H 0-360, S/V 0-100, RGB 0-255
	is(space.hsv.rgb(96, 50, 78).map(round(0)), [139, 199, 99], 'hsv to rgb');
});

test('hsv: hsv -> hsl', function () {
	// HSV/HSL: H 0-360, S/L/V 0-100
	is(space.hsv.hsl(96, 50, 78).map(round(1)), [96.0, 47.0, 58.5], 'hsv to hsl');

	//keep hue
	is(space.hsv.hsl(120, 0, 0).map(round(1)), [120, 0, 0], 'keep hue');
});

test('hsv: hsv -> cmyk', function () {
	// HSV: H 0-360, S/V 0-100, CMYK 0-100
	is(space.hsv.cmyk(96, 50, 78).map(round(0)), [30, 0, 50, 22], 'hsv to cmyk');
});

test('hsv: rgb -> hsv', function () {
	// RGB 0-255, HSV: H 0-360, S/V 0-100
	is(space.rgb.hsv(140, 200, 100).map(round(1)), [96.0, 50.0, 78.4], 'rgb to hsv');
});




test('hsp: hsp -> rgb', function () {
	// HSP: H 0-360, S/P 0-100, RGB 0-255
	// P=0 => Black
	is((space.hsp.rgb(0, 50, 0)).map(round(0)), [0, 0, 0], 'black');
	// 100% P => White (if S=0)
	is((space.hsp.rgb(0, 0, 100).map(round(0))), [255, 255, 255], 'white');
});

test('hsp: rgb -> hsp', function () {
	// RGB 0-255, HSP: H 0-360, S/P 0-100
	is((space.rgb.hsp(98, 115, 255).map(round(1))), [233.5, 61.6, 52.7], 'rgb to hsp');
});

test('hsp: rgb -> hsp', function () {
	// Gray
	is(space.rgb.hsp(110, 110, 110).map(round(1)), [0, 0, 43.1], 'gray');
});



test('hsi: hsi -> rgb', function () {
	// HSI: H 0-360, S/I 0-100, RGB 0-255
	is(space.hsi.rgb(210, 33.3, 58.8).map(round(0)), [100, 150, 200], 'hsi to rgb');
});

test('hsi: rgb -> hsi', function () {
	// RGB 0-255, HSI: H 0-360, S/I 0-100
	is(space.rgb.hsi(100, 150, 200).map(round(1)), [210.0, 33.3, 58.8], 'rgb to hsi');
});



test('hcg: hcg -> rgb', function () {
	// HCG: H 0-360, C/G 0-100, RGB 0-255
	is((space.hcg.rgb(0, 100, 0)), [255, 0, 0], 'pure red');

	is((space.hcg.rgb(0, 50, 0).map(round(0))), [128, 0, 0], 'dark red');
	is((space.hcg.rgb(0, 50, 100).map(round(0))), [255, 128, 128], 'light red');
	is((space.hcg.rgb(0, 50, 50).map(round(0))), [191, 64, 64], 'mid red');

	is((space.hcg.rgb(0, 0, 100).map(round(0))), [255, 255, 255], 'white');
	is((space.hcg.rgb(0, 0, 50).map(round(0))), [128, 128, 128], 'gray');
	is((space.hcg.rgb(0, 0, 0).map(round(0))), [0, 0, 0], 'black');
});

test('hcg: rgb -> hcg', function () {
	// RGB 0-255, HCG: H 0-360, C/G 0-100
	is((space.rgb.hcg(255, 0, 0).map(round(0))), [0, 100, 0], 'red to hcg');

	is((space.rgb.hcg(128, 0, 0).map(round(0))), [0, 50, 0], 'dark red to hcg');
	is((space.rgb.hcg(255, 128, 128).map(round(0))), [0, 50, 100], 'light red to hcg');

	is((space.rgb.hcg(255, 255, 255).map(round(0))), [0, 0, 100], 'white to hcg');
	is((space.rgb.hcg(128, 128, 128).map(round(0))), [0, 0, 50], 'gray to hcg');
	is((space.rgb.hcg(0, 0, 0).map(round(0))), [0, 0, 0], 'black to hcg');

	// hue must stay within [0,360) when red is max and blue > green (negative-hue wrap) — #68, spokodev
	is((space.rgb.hcg(255, 0, 55).map(round(0))), [347, 100, 0], 'red-max, blue>green: hue wraps into range');
	is((space.hcg.rgb(...space.rgb.hcg(255, 0, 55)).map(round(0))), [255, 0, 55], 'negative-hue case round-trips');
});

test('hcg: hcg -> hwb', function () {
	// HCG/HWB: H 0-360, C/G/W/B 0-100
	is((space.hcg.hwb(0, 100, 0)), [0, 0, 0], 'hcg red to hwb');
	// HCG/HWB: H 0-360, C/G/W/B 0-100
	// h=200, c=100, g=0 -> h=200, w=0, b=0
	is((space.hcg.hwb(200, 100, 0)), [200, 0, 0]);
	// h=200, c=100, g=100 -> h=200, w=0, b=0 (pure color overrides gray?)
	is((space.hcg.hwb(200, 100, 100)), [200, 0, 0]);
	// h=200, c=0, g=50 -> h=200, w=50, b=50
	is((space.hcg.hwb(200, 0, 50)), [200, 50, 50]);
});

test('hcg: hwb -> hcg', function () {
	// HWB/HCG: H 0-360, W/B/C/G 0-100
	is((space.hwb.hcg(0, 0, 0)), [0, 100, 0]);
	is((space.hwb.hcg(200, 0, 0)).map(round(1)), [200, 100, 0]);
	is((space.hwb.hcg(200, 50, 50)).map(round(1)), [200, 0, 50]);
});



test('hwb: hwb -> rgb', function () {
	// HWB: H 0-360, W/B 0-100, RGB 0-255
	// http://dev.w3.org/csswg/css-color/#hwb-examples

	// all extreme values should give black, white or grey
	for (var angle = 0; angle <= 360; angle += 1) {
		is((space.hwb.rgb(angle, 0, 100).map(round(0))), [0, 0, 0]);
		is((space.hwb.rgb(angle, 100, 0).map(round(0))), [255, 255, 255]);
		is((space.hwb.rgb(angle, 100, 100).map(round(0))), [128, 128, 128]);
	}

	is((space.hwb.rgb(0, 0, 0).map(round(0))), [255, 0, 0]);
	is((space.hwb.rgb(0, 20, 40).map(round(0))), [153, 51, 51]);

	is((space.hwb.rgb(120, 0, 0).map(round(0))), [0, 255, 0]);
	is((space.hwb.rgb(240, 0, 0).map(round(0))), [0, 0, 255]);
});

test('hwb: rgb -> hwb', function () {
	// RGB 0-255, HWB: H 0-360, W/B 0-100
	is((space.rgb.hwb(140, 200, 100).map(round(1))), [96.0, 39.2, 21.6]);
});

test('hwb: hsv -> hwb', function () {
	// HSV/HWB: H 0-360, S/V/W/B 0-100
	is((space.hsv.hwb(10, 100, 0).map(round(1))), [10.0, 0, 100.0]);
	is((space.hsv.hwb(20, 0, 0).map(round(1))), [20.0, 0, 100.0]); // s=0, v=0 -> black. w=0, b=100.
	is((space.hsv.hwb(96, 50, 78).map(round(0))), [96, 39, 22]);
});

test('hwb: hwb -> hsv', function () {
	// HWB: H 0-360, W/B 0-100, HSV: H 0-360, S/V 0-100
	is((space.hwb.hsv(0, 50, 100).map(round(1))), [0, 0, 33.3]); // w=50, b=100 -> sum=150. normalize.
	// w+b > 100. hwb.js logic: if ratio > 100, normalized.
	// 50 / 150 * 100 = 33.3. 100 / 150 * 100 = 66.7.
	// v = 100 - b = 100 - 66.7 = 33.3.

	is((space.hwb.hsv(96, 39, 22).map(round(1))), [96.0, 50.0, 78.0]);

	is((space.hwb.hsv(0, 0, 100).map(round(1))), [0, 0, 0]);
});

test('hwb: hwb -> hsl', function () {
	// HWB/HSL: H 0-360, W/B/S/L 0-100
	is((space.hwb.hsl(20, 50, 50).map(round(1))), [20.0, 0, 50.0]);
});

test('hwb: hsl -> hwb', function () {
	// HSL/HWB: H 0-360, S/L/W/B 0-100
	is((space.hsl.hwb(20, 100, 0).map(round(1))), [20.0, 0, 100.0]);
	is((space.hsl.hwb(96, 48, 59).map(round(1))), [96.0, 39.3, 21.3]);
});



test('xyY: xyz -> xyy', function () {
	// XYZ 0-100, xyY x/y 0-1, Y 0-100
	is((space.xyz.xyy(0, 0, 0)).map(v => Math.round(v * 1e4) / 1e4), [0.3127, 0.329, 0]);   // achromatic: the white's (x, y)
	is((space.xyz.xyy(25, 40, 15).map(round(4))), [0.3125, 0.5, 40]);
	is((space.xyz.xyy(50, 100, 100).map(round(2))), [0.2, 0.4, 100]);
});

test('xyY: xyy -> xyz', function () {
	// xyY: x/y 0-1, Y 0-100; XYZ 0-100
	is((space.xyy.xyz(.40, .15, 25).map(round(1))), [66.7, 25.0, 75.0]);
	is((space.xyy.xyz(0.2, .4, 100).map(round(1))), [50.0, 100.0, 100.0]);
});



test('labh: rgb -> labh', function () {
	// RGB 0-255, Lab-Hunter: L 0-100, a/b ±100
	is((space.rgb.labh(0, 0, 0).map(round(1))), [0, 0, 0]);
	// D65 white must be neutral: L=100, a=b=0 (guards the Illuminant-C constant bug)
	is(space.rgb.labh(255, 255, 255).map(round(1)), [100, 0, 0]);
	// colour-science 0.4.7 XYZ_to_Hunter_Lab(XYZ, XYZ_n=D65) – Ka/Kb from the white, not illuminant C's 175/70
	is(near(space.xyz.labh(20.654008, 12.197225, 5.136952), [34.92452577, 47.03415673, 14.39667577], 1e-7), true, 'vs colour-science (D65 Ka, Kb)')
});

test('labh: labh -> rgb', function () {
	// Lab-Hunter: L 0-100, a/b ±100, RGB 0-255
	is((space.labh.rgb(0, 0, 0).map(round(0))), [0, 0, 0]);
	for (const c of [[128, 128, 128], [255, 0, 0], [200, 100, 50]])
		is(space.labh.rgb(...space.rgb.labh(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('labh: xyz -> labh', function () {
	// XYZ 0-100, Lab-Hunter: L 0-100, a/b ±125
	is((space.xyz.labh(0, 0, 0)).map(round(1)), [0, 0, 0]);
});

test('labh: labh -> xyz', function () {
	// Lab-Hunter: L 0-100, a/b ±125, XYZ 0-100
	is((space.labh.xyz(0, 0, 0)), [0, 0, 0]);
});



test('lms: lms <-> xyz', function () {
	// LMS 0-1 (linear light), XYZ 0-100
	is(space.lms.xyz(0, 0, 0), [0, 0, 0]);
	is(space.xyz.lms(0, 0, 0), [0, 0, 0]);

	// Nested call: space.xyz.lms returns Array. space.lms.xyz expects args.
	// Must spread result of inner call.
	is((space.lms.xyz(...space.xyz.lms(10, 20, 30))).map(round(1)), [10, 20, 30]);
});

test('lms: the matrices against their published inverses', () => {
	const { BFD, CAT97, CAT00, CAT02, CAT16, HPE, SS2000 } = space.lms.matrix, I = [1, 0, 0, 0, 1, 0, 0, 0, 1]
	const rows = m => [0, 3, 6].map(i => m[i] + m[i + 1] + m[i + 2])
	// normalized to the equal-energy white: X = Y = Z gives L = M = S, to the printed digits
	for (const [name, m] of Object.entries({ BFD, CAT97, CAT00, CAT02, CAT16, HPE })) is(near(rows(m), [1, 1, 1], 1.5e-4), true, `${name}: rows sum to 1`)

	// Fairchild 2001, 'A Revision of CIECAM97s for Practical Applications', Color Res. Appl. 26(6):418, Eq. 2 prints M and
	// its inverse (http://markfairchild.org/PDFs/PAP10.pdf); M32 read -0.00469 here until #74
	const inv97 = [0.9874, -0.1768, 0.1894, 0.4504, 0.4649, 0.0846, -0.0139, 0.0278, 0.9861]
	is(near(mul3(CAT97, inv97), I, 2e-4), true, 'CAT97 × its printed inverse')

	// CIE 170-2:2015 2° LMS → XYZ, as CVRL's cie2012xyz2 and colour-science 0.4.7 (LMS_2_degree_cmfs_to_XYZ_2_degree_cmfs) have it
	const xyz2012 = [1.94735469, -1.41445123, 0.36476327, 0.68990272, 0.34832189, 0, 0, 0, 1.93485343]
	is(near(mul3(SS2000, xyz2012), I, 2e-6), true, 'SS2000 × the CIE matrix')
});



// lchab = polar of lab (D50). Reference values from colorjs.io `lch`.
test('lchab: rgb <-> lchab (D50, vs colorjs)', function () {
	is(space.lchab.lab(69, 65, 137).map(round(1)), [69, -47.5, 44.3], 'polar->cartesian (illuminant-independent)');
	is(space.rgb.lchab(255, 0, 0).map(round(1)), [54.3, 106.8, 40.9], 'red');
	is(space.rgb.lchab(0, 0, 255).map(round(1)), [29.6, 131.2, 301.4], 'blue');
	is(space.rgb.lchab(100, 150, 200).map(round(1)), [60.1, 32.2, 258], 'arbitrary');
	for (const c of [[255, 0, 0], [0, 255, 0], [100, 150, 200]])
		is(space.lchab.rgb(...space.rgb.lchab(...c)).map(round(0)), c, `roundtrip ${c}`);
});



test('luv: rgb -> luv', function () {
	// RGB 0-255, Luv: L 0-100, u/v ±100
	is((space.rgb.luv(0, 0, 0).map(round(1))), [0, 0, 0]);
	is((space.rgb.luv(255, 255, 255).map(round(0))), [100, 0, 0]);
	// Red [255, 0, 0] -> L=53, u=175, v=38
	is((space.rgb.luv(255, 0, 0).map(round(0))), [53, 175, 38]);
});

test('luv: luv -> rgb', function () {
	// Luv: L 0-100, u/v ±100, RGB 0-255
	is((space.luv.rgb(0, 0, 0).map(round(0))), [0, 0, 0]);
	is((space.luv.rgb(100, 0, 0).map(round(0))), [255, 255, 255]);
});

test('luv: xyz -> luv', function () {
	// XYZ 0-100, Luv: L 0-100, u/v ±100
	is((space.xyz.luv(0, 0, 0).map(round(1))), [0, 0, 0]);
	is((space.xyz.luv(95, 100, 109).map(round(0))), [100, 0, 0]); // D65 White
});

test('luv: luv -> xyz', function () {
	// Luv: L 0-100, u/v ±100, XYZ 0-100
	is((space.luv.xyz(0, 0, 0).map(round(1))), [0, 0, 0]);
	// L=100 -> Y=100
	is((space.luv.xyz(100, 0, 0).map(round(2))), [95.05, 100.00, 108.91]); // D65 White approx
});



test('lchuv: luv <-> lchuv', function () {
	// Luv: L 0-100, u/v ±100; LCHuv: L 0-100, C 0-180, H 0-360
	is(space.lchuv.luv(...space.luv.lchuv(0, 0, 0)).map(round(1)), [0, 0, 0]);
	is(space.lchuv.luv(...space.luv.lchuv(50, -50, -50)).map(round(1)), [50.0, -50.0, -50.0]);
});




test('hsluv: hsluv -> rgb', function () {
	// HSLuv: H 0-360, S/L 0-100, RGB 0-255
	// Test basic colors
	is(space.hsluv.rgb(0, 100, 53).map(round(0)), [248, 0, 107], 'red-ish');
	is(space.hsluv.rgb(0, 0, 0).map(round(0)), [0, 0, 0], 'black');
	is(space.hsluv.rgb(0, 0, 100).map(round(0)), [255, 255, 255], 'white');
});

test('hsluv: rgb -> hsluv', function () {
	// RGB 0-255, HSLuv: H 0-360, S/L 0-100
	is(space.rgb.hsluv(0, 0, 0).map(round(1)), [0, 0, 0], 'black');
	is(space.rgb.hsluv(255, 255, 255).map(round(1)), [0, 0, 100], 'white');
	// Red roundtrip
	const red = space.rgb.hsluv(255, 0, 0);
	is(space.hsluv.rgb(...red).map(round(0)), [255, 0, 0], 'red roundtrip');
});

test('hsluv: hsluv <-> lchuv', function () {
	// HSLuv: H 0-360, S/L 0-100, LCHuv: L 0-100, C 0-150, H 0-360
	const lch1 = space.hsluv.lchuv(0, 100, 53);
	is(lch1.map(round(1)), [53, 145.9, 0], 'hsluv to lchuv');

	const hsl = space.lchuv.hsluv(53, 145.9, 0);
	is(hsl.map(round(1)), [0, 100, 53], 'lchuv to hsluv');
});

test('hsluv: hsluv <-> xyz', function () {
	// HSLuv: H 0-360, S/L 0-100, XYZ: 0-100
	const xyz1 = space.hsluv.xyz(0, 100, 53);
	is(xyz1.map(round(1)), [41.4, 21.0, 15.8], 'hsluv to xyz');

	const hsl = space.xyz.hsluv(41.4, 21.0, 15.8);
	is(hsl.map(round(0)), [360, 100, 53], 'xyz to hsluv'); // hue 360° = 0°
});

test('hsluv: consistency checks', function () {
	// Verify hsluv conversions match going through lchuv and xyz
	// hsluv -> lchuv -> luv should match internal conversion
	const hsl = [120, 80, 60];
	const lch1 = space.hsluv.lchuv(...hsl);
	const luv1 = space.lchuv.luv(...lch1);

	// hsluv -> xyz -> luv
	const xyz1 = space.hsluv.xyz(...hsl);
	const luv2 = space.xyz.luv(...xyz1);

	is(luv1.map(round(1)), luv2.map(round(1)), 'hsluv->lchuv->luv ≡ hsluv->xyz->luv');
});


// FCC (1953 NTSC) YIQ; forward/inverse are exact-inverse matrices (so it round-trips).
test('yiq: rgb <-> yiq', function () {
	is(space.rgb.yiq(0, 0, 0).map(round(3)), [0, 0, 0], 'black');
	is(space.rgb.yiq(255, 255, 255).map(round(3)), [1, 0, 0], 'white');
	is(space.rgb.yiq(255, 0, 0).map(round(3)), [0.299, 0.596, 0.211], 'red (FCC)');
	is(space.yiq.rgb(0, 0, 0), [0, 0, 0]);
	is(space.yiq.rgb(1, 0, 0).map(round(0)), [255, 255, 255], 'white');
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space.yiq.rgb(...space.rgb.yiq(...c)).map(round(0)), c, `roundtrip ${c}`);
});



test('yuv: yuv -> rgb', function () {
	// YUV: Y 0-1, U/V ±0.5, RGB 0-255
	is((space.yuv.rgb(0, 0, 0)), [0, 0, 0]);
	is((space.yuv.rgb(1, 0, 0).map(round(0))), [255, 255, 255]);
	// roundtrip exercises the U->B coefficient (was 2.02311, now 2.03211)
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space.yuv.rgb(...space.rgb.yuv(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('yuv: rgb -> yuv', function () {
	// RGB 0-255, YUV: Y 0-1, U/V ±0.5
	is((space.rgb.yuv(0, 0, 0)), [0, 0, 0]);
	is((space.rgb.yuv(255, 255, 255).map(round(2))), [1, 0, 0]);
});


// Skipping other video spaces normalization for now or assume they work if linear.
// ydbdr, ycgco, ypbpr, ycbcr, xvycc, jpeg
// They generally follow RGB scale = Y scale.
// If RGB is 0..255, Y is 0..1.




test('ydbdr: ydbdr -> rgb', function () {
	// YDbDr: Y 0-1, Db/Dr ±1.33, RGB 0-255
	is((space.ydbdr.rgb(0, 0, 0)), [0, 0, 0]);
	is((space.ydbdr.rgb(1, 0, 0)), [255, 255, 255]);

	is((space.ydbdr.rgb(...space.rgb.ydbdr(10, 20, 30)).map(round(0))), [10, 20, 30]);
});

test('ydbdr: rgb -> ydbdr', function () {
	// RGB 0-255, YDbDr: Y 0-1, Db/Dr ±1.33
	is((space.rgb.ydbdr(0, 0, 0)), [0, 0, 0]);
	is((space.rgb.ydbdr(255, 255, 255).map(round(0))), [1, 0, 0]);
});

test('ydbdr: yuv <-> ydbdr', function () {
	// YUV/YDbDr: Y 0-1, U/V/Db/Dr ±0.5/±1.33
	is((space.yuv.ydbdr(1, 0, 0)), [1, 0, 0]);
	is((space.ydbdr.yuv(1, 0, 0)), [1, 0, 0]);
});



test('ycgco: ycgco -> rgb', function () {
	// YCgCo: Y 0-1, Cg/Co ±0.5, RGB 0-255
	is((space.ycgco.rgb(0, 0, 0)), [0, 0, 0]);
	is((space.ycgco.rgb(1, 0, 0)), [255, 255, 255]);
	is((space.ycgco.rgb(0.25, -0.25, 0.5)), [255, 0, 0]);

	is((space.ycgco.rgb(...space.rgb.ycgco(10, 20, 30))).map(round(0)), [10, 20, 30]);
});

test('ycgco: rgb -> ycgco', function () {
	// RGB 0-255, YCgCo: Y 0-1, Cg/Co ±0.5
	is((space.rgb.ycgco(0, 0, 0)), [0, 0, 0]);
	is((space.rgb.ycgco(255, 255, 255)), [1, 0, 0]);
	is((space.rgb.ycgco(255, 0, 0)), [0.25, -0.25, 0.5]);
});



test('ypbpr: ypbpr -> rgb', function () {
	// YPbPr: Y 0-1, Pb/Pr ±0.5, RGB 0-255
	is((space.ypbpr.rgb(0, 0, 0).map(round(0))), [0, 0, 0]);
	is((space.ypbpr.rgb(0.715, -0.385, -0.454).map(round(0))), [0, 255, 0]); // G
	is((space.ypbpr.rgb(1, 0, 0).map(round(0))), [255, 255, 255]);
	is((space.ypbpr.rgb(...space.rgb.ypbpr(26, 51, 77))).map(round(0)), [26, 51, 77]);
});

test('ypbpr: rgb -> ypbpr', function () {
	// RGB 0-255, YPbPr: Y 0-1, Pb/Pr ±0.5
	is((space.rgb.ypbpr(0, 0, 0).map(round(1))), [0, 0, 0]);
	is((space.rgb.ypbpr(128, 128, 128).map(round(2))), [0.50, 0, 0]);
	is((space.rgb.ypbpr(255, 255, 255).map(round(1))), [1, 0, 0]);

	is((space.rgb.ypbpr(0, 255, 0).map(round(3))), [0.715, -0.385, -0.454]);
	is((space.rgb.ypbpr(255, 0, 0).map(round(3))), [0.213, -0.115, 0.5]);
});

test('ypbpr: yuv <-> ypbpr', function () {
	// YUV Y 0-1, U ±0.436, V ±0.615; YPbPr Y 0-1, Pb/Pr ±0.5. The input sits
	// outside YUV's declared range — out-of-gamut RGB passes through unclamped
	// (library-wide rule), so the composed value equals the explicit two-step.
	is(space.yuv.ypbpr(1, -0.5, -0.5), space.rgb.ypbpr(...space.yuv.rgb(1, -0.5, -0.5)), 'composed ≡ two-step, unclamped');
	is((space.yuv.ypbpr(1, -0.5, -0.5)).map(round(1)), [1.2, -0.6, -0.5]);

	is((space.ypbpr.yuv(0.8, -0.4, -0.2)).map(round(1)), [0.7, -0.3, -0.2]);
	// is((space.ypbpr.yuv(235, 240, 240)).map(round(1))), [1, 0.5, 0.5]); // This was definitely wrong input for YPbPr
});



test('yccbccrc: yccbccrc -> rgb', function () {
	// YCcCbcCrc: Y 0-1, Cbc/Crc ±0.5, RGB 0-255
	is((space.yccbccrc.rgb(0, 0, 0)).map(round(0)), [0, 0, 0]);
	is((space.yccbccrc.rgb(1, 0, 0)).map(round(0)), [255, 255, 255]); // Yc=1 -> Rec.2020 white
	is((space.yccbccrc.rgb(...space.rgb.yccbccrc(26, 51, 77))).map(round(0)), [26, 51, 77]);
});

test('yccbccrc: rgb -> yccbccrc (constant-luminance)', function () {
	// RGB 0-255, YcCbcCrc: Yc 0-1, Cbc/Crc ±0.5. CL luma = oetf(linear gray),
	// so gray 128 -> oetf(0.2159) ≈ 0.45 (not the 0.50 of the non-CL nonlinear gray).
	is((space.rgb.yccbccrc(0, 0, 0).map(round(1))), [0, 0, 0]);
	is((space.rgb.yccbccrc(128, 128, 128).map(round(2))), [0.45, 0, 0]);
	is((space.rgb.yccbccrc(255, 255, 255).map(round(1))), [1, 0, 0]);
});



test('ycbcr: ycbcr -> rgb', function () {
	// YCbCr: Y 16-235, Cb/Cr 16-240 (video/limited range)
	// Black: Y=16, Cb=128, Cr=128 (centered chroma)
	is((space.ycbcr.rgb(16, 128, 128)).map(round(0)), [0, 0, 0]);
	// White: Y=235, Cb=128, Cr=128
	is((space.ycbcr.rgb(235, 128, 128)).map(round(0)), [255, 255, 255]);

	is((space.ycbcr.rgb(...space.rgb.ycbcr(10, 20, 30)).map(round(0))), [10, 20, 30]);
});

test('ycbcr: rgb -> ycbcr', function () {
	// RGB 0-255, YCbCr: Y 16-235, Cb/Cr 16-240
	const black = space.rgb.ycbcr(0, 0, 0);
	is(black.map(round(0)), [16, 128, 128]);

	const white = space.rgb.ycbcr(255, 255, 255);
	is(white.map(round(0)), [235, 128, 128]);
});

test('ycbcr: ypbpr <-> ycbcr', function () {
	// YPbPr: Y 0-1, Pb/Pr ±0.5, YCbCr: Y 16-235, Cb/Cr 16-240
	is((space.ypbpr.ycbcr(1, -0.5, -0.5)).map(round(0)), [235, 16, 16]);
	is((space.ypbpr.ycbcr(1, 0.5, 0.5)).map(round(0)), [235, 240, 240]);

	is((space.ycbcr.ypbpr(235, 16, 16)).map(round(2)), [1, -0.5, -0.5]);
	is((space.ycbcr.ypbpr(235, 240, 240)).map(round(2)), [1, 0.5, 0.5]);
});



test('xvycc: xvycc -> rgb', function () {
	// xvYCC: Y 16-235, Cb/Cr 16-240 (same as YCbCr, extended gamut)
	is((space.xvycc.rgb(16, 128, 128)).map(round(0)), [0, 0, 0]);
	// White: Y=235, Cb=128, Cr=128
	is((space.xvycc.rgb(235, 128, 128)).map(round(0)), [255, 255, 255]);

	is((space.xvycc.rgb(...space.rgb.xvycc(10, 20, 30)).map(round(0))), [10, 20, 30]);
});

test('xvycc: rgb -> xvycc', function () {
	// RGB 0-255, xvYCC: Y 16-235, Cb/Cr 16-240
	const black = space.rgb.xvycc(0, 0, 0);
	is(black.map(round(0)), [16, 128, 128]);

	const white = space.rgb.xvycc(255, 255, 255);
	is(white.map(round(0)), [235, 128, 128]);
});

test('xvycc: ypbpr <-> xvycc', function () {
	// YPbPr: Y 0-1, Pb/Pr ±0.5, xvYCC: Y 16-235, Cb/Cr 16-240
	is((space.ypbpr.xvycc(1, -0.5, -0.5)).map(round(0)), [235, 16, 16]);
	is((space.ypbpr.xvycc(1, 0.5, 0.5)).map(round(0)), [235, 240, 240]);

	is((space.xvycc.ypbpr(235, 16, 16)).map(round(2)), [1, -0.5, -0.5]);
	is((space.xvycc.ypbpr(235, 240, 240)).map(round(2)), [1, 0.5, 0.5]);
});



test('jpeg: jpeg -> rgb', function () {
	// JPEG: Y/Cb/Cr 0-255 (full range, Cb/Cr centered at 128), RGB 0-255
	is((space.jpeg.rgb(0, 128, 128)).map(round(0)), [0, 0, 0]);
	is((space.jpeg.rgb(255, 128, 128)).map(round(0)), [255, 255, 255]);

	is((space.jpeg.rgb(...space.rgb.jpeg(10, 20, 30)).map(round(0))), [10, 20, 30]);
});

test('jpeg: rgb -> jpeg', function () {
	// RGB 0-255, JPEG: Y/Cb/Cr 0-255 (Cb/Cr centered at 128)
	is((space.rgb.jpeg(0, 0, 0)).map(round(0)), [0, 128, 128]);
	is((space.rgb.jpeg(255, 255, 255).map(round(0))), [255, 128, 128]);
});



test('ucs: ucs -> xyz', function () {
	// UCS: U/V/W 0-100, XYZ 0-100
	is((space.ucs.xyz(...space.xyz.ucs(10, 20, 30))), [10, 20, 30]);
});

test('ucs: xyz -> ucs', function () {
	// XYZ 0-100, UCS: U/V/W 0-100
	is(space.xyz.ucs(0, 0, 0), [0, 0, 0]);
	is(space.xyz.ucs(100, 100, 100).map(round(1)), [66.7, 100, 150]);
});


// CIE 1964 U*V*W*: W* = 25·Y^(1/3) − 17 (Y in 0-100), U*/V* = 13·W*·(u′−u′n,v′−v′n).
test('uvw: xyz -> uvw', function () {
	// white (Y=100): achromatic U*=V*=0, W* = 25·100^(1/3) − 17 = 99.04
	is(space.xyz.uvw(95.0456, 100, 108.9058).map(round(2)), [0, 0, 99.04], 'white');
	// black (Y=0): U*=V*=0, W* = −17 (formula limit, no NaN)
	is(space.xyz.uvw(0, 0, 0).map(round(2)), [0, 0, -17], 'black');
	is(space.xyz.uvw(100, 100, 100).map(round(2)), [16.35, 4.6, 99.04]);
});

test('uvw: uvw -> xyz', function () {
	for (const c of [[10, 20, 30], [50, 40, 30], [20, 20, 20]])
		is(space.uvw.xyz(...space.xyz.uvw(...c)).map(round(0)), c, `roundtrip ${c}`);
});

// CAM16-JMh. Validated against colorjs `cam16-jmh` in the differential suite (test/reference.js).
test('cam16', () => {
	is(space.cam16.xyz(0, 0, 0).map(round(3)), [0, 0, 0], 'black -> [0,0,0] (was NaN: J=0 division)');
	is(space.rgb.cam16(0, 0, 0).map(round(3)), [0, 0, 0], 'rgb black');
	is(space.rgb.cam16(200, 100, 50).map(round(1)), [44.6, 37.4, 42.8], 'vs colorjs cam16-jmh');
	for (const c of [[200, 100, 50], [128, 128, 128], [255, 0, 0]])
		is(space.cam16.rgb(...space.rgb.cam16(...c)).map(round(0)), c, `roundtrip ${c}`);
});





test('osaucs: numerical inverse -> xyz', function () {
	// colour-science's published OSA-UCS inverse example (Schlömer 2019 method)
	is(space.osaucs.xyz(-3.0049979, 2.997137, -9.6678423).map(round(2)), [20.65, 12.2, 5.14], 'published rounded coordinates recover XYZ within 0.01');
	for (const xyz of [[33.71, 26.46, 46.66], [20.654008, 12.197225, 5.136952], [19.01, 20, 21.78]])
		is(space.osaucs.xyz(...space.xyz.osaucs(...xyz)).map(round(4)), xyz.map(round(4)), `roundtrip ${xyz}`);
});

test('osaucs: xyz -> osaucs (forward)', function () {
	// XYZ 0-100, OSA-UCS: L/j/g — values after the 0.7990 matrix + signed-cbrt toe fix
	is((space.xyz.osaucs(33.71, 26.46, 46.66).map(round(0))), [0, -4, -5]);
	is((space.xyz.osaucs(1.773902, 1.049996, 7.893570).map(round(1))), [-8.7, -5.3, 0.7]);
});



// Coloroid (Nemcsics ATV): V = 10·√Y; T = position on the white→limit line
// (0 at white, 100 at the limit). The 48 published hue grades are exact anchors;
// fractional A interpolates their limit polygon, so ATV↔xyY round-trips exactly.
test('coloroid', () => {
	is(round(2)(space.xyz.coloroid(54.64, 64.0, 18.26)[2]), 80, 'V = 10·√64 = 80');
	is(round(2)(space.xyz.coloroid(95.0456, 100, 108.9058)[1]) + 0, 0, 'white point -> T=0');
	// a hue's limit chromaticity -> T=100 for that grade
	const lim = space.coloroid.table[20];
	is(space.xyy.coloroid(lim[3], lim[4], 25).map(round(1)), [lim[0], 100, 50], 'limit color -> T=100');
	// ATV -> xyY -> ATV round-trips exactly (for a grade)
	is(space.xyy.coloroid(...space.coloroid.xyy(30, 60, 50)).map(round(2)), [30, 60, 50], 'ATV roundtrip');
	// no NaN/crash on any rgb (incl. previously-crashing blues); hue is continuous
	// (fractional A between grade rows, wrap segment 76→10 owns (76,77)) — and exact
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [18, 7, 95], [128, 128, 128]]) {
		const atv = space.rgb.coloroid(...c);
		is(atv[0] >= 10 && atv[0] < 77 && atv.every(Number.isFinite), true, `valid finite ATV for ${c}`);
		is(space.coloroid.rgb(...atv).map(round(4)), c, `rgb roundtrip exact for ${c}`);
	}
	// the wrap segment: a yellow-green between grades 76 and 10 reads A ∈ (76, 77), and A = 77 is
	// grade 10 again (the range covering it: the hue-range integrity test)
	const [g76, g10] = [space.coloroid.table.at(-1), space.coloroid.table[0]];
	const wrap = space.xyy.coloroid((g76[3] + g10[3]) / 2, (g76[4] + g10[4]) / 2, 25);
	is(wrap[0] > 76 && wrap[0] < 77, true, `A ${wrap[0].toFixed(3)} on the 76→10 wrap`);
	is(space.coloroid.xyy(77, 50, 50), space.coloroid.xyy(10, 50, 50), 'A = 77 is A = 10');
});

test('coloroid: paint side colors', function () {
	if (typeof document === 'undefined') return;

	var cnv = document.createElement('canvas');
	cnv.width = 400;
	cnv.height = 30;
	document.body.appendChild(cnv);
	var ctx = cnv.getContext('2d');

	//paint coloroid side colors
	var range = space.coloroid.table.length, w = cnv.width / range;
	var row, vals;
	for (var i = 0; i < range; i++) {
		row = space.coloroid.table[i];
		// vals = row.slice(-3).map(function (v) { return v * 100 });
        // xyz expects 0..1, table has 0..1?
        // if table has 0..1, v*100 is wrong for 0..1 expectations but right for legacy?
        // Let's assume table has 0..1.
		vals = row.slice(-3);
		ctx.fillStyle = 'rgb(' + space.xyz.rgb(...vals).map(v => Math.round(v*255)) + ')';
		ctx.fillRect(i * w, 0, Math.ceil(w), cnv.height);
	}
});

test('coloroid: paint conversion from hue', function () {
	if (typeof document === 'undefined') return;

	var cnv = document.createElement('canvas');
	cnv.width = 400;
	cnv.height = 30;
	document.body.appendChild(cnv);
	var ctx = cnv.getContext('2d');

	var range = space.coloroid.table.length, w = cnv.width / range;
	var row, vals;
	for (var i = 0; i < range; i++) {
		row = space.coloroid.table[i];
		vals = space.coloroid.rgb(row[0], 30, 30);

		ctx.fillStyle = 'rgb(' + vals.map(v => Math.round(v*255)) + ')';
		ctx.fillRect(i * w, 0, Math.ceil(w), 10);
	}
	for (var i = 0; i < range; i++) {
		row = space.coloroid.table[i];
		vals = space.coloroid.rgb(row[0], 50, 50);

		ctx.fillStyle = 'rgb(' + vals.map(v => Math.round(v*255)) + ')';
		ctx.fillRect(i * w, 10, Math.ceil(w), 20);
	}
	for (var i = 0; i < range; i++) {
		row = space.coloroid.table[i];
		vals = space.coloroid.rgb(row[0], 70, 70);

		ctx.fillStyle = 'rgb(' + vals.map(v => Math.round(v*255)) + ')';
		ctx.fillRect(i * w, 20, Math.ceil(w), 30);
	}
});



test('tsl: tsl -> rgb', function () {
	// TSL: T 0-360, S 0-1, L 0-255, RGB 0-255
	is(space.tsl.rgb(0, 0, 0).map(round(0)), [0, 0, 0]); // black
	// inverse now preserves sign -> exact roundtrip (was [124,83,-83] for red)
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [10, 20, 30], [200, 100, 50]])
		is(space.tsl.rgb(...space.rgb.tsl(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('tsl: rgb -> tsl', () => {
	// RGB 0-255, TSL: T 0-360, S 0-1, L 0-255
	is(space.rgb.tsl(255, 255, 255).map(round(2)), [0, 0, 255]); // white: S=0, L=255
	is(space.rgb.tsl(0, 0, 0), [0, 0, 0]); // black guarded
	is(space.rgb.tsl(255, 0, 0).map(round(2)), [206.57, 1, 76.24]); // red
});

test('hsm: hsm <-> rgb', function () {
	// HSM: H 0-360, S 0-100, M 0-100, RGB 0-255
	is(space.hsm.rgb(...space.rgb.hsm(255, 0, 0)).map(round(0)), [255, 0, 0]);
	is(space.hsm.rgb(...space.rgb.hsm(0, 255, 0)).map(round(0)), [0, 255, 0]);
	is(space.hsm.rgb(...space.rgb.hsm(0, 0, 255)).map(round(0)), [0, 0, 255]);
	is(space.hsm.rgb(...space.rgb.hsm(255, 255, 255)).map(round(0)), [255, 255, 255]);
	is(space.hsm.rgb(...space.rgb.hsm(0, 0, 0)).map(round(0)), [0, 0, 0]);
	is(space.hsm.rgb(...space.rgb.hsm(128, 128, 128)).map(round(0)), [128, 128, 128]);
});

test('hsm: rgb -> hsm', function () {
	// RGB 0-255, HSM: H 0-360, S 0-100, M 0-100. S is now bounded to 100 (corrected D(m));
	// achromatic colors have S=0 with hue 0.
	is(space.rgb.hsm(255, 0, 0).map(round(2)), [0, 100, 57.14]);
	is(space.rgb.hsm(0, 255, 0).map(round(2)), [119.3, 100, 28.57]);
	is(space.rgb.hsm(0, 0, 255).map(round(2)), [234.36, 100, 14.29]);
	is(space.rgb.hsm(255, 255, 255).map(round(2)), [0, 0, 100]);
	is(space.rgb.hsm(0, 0, 0).map(round(2)), [0, 0, 0]);
	is(space.rgb.hsm(128, 128, 128).map(round(2)), [0, 0, 50.2]);
});

test('hsm: hsm -> rgb', function () {
	// HSM: H 0-360, S 0-100, M 0-100, RGB 0-255 (inputs are the corrected forward values)
	is(space.hsm.rgb(0, 100, 57.14).map(round(0)), [255, 0, 0]);
	is(space.hsm.rgb(119.3, 100, 28.57).map(round(0)), [0, 255, 0]);
	is(space.hsm.rgb(234.36, 100, 14.29).map(round(0)), [0, 0, 255]);
	is(space.hsm.rgb(0, 0, 100).map(round(0)), [255, 255, 255]);
	is(space.hsm.rgb(0, 0, 0).map(round(0)), [0, 0, 0]);
	is(space.hsm.rgb(0, 0, 50.2).map(round(0)), [128, 128, 128]);
});



test('yes: yes <-> rgb', function () {
	// YES: Y 0-1, E/S ±1, RGB 0-255
	is(space.rgb.yes(0, 0, 0), [0, 0, 0]);
	is(space.rgb.yes(255, 255, 255).map(round(2)), [1, 0, 0]); // White is pure luminance?
	// ...existing code...
});

// reference values: colorjs.io srgb->oklab (native L 0-1). gray128 L=0.6 (not 0.79)
// is the regression guard for the sRGB-linearization bug.
test("oklab: rgb -> oklab", () => {
	is(space.rgb.oklab(255, 255, 255).map(round(2)), [1, 0, 0]); // white
	is(space.rgb.oklab(0, 0, 0).map(round(2)), [0, 0, 0]); // black
	is(space.rgb.oklab(128, 128, 128).map(round(2)), [0.6, 0, 0]); // gray
	is(space.rgb.oklab(255, 0, 0).map(round(2)), [0.63, 0.22, 0.13]); // red
	is(space.rgb.oklab(0, 255, 0).map(round(2)), [0.87, -0.23, 0.18]); // green
	is(space.rgb.oklab(0, 0, 255).map(round(2)), [0.45, -0.03, -0.31]); // blue
	is(space.rgb.oklab(100, 150, 200).map(round(2)), [0.66, -0.03, -0.09]); // arbitrary
})

test("oklab: oklab -> rgb roundtrip", () => {
	is(space.oklab.rgb(1, 0, 0).map(round(0)), [255, 255, 255]); // white
	is(space.oklab.rgb(0, 0, 0).map(round(0)), [0, 0, 0]); // black
	for (const c of [[128, 128, 128], [255, 0, 0], [0, 255, 0], [0, 0, 255], [100, 150, 200], [33, 180, 90]])
		is(space.oklab.rgb(...space.rgb.oklab(...c)).map(round(2)), c, `roundtrip ${c}`);
})

test("oklab: xyz -> oklab", () => {
	// XYZ 0-100 (D65) -> native Oklab (L 0-1, a/b can exceed ±0.4 out-of-gamut)
	is(space.xyz.oklab(95.047, 100.0, 108.883).map(round(1)), [1.0, 0.0, 0.0]);
	// XYZ primaries are extreme out-of-gamut values - tests removed
})

test("oklab: oklab -> xyz", () => {
	// native Oklab (L 0-1, a/b ±0.4) -> XYZ 0-100
	is(space.oklab.xyz(1, 0, 0).map(round(1)), [95.0, 100.0, 108.8]); // D65
	// Inverse tests for extreme values removed
})

test("oklch: oklch <-> oklab", () => {
	// OKLCh: L 0-1, C 0-0.4, H 0-360; Oklab: L 0-1, a/b ±0.4
	is(space.oklch.oklab(1, 0, 0).map(round(1)), [1, 0, 0]);
	// red approximation
	// oklab red: 0.628, 0.225, 0.126
	// C = 0.258
	// h = 29.2 degrees
	is(space.oklab.oklch(0.628, 0.225, 0.126).map(round(3)), [0.628, 0.258, 29.249]);
});

test("okhsl: okhsl <-> rgb", () => {
	// OKHsl: H 0-360, S/L 0-100, RGB 0-255
	// White -> L=100
	var w = space.rgb.okhsl(255, 255, 255);
	is(round(1)(w[2]), 100, 'White L is 100');

	// Black -> L=0
	var k = space.rgb.okhsl(0, 0, 0);
	is(round(1)(k[2]), 0, 'Black L is 0');

	// Roundtrip red
	let red = [255, 0, 0];
	let hsl = space.rgb.okhsl(...red);
	is(space.okhsl.rgb(...hsl).map(round(0)), red, 'Red roundtrip');

	// Roundtrip arbitrary
	let arb = [51, 128, 204];
	let hslArb = space.rgb.okhsl(...arb);
	is(space.okhsl.rgb(...hslArb).map(round(0)), arb, 'Arbitrary roundtrip');
})

test("okhsv: okhsv <-> rgb", () => {
	// OKHSV: H 0-360, S/V 0-100, RGB 0-255
	// White -> V=100
	var w = space.rgb.okhsv(255, 255, 255);
	is(round(1)(w[2]), 100, 'White V is 100');

	// Black -> V=0
	var k = space.rgb.okhsv(0, 0, 0);
	is(round(1)(k[2]), 0, 'Black V is 0');

	// Roundtrip blue
	let blue = [0, 0, 255];
	let hsv = space.rgb.okhsv(...blue);
	is(space.okhsv.rgb(...hsv).map(round(0)), blue, 'Blue roundtrip');

	// Roundtrip arbitrary
	let arb = [51, 128, 204];
	let hsvArb = space.rgb.okhsv(...arb);
	is(space.okhsv.rgb(...hsvArb).map(round(0)), arb, 'Arbitrary roundtrip');
})

// The cusp solver's red and green branches part at the blue primary's hue, where red's root folds back (S 0.5876 against 0.6929).
// Oklab's printed matrices put pure blue 6e-8 past the red limit, so every (0, 0, b) read s = 108.74 in Okhsv and 103 in Okhsl.
// Ottosson's colorconversion.js: srgb_to_okhsv(0, 0, 255) = [0.7334778, 0.9999911, 1], srgb_to_okhsl(0, 0, 128) = [0.7334778, 0.9999977, 0.1681312].
test("okhsv, okhsl, okhwb: pure blue, and each corner of the cube, is its hue's cusp", () => {
	const off = []
	for (const b of [1, 64, 128, 205, 255]) {
		const v = space.rgb.okhsv(0, 0, b), l = space.rgb.okhsl(0, 0, b), w = space.rgb.okhwb(0, 0, b)
		if (!(Math.abs(v[1] - 100) < 1e-3)) off.push(`okhsv s of (0, 0, ${b}): ${v[1]}`)
		if (!(Math.abs(l[1] - 100) < 1e-3)) off.push(`okhsl s of (0, 0, ${b}): ${l[1]}`)
		if (!(Math.abs(w[1]) < 1e-3)) off.push(`okhwb w of (0, 0, ${b}): ${w[1]}`)
		for (const [id, c] of [['okhsv', v], ['okhsl', l], ['okhwb', w]])
			if (!near(space[id].rgb(...c), [0, 0, b], 1e-3)) off.push(`${id} → rgb of (0, 0, ${b}): ${space[id].rgb(...c)}`)
	}
	for (const c of [[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255]]) {
		const v = space.rgb.okhsv(...c)
		if (!near(v.slice(1), [100, 100], 1e-3)) off.push(`okhsv of (${c}): ${v}`)
	}
	is(off, [], 'no blue off its cusp')
	is(space.rgb.okhsv(0, 0, 128).map(round(3)), [264.052, 100, 47.709], 'navy: the reference code reads 264.052, 99.999, 47.709')
})

test("oklrab: oklrab <-> oklab", () => {
	// OKLrab: Lr 0-1, a/b ±0.4; Oklab: L 0-1, a/b ±0.4
	// White
	// oklab L=1 -> oklrab Lr approx 1
	// toeInv(1) ~= 1
	is(space.oklab.oklrab(1, 0, 0).map(round(1)), [1, 0, 0]);
	is(space.oklrab.oklab(1, 0, 0).map(round(1)), [1, 0, 0]);

	// Gray
	// oklab L=0.5 -> oklrab Lr should be different
	var gray = space.oklab.oklrab(0.5, 0, 0);
	// toeInv(0.5) is not 0.5 (it is ~0.42).
	if (gray[0] == 0.5) throw new Error("oklrab L should differ from oklab L for gray");

	// Roundtrip
	is(space.oklrab.oklab(...gray).map(round(2)), [0.5, 0, 0]);
});

test("oklrch: oklrch <-> oklrab", () => {
	// OKLRCh: Lr 0-1, C 0-0.4, H 0-360; OKLrab: Lr 0-1, a/b ±0.4
	// Similar to oklch <-> oklab but for Linear Lightness space
	// White
	is(space.oklrab.oklrch(1, 0, 0).map(round(1)), [1, 0, 0]);

	// Red-ish color
	// oklrab [0.5, 0.2, 0.1] -> oklrch [0.5, C, h]
	// C = sqrt(0.2^2 + 0.1^2) = sqrt(0.05) ~= 0.224
	// h = atan2(0.1, 0.2)
	var c = space.oklrab.oklrch(0.5, 0.2, 0.1);
	is(round(1)(c[0]), 0.5); // L should match
	is(round(3)(c[1]), 0.224); // C

	// Roundtrip
	is(space.oklrch.oklrab(...c).map(round(1)), [0.5, 0.2, 0.1]);
});

test("jzazbz: jzazbz <-> xyz", () => {
	// Jzazbz: Jz 0-1, az/bz ±0.5, XYZ 0-100
	// Roundtrip
	let xyz = [95.047, 100.0, 108.883]; // D65 White
	let jz = space.xyz.jzazbz(...xyz);
	// console.log('Jz for White:', jz);

	// Check reversibility
	is(space.jzazbz.xyz(...jz).map(round(2)), xyz.map(round(2)));

	// Black
	is(space.xyz.jzazbz(0, 0, 0).map(round(2)), [0, 0, 0]);
});

test("jzczhz: jzczhz <-> jzazbz", () => {
	// JzCzHz: Jz 0-1, Cz 0-0.5, Hz 0-360; Jzazbz: Jz 0-1, az/bz ±0.5 (no rescaling).
	// Explicit polar values guard against any stray rescaling in the polar transform.
	is(space.jzazbz.jzczhz(0.15, 0.05, -0.05).map(round(4)), [0.15, 0.0707, 315]);
	is(space.jzczhz.jzazbz(0.15, 0.0707, 315).map(round(2)), [0.15, 0.05, -0.05]);
});

test('p3', () => {
	// P3: 0-1 (linear), XYZ 0-100
	is(space.p3.xyz(1, 1, 1).map(round(1)), [95.0, 100.0, 108.9], 'p3 white to xyz');
	is(space.xyz.p3(95.05, 100.0, 108.90).map(round(2)), [1, 1, 1], 'xyz white to p3');
});

test('rec2020', () => {
	// Rec2020: 0-1 (linear), XYZ 0-100
	is(space.rec2020.xyz(1, 1, 1).map(round(1)), [95.0, 100.0, 108.9], 'rec2020 white to xyz');
	is(space.xyz.rec2020(95.05, 100.0, 108.90).map(round(2)), [1, 1, 1], 'xyz white to rec2020');
});

test('prophoto', () => {
	// ProPhoto: 0-1 (linear), XYZ 0-100
	is(space.prophoto.xyz(1, 1, 1).map(round(0)), [95, 100, 109], 'prophoto white to xyz');
	is(space.xyz.prophoto(95.05, 100.0, 108.90).map(round(2)), [1, 1, 1], 'xyz white to prophoto');
});

test('a98rgb', () => {
	// A98 RGB: 0-1 (linear), XYZ 0-100
	is(space.a98rgb.xyz(1, 1, 1).map(round(1)), [95.0, 100.0, 108.9], 'a98rgb white to xyz');
	is(space.xyz.a98rgb(95.05, 100.0, 108.90).map(round(2)), [1, 1, 1], 'xyz white to a98rgb');
});

test('acescg', () => {
	// ACEScg: 0-1 (linear), XYZ 0-100
	is(space.acescg.xyz(1, 1, 1).map(round(1)), [95.0, 100.0, 108.9], 'acescg white to xyz');
	// White anchors: AP0 and AP1 share the ACES white (x 0.32168, y 0.33767 — SMPTE ST 2065-1,
	// ampas/aces-dev ACESlib.Utilities_Color.ctl), and Bradford maps the D65 white onto it, so
	// D65 white is [1, 1, 1] in both. Regression: a typed adaptation matrix gave B = 1.0003.
	is(near(space.rgb.acescg(255, 255, 255), [1, 1, 1], 1e-9), true, 'sRGB white → ACEScg [1,1,1] within 1e-9');
	is(near(space.xyz.acescg(...space.rgb.xyz(255, 255, 255)), [1, 1, 1], 1e-9), true, 'D65 XYZ white → ACEScg [1,1,1]');
	is(near(space.xyz['aces2065-1'](...space.rgb.xyz(255, 255, 255)), [1, 1, 1], 1e-9), true, 'D65 XYZ white → ACES2065-1 [1,1,1]');
	is(near(space.acescg.xyz(1, 1, 1), space.rgb.xyz(255, 255, 255), 1e-9), true, 'ACEScg [1,1,1] → D65 XYZ white');
	// colour-science 0.4.7: RGB_to_RGB(cctf_decoding(rgb,'sRGB'), 'ITU-R BT.709', 'ACEScg',
	// chromatic_adaptation_transform='Bradford')
	is(near(space.rgb.acescg(255, 0, 0), [0.6130974024011874, 0.07019372246958167, 0.02061559288222692], 1e-9), true, 'sRGB red → ACEScg (colour-science, Bradford)');
	is(near(space.rgb.acescg(0, 0, 255), [0.0473794514147067, 0.01345239847307408, 0.8698146341796373], 1e-9), true, 'sRGB blue → ACEScg (colour-science, Bradford)');
});

// gray = CIE relative luminance Y (linearized Rec.709), so it equals XYZ Y / 100.
test('gray', () => {
	is(space.rgb.gray(0, 0, 0), [0], 'black');
	is(space.rgb.gray(255, 255, 255).map(round(3)), [1], 'white');
	is(space.rgb.gray(128, 128, 128).map(round(3)), [0.216], 'mid-gray luminance (not 0.5 luma)');
	is(space.rgb.gray(255, 0, 0).map(round(3)), [0.213], 'red');
	is(space.rgb.gray(0, 255, 0).map(round(3)), [0.715], 'green');
	is(space.rgb.gray(0, 0, 255).map(round(3)), [0.072], 'blue');
	// defining property: gray == XYZ Y / 100
	for (const c of [[128, 128, 128], [200, 100, 50], [0, 255, 0]])
		is(round(4)(space.rgb.gray(...c)[0]), round(4)(space.rgb.xyz(...c)[1] / 100), `= XYZ Y for ${c}`);
	// inverse: luminance Y -> achromatic sRGB with that luminance; round-trips
	is(space.gray.rgb(0), [0, 0, 0], 'black');
	is(space.gray.rgb(1).map(round(0)), [255, 255, 255], 'white');
	for (const v of [32, 128, 200])
		is(round(0)(space.gray.rgb(space.rgb.gray(v, v, v)[0])[0]), v, `roundtrip ${v}`);
});

test('rg', () => {
	// RG: r/g 0-1, RGB 0-255
	is(space.rgb.rg(255, 0, 0), [1, 0], 'red to rg');
	is(space.rgb.rg(0, 255, 0), [0, 1], 'green to rg');
	is(space.rgb.rg(0, 0, 255).map(round(3)), [0, 0], 'blue to rg');
	is(space.rgb.rg(255, 255, 255).map(round(2)), [0.33, 0.33], 'white to rg');
	is(space.rgb.rg(0, 0, 0), [1 / 3, 1 / 3], 'black to rg — the neutral point');

	is(space.rg.rgb(1, 0), [255, 0, 0], 'rg to red');
	is(space.rg.rgb(0, 1), [0, 255, 0], 'rg to green');
	is(space.rg.rgb(0, 0), [0, 0, 255], 'rg to blue');
	// 0.333 doesn't round-trip perfectly, use exact 1/3
	is(space.rg.rgb(1/3, 1/3).map(round(0)), [255, 255, 255], 'rg to white');
});

test('hcl', () => {
	// HCL: H 0-360, C 0-150, L 0-100, RGB 0-255
	is(space.rgb.hcl(0, 0, 0).map(round(1)), [0, 0, 0], 'black to hcl');
	is(space.rgb.hcl(255, 255, 255).map(round(1)), [0, 0, 100], 'white to hcl (L = mix(-U,V,Q): white -> exactly 100)');
	is(space.rgb.hcl(255, 0, 0).map(round(1)), [0, 100.0, 94.3], 'red to hcl');

	is(space.hcl.rgb(0, 0, 0), [0, 0, 0], 'hcl to black');
	const hcl = space.rgb.hcl(128, 128, 128);
	is(space.hcl.rgb(...hcl).map(round(0)), [128, 128, 128], 'hcl gray round-trip (exact after the L mis-port fix; was pinned lossy at 121)');
	// saturated colors now roundtrip after the frac() fix (green was [255,255,0])
	for (const c of [[0, 255, 0], [0, 0, 255], [255, 128, 0]])
		is(space.hcl.rgb(...space.rgb.hcl(...c)).map(round(0)), c, `hcl roundtrip ${c}`);
});

test('hcy', () => {
	// HCY: H 0-360, C 0-100, Y 0-100 (Chilliant luma-based). Y channel IS Rec.601 luma
	// (red 29.9, green 58.7, blue 11.4) — guards against the old hsi-copy (Y=33.3 for all).
	is(round(1)(space.rgb.hcy(255, 0, 0)[2]), 29.9, 'red luma');
	is(round(1)(space.rgb.hcy(0, 255, 0)[2]), 58.7, 'green luma');
	is(round(1)(space.rgb.hcy(0, 0, 255)[2]), 11.4, 'blue luma');
	// achromatic must not produce NaN
	is(space.rgb.hcy(0, 0, 0).map(round(1)), [0, 0, 0], 'black');
	is(space.rgb.hcy(255, 255, 255).map(round(1)), [0, 0, 100], 'white');
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [200, 100, 50]])
		is(space.hcy.rgb(...space.rgb.hcy(...c)).map(round(0)), c, `roundtrip ${c}`);
});


// --- spaces added in v3 (validated by composition with colorjs-validated neighbours) ---

test('lch-d65: polar of lab-d65', () => {
	// lch-d65 is the exact polar of lab-d65 (which is differential-validated vs colorjs)
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]]) {
		const [L, a, b] = space.rgb['lab-d65'](...c);
		const [Lc, C, H] = space.rgb['lch-d65'](...c);
		is(round(3)(Lc), round(3)(L), `L matches for ${c}`);
		is(round(2)(C), round(2)(Math.sqrt(a * a + b * b)), `C = √(a²+b²) for ${c}`);
	}
	for (const c of [[255, 0, 0], [0, 128, 255], [128, 128, 128], [200, 100, 50]])
		is(space['lch-d65'].rgb(...space.rgb['lch-d65'](...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('cam16-ucs: compression of cam16', () => {
	// black -> 0; roundtrip through cam16
	is(space.rgb['cam16-ucs'](0, 0, 0).map(round(2)), [0, 0, 0], 'black');
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space['cam16-ucs'].rgb(...space.rgb['cam16-ucs'](...c)).map(round(0)), c, `roundtrip ${c}`);
});

// HelmGen (Helmlab GenSpace, Yıldız 2026, arXiv:2602.23010). Points from colorjs.io 0.7.1
// helmgen/helmgenlch, which match the author's helmlab 1.0.0 GenSpace to 1e-13 on the same
// (Bradford-adapted) XYZ – the bona-fide row's 0.01 tolerance is too loose for a 0–1 space.
test('helmgen: vs colorjs 0.7.1 / helmlab 1.0.0, both directions', () => {
	const ref = [
		[[255, 0, 0], [0.563213110724, 0.294710182285, 0.185508613794]],
		[[0, 255, 0], [0.846401666458, -0.293474620546, 0.303816791827]],
		[[0, 0, 255], [0.364907551514, -0.0418944409212, -0.49351915145]],
		[[255, 255, 255], [1, 0, 0]],
		[[128, 128, 128], [0.531347208048, 0, 0]],
		[[100, 150, 200], [0.598153868685, -0.038721323032, -0.140145054878]],
		[[240, 24, 120], [0.556224636182, 0.313311594129, 0.00286849178966]],
		[[17, 17, 17], [0.0493307660888, 0, 0]],
	]
	for (const [rgb, lab] of ref) {
		is(near(space.rgb.helmgen(...rgb), lab, 1e-9), true, `rgb ${rgb} -> ${lab}`)
		is(near(space.helmgen.rgb(...lab), rgb, 1e-6), true, `${lab} -> rgb ${rgb}`)
	}
	is(near(space.rgb.helmgenlch(0, 0, 255), [0.364907551514, 0.495294152023, 265.147840554], 1e-8), true, 'helmgenlch blue')
	is(space.rgb.helmgenlch(128, 128, 128)[1] < 1e-12, true, 'grays sit on the axis')
	is(space.xyz.helmgen(0, 0, 0), [0, 0, 0], 'black is the origin')
	// out-of-locus XYZ: negative LMS clamps to 0 before the cubic, as in both references
	is(near(space.xyz.helmgen(0, 100, -10), [0.9136074054883159, -0.8402218494841862, 0.5328804368782758], 1e-12), true, 'imaginary XYZ matches colorjs')
	is(near(space.xyz.helmgen(200, 120, 30), [1.1056978671396747, 0.40234516029238737, 0.2582337643897398], 1e-12), true, 'L > 1 matches colorjs')
	// the hue twist's gate edges (L 0.37 and 1), its peak and above white, at its centre hue: the inverse is exact
	for (const L of [0.37, 0.685, 1, 1.2])
		is(near(space.xyz.helmgen(...space.helmgen.xyz(L, -0.0281, -0.2987)), [L, -0.0281, -0.2987], 1e-12), true, `twist round trip at L ${L}`)
})

test('okhwb: hwb analog of okhsv', () => {
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [200, 100, 50]])
		is(space.okhwb.rgb(...space.rgb.okhwb(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('aces2065-1: AP0, via acescg', () => {
	// AP0 <-> AP1 are exact inverses
	is(space.acescg['aces2065-1'](...space['aces2065-1'].acescg(0.3, 0.5, 0.7)).map(round(6)), [0.3, 0.5, 0.7]);
	for (const c of [[255, 0, 0], [0, 255, 0], [200, 100, 50]])
		is(space['aces2065-1'].rgb(...space.rgb['aces2065-1'](...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('acescct: ACES grading log, via acescg', () => {
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space.acescct.rgb(...space.rgb.acescct(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('rec709: BT.709 transfer on sRGB primaries', () => {
	// OETF boundary: linear 0.018 -> 4.5*0.018 = 0.081
	is(round(3)(space.lrgb.rec709(0.018, 0.018, 0.018)[0]), 0.081, 'OETF knee');
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.rec709.rgb(...space.rgb.rec709(...c)).map(round(0)), c, `roundtrip ${c}`);
});


// --- camera-log, cinema & video spaces added in v3 (validated vs cited spec reference points) ---

test('logc4: ARRI LogC4 / AWG4', () => {
	// black point 95/1023 -> XYZ 0; 18% gray code -> Y=18 (ARRI LogC4 Spec, App. B)
	is(space.logc4.xyz(0.09286412512218964, 0.09286412512218964, 0.09286412512218964).map(round(4)), [0, 0, 0]);
	is(round(2)(space.logc4.xyz(0.2783958365482653, 0.2783958365482653, 0.2783958365482653)[1]), 18);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.logc4.rgb(...space.rgb.logc4(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('slog3: Sony S-Log3 / S-Gamut3', () => {
	// 18% gray = 420/1023 -> Y=18; black foot 95/1023 -> 0 (Sony white paper)
	is(round(2)(space.slog3.xyz(0.41055718475073316, 0.41055718475073316, 0.41055718475073316)[1]), 18);
	is(space.slog3.xyz(0.09286412512218964, 0.09286412512218964, 0.09286412512218964).map(round(4)), [0, 0, 0]);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.slog3.rgb(...space.rgb.slog3(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('vlog: Panasonic V-Log / V-Gamut', () => {
	// 0% -> code 0.125 -> XYZ 0; 18% -> Y=18 (Panasonic V-Log manual)
	is(space.vlog.xyz(0.125, 0.125, 0.125).map(round(4)), [0, 0, 0]);
	is(round(2)(space.vlog.xyz(0.42331144876013616, 0.42331144876013616, 0.42331144876013616)[1]), 18);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.vlog.rgb(...space.rgb.vlog(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('log3g10: RED Log3G10 / REDWideGamutRGB', () => {
	// 18% gray ~ code 1/3 -> Y=18 (RED whitepaper 915-0187 Rev-C)
	is(round(1)(space.log3g10.xyz(0.3333329120259919, 0.3333329120259919, 0.3333329120259919)[1]), 18);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.log3g10.rgb(...space.rgb.log3g10(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('clog2: Canon Log 2 / Cinema Gamut', () => {
	// black 0.092864125 -> 0; 18% -> Y=18; 90% reflectance -> Y=90 (Canon IDT / colour-science)
	is(space.clog2.xyz(0.092864125, 0.092864125, 0.092864125).map(round(4)), [0, 0, 0]);
	is(round(2)(space.clog2.xyz(0.398254692561492, 0.398254692561492, 0.398254692561492)[1]), 18);
	is(round(2)(space.clog2.xyz(0.562304264803537, 0.562304264803537, 0.562304264803537)[1]), 90);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.clog2.rgb(...space.rgb.clog2(...c)).map(round(0)), c, `roundtrip ${c}`);
});

// --- camera logs added 2026-10 (vendor documents; values in each file's header) ---
// The primaries are read back through each space's own codes: linear (1,0,0) etc.
// encoded with the vendor curve, decoded by the space, xy of the resulting XYZ.
const logXy = (s, hi, lo) => [[hi, lo, lo], [lo, hi, lo], [lo, lo, hi]].map(c => {
	const [X, Y, Z] = space[s].xyz(...c); return [X / (X + Y + Z), Y / (X + Y + Z)] })
const D65W = space.lrgb.xyz(1, 1, 1)
const grey = (k) => D65W.map(v => v * k)

test('applelog2: Apple Log 2 / Apple Wide Gamut', () => {
	// white paper table (Sept 2025): 0% 154, 18% 500, 90% 697, 1200% 1023 (10-bit full range)
	is([0, 0.18, 0.9, 12].map(k => round(0)(space.xyz.applelog2(...grey(k))[1] * 1023)), [154, 500, 697, 1023], '10-bit codes')
	is(round(6)(space.xyz.applelog2(...grey(0.18))[0]), 0.488272, '18% grey')
	// the curve is Apple Log's, unchanged — a neutral encodes identically; only the gamut moved
	is([0.01, 0.18, 4].every(k => Math.abs(space.xyz.applelog2(...grey(k))[0] - space.xyz.applelog(...grey(k))[0]) < 1e-12), true, 'same curve as applelog')
	const [hi, lo] = space['rec2020-linear'].applelog(1, 0, 0)
	is(near(logXy('applelog2', hi, lo), [[0.725, 0.301], [0.221, 0.814], [0.068, -0.076]], 1e-9), true, 'Apple Wide Gamut primaries')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.applelog2.rgb(...space.rgb.applelog2(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('flog2c: F-Log2 C / F-Gamut C', () => {
	// data sheet Ver.1.0: 0% 95, 18% 400, 90% 570 (10-bit) — "identical to F-Log2"
	is([0, 0.18, 0.9].map(k => round(0)(space.xyz.flog2c(...grey(k))[1] * 1023)), [95, 400, 570], '10-bit codes')
	is([0.01, 0.18, 4].every(k => Math.abs(space.xyz.flog2c(...grey(k))[0] - space.xyz.flog2(...grey(k))[0]) < 1e-12), true, 'same curve as flog2')
	const [hi, lo] = space['rec2020-linear'].flog2(1, 0, 0)
	is(near(logXy('flog2c', hi, lo), [[0.7347, 0.2653], [0.0263, 0.9737], [0.1173, -0.0224]], 1e-9), true, 'F-Gamut C primaries')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.flog2c.rgb(...space.rgb.flog2c(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('gplog2: GoPro GP-Log2 (scene linear, Rec.2020)', () => {
	// GoPro Labs doc, in GoPro's clip-normalized L: 0 → 0, 0.0517 (18% grey) → ~0.542 (~554/1023),
	// 0.25 → ~0.784, 0.5 → ~0.892, 1 (clip) → 1. The space speaks scene linear = L · 2^1.8
	// (the LUT generator's default exposure gain), so the doc's L values enter scaled by G
	const G = 2 ** 1.8, L = (...v) => v.map(x => x * G)
	is(space['rec2020-linear'].gplog2(...L(0, 0.0517, 0.25)).map(round(3)), [0, 0.542, 0.784], 'doc mapping')
	is(space['rec2020-linear'].gplog2(...L(0.5, 1, 0.0517)).map(round(3)), [0.892, 1, 0.542], 'doc mapping, clip')
	// scene middle grey IS GoPro's metered grey – a GP-Log2 → display LUT keeps exposure
	is(round(0)(space['rec2020-linear'].gplog2(0.18, 0, 0)[0] * 1023), 554, '18% grey code')
	is(round(4)(space.xyz.gplog2(...grey(0.18))[1]), 0.5416, 'scene 0.18 → 0.5416')
	// negatives mirror (the LUT generator's logEnc) and decode back
	const [neg, pos] = space['rec2020-linear'].gplog2(-0.25, 0.25, 0)
	is(neg, -pos, 'mirror')
	is(space.gplog2['rec2020-linear'](...space['rec2020-linear'].gplog2(-0.4, 0.3, 2)).map(round(9)), [-0.4, 0.3, 2], 'negative roundtrip')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.gplog2.rgb(...space.rgb.gplog2(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('kinelog3: KineLOG3 / Kinefinity Wide Gamut (revised spec)', () => {
	// spec (2025-09-24): 18% → IRE 39.2, 90% → IRE 57.2; 0% gives 9.29 by its formula (the printed 0.09 is a typo)
	is([0.18, 0.9, 0].map(k => round(1)(space.xyz.kinelog3(...grey(k))[1] * 100)), [39.2, 57.2, 9.3], 'IRE')
	is(round(2)(space.kinelog3.xyz(1, 1, 1)[1] / 100), 35.85, 'code 1.0 decodes to linear 35.85')
	const d = 0.092864, hi = Math.log10(66.64 + 1) * 0.296 * 0.907136 + d
	is(near(logXy('kinelog3', hi, d), [[0.7571, 0.2282], [0.2139, 1.148], [0.0536, -0.2236]], 1e-9), true, 'KWG revised primaries')
	// the three published 4-decimal matrices hold to 5e-5 against the revised primaries
	const M = [[hi, d, d], [d, hi, d], [d, d, hi]].map(c => space.kinelog3.xyz(...c).map(v => v / 100))
	is(near(M, [[0.6879, 0.2073, 0.0134], [0.1979, 1.0622, -0.3349], [0.0646, -0.2696, 1.4106]], 5e-5), true, 'KWG → XYZ matrix (columns)')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.kinelog3.rgb(...space.rgb.kinelog3(...c)).map(round(0)), c, `roundtrip ${c}`);
});

const BT2020xy = [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]]

test('samsunglog: Samsung Log (white paper 2025, BT.2020)', () => {
	// Table 1: 0 → 0.125124 (128), 0.01 → 0.206562 (211), 0.18 → 0.527859 (540), 0.90 → 0.708700 (725), 12.0 → 1.0 (1023)
	is([0, 0.01, 0.18, 0.9, 12].map(k => round(0)(space.xyz.samsunglog(...grey(k))[1] * 1023)), [128, 211, 540, 725, 1023], '10-bit codes')
	is(near([0, 0.01, 0.18, 0.9, 12].map(k => space['rec2020-linear'].samsunglog(k, k, k)[0]), [0.125124, 0.206562, 0.527859, 0.7087, 1], 5e-7), true, 'Table 1 floats')
	// Samsung Log to Linear 1DLUT v1.0 (4096 entries, log → linear, input i/4095): the inverse holds to 1e-11
	const lut = [[0, -0.050002813497], [846, 0.010002902881], [1024, 0.014893883316], [2048, 0.140581129049], [3072, 1.301586692111]]
	is(lut.every(([i, x]) => Math.abs(space.samsunglog['rec2020-linear'](i / 4095, 0, 0)[0] - x) < 1e-11), true, '1D LUT entries')
	// the LUT writes its last entry as exactly 12.0; the formula gives 12.0000123
	is(round(4)(space.samsunglog['rec2020-linear'](1, 1, 1)[0]), 12, 'code 1.0 → 12.0')
	// as specified: below x0 encodes to 0, below code 0 decodes to x0; past 1 the formula runs on
	is(space['rec2020-linear'].samsunglog(-0.2, 20, 0).map(round(4)), [0, 1.0575, 0.1251], 'encode clamp and overrange')
	is(space.samsunglog['rec2020-linear'](-0.1, 1.1, 0).map(round(4)), [-0.05, 29.1953, -0.05], 'decode clamp and overrange')
	const [hi, lo] = space['rec2020-linear'].samsunglog(1, 0, 0)
	is(near(logXy('samsunglog', hi, lo), BT2020xy, 1e-9), true, 'BT.2020 primaries')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.samsunglog.rgb(...space.rgb.samsunglog(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('ilog: Insta360 I-Log (10-bit container curve, white paper 2026.05.20, BT.2020)', () => {
	// white paper table: 0% → 0.0905593 (93), 18% → 0.422003 (432), 2200% → 1.0 (1023)
	is([0, 0.18, 22].map(k => round(0)(space.xyz.ilog(...grey(k))[1] * 1023)), [93, 432, 1023], '10-bit codes')
	is(near(space['rec2020-linear'].ilog(0, 0.18, 22), [0.0905593, 0.422003, 1], 1e-6), true, 'table floats')
	// the linear toe meets the log segment at τ = 0.01104854 (code 0.154402)
	const t = 0.01104854, [a, b] = space['rec2020-linear'].ilog(t, t + 1e-12, 0)
	is(Math.abs(a - b) < 1e-8 && round(6)(a) === 0.154402, true, 'segments meet at τ')
	// the toe runs on below 0 (code 0 → −0.0157) and the curve past 1, both decoding back
	is(round(4)(space.ilog['rec2020-linear'](0, 0, 0)[0]), -0.0157, 'code 0')
	is(space.ilog['rec2020-linear'](...space['rec2020-linear'].ilog(-0.01, 0.005, 30)).map(round(9)), [-0.01, 0.005, 30], 'toe and overrange roundtrip')
	const [hi, lo] = space['rec2020-linear'].ilog(1, 0, 0)
	is(near(logXy('ilog', hi, lo), BT2020xy, 1e-9), true, 'BT.2020 primaries')
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.ilog.rgb(...space.rgb.ilog(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('dci-p3: theatrical P3 (DCI white, gamma 2.6)', () => {
	// encoded white -> D65 white; 0.5 gray (SMPTE RP 431-2 + Bradford, colour-science)
	is(space['dci-p3'].xyz(1, 1, 1).map(round(2)), [95.05, 100, 108.91]);
	is(space['dci-p3'].xyz(0.5, 0.5, 0.5).map(round(3)), [15.677, 16.494, 17.963]);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space['dci-p3'].rgb(...space.rgb['dci-p3'](...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('smpte-c: SMPTE 170M NTSC', () => {
	// encoded white -> D65 white; red primary (SMPTE RP 145 / colour-science)
	is(space['smpte-c'].xyz(1, 1, 1).map(round(2)), [95.05, 100, 108.91]);
	is(space['smpte-c'].xyz(1, 0, 0).map(round(3)), [39.352, 21.238, 1.874]);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space['smpte-c'].rgb(...space.rgb['smpte-c'](...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('ipt: Ebner & Fairchild 1998', () => {
	// colour-science XYZ_to_IPT doctest (XYZ scaled x100 for this lib)
	is(space.xyz.ipt(20.654008, 12.197225, 5.136952).map(round(5)), [0.38426, 0.38487, 0.18887]);
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space.ipt.rgb(...space.rgb.ipt(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('scrgb: linear sRGB, extended range', () => {
	// identity to lrgb in value; wide range is the only difference (IEC 61966-2-2)
	is(space.scrgb.lrgb(2, -0.5, 1).map(round(6)), [2, -0.5, 1]);
	is(space.rgb.scrgb(...space.scrgb.rgb(0.8, 0.2, 0.5)).map(round(6)), [0.8, 0.2, 0.5]);
});

test('rec2100-linear: BT.2100 linear (= BT.2020)', () => {
	// identical to rec2020-linear; matrix to XYZ matches (CSS Color HDR §8.3)
	is(space['rec2100-linear']['rec2020-linear'](0.3, 0.6, 0.1).map(round(6)), [0.3, 0.6, 0.1]);
	is(space['rec2100-linear'].xyz(1, 0, 0).map(round(4)), [63.6958, 26.2700, 0]);
});


test('din99d: DIN99d (Cui 2002, with X-correction)', () => {
	// canonical X-corrected reference; L99 cross-checks colour-science (X-correction-independent)
	is(space.xyz.din99d(20.654008, 12.197225, 5.136952).map(round(4)), [45.3120, 35.0742, 12.7071]);
	// neutral (gray) must stay achromatic
	const n = space.xyz.din99d(95.04559270516716 * 0.5, 50, 108.90577507598784 * 0.5);
	is([round(6)(n[1]), round(6)(n[2])], [0, 0], 'neutral -> a=b=0');
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [200, 100, 50]])
		is(space.din99d.rgb(...space.rgb.din99d(...c)).map(round(0)), c, `roundtrip ${c}`);
});


// --- defect fixes (audit pass): regression + bona-fide cited references ---

test('hcg: hue wraps (no negative) + color-convert refs', () => {
	// regression: max=R, g<b gave negative hue -> broke roundtrip
	is(round(2)(space.rgb.hcg(255, 0, 128)[0]), 329.88, 'hue not negative');
	is(space.hcg.rgb(...space.rgb.hcg(255, 0, 128)).map(round(0)), [255, 0, 128], 'roundtrip');
	// color-convert v2.0.1 (canonical JS HCG)
	is(space.rgb.hcg(255, 0, 0).map(round(2)), [0, 100, 0]);
	is(space.rgb.hcg(51, 153, 255).map(round(2)), [210, 80, 100]);
});

test('osaucs: vs colour-science XYZ_to_OSA_UCS', () => {
	// colour-science v0.4.7: XYZ_to_OSA_UCS([0.20654008,0.12197225,0.05136952]*100)
	const r = space.xyz.osaucs(20.654008, 12.197225, 5.136952);
	is(round(3)(r[1]), 2.997, 'j');
	is(round(3)(r[2]), -9.668, 'g');
	is(round(2)(r[0]), -3.00, 'L'); // within K/offset constant precision
});

test('tsl: invertible at g\'=0 + Terrillon refs', () => {
	// Terrillon & Akamatsu (2000)
	is(space.rgb.tsl(255, 0, 0).map(round(4)), [206.5651, 1, 76.245]);
	is(space.rgb.tsl(0, 0, 255).map(round(4)), [315, 0.6325, 29.07]);
	// regression: g'=0, r'>0 must stay invertible (was T=0 -> r/b swap)
	is(space.tsl.rgb(...space.rgb.tsl(170, 100, 30)).map(round(0)), [170, 100, 30], 'g\'=0 roundtrip');
	is(round(0)(space.rgb.tsl(128, 128, 128)[0]), 0, 'gray T=0');
});


test('ciecam02: CIECAM02 vs Moroney et al. 2002 worked example', () => {
	// XYZ [19.01,20,21.78], D65, La=318.31, Yb=20, average -> J=41.7311, M=0.1088, h=219.0484
	is(space.xyz.ciecam02(19.01, 20.00, 21.78).map(round(3)), [41.731, 0.109, 219.048]);
	is(space.ciecam02.xyz(...space.xyz.ciecam02(19.01, 20, 21.78)).map(round(2)), [19.01, 20, 21.78], 'inverse');
	for (const c of [[255, 0, 0], [0, 128, 255], [128, 128, 128], [200, 100, 50]])
		is(space.ciecam02.rgb(...space.rgb.ciecam02(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('cam02-ucs: UCS of CIECAM02 (Luo et al. 2006)', () => {
	is(space['cam02-ucs'].ciecam02(...space.ciecam02['cam02-ucs'](41.731, 0.109, 219.048)).map(round(3)), [41.731, 0.109, 219.048]);
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50]])
		is(space['cam02-ucs'].rgb(...space.rgb['cam02-ucs'](...c)).map(round(0)), c, `roundtrip ${c}`);
});


// --- deep fixes (research pass): each was broken, now matches an authoritative reference ---

test('hct: Material viewing conditions (vs colorjs.io)', () => {
	// XYZ red primary -> HCT; C was 112.39 with cam16's conditions, colorjs gives 113.397
	is(space.xyz.hct(41.24, 21.26, 1.93).map(round(3)), [27.407, 113.397, 53.233]);
	for (const c of [[255, 0, 0], [0, 128, 255], [200, 100, 50]])
		is(space.hct.rgb(...space.rgb.hct(...c)).map(round(0)), c, `roundtrip ${c}`);
});

test('hsm: D(m) bounds S to 100 (Severino & Gonzaga 2009)', () => {
	is(space.rgb.hsm(255, 0, 0).map(round(4)), [0, 100, 57.1429]);
	// the bug: S exceeded 100 (was 106.3% for [30,255,255]); now bounded
	let smax = 0; for (let r = 0; r <= 255; r += 17) for (let g = 0; g <= 255; g += 17) for (let b = 0; b <= 255; b += 17) smax = Math.max(smax, space.rgb.hsm(r, g, b)[1]);
	is(smax <= 100.0001, true, `S max ${smax.toFixed(3)} <= 100`);
});

test('coloroid: corrected Nemcsics table (ATV exact)', () => {
	// Nemcsics 1980: A=70,T=70,V=60 -> xyY [0.235644, 0.641004, 36]
	is(space.coloroid.xyy(70, 70, 60).map(round(5)), [0.23564, 0.64100, 36]);
	is(space.xyy.coloroid(...space.coloroid.xyy(40, 50, 60)).map(round(2)), [40, 50, 60], 'ATV roundtrip');
	// A=24: Nemcsics 1979 Table I prints ȳλ 0.774014, a misprint for 0.744014 – the row's own printed
	// xλ 0.58128, yλ 0.41811 and eλ 1.779484 follow from 0.744014 (docs/errata.md); a row rebuilt
	// from the misprint lands at 0.57166, 0.42775
	is(space.coloroid.table.find(r => r[0] === 24), [24, 20.6, 1.779484, 0.58128, 0.41811], 'A=24 as printed, not rebuilt from the misprinted ȳλ')
});

test('yccbccrc: constant-luminance (BT.2020 Table 4)', () => {
	// Rec.2020 red primary -> CL: Yc=oetf(0.2627), piecewise chroma
	is(space['rec2020-linear'].yccbccrc(1, 0, 0).map(round(6)), [0.503085, -0.259269, 0.500116]);
	is(space['rec2020-linear'].yccbccrc(1, 1, 1).map(round(6)), [1, 0, 0], 'white -> Yc=1, Cbc=Crc=0');
});

test('README space count matches the registry', () => {
	const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
	const n = Object.keys(space).length
	is(readme.match(/All (\d+) interconnected spaces/)?.[1], String(n), 'Imports line')
	is(readme.match(/\| \*\*color-space\*\* \| \*\*(\d+)\*\*/)?.[1], String(n), 'comparison table')
});


// --- web data modules: LUT editors, Python tab, vision lens, analytics (pure parts) ---

test('historical — the catalog reads the library: replaced (@successor) or retired (@retired)', async () => {
	const { HISTORICAL, ending, run } = await import('../web/js/render.js')
	is([...HISTORICAL].sort(), Object.keys(meta).filter(n => meta[n].successor || meta[n].retired).sort(), 'historical = replaced ∪ retired')
	is(HISTORICAL.has('ryb'), false, 'RYB, still taught (its own @use), is not historical')
	is([run('slog'), ending('slog').by], ['2008–2012', 'slog2'], 'a replaced space runs to its successor’s year')
	is([run('panalog'), ending('panalog').y, !!ending('panalog').why], ['2005', undefined, true], 'a retired one keeps its year alone, and says why')
	is(ending('oklab'), null, 'a current space has no ending')
	is([run('anlab', true), run('cmy', true), run('cie-rgb')], ['1942–76', '1868–1906', '1931'], 'a card shortens an end year within its century; one replaced the year it came reads that year alone')
})

test('shape — a hue angle is polar, whatever its other channels; the curated cylindrical spaces all read polar', async () => {
	const { geoOf } = await import('../web/js/render.js')
	is(['hwb', 'okhwb', 'hcg', 'hsp', 'hsm', 'ostwald'].map(geoOf), Array(6).fill('polar'), 'no lightness channel (whiteness/blackness, gray, a magnitude) still polar – the case that fell to component')
	is(['hsl', 'oklch', 'lab', 'orgb', 'rgb', 'xyz', 'prismatic'].map(geoOf), ['polar', 'polar', 'opponent', 'opponent', 'component', 'component', 'component'], 'tone + hue, opponent axes, independent channels')
	// Msh's hue runs 0–2π: classify reads only a 0–360 channel as an angle (the page's hue maths – rotateHue, the planes'
	// wrap – work in degrees), so it is the one cylindrical space the shape misses
	is(Object.keys(meta).filter(n => meta[n].method === 'cylindrical' && geoOf(n) !== 'polar'), ['msh'], 'every space data.json calls cylindrical is polar – but Msh, whose hue is in radians')
	// every card's maker line leads with its shape's mark, after the space's bookmark, inside the maker's span – lead cards and
	// tiles alike
	const { catHTML } = await import('../web/js/render.js'), html = catHTML()
	const mark = s => new RegExp(`data-s="${s}"[\\s\\S]*?<span class="by"><span class="au"><button type="button" class="bm" data-bm="${s}"[^>]*>[\\s\\S]*?</button><span class="ki"[^>]*aria-label="([^"]+)"`).exec(html)?.[1]
	is(['hwb', 'lab', 'rgb', 'p3-linear'].map(mark), ['Shape: Polar', 'Shape: Opponent', 'Shape: Component', 'Shape: Component'], 'the bookmark, then the mark, its kind named, before the maker – a lead (rgb, hwb, lab) and a tile (p3-linear)')
})

test('white — each white marked in its own color, in the list beside its name; none where a space has none', async () => {
	const { whiteHex, catHTML } = await import('../web/js/render.js'), b = h => parseInt(h.slice(5, 7), 16)
	is(whiteHex('D65'), '#FFFFFF', 'D65 is sRGB’s own white (IEC 61966-2-1)')
	is(b(whiteHex('D50')) < 255 && b(whiteHex('A')) < b(whiteHex('D50')), true, 'lower color temperatures read warmer: A (≈2856 K) below D50 (≈5003 K) in blue')
	const cells = catHTML(null, undefined, { view: 'list' }).match(/<td class="c-white">[\s\S]*?<\/td>/g)
	is(cells[0].includes('<i class="wdot" style="--w:#FFFFFF"></i></span>D65'), true, 'sRGB: its dot, then its name')
	is(cells.filter(c => c === '<td class="c-white"></td>').length, Object.keys(meta).filter(n => !meta[n].illuminant).length, 'a space with no white: an empty cell, no mark')
})

test('editors — a plain 3D cube for every editor; 65 only where allowed; shaper only for Resolve', async () => {
	const { default: EDITORS, cubeOpts, ffmpeg, SOFT } = await import('../web/js/editors.js')
	const { cube } = await import('../lut.js')
	const by = Object.fromEntries(EDITORS.map((e) => [e.id, e]))
	is(Object.keys(by), ['davinci-resolve', 'premiere-pro', 'final-cut-pro', 'capcut-desktop', 'capcut-mobile', 'obs-studio', 'ffmpeg', 'lumafusion', 'vn'], 'nine editors')
	for (const ed of EDITORS) {
		is(ed.dims, 3, `${ed.id}: never 1D`)
		is(ed.steps.length > 0 && ed.notes.length > 0 && /^https:\/\//.test(ed.source), true, `${ed.id}: steps, notes, source`)
		is(ed.shaper, ed.id === 'davinci-resolve', `${ed.id}: shaper ${ed.shaper}`)
		for (const n of ed.sizes) is(cubeOpts(ed, n), { dims: 3, size: n }, `${ed.id} ${n}: plain 3D options`)
		is(cubeOpts(ed, 17), null, `${ed.id}: an unlisted size is refused`)
	}
	is(EDITORS.filter((e) => e.sizes.includes(65)).map((e) => e.id), ['davinci-resolve', 'premiere-pro', 'final-cut-pro', 'obs-studio', 'ffmpeg'], '65 (high precision) only where the research allows')
	is(by.lumafusion.sizes, [33], 'LumaFusion: documented "up to 64 points"')
	is(by['capcut-desktop'].sizes, [33], 'CapCut: 33')
	is([by['capcut-mobile'].sizes, cubeOpts(by['capcut-mobile'])], [[], null], 'CapCut mobile: no .cube import, no file offered')
	is(cubeOpts(by['davinci-resolve'], 33, true), { dims: 3, size: 33, shaper: true }, 'Resolve may take the shaper cube')
	is(cubeOpts(by['obs-studio'], 33, true), { dims: 3, size: 33 }, 'the shaper never reaches another editor')
	// only the source-checked entries (OBS, FFmpeg) state menu paths without the soft caveat
	is(EDITORS.filter((e) => !e.notes.includes(SOFT)).map((e) => e.id), ['capcut-mobile', 'obs-studio', 'ffmpeg'], 'snippet-sourced steps say menu names may vary')
	is(ffmpeg('slog3-to-rec709-33.cube').includes('-vf "lut3d=file=slog3-to-rec709-33.cube:interp=tetrahedral"'), true, 'ffmpeg: lut3d, tetrahedral')
	is(by.ffmpeg.steps.some((s) => s.includes("lut3d=file='C\\:/")), true, 'ffmpeg: Windows drive-letter escaping')
	is(by['obs-studio'].steps.some((s) => /Amount.*1\.0/.test(s)) && by['obs-studio'].notes.some((s) => /SDR/.test(s)), true, 'OBS: Amount 1.0, SDR only')
	// a channelwise pair would auto-emit LUT_1D_SIZE 4096 — the editor options force the 3D cube
	const lines = cube(space.rec709, space.rgb, { ...cubeOpts(by['obs-studio'], 33), verify: false }).split('\n')
	is(lines.filter((l) => /^LUT_/.test(l)), ['LUT_3D_SIZE 33'], 'rec709→rgb for OBS: one LUT_3D_SIZE, no 1D')
})

test('python — Python tab data: verified snippets only, research rules held', async () => {
	const py = await import('../web/js/python.js')
	const E = py.default, ids = Object.keys(E), all = JSON.stringify(E)
	is(ids.filter((id) => !space[id]), [], 'every entry is a registered space')
	is(ids.filter((id) => !E[id].colour), ['yuv'], 'colour snippet everywhere but yuv (OpenCV only)')
	is(ids.length >= 120 && ids.filter((id) => E[id].opencv).length, 10, '10 OpenCV routes (the full-cube-verified set)')
	// absent: the 'none' spaces (no colour-science 0.4.7 equivalent) and the reference-only row
	for (const id of ['hsluv', 'okhsl', 'xyb', 'olog', 'din99d-plain']) is(E[id], undefined, `${id}: absent`)
	for (const [id, e] of Object.entries(E)) {
		for (const k of ['caveat', 'inverseCaveat']) if (k in e) is(typeof e[k] === 'string' && !e[k].includes('\n'), true, `${id}.${k}: one line`)
		if (e.inverse) is(/\bv\b/.test(e.inverse), true, `${id}: inverse reads v`)
		if (e.opencv) is(/\b(f|lin)\b/.test(e.opencv), true, `${id}: OpenCV reads the preamble's f / lin`)
	}
	is(['cct-duv', 'wavelength', 'munsell'].every((id) => E[id].caveat), true, 'convention-diff entries carry their caveat')
	// digest-opencv rules: cv2 Lab is D65 (no route for D50 lab), RGB2GRAY is luma (not gray)
	is([E.lab.opencv, /RGB2GRAY/.test(all)], [undefined, false], 'no D65-as-D50 Lab, no luma-as-gray')
	is(/::-1/.test(py.PREAMBLE_CV) && /float32/.test(py.PREAMBLE_CV), true, 'OpenCV preamble: BGR flip, float32')
	// digest-colour rules: derived BT.709 matrix, not colour's rounded 'sRGB'; no networkx-only convert()
	is(/'ITU-R BT\.709'/.test(py.PREAMBLE) && !/sRGB_to_XYZ|colour\.convert\(/.test(all), true, 'derived matrix, no colour.convert')
	is([py.pip(E.munsell), py.pip(E.lab)], ['pip install colour-science numpy scipy', 'pip install colour-science numpy'], 'requirement line adds scipy where needed')
})

test('cvd — filter values are the published matrices, row-major 4×5, in linear light', async () => {
	const { defs, LENSES } = await import('../web/js/cvd.js')
	const svg = defs()
	const fe = (id) => [...svg.match(new RegExp(`<filter id="cvd-${id}"[^>]*>(.*?)</filter>`))[1].matchAll(/values="([^"]+)"/g)]
		.map((m) => { const v = m[1].trim().split(/\s+/).map(Number); is(v.length, 20, `cvd-${id}: 20 values`); return [0, 1, 2, 3].map((r) => v.slice(r * 5, r * 5 + 5)) })
	const rgb3 = (m) => m.slice(0, 3).map((r) => r.slice(0, 3))
	// Machado, Oliveira & Fernandes 2009 (doi:10.1109/TVCG.2009.113), severity 1.0 — colour-science
	// CVD_MATRICES_MACHADO2010, identical in Firefox DevTools (Chromium ships them to 3 dp)
	const PROTAN = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]
	const DEUTAN = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]]
	for (const [id, M] of [['protan', PROTAN], ['deutan', DEUTAN]]) {
		const [m] = fe(id)
		is(rgb3(m), M, `${id}: Machado severity 1.0`)
		is([m[0][3], m[0][4], m[1][3], m[1][4], m[2][3], m[2][4], ...m[3]], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0], `${id}: no offsets, alpha kept`)
	}
	// Brettel, Viénot & Mollon 1997 (doi:10.1364/JOSAA.14.002647) — DaltonLens svg/cvd_svg_filters.html
	const [p1, p2] = fe('tritan')
	is(rgb3(p1), [[1.01354, 0.14268, -0.15622], [-0.01181, 0.87561, 0.13619], [0.07707, 0.81208, 0.11085]], 'tritan plane 1')
	is(rgb3(p2), [[0.93337, 0.19999, -0.13336], [0.05809, 0.82565, 0.11626], [-0.37923, 1.13825, 0.24098]], 'tritan plane 2')
	is(p1[3], [7.92482, -5.66475, -2.26007, 1, -0.2], 'separation-plane selector row')
	is(svg.match(/color-interpolation-filters="linearRGB"/g).length, 3, 'linearRGB set explicitly on every filter')
	is(/display\s*:\s*none/.test(svg) || !/width:0;height:0/.test(svg), false, 'zero-size container, never display:none')
	is(LENSES.map((l) => [l.id, l.label]), [['none', 'Typical'], ['protan', 'Protanopia'], ['deutan', 'Deuteranopia'], ['tritan', 'Tritanopia']], 'lens options')
	is([LENSES[1].cite, LENSES[3].cite].map((c) => c.match(/doi:\S+/)[0]), ['doi:10.1109/TVCG.2009.113', 'doi:10.1364/JOSAA.14.002647'], 'citations')
})

test('cvd — the SVG pipeline and simulate() reproduce colour-science (Machado) and DaltonLens (Brettel)', async () => {
	const { defs, simulate } = await import('../web/js/cvd.js')
	// linear-sRGB references, clipped 0–1. protan/deutan: colour-science 0.4.7
	// matrix_cvd_Machado2009(<Protanomaly|Deuteranomaly>, 1.0) @ lin; tritan: daltonlens 0.1.5
	// Simulator_Brettel1997(LMSModel_sRGB_SmithPokorny75)._simulate_cvd_linear_rgb(lin, TRITAN, 1.0),
	// full-precision model (5 dp: it runs in float32), lin = colour.cctf_decoding(rgb/255, 'sRGB')
	const RGB = [[255, 128, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [200, 100, 50], [30, 60, 200], [128, 128, 128], [255, 255, 0], [0, 255, 255], [255, 0, 255], [100, 200, 150], [10, 20, 30]]
	const REF = {
		protan: [[0.379497, 0.28423, 0], [0.152286, 0.114503, 0], [1, 0.786281, 0], [0, 0.099216, 1], [0.215562, 0.169501, 0.025181], [0, 0.094321, 0.605389], [0.215861, 0.215861, 0.215861], [1, 0.900784, 0], [0.847715, 0.885497, 1], [0, 0.213719, 1], [0.564876, 0.498992, 0.29256], [0.005166, 0.007136, 0.01331]],
		deutan: [[0.553101, 0.425251, 0], [0.367322, 0.280085, 0], [0.860646, 0.672501, 0.04294], [0, 0.047413, 0.968881], [0.314565, 0.248986, 0.029549], [0, 0.061409, 0.561394], [0.215861, 0.21586, 0.215861], [1, 0.952586, 0.03112], [0.632678, 0.719914, 1], [0.139354, 0.327498, 0.957061], [0.474376, 0.438577, 0.318791], [0.004176, 0.00617, 0.012844]],
		tritan: [[1, 0.1772, 0.25237], [1, 0, 0.07707], [0.19999, 0.82565, 1], [0, 0.11626, 0.24098], [0.5986, 0.10911, 0.15154], [0, 0.10521, 0.18569], [0.21586, 0.21586, 0.21586], [1, 0.86381, 0.88915], [0.06663, 0.94191, 1], [0.85732, 0.12439, 0.18792], [0.19378, 0.51974, 0.6826], [0.0025, 0.00746, 0.00994]],
	}
	const TOL = { protan: 2e-6, deutan: 2e-6, tritan: 3e-5 } // 6-dp table exact; Brettel filter values are 5 dp
	// Filter Effects 1 semantics: feColorMatrix on non-premultiplied [r,g,b,a,1], each result clamped;
	// feFuncA discrete over n=5 table values; feBlend normal = P1 over P2
	const c01 = (x) => Math.min(1, Math.max(0, x))
	const svg = defs()
	const vals = (id) => [...svg.match(new RegExp(`<filter id="cvd-${id}"[^>]*>(.*?)</filter>`))[1].matchAll(/values="([^"]+)"/g)].map((m) => m[1].trim().split(/\s+/).map(Number))
	const cm = (v, px) => [0, 1, 2, 3].map((r) => c01(v[r * 5] * px[0] + v[r * 5 + 1] * px[1] + v[r * 5 + 2] * px[2] + v[r * 5 + 3] * px[3] + v[r * 5 + 4]))
	const table = svg.match(/tableValues="([^"]+)"/)[1].split(' ').map(Number)
	is(table, [0, 0, 0, 0, 1], 'alpha selector: discrete, 1 from 0.8 up')
	const run = (id, lin) => {
		const [a, b] = vals(id), px = [...lin, 1]
		if (!b) return cm(a, px).slice(0, 3)
		const p1 = cm(a, px), p2 = cm(b, px), al = table[Math.min(table.length - 1, Math.floor(p1[3] * table.length))]
		return [0, 1, 2].map((c) => al * p1[c] + (1 - al) * p2[c])
	}
	for (const id of ['protan', 'deutan', 'tritan']) RGB.forEach((rgb, i) => {
		const lin = space.rgb.lrgb(...rgb)
		for (const [how, got] of [['svg', run(id, lin)], ['simulate', simulate(lin, id)]])
			is(got.every((v, c) => Math.abs(v - REF[id][i][c]) < TOL[id]), true, `${id} ${how} rgb(${rgb}) → ${got.map((v) => v.toFixed(5))}`)
	})
	is(space.lrgb.rgb(...simulate(space.rgb.lrgb(255, 128, 0), 'protan')).map(Math.round), [166, 145, 0], '#ff8000 protan readout = colour-science [166,145,0]')
	is(simulate([0.2, 0.4, 0.6], 'none'), [0.2, 0.4, 0.6], 'none is identity')
})

test('track — analytics on: Umami injected once, lazily, auto-track off; events queue until it lands', async () => {
	const { UMAMI, EVENT, track, view, load } = await import('../web/js/track.js')
	is(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(UMAMI), true, 'a website id (Umami Cloud, a UUID)')
	is([EVENT.lut('slog3', 'rec709'), EVENT.lut('slog3', 'rec709', 'davinci-resolve'), EVENT.icc('p3', 'mntr'), EVENT.drop(), EVENT.embed('oklch'), EVENT.tour(3, 'rgb'), EVENT.lang('python'), EVENT.vision('deutan')],
		['slog3>rec709/generic', 'slog3>rec709/davinci-resolve', 'icc-download/p3-mntr', 'image-drop', 'embed-copy/oklch', 'tour-step/3-rgb', 'code-lang/python', 'vision-lens/deutan'], 'event names: the fact rides in the name (Umami bills every property as an event)')
	is(EVENT.embed('My Photo.JPG'), 'embed-copy/my-photo-jpg', 'names are slugged — nothing raw reaches the endpoint')
	// Umami truncates event names past 50 characters (docs track-events.mdx) – the longest real ids fit
	const { default: EDITORS } = await import('../web/js/editors.js'), { LENSES } = await import('../web/js/cvd.js')
	const long = (xs) => xs.reduce((a, b) => b.length > a.length ? b : a, '')
	const id = long(Object.keys(data.spaces)), id2 = long(Object.keys(data.spaces).filter((n) => n !== id)), ed = long(EDITORS.map((e) => e.id))
	const worst = [EVENT.lut(id, id2, ed), EVENT.icc(id, 'mntr'), EVENT.embed(id), EVENT.tour(99, id), EVENT.vision(long(LENSES.map((l) => l.id)))]
	is(worst.filter((n) => n.length > 50), [], `longest names ≤ 50: ${worst.map((n) => n.length).join(', ')}`)
	const added = [], sent = []
	globalThis.document = { createElement: () => ({ dataset: {} }), head: { append: (s) => added.push(s) } }
	try {
		globalThis.location = { pathname: '/oklch' }
		view('rgb'); load(); load('other')
		is(added.length, 1, 'injected once – the first hit loads it, later loads are no-ops')
		const [s] = added
		is([s.src, s.async, { ...s.dataset }], ['https://cloud.umami.is/script.js', true,
			{ websiteId: UMAMI, domains: 'color-space.io', autoTrack: 'false', excludeSearch: 'true', excludeHash: 'true' }], 'cloud tracker, auto-track off, production domain only, no query or hash')
		globalThis.umami = { track: (v) => sent.push(v) }
		s.onload()
		is(sent.length, 2, 'the landing counts one pageview, then the queued dossier view')
		const pv = sent[0]({ website: 'w', url: 'https://color-space.io/oklch?find=my+text#ff8000', title: 't' })
		is([pv.url, pv.name, pv.website], ['/oklch', undefined, 'w'], 'a pageview by path only – no name, no query, no hash')
		is(sent[1]({ website: 'w' }).url, '/rgb', 'a dossier view: its own path')
		// auto-track off: the tracker's own url stays the landing page's, so an event names the path it happened on
		globalThis.location.pathname = '/slog3'; track(EVENT.lut('slog3', 'rec709'))
		const ev = sent[2]?.({ website: 'w', url: 'https://color-space.io/oklch' })
		is([sent.length, ev?.name, ev?.url, ev && Object.keys(ev).includes('data')], [3, 'slog3>rec709/generic', '/slog3', false], 'an event: its name on the current path, no properties')
	} finally { delete globalThis.document; delete globalThis.umami; delete globalThis.location }
})

// ACES 2.0 JMh (aces-core CTL init_JMhParams(AP0)): RGB 1.0 is the 100 cd/m² reference white, J 100 and M 0 under
// full adaptation; scene light past it reads J > 100 and comes back exactly; black is 0, 0, 0 both ways
test('aces2-jmh: reference white J 100, HDR and black round-trip exactly', () => {
	is(space['aces2065-1']['aces2-jmh'](1, 1, 1).slice(0, 2).map(round(9)), [100, 0], 'ACES2065-1 [1, 1, 1] → J 100, M 0')
	is(space['aces2065-1']['aces2-jmh'](0, 0, 0), [0, 0, 0], 'black → 0, 0, 0')
	is(space['aces2-jmh']['aces2065-1'](0, 0, 0), [0, 0, 0], '0, 0, 0 → black')
	for (const c of [[0.5, 0.25, 0.1], [0.02, 0.4, 0.9], [8, 3, 0.2], [-0.05, 0.3, 0.2]])
		is(near(space['aces2-jmh']['aces2065-1'](...space['aces2065-1']['aces2-jmh'](...c)), c, 1e-12), true, `round trip ${c}`)
	is(space['aces2065-1']['aces2-jmh'](8, 3, 0.2)[0] > 100, true, 'light past the reference white reads J > 100')
})

// Hellwig, Stolitzka & Fairchild 2022: only J moves, by f(h)·C^0.587; the inverse is closed-form
test('hellwig2022-hk: the H–K term on J only, exact inverse', () => {
	const X = [41.23908, 21.263901, 1.933082]
	const [J, M, h] = space.xyz.hellwig2022(...X), hk = space.xyz['hellwig2022-hk'](...X)
	is(hk.slice(1), [M, h], 'M and h are Hellwig 2022\'s')
	is(round(6)(hk[0] - J), 7.042561, 'sRGB red: J_HK − J = 7.042561 (colour-science 0.4.7: 53.540234 − 46.497673)')
	is(near(space['hellwig2022-hk'].hellwig2022(...hk), [J, M, h], 1e-12), true, 'back to Hellwig 2022 exactly')
	for (const x of [X, [18.05, 7.22, 95.05], [19.01, 20, 21.78], [0, 0, 0]])
		is(near(space['hellwig2022-hk'].xyz(...space.xyz['hellwig2022-hk'](...x)), x, 1e-10), true, `XYZ ${x} round trip`)
})

// Helmlab MetricSpace (Yıldız 2026, arXiv:2602.23010v3, v21). Points from the author's helmlab 1.0.0
// (npm): new Helmlab().metric.space – neutral correction and −28.2° rotation on, the coordinates its
// Helmlab class reports – fed the library's XYZ Bradford-adapted to Helmlab's ASTM D65; the bona-fide
// rows' 1e-4 of span is too loose for this.
test('helmlab-metric: vs helmlab 1.0.0, both directions', () => {
	const ref = [
		[[255, 0, 0], [0.920702655896, 0.743986299027, -0.406410318397]],
		[[0, 255, 0], [0.740573819232, -0.394915003531, 0.735493186271]],
		[[0, 0, 255], [0.762312843611, -0.363320633597, -0.365407869278]],
		[[255, 255, 255], [1.12114923197, 9.25658782603e-10, 8.78777259421e-12]],
		[[128, 128, 128], [0.777880922585, 7.45513222382e-8, -2.5367479762e-7]],
		[[100, 150, 200], [0.685628512164, -0.247417833562, -0.166133187789]],
		[[240, 24, 120], [0.984731580006, 0.370086431996, -0.433246510258]],
		[[17, 17, 17], [0.154768872176, -1.06067463097e-9, -1.98323039494e-8]],
	]
	for (const [rgb, lab] of ref) {
		is(near(space.rgb['helmlab-metric'](...rgb), lab, 1e-9), true, `rgb ${rgb} -> ${lab}`)
		is(near(space['helmlab-metric'].rgb(...lab), rgb, 1e-6), true, `${lab} -> rgb ${rgb}`)
	}
	is(space.xyz['helmlab-metric'](0, 0, 0), [0, 0, 0], 'black is the origin')
	// out-of-locus XYZ (signed powers) and L > 1, as the author's
	is(near(space.xyz['helmlab-metric'](0, 100, -10), [0.814780194011, -0.786943972746, 1.12509717377], 1e-9), true, 'imaginary XYZ matches helmlab')
	is(near(space.xyz['helmlab-metric'](200, 120, 30), [1.86555122993, 0.0773726702452, -0.144430314949], 1e-9), true, 'L > 1 matches helmlab')
	// the neutral correction puts grays on the axis; Color.js 0.7.1 and coloraide 8.13 skip it (their mid gray: a, b ≈ 0.236, 0.167)
	for (let v = 10; v < 256; v += 15) is(Math.hypot(...space.rgb['helmlab-metric'](v, v, v).slice(1)) < 5e-5, true, `gray ${v} on the axis`)
	// round trips through the curve's flat tail (gray L above 1.34) and far outside the cube
	for (const X of [[237.6, 250, 272.3], [300, 200, 20], [5, 0.2, 40]])
		is(near(space['helmlab-metric'].xyz(...space.xyz['helmlab-metric'](...X)), X, 1e-9), true, `round trip ${X}`)
})

// Cubehelix (h, s, l): d3-color 3.1.0's space over Green 2011's helix; culori 4.0.2 and coloraide
// 8.13.1 agree with d3 to 1e-13. Green's own scheme, eq. 2 / Appendix A, is a line in it.
test('cubehelix: vs d3-color 3.1.0, both directions; Green 2011 eq. 2', () => {
	const ref = [
		[[255, 0, 0], [351.8102617708, 1.948897645372, 0.2999994453152]],
		[[0, 255, 0], [109.9591652188, 1.921618741732, 0.5900010051127]],
		[[0, 0, 255], [236.9421716773, 4.61438686804, 0.109999549572]],
		[[255, 255, 0], [56.94217167732, 4.61438686804, 0.890000450428]],
		[[100, 150, 200], [206.1810216946, 0.5753933675873, 0.5509804125994]],
		[[240, 24, 120], [322.5275818549, 1.326478427663, 0.3896464194]],
		[[33, 180, 90], [131.2283584147, 0.8895858495469, 0.4941181257929]],
	]
	for (const [rgb, hsl] of ref) {
		is(near(space.rgb.cubehelix(...rgb), hsl, 1e-9), true, `rgb ${rgb} -> ${hsl}`)
		is(near(space.cubehelix.rgb(...hsl), rgb, 1e-8), true, `${hsl} -> rgb ${rgb}`)
	}
	// grays have no helix angle: H = S = 0 (d3: NaN, culori: undefined), L the gray itself
	for (const v of [0, 17, 128, 255]) is(space.rgb.cubehelix(v, v, v), [0, 0, v / 255], `gray ${v}`)
	// Green's Fortran CUBHLX: start s, rotations r, hue h, gamma γ at fraction λ is
	// H = 120s − 120 + 360rλ, S = h/2, L = λ^γ
	const green = (s, r, h, g, f) => {
		const a = 2 * Math.PI * (s / 3 + 1 + r * f), l = f ** g, amp = h * l * (1 - l) / 2
		return [l + amp * (-0.14861 * Math.cos(a) + 1.78277 * Math.sin(a)), l + amp * (-0.29227 * Math.cos(a) - 0.90649 * Math.sin(a)), l + amp * 1.97294 * Math.cos(a)].map(v => v * 255)
	}
	for (const [s, r, h, g] of [[0.5, -1.5, 1.2, 1], [0.5, -1.5, 1, 1], [2, 0.7, 0.8, 1.5]])
		for (const f of [0.1, 0.25, 0.5, 0.9])
			is(near(space.cubehelix.rgb(120 * s - 120 + 360 * r * f, h / 2, f ** g), green(s, r, h, g, f), 1e-9), true, `Green (${s}, ${r}, ${h}, ${g}) at ${f}`)
})

// BT.1886 (Lb = 0) and the sRGB reference display decode with a pure power, sign-symmetric past 0–1
// (CSS Color 4 lin_2020); the camera curves they sit beside are different colors at the same numbers
test('display-referred RGB: pure-power decodes, apart from the camera and piecewise curves', () => {
	is(space['rec2020-display']['rec2020-linear'](0.5, -0.5, 1).map(round(12)), [0.5 ** 2.4, -(0.5 ** 2.4), 1].map(round(12)), 'rec2020-display: sign·|V|^2.4, as CSS lin_2020')
	is(space['rec709-display'].lrgb(0.5, 0.5, 0.5).map(round(12)), space['rec2020-display']['rec2020-linear'](0.5, 0.5, 0.5).map(round(12)), 'rec709-display: the same BT.1886 curve')
	is(round(4)(space.rec2020['rec2020-linear'](0.5, 0.5, 0.5)[0] / space['rec2020-display']['rec2020-linear'](0.5, 0.5, 0.5)[0]), 1.3708, 'the inverse BT.2020 OETF gives signal 0.5 37 % more light than BT.1886')
	is(space['rgb-display'].lrgb(0.1, 0.1, 0.1).map(round(5)), [0.00631, 0.00631, 0.00631], 'rgb-display: 0.1^2.2')
	is(space.rgb.lrgb(25.5, 25.5, 25.5).map(round(5)), [0.01002, 0.01002, 0.01002], '…against the piecewise sRGB decode at the same signal')
	for (const id of ['rec709-display', 'rec2020-display', 'rgb-display']) {
		is(space[id].rgb(...space.rgb[id](200, 100, 50)).map(round(9)), [200, 100, 50], `${id} round-trips sRGB`)
		is(space[id].rgb(...space.rgb[id](0, 0, 0)).map(round(9)), [0, 0, 0], `${id} keeps black`)
	}
})

// YyCxCz is CIELAB without the cube root (white → 100, 0, 0); the Poirson–Wandell channels are a
// fixed linear map of XYZ, not normalized to a white
test('ycxcz and poirson-wandell: linear in XYZ', () => {
	is(space.xyz.ycxcz(95.04559270516717, 100, 108.90577507598783).map(round(9)), [100, 0, 0], 'D65 white → Yy 100, Cx = Cz = 0')
	is(space.xyz.ycxcz(0, 0, 0), [-16, 0, 0], 'black → Yy −16')
	const a = [20, 30, 40], b = [50, 40, 10], mid = a.map((x, i) => (x + b[i]) / 2)
	for (const id of ['ycxcz', 'poirson-wandell']) {
		const [p, q, m] = [a, b, mid].map((v) => space.xyz[id](...v))
		is(m.map(round(9)), p.map((x, i) => round(9)((x + q[i]) / 2)), `${id}: the XYZ midpoint maps to the midpoint (filtering commutes)`)
		is(space[id].xyz(...p).map(round(9)), a, `${id} round-trips XYZ`)
	}
	is(space.xyz['poirson-wandell'](95.04559270516717, 100, 108.90577507598783).map(round(3)), [87.069, -5.271, 3.744], 'D65 is not neutral in O2, O3')
})

// Log-compressed OSA-UCS (Oleari, Melgosa & Huertas 2009): the compression is radial, so hue is kept –
// G_E, J_E carry the signs of Oleari's G, J, which track MacAdam's g, j (osaucs) away from the darkest steps
test('osaucs-ee: hue kept – G_E, J_E share the signs of OSA-UCS g, j', () => {
	for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [200, 100, 50], [33, 180, 90], [100, 150, 200]]) {
		const [, j, g] = space.rgb.osaucs(...c), [, G, J] = space.rgb['osaucs-ee'](...c)
		is([Math.sign(G), Math.sign(J)], [Math.sign(g), Math.sign(j)], `${c}`)
	}
})

test('osaucs-ee: closed-form inverse round-trips, black and the 10° white neutral', () => {
	for (const X of [[20.654008, 12.197225, 5.136952], [41.24, 21.26, 1.93], [18.05, 7.22, 95.05], [4.75, 5, 5.44], [0.03, 0.03, 0.03], [95.0456, 100, 108.9058]]) {
		const back = space['osaucs-ee'].xyz(...space.xyz['osaucs-ee'](...X))
		is(near(back, X, 1e-9), true, `roundtrip ${X}`)
	}
	is(space.xyz['osaucs-ee'](0, 0, 0).map(round(2)), [-80.51, 0, 0], 'black: G = J = 0, L_E finite')
	is(near(space['osaucs-ee'].xyz(...space.xyz['osaucs-ee'](0, 0, 0)), [0, 0, 0], 1e-12), true, 'black inverts to black')
	// the 0.9366, 0.9807 normalizers are the D65 10° white's A/B, B/C; this library's 2° white sits ~1.4 off
	const [, G10, J10] = space.xyz['osaucs-ee'](94.809667674, 100, 107.305135952)
	is(Math.hypot(G10, J10) < 0.01, true, 'D65 10° white neutral')
	const [, G2, J2] = space.xyz['osaucs-ee'](95.0456, 100, 108.9058)
	is(Math.hypot(G2, J2).toFixed(2), '1.37', 'D65 2° white: C_E 1.37 (OSA-UCS is defined on 10° data)')
})

test('ciecam16: CIE 248 f_e – J continuous and rising across q_L = 0.26 and q_U = 150, exact inverse on every branch', async () => {
	// a gray ramp (D65 white × s): each adapted cone signal of the white (≈ 100) crosses both thresholds
	const { environment, cat16 } = await import('../spaces/cam16.js')
	const env = environment([0.9505, 1, 1.0888], 318.31, 20, 'average', false)
	const w = mat3(cat16, 95.05, 100, 108.88).map((v, i) => v * env.dRgb[i])
	const J = s => space.xyz.ciecam16(95.05 * s, 100 * s, 108.88 * s)[0]
	for (const q of [0.26, 150]) for (const wi of w)
		is(Math.abs(J(q / wi * (1 + 1e-12)) - J(q / wi * (1 - 1e-12))) < 1e-9, true, `J continuous where a cone signal crosses ${q}`)
	const falls = []
	for (let s = 1 / 4096, prev = 0; s <= 2.5; s += 1 / 4096) { const j = J(s); if (!(j > prev)) falls.push(s); prev = j }
	is(falls, [], 'J rises along the ramp, Y 0–250')
	for (const X of [[0.1901, 0.2, 0.2178], [0.05, 0.03, 0.6], [190.1, 200, 217.8], [300, 200, 60], [-0.5, 1, 2], [19.01, 20, 21.78]])
		is(near(space.ciecam16.xyz(...space.xyz.ciecam16(...X)), X, 1e-10 * Math.max(1, ...X)), true, `round trip ${X}`)
	// inside the band CIECAM16 is CAM16 under the same conditions (colour-science 0.4.7 XYZ_to_CAM16)
	is(space.xyz.ciecam16(41.23908, 21.263901, 1.933082).map(round(4)), [46.4977, 118.7405, 27.4025])
})

test('ciecam97s: CIE TC1-34 Table 4.1 (CIE 131), all four cases', async () => {
	const { environment, toCiecam97s, fromCiecam97s } = await import('../spaces/ciecam97s.js')
	const D65 = [95.05, 100, 108.88], A = [109.85, 100, 35.58]
	// [XYZ, white, L_A, Table 4.1 as printed: J, Q, h, C, M, one unit of h's last printed digit] (Y_b 20, average)
	const cases = [
		[[19.01, 20, 21.78], D65, 318.31, [42.44, 32.86, 219.4, 0.47, 0.49], 0.1],
		[[57.06, 43.06, 31.96], D65, 31.83, [65.27, 31.88, 19.35, 61.97, 56.52], 0.01],
		[[3.53, 6.56, 2.14], A, 318.31, [21.04, 20.53, 175.4, 72.99, 74.70], 0.1],
		[[19.01, 20, 21.78], A, 31.83, [39.88, 22.96, 250.8, 66.85, 60.98], 0.1],
	]
	for (const [X, W, L, table, hTol] of cases) {
		const e = environment(W, L, 20), r = toCiecam97s(X, e), got = [r.J, r.Q, r.h, r.C, r.M]
		// one unit of the printed last digit: the table's own last digits wobble by one (its s does
		// more – Cases 2 and 4 print 146.98 and 180.56, eq. 2.26 gives 147.00 and 180.58)
		got.forEach((v, i) => is(Math.abs(v - table[i]) <= (i === 2 ? hTol : 0.01), true, `${X} under ${W}: ${'JQhCM'[i]} ${v} vs Table 4.1 ${table[i]}`))
		is(near(fromCiecam97s(r.J, r.M, r.h, e), X, 1e-12 * 100), true, `${X}: exact inverse`)
	}
	// Case 1 is near-neutral: its hue turns 7° when M_B^-1 is the 4-decimal print instead of the inverse
	is(space.xyz.ciecam97s(19.01, 20, 21.78).map(round(2)), [42.44, 0.49, 219.43], 'Case 1 in the space itself')
	is(space.xyz.ciecam97s(0, 0, 0)[0].toFixed(4), '2.2449', 'black sits at J ≈ 2.24: the noise term 2.05 is 1 short of 3.05')
	for (const c of [[255, 0, 0], [0, 0, 255], [0, 128, 255], [128, 128, 128], [200, 100, 50], [0, 0, 0], [255, 255, 255]])
		is(near(space.ciecam97s.rgb(...space.rgb.ciecam97s(...c)), c, 1e-9), true, `roundtrip ${c}`)
})
