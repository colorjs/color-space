// Generate the site CONTENT into an output dir (default _site — see build-site.js,
// which stages sources + runtime modules around it): the prerendered landing
// (crawlable static markup — the page re-renders the identical template on load),
// sitemap.xml + robots.txt, and llms.txt. stampPages() then writes <name>.html
// for every space — the 200-status document /<name> deep links and search engines
// land on is the atlas itself (the app's router opens the dossier from the path;
// 404.html only catches unknown slugs) — and the same set under /<lang>/ for every
// language the i18n plan stamps. web/ holds the source; docs/ is markdowns.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { catHTML, preHTML, sections, SPACES, DEFAULT, fpOf, disp } from '../web/js/render.js'
import { firstPaint } from './first-paint.js'
import { meta, spaceCount, LUTOK } from '../web/js/core.js'
import PURPOSE, { ORDER as PORDER, TIPS as PTIPS } from '../web/js/purpose.js'
import { t, use } from '../web/js/i18n.js'
import { apply } from './i18n.js'
import { spaces as WASM } from '../wasm/spaces.js'

// registry drift guards: every space carries a purpose tag from the vocabulary (else it
// silently drops out of the purpose filter), and every catalog family carries its tooltip
{ const untagged = SPACES.filter(s => !PURPOSE[s]?.length)
	if (untagged.length) throw new Error(`purpose.js: untagged spaces — ${untagged.join(', ')}`)
	const unknown = SPACES.flatMap(s => PURPOSE[s].filter(t => !PORDER.includes(t)))
	if (unknown.length) throw new Error(`purpose.js: tags outside ORDER — ${[...new Set(unknown)].join(', ')}`)
	const untipped = sections.filter(c => c.name !== 'more' && !c.tip).map(c => c.name)
	if (untipped.length) throw new Error(`categories.js: families missing tip — ${untipped.join(', ')}`)
	const unyeared = SPACES.filter(s => !isFinite(meta[s]?.year))
	if (unyeared.length) throw new Error(`meta: no birth year — ${unyeared.join(', ')} (the era grouping and history filter drop them silently)`)
	// dash policy: curated site content uses the en dash; the em dash reads as generated filler.
	// (meta descriptions are the library's JSDoc — out of this guard's reach by design.)
	const LORE = (await import('../web/js/lore.js')).default
	const emdash = [catHTML().includes(' — ') && 'catHTML (names/tips)',
		Object.values(LORE).some(l => Object.values(l).some(v => String(v).includes(' — '))) && 'lore.js',
		Object.values(PTIPS).some(v => v.includes(' — ')) && 'purpose.js tips'].filter(Boolean)
	if (emdash.length) throw new Error(`em dash in curated content — ${emdash.join(', ')}; the site voice uses the en dash ( – )`) }

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
// the one deployment-coupled constant: canonical/sitemap URLs must be absolute.
// If v3 publishes under a different base (e.g. …/color-space/docs), change it here.
const SITE = 'https://color-space.io'
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// per-space social card, when generate-og.js has rendered it (gitignored cache)
const cardOf = (s) => existsSync(join(root, 'web/img/og', s + '.jpg')) ? `${SITE}/img/og/${s}.jpg` : null
// sitemap lastmod from git — the last commit touching each space's source; shallow
// clones degrade to the HEAD date, which is still a valid (if uniform) lastmod
const git = (cmd) => { try { return execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } }
const HEAD_DATE = git('git log -1 --format=%cI').trim().slice(0, 10) || new Date().toISOString().slice(0, 10)
const SRC_DATE = (() => { const map = {}; let d = HEAD_DATE
	for (const ln of git('git log --format=%x01%cI --name-only -- spaces').split('\n')) {
		if (ln.startsWith('\x01')) d = ln.slice(1, 11)
		else { const m = ln.match(/^spaces\/(.+)\.js$/); if (m && !map[m[1]]) map[m[1]] = d }
	}
	return map })()
