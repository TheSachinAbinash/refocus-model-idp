# re:Focus branding

**Approved direction: Reframe.** The project owner explicitly selected and locked this concept in the UI/UX design chat.

- Public spelling: **re:Focus** (lowercase `re`, colon, capital `F`).
- Symbol: two overlapping rounded frames, supplied in [reframe-symbol.svg](reframe-symbol.svg).
- Primary colors: forest green `#285D46`, sage `#87A96D`, cream `#F5F6EF`.
- Wordmark: the Reframe lockup in the reviewed concept uses Manrope with a lighter `re`, stronger `Focus`, and sage colon marks. Use that selected composition for login design and final production asset preparation.
- The approved review includes a full lockup, app-icon treatment, favicon at 16/32px, single-color symbol and reversed application. See the **Reframe** variant of `refocus-logo-concepts.html` in the design chat's visualization directory.
- `colon-symbol.svg` is an unselected exploration, retained for design history.

`scripts/export-brand-assets.cjs` generates the Android app icon and adaptive foreground from the approved SVG, and copies approved mobile artwork/fonts/licenses into `apps/mobile/assets`. It requires Sharp on `NODE_PATH`. `app.json` uses the exported icons and cream adaptive background. Web favicons and headers use the same symbol. The wordmark is rendered with locally bundled Manrope; portable outlined wordmark artwork remains optional preparation. Do not replace the approved symbol with a newly generated interpretation.

The repository/project name remains ReFocus. Apply the approved public spelling and artwork to user-facing application surfaces during the implementation phase.

Handset review found that the exporter had dropped inherited `fill="none"` while stripping the source SVG root, producing black-filled interiors. Its wrapper now explicitly preserves no fill. The owner reviewed `proposals/reframe-soft-icon-preview.png` and explicitly approved the softer icon before bundling. Native icon exports now use `reframe-app-symbol.svg`: lighter green/sage, slightly finer rounded strokes and increased padding on a cream background. The original WebUI symbol/wordmark remain unchanged. Adaptive foreground padding preserves the approved spacing after launcher cropping. `scripts/render-soft-icon-proposal.cjs` renders only the review directory and does not modify bundled assets.
