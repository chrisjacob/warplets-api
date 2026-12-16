# Studio campaign art

## Member portraits · 16 December 2026

`avatars.webp` contains 16 original AI-generated anime portraits. The 544 × 544 sheet has four rows of four 136-pixel squares. Read left to right, top to bottom. Profile choices use the zero-based positions, so keep the order stable. The first six match the original Social contributors. Portraits are illustrations and carry no verification or ownership status.

## Future characters · 16 December 2026

The 60 entries in [memes.json](../../../studio/community/memes.json) use original illustrations from ten AI-generated, three-by-two comic sheets. Each character gets a 500-pixel square WebP and a 112-pixel list thumbnail under `memes/`, named by the lowercase ticker. The larger images keep the same crop as the thumbnails. The small versions keep dense release and pool lists lightweight.

These are creative candidates for the selectable histories. Keep the official marks separate. The intended reuse policy for approved character art is CC0 to the extent 10X controls the rights. Review identity, rights and ticker conflicts before publishing any release. Nothing in this set assigns on-chain Card metadata or reserves a name.

## Outrun the drone · 16 December 2026

`outrun.webp` is original AI-generated campaign art for the Robotics prompt. It is a 1536 × 1024 WebP export. The downloadable art and prompt are offered under CC0 to the extent 10X controls the rights. No brand marks, third-party endorsement or athlete identity are included.

## November campaign art

Two existing WebP files copied unchanged from the restored app-local checkout, platform/site/src/assets/brand (26 November). These are campaign illustrations. They do not assign Card metadata or imply utility for historical Warplets. Both use the existing owner-supplied purple character reference. Original PNGs and prompt records remain in the source checkout. The palette follows the November 26 black, white and green guideline.

- warplet-exponential.webp SHA-256 1cecba882c31309ba70422e39561397669b1b49b5fd8daa70772c791f2138969
- cards-campaign.webp SHA-256 7a0d71e08c53d4af5776a20633bde930fb8c2075a825548a4eee405b6aea280a

## Studio display font

Barlow Condensed Black Italic, copyright 2017 The Barlow Project Authors, is distributed under the [SIL Open Font License 1.1](../../src/assets/brand/OFL.txt). The Studio subset retains all 525 mapped characters, outlines, advance widths and embedded license information from [the original](../../src/assets/brand/BarlowCondensed-BlackItalic.ttf). It omits hinting instructions and unused alternate glyphs for the display sizes used here. The original site keeps its full font.

To regenerate from the repository root using PowerShell and Python 3.14, install FontTools only in the ignored local directory. This is optional and separate from the Studio build.

```powershell
python -m pip install --no-deps --only-binary=:all: --target platform/.local/fonttools fonttools==4.61.1
$previous = $env:PYTHONPATH
try {
  $env:PYTHONPATH = (Resolve-Path platform/.local/fonttools).Path
  python -m fontTools.subset platform/site/src/assets/brand/BarlowCondensed-BlackItalic.ttf '--unicodes=*' '--name-IDs=*' --notdef-outline --no-hinting --output-file=platform/site/studio/assets/BarlowCondensed-BlackItalic-Studio.ttf
} finally {
  $env:PYTHONPATH = $previous
}
Get-FileHash platform/site/studio/assets/BarlowCondensed-BlackItalic-Studio.ttf
```

SHA-256 `57d45e5cce21ba80e6ee4edfacee8ecc95f82de9c51fd6343c6d48a7c3f7013b`
