# Self-hosted fonts

The WOFF2 files in this directory are served from this deployment and loaded
through `next/font/local`; browser visits do not contact a font provider.

| File | Source package | Cut |
| --- | --- | --- |
| `fraunces-latin-site.woff2` | `@fontsource-variable/fraunces` 5.3.2, `latin-full` | wght 300–900, SOFT 0–100, WONK 0–1; opsz fixed at 96 |
| `mona-sans-latin-text.woff2` | `@fontsource-variable/mona-sans` 5.3.1, `latin-standard` | wght 400–700; wdth fixed at 100 |
| `jetbrains-mono-latin-400-normal.woff2` | `@fontsource/jetbrains-mono` | as shipped |

All are licensed under the SIL Open Font License 1.1 (`OFL-*.txt`).

Fraunces and Mona Sans were reduced with fontTools (ADR 0084): `pyftsubset` to
U+0020-007E, U+00A0-00FF, U+0131, U+011E-011F, U+0130, U+0152-0153, U+015E-015F,
U+2013-2014, U+2018-201E, U+2022, U+2026, U+20AC, U+2190, U+2192, U+2197, U+2212
with the features kern, liga, calt (Fraunces also ss01, ss02), then
`fontTools.varLib.instancer` for the axis ranges above. The Latin source files do
not contain the Turkish letters or the arrows; those fall back to the next font.
When changing the cut, update this table and verify the preload tags in a
production build.