// a translated page changes when its space's source OR its language file does
const langDate = (code) => git(`git log -1 --format=%cI -- web/i18n/${code}.json`).trim().slice(0, 10) || HEAD_DATE
const dateOf = (s, lang) => { const d = s ? SRC_DATE[s] || HEAD_DATE : HEAD_DATE, l = lang === 'en' ? '' : langDate(lang); return l > d ? l : d }

// ── languages: every document's address, its hreflang group and its catalog ──
// English is the root; a language lives under /<lang>/ (GitHub Pages can't rewrite, so each
// is a stamped document). EN is the plan's shape for the source language
const EN = { code: 'en', name: 'English', table: {}, pages: new Set(['', ...SPACES]), indexed: true }
export const pageURL = (lang, s = '') => `${SITE}/${lang === 'en' ? '' : lang + '/'}${s}`
// the hreflang group of a page: English, every language that stamps it, x-default → English;
// a page only English has carries none
export const alternates = (i18n, s = '') => {
	const ls = (i18n?.langs || []).filter((l) => l.indexed && l.pages.has(s))
	return ls.length ? [['en', pageURL('en', s)], ...ls.map((l) => [l.code, pageURL(l.code, s)]), ['x-default', pageURL('en', s)]] : [] }
// the catalog baked in the current language (use() set by the caller): default-color values,
// slider gradients and tick markers; data-fp fingerprints the bare template so the page
// hydrates the existing DOM instead of rebuilding it, replacing only on drift.
// Hydration contract: the baked variant may differ from the bare template ONLY in
// attributes — an element added or dropped under `vals` would hand the page a DOM
// its wiring doesn't expect, and the fingerprint (bare vs bare) can't see it
const catalog = () => { const bare = preHTML(), baked = preHTML(DEFAULT)   // the leads a narrow grid shows as tiles with them, ready in the first paint (render.js preHTML – the page checks the same template)
	const shape = (h) => h.replace(/<([a-z0-9]+)(\s[^>]*)?>/gi, '<$1>')
	if (shape(bare) !== shape(baked)) throw new Error('generate-landing: catHTML(DEFAULT) changes element structure, not just attributes — hydration would desync')
	return `<main class="cat" id="cat" data-fp="${fpOf(bare)}">${baked}</main>` }
// the hero's facts, read off the data: how many spaces, and the years they span – and Usage's, off the builds: the whole
// library's weight as a bundler ships it (minified, gzipped, in kB), the WASM kernel's, and the spaces it carries.
// The hero's by id, the rest by data-fact, filled in every language (a translation keeps the span, the number is the build's)
const years = SPACES.map((s) => +meta[s].year).filter(Boolean), kb = (b) => Math.round(gzipSync(b, { level: 9 }).length / 1000)
const FACT = { nn: spaceCount, y0: Math.min(...years), y1: Math.max(...years),   // nn: the row's count
	jskb: kb(buildSync({ entryPoints: [join(root, 'index.js')], bundle: true, minify: true, format: 'esm', write: false }).outputFiles[0].contents),
	wakb: kb(readFileSync(join(root, 'dist/color-space.wasm'))), wan: WASM.length, wal: WASM.join(', '), ver: version,   // ver: the footer's
	lc: SPACES.filter((s) => meta[s].method === 'luma-chroma').length }   // lc: the Alternatives sheet's luma–chroma count, as the data types them
const counts = (h) => h.replace(/(<span (?:id="(?:nn|y0|y1)"|data-fact="\w+")>)[^<]*(<\/span>)/g, (m, a, b) => { const k = a.match(/"(\w+)"/)[1]
	if (!(k in FACT)) throw new Error(`generate-landing: no fact "${k}"`); return a + FACT[k] + b })

