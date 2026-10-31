# Local web fonts

The approved UI uses **Nunito** (400/600/700/800), **Manrope** (500/700) for the wordmark, and **Noto Sans Tamil** (400/600) for Tamil glyphs. These files are served by the application; sign-in and patient pages make no requests to a font CDN.

Downloaded from the Google Fonts CSS API / `fonts.gstatic.com` on 15 October 2026. The corresponding SIL Open Font License files are included from the [Google Fonts repository](https://github.com/google/fonts/tree/main/ofl). Keep those licenses with redistributed fonts.

To regenerate the local font bundle from the repository root, run `./scripts/prepare-web-fonts.ps1` with network access. The script writes `fonts.css`, the eight TTF files and their licenses into this directory. No runtime download is needed.