export function build(out = join(root, '_site'), i18n) {
// ── index.html: static catalog + live counts (from the web/ source) ──
let html = readFileSync(join(root, 'web/index.html'), 'utf8')
const inject = (re, repl) => { if (!re.test(html)) throw new Error(`anchor not found: ${re}`); html = html.replace(re, repl) }
// the catalog ships COMPLETE, in English here (stampPages re-bakes it per language)
const cat = catalog()
inject(/<main class="cat" id="cat"[^>]*>[\s\S]*?<\/main>/, () => cat)
for (const k of ['nn', 'y0', 'y1']) inject(new RegExp(`(<span id="${k}">)[^<]*(</span>)`), `$1${FACT[k]}$2`)
html = counts(html)   // Usage's facts (data-fact)
// the Alternatives sheet's own row names the version it compares: this one
inject(/(<a href="https:\/\/github\.com\/colorjs\/color-space" title=")[^"·]*( · CC0-1\.0")/, `$1${version}$2`)
// the first paint – the hero's locus, the field's swatch and hint, the row's view mark – is the source's own (web/
// index.html, before any script, built or not): stale there, the build stops
if (firstPaint(html) !== html) throw new Error('web/index.html: its first-paint markup is stale – run: node scripts/first-paint.js')
// the meta descriptions carry no live count by design — the counts live in #nn and the per-space stamps
html = html.replace(/any of \d+ × \d+ pairs/g, `any of ${spaceCount} × ${spaceCount - 1} pairs`)
// the registry as a schema.org Dataset + WebApplication + FAQPage — Google Dataset Search, and the questions as data
// (Google shows no FAQ rich result since 2026-05-07: https://www.seroundtable.com/google-drops-faq-rich-results-41298.html); homepage only (stampSpacePages strips it — a copy on every space page would read as spam)
const faqMatch = html.match(/<section class="faq"[\s\S]*?<\/section>/)
const faqQuestions = faqMatch ? [...faqMatch[0].matchAll(/<details class="fqa"><summary[^>]*>([^<]+)<\/summary>([\s\S]*?)<\/details>/g)].map(m => ({
	'@type': 'Question',
	name: m[1].trim(),
	acceptedAnswer: { '@type': 'Answer', text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }
})) : []
const ld = { '@context': 'https://schema.org', '@graph': [
		// the site's name as search shows it over the URL – without it, the bare domain
		{ '@type': 'WebSite', name: 'color-space', alternateName: ['color-space.io', 'colour-space'], url: `${SITE}/` },
	{ '@type': 'Dataset',
		name: 'color-space — color space registry',
		alternateName: ['colour-space', 'color-space.io'],
		description: `Machine-readable registry of ${spaceCount} color spaces: channels and conventional ranges, conversion-graph edges, gamut primaries, white points, CIE 1931 2° color-matching functions, provenance and cited conformance anchors.`,
		url: SITE, sameAs: 'https://github.com/colorjs/color-space',
		license: 'https://creativecommons.org/publicdomain/zero/1.0/', isAccessibleForFree: true,
		creator: { '@type': 'Person', name: 'Dmitry Ivanov' },
		keywords: ['color space', 'colour space', 'color spaces', 'colour spaces', 'list of color spaces', 'all color spaces', 'color space conversion', 'color space converter', 'color space chart', '3D color space', 'colorimetry', 'OKLCH', 'CIELAB', 'CAM16', 'ACES', 'LUT', 'ICC', 'CMYK'],
		distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/data.json` }, { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/conformance.json` }] },
	{ '@type': 'WebApplication',
		name: 'color-space',
		alternateName: ['color-space.io', 'colour-space'],
		url: SITE,
		applicationCategory: 'MultimediaApplication',
		operatingSystem: 'Any',
		description: `Online color space converter, 3D gamut visualizer and atlas for ${spaceCount} color spaces.`,
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } },
	...(faqQuestions.length ? [{ '@type': 'FAQPage', mainEntity: faqQuestions }] : [])
] }
inject(/(<link rel="canonical" href="[^"]*">)/, `$1<script type="application/ld+json" id="ld-dataset">${JSON.stringify(ld)}</script>`)
writeFileSync(join(out, 'index.html'), html)

// ── llms.txt: machine-readable index of every space ──
const rng = c => c.max === 360 ? `${c.symbol} 0–360°` : `${c.symbol} ${c.min}–${c.max}`
const line = s => { const m = meta[s] || {}
	const ch = (m.channels || []).map(rng).join(', ')
	const desc = (m.description || '').replace(/\s+/g, ' ').trim()
	const org = m.year || m.by ? ` | origin: ${[m.year, m.by].filter(Boolean).join(' ')}` : ''
	const use = m.use ? ` | use: ${m.use}` : ''
	const ref = m.refs?.[0] ? ` | ref: ${m.refs[0]}` : ''
	return `- [${s}](${SITE}/${s}): ${desc}${org}${use} | channels: ${ch}${ref}` }
const installName = version.includes('-') ? 'color-space@next' : 'color-space'
const llms = `# color-space — ${spaceCount} color spaces, one JavaScript API

> Converts colors between ${spaceCount} spaces using each space's conventional ranges
> (what CSS and the defining papers use). All ${spaceCount} spaces are test-pinned: most by an
> independent cited reference value, 29 differential-tested against colorjs.io in both directions. Zero dependencies, public domain (CC0).

Install: npm i ${installName}
API: space[from][to](...values) -> number[]     e.g. space.rgb.oklch(255, 128, 0)
Batch: space[from][to](pixels) -> Float64Array  interleaved array-like, stride = channel count; a batch of one = the v2 array call
Per space: space[name].range (channel ranges), space[name].name
Metadata: color-space/data.json — spaces (channels, refs, illuminant, referred, dynamic, year, by, use, neighbors) + gamuts, whitepoints, CMFs, conformance
Tree-shaken: import oklch from 'color-space/oklch.js' (~1 kB min+gzip per space; scalar form — batch is wired by the hubs)
Compact hub: import space from 'color-space/lite' — the 54 wasm-covered spaces in plain JS (~29 kB gzip), same two-form API
WASM: import space, { alloc } from 'color-space/wasm' — same API, 54 spaces: scalar via true multi-value exports, buffers zero-copy via alloc(n)
LUT export: import { cube } from 'color-space/lut' — cube(space.slog3, space.rec709) -> .cube file (3D: Resolve, Premiere, Final Cut, OBS, ffmpeg lut3d; 1D, for transfer-only pairs: Resolve, ffmpeg lut1d; { dims: 3 } forces 3D), header states its own measured deviation, ${LUTOK.size} of ${spaceCount} spaces; { shaper: true } = Resolve-flavor 1D+3D combined cube (shaped 33³ beats plain 65³ for log->display)
OCIO export: import { colorspace } from 'color-space/ocio': colorspace(space.sgamut3cine) -> an OpenColorIO 2 ColorSpace entry (LogCamera, Exponent and Matrix transforms, no LUT file), to ACES2065-1 or { reference: 'xyz-d65' }; 58 spaces, null where OCIO's native transforms can't carry a curve exactly; config() -> all of them as one OpenColorIO config (${SITE}/color-space.ocio)
ICC export: import { profile } from 'color-space/icc' — profile(space.p3) -> .icc bytes; matrix+TRC display profile for RGB working spaces (colorants pinned to Lindbloom, ColorSync-verified), CLUT (mft2, Lab PCS) colour-space/input profile for everything else incl. munsell/cmyk/kelvin (lcms-verified); profile(space.lab, { xyz: space.xyz }) adds the reverse table where the inverse is continuous
Data: color-space/data.json — the whole registry, language-neutral: per-space metadata + ranges, conversion-graph edges, gamut primaries with their RGB → XYZ matrix and its inverse (SMPTE RP 177), white points as the specs print them, whitepoints, CIE 1931 2° CMFs, cited conformance triples the test suite pins to
Conformance: color-space/conformance.json (${SITE}/conformance.json): every cited input → output row with its source, link and kind (published, implementation, computed), each channel within 1e-4 of its span, a test oracle for any color library – how to run it: https://github.com/colorjs/color-space/blob/master/docs/conformance.md
Errata: https://github.com/colorjs/color-space/blob/master/docs/errata.md: errors found or confirmed in published sources, each with its proof
MCP: npx -y color-space mcp — zero-dep stdio server; tools: convert (batches, per-channel range flags) / gamut (sRGB ⊂ Display P3 ⊂ Rec. 2020 membership) / css (CSS Color 4 strings) / space / spaces (search by name, family, purpose) / cube, so agents call the library instead of guessing color math
Site: https://color-space.io/
Repo: https://github.com/colorjs/color-space

${sections.map(c => `## ${c.name}\n${c.spaces.map(line).join('\n')}`).join('\n\n')}
`
writeFileSync(join(out, 'llms.txt'), llms)

// sitemap + robots — the crawl surface: the app root + every space document, and each under
// every published language, every member of a group listing the whole group (xhtml:link)
const iurl = (loc, date, img, alts = []) => `<url><loc>${loc}</loc><lastmod>${date}</lastmod>${alts.map(([l, u]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${u}"/>`).join('')}${img ? `<image:image><image:loc>${img}</image:loc></image:image>` : ''}</url>`
const langs = [EN, ...(i18n?.langs || []).filter((l) => l.indexed)]
const urls = ['', ...SPACES].flatMap((s) => langs.filter((l) => l.pages.has(s)).map((l) => iurl(pageURL(l.code, s), dateOf(s, l.code), s ? cardOf(s) : `${SITE}/img/og.png`, alternates(i18n, s))))
writeFileSync(join(out, 'sitemap.xml'),
	`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"${langs.length > 1 ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ''}>\n` +
	urls.join('\n') + `\n</urlset>\n`)
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`)
writeFileSync(join(out, 'CNAME'), SITE.replace(/^https?:\/\//, '') + '\n')   // gh-pages custom domain — must ship in every deploy artifact or the domain detaches

console.log(`site content: prerendered catalog · sitemap + robots + llms · v${version} → ${out}`)
}

// ── per-space documents: the atlas itself, stamped at every /<name> URL ──
// Pages can't rewrite, so each slug gets a byte-copy of index.html with its own
// title/description/canonical; the app's router (BOOT.seg) opens the dossier from
// the path — same document, no redirect, no summary interstitial. Called LAST by
// build-site.js, after the app extraction + preload injection, so the copies are
// the FINAL optimized document, not the intermediate one build() writes.
// …and the whole set again under /<lang>/ for every language the i18n plan stamps: the
// same document with its marked markup translated (scripts/i18n.js apply), <html lang>,
// the catalog baked in that language, asset URLs one level up (the document sits in
// /<lang>/, the assets stay at the root; routes stay relative, so ./oklch stays in the
// language), its own canonical and the hreflang group,
// and its runtime table (i18n/<lang>.json, valid translations only) preloaded.
const swap = (h, re, repl) => { if (!re.test(h)) throw new Error(`stamp anchor not found: ${re}`); return h.replace(re, typeof repl === 'string' ? () => repl : repl) }
// the language select: the row shows its mark (文A), the select itself unseen over it – so its
// menu names every language by its own name, the current one included
const langSelect = (opts, L) => { const nm = esc(t('ui.header.lang', 'Language'))
	return `<span class="dctl"><select id="lang" aria-label="${nm}" title="${nm}">${opts.map((l) =>
	`<option value="${l.code}" lang="${l.code}"${l === L ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></span>` }
// what every stamped document's head says about its address and its language siblings
const head = (h, L, s, i18n) => {
	const url = pageURL(L.code, s), group = alternates(i18n, s)
	h = swap(h, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">` + group.map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${u}">`).join(''))
	h = swap(h, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`)
	// the select lists English and every language that stamps this page – reviewed or not: a reader
	// may choose a current translation; only search waits for the review. Absent while there is nothing to choose
	const opts = [EN, ...(i18n?.langs || []).filter((l) => l.pages.has(s))]
	return swap(h, /<span class="dctl"><select id="lang"[\s\S]*?<\/select><\/span>\n?\t?/, () => opts.length > 1 ? langSelect(opts, L) + '\n\t' : '') }   // the source's EN stub: the real select, or nothing to choose
// one space's document from its language's index
const sourceOf = (s) => readFileSync(join(root, 'spaces', s + '.js'), 'utf8')
const spaceDoc = (html, s) => {
	const desc = t(`space.${s}.desc`, meta[s]?.description || '').replace(/\s+/g, ' ').trim()
	// searchers use the display name ("S-Gamut3.Cine"), not the slug — disp() is the
	// site-wide derivation (description leader + pinned names); LUT-capable spaces
	// name the artifact people actually search for, RGB spaces their primaries and matrix
	const lut = LUTOK.has(s) && meta[s]?.referred === 'scene' && s !== 'rec709', rgb = !lut && !!meta[s]?.primaries, n = spaceCount - 1
	// what the page holds, said last in the snippet: what a searcher came for, past the story
	const offer = lut ? t('page.space.offer-lut', 'Formula, converter and free .cube LUTs to Rec. 709, P3 and other spaces.')
		: rgb ? t('page.space.offer-rgb', 'Primaries, white point, RGB → XYZ matrix and a converter to {n} other spaces.', { n })
		: t('page.space.offer', 'Channels, ranges and a converter to {n} other spaces.', { n })
	// whole sentences up to a snippet's ~160 characters with the offer – never a cut mid-thought; a longer first sentence
	// stays whole and search trims it, not us (a sentence ends at . ! ? before a capital – 'Rec. 709' doesn't – or at 。！？)
	const sents = desc.split(/(?<=[.!?])\s+(?=\p{Lu})|(?<=[。！？])/u), join = (a, x) => !a ? x : a + (/[。！？]$/.test(a) ? '' : ' ') + x
	const short = join(sents.reduce((a, x) => !a || join(a, x).length <= 159 - offer.length ? join(a, x) : a, ''), offer)
	// the title carries the space's other name – the one people type ("ROMM RGB", "CIE xyY"); a lowercase alias
	// ("grey", "printing") is a search word, not a name; one that spells the name out ("CIE xyY") stands alone
	const name = disp(s), aka = meta[s]?.aka?.find((a) => /^[\p{Lu}\d]/u.test(a) && a.toLowerCase() !== name.toLowerCase())
	const full = !aka ? name : aka.includes(name) ? aka : `${name} (${aka})`
	let h = html
	// the name view travels LIGHT: the 300kB baked catalog stays on the index — stamped
	// pages ship #cat empty (no data-fp → the page rebuilds it at idle, behind the
	// prerendered dossier bake-dossiers.js injects after this)
	h = swap(h, /<main class="cat" id="cat"[^>]*>[\s\S]*?<\/main>/, '<main class="cat" id="cat"></main>')
	h = swap(h, /<title>[^<]*<\/title>/, `<title>${esc(lut ? t('page.space.title-lut', '{name} Color Space: Rec. 709 LUT, Formula & Converter', { name: full })
		: rgb ? t('page.space.title-rgb', '{name} Color Space: ICC Profile, Primaries, XYZ Matrix & Converter', { name: full })
		: t('page.space.title', '{name} Color Space: Channels, Ranges & Converter', { name: full }))}</title>`)
	h = swap(h, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(short)}">`)
	h = swap(h, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(t('page.space.og-title', '{name} Color Space', { name }))}">`)
	h = swap(h, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(short)}">`)
	h = swap(h, /<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="article">`)
	h = h.replace(/<script type="application\/ld\+json" id="ld-dataset">[^<]*<\/script>/, '')   // a language's index already shed it
	// the usage, the questions and the alternatives are the index's own, the same words on every space's page: kept here for
	// the reader who closes the card, out of its snippets and Google's AI answers (data-nosnippet), which quote the space
	h = h.replace(/<section class="(?:introcopy|faq|compare)"/g, (m) => `${m} data-nosnippet`)
	// the file that converts the space – its formula, constants and citations – for the card's source tab to show (web/index.html sourceText)
	h = swap(h, /<div class="detail" id="detail" tabindex="-1"><\/div>/, (m) => `${m}<pre class="srcdoc" id="srcdoc" data-s="${s}">${esc(sourceOf(s))}</pre>`)
	const card = cardOf(s)
	if (card) {
		h = swap(h, /<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${card}">`)
		const alt = esc(t('page.space.og-alt', '{name} color space – its channel gradients, ranges and use', { name }))
		h = h.replace(/<meta (property="og:image:alt"|name="twitter:image:alt") content="[^"]*">/g, (m, a) => `<meta ${a} content="${alt}">`)
	}
	return h }
export function stampPages(out = join(root, '_site'), i18n) {
	const tpl = readFileSync(join(out, 'index.html'), 'utf8')   // the final document, data-i18n marks and all
	for (const L of [EN, ...(i18n?.langs || [])]) {
		use(L.table, L.code)
		const dir = L.code === 'en' ? out : join(out, L.code)
		let html = apply(tpl, L.table)
		if (L.code !== 'en') {
			mkdirSync(dir, { recursive: true }); mkdirSync(join(out, 'i18n'), { recursive: true })
			html = swap(html, /<html lang="en">/, `<html lang="${L.code}"${((l) => l.getTextInfo?.() ?? l.textInfo)(new Intl.Locale(L.code)).direction === 'rtl' ? ' dir="rtl"' : ''}>`)   // Arabic reads right to left
			html = counts(swap(html, /<main class="cat" id="cat"[^>]*>[\s\S]*?<\/main>/, catalog()))
			html = swap(html, /<script type="application\/ld\+json" id="ld-dataset">[^<]*<\/script>/, '')   // the Dataset is the English index's
			const up = (m, p) => !p.endsWith('.html') && existsSync(join(out, p)) ? '../' + p : m
			html = html.replace(/(\s(?:href|src)=")\.\/([^"#?]+)/g, (m, a, p) => a + up('./' + p, p))
				.replace(/(\ssrcset=")([^"]*)/g, (m, a, set) => a + set.replace(/\.\/([^\s,]+)/g, up))   // each candidate of a srcset too
			html = swap(html, /<link rel="preload" href="\.\.\/data\.json" as="fetch" crossorigin>/, (m) => `${m}<link rel="preload" href="../i18n/${L.code}.json" as="fetch" crossorigin>`)
			writeFileSync(join(out, 'i18n', L.code + '.json'), JSON.stringify(L.table))
		}
		writeFileSync(join(dir, 'index.html'), head(html, L, '', i18n))
		let n = 0
		for (const s of SPACES) if (L.pages.has(s)) { writeFileSync(join(dir, s + '.html'), head(spaceDoc(html, s), L, s, i18n)); n++ }
		console.log(L.code === 'en' ? `stamped ${n} per-space atlas documents`
			: `stamped /${L.code}/: index + ${n} space pages${L.reviewed ? '' : ' (unreviewed)'}${L.missing.length + L.invalid.length ? ` · ${L.missing.length} missing, ${L.invalid.length} invalid keys read English` : ''}`)
	}
	use({})
}
