# Web sign-in design — pastel woodland

**Web design approved by the owner.** Based on the owner's attached `refernce_login_page.png`, preserve its composition: full-bleed painted landscape, top-left brand, one warm cream form panel on the left and a quiet bottom-right caption. Use the locked **Reframe / re:Focus** brand, rounded Nunito form typography, and email/password sign-in. Remove Google sign-in and its divider. Staff accounts are provisioned, so the bottom copy directs access questions to the administrator rather than offering unsupported self-registration.

The reference composition is followed on desktop. Narrow browser widths center the same form over the landscape while retaining branding and caption. The approved artwork is now used by production web authentication; the saved HTML mockup itself does not submit credentials. The native Form Sheet uses the separate lakeside artwork below.

## Background asset

- `pastel-woodland-v1.png` — full-resolution generated edit.
- `pastel-woodland-v1.webp` — optimized web copy; same image content.
- Method: built-in image generation tool, image-edit mode; reference screenshot supplied as the edit target.
- Source reference: `C:/Users/C0nstance/Downloads/refernce_login_page.png`.
- Mockup source: `refocus-web-login-pastel.html` in the current UI/UX chat's visualization directory. The adjacent `.template.html` and `prepare-login-art.cjs` regenerate its embedded image from these project assets.

## Final generation prompt

> Use case: precise-object-edit. Asset type: full-bleed landscape background for the re:Focus web sign-in design. Input image: the provided login-page screenshot is the edit target and painting reference. Create a clean background-only version of its oil-pastel / oil-painted pastoral landscape. Remove ALL user-interface overlays: the top-left Arigato wordmark, the large cream login card and everything inside it, and the quotation and attribution at the bottom right. Reconstruct the painting naturally behind the removed overlays. Preserve the reference composition very closely: deep olive and forest-green trees covering the left and center, textured softly lit grass and a curving path toward the lower middle/right, distant low hills and a glimpse of water, soft warm ivory clouds and muted pale blue sky opening on the right, including the very small distant person if present in the original. Retain visible pastel grain and brush texture, atmospheric edges, warm cream sunlight and subdued natural greens. This is a soothing painterly image, not a photograph, vector image, glossy render, or blurry gradient. Wide landscape composition approximately 16:9, high resolution suitable for a desktop login background. Absolutely no lettering, logos, forms, cards, borders, interface controls, or watermarks anywhere. Do not replace or redesign the whole landscape; the requested edit is removal of the UI and clean reconstruction of the covered background.

## Android alternatives: lakeside painting

- `mobile-lakeside-v1.png` — new portrait artwork, generated with the built-in image tool.
- `mobile-lakeside-v1.webp` — optimized web preview copy, same image content.
- **Approved Android layout: Form Sheet.** The owner explicitly selected and locked this direction. Use the painted lakeside header over a full-width cream form, the approved Reframe brand, rounded type, visible labels, password visibility, English/Tamil switching and secondary connection settings. Adapt the illustration height for the native keyboard and verify safe-area/autofill behavior on the handset.
- `refocus-mobile-login.html` in the chat visualization directory retains both the selected Form sheet and the unselected Scenic card for design history. Both use this same new painting.
- The new image uses the approved pastel mood and green/cream palette; it is a different scene from the web painting. No input image was supplied to this generation.

### Mobile generation prompt

> Use case: stylized-concept. Asset type: portrait background painting for the re:Focus Android sign-in screen. Create a new, soothing oil-pastel landscape of a quiet lakeside garden, distinct from a forest meadow scene. A willow tree with soft arching branches frames the upper left and left edge, a calm lake opens across the middle and right, low sage-green hills sit beyond it, and a narrow grassy path bends along the shore in the foreground. Paint warm ivory clouds and a pale muted blue sky; the overall palette is olive, forest green, sage, warm cream and restrained ochre. Style: tactile oil pastels and softly scumbled oil paint on canvas, visible chalky pigment and brush texture, atmospheric hand-painted edges, a timeless pastoral illustration. Do not make it photographic, a vector illustration, cartoon, glossy 3D or a generic smooth digital gradient. Composition: tall portrait approximately 9:16, high resolution. Keep the tree and lake sufficiently visible in the upper 40 percent for an illustrated mobile header crop; the lower half is tranquil grass, water reflections and a softly curving bank, suited to an opaque cream form card being overlaid later. Gentle diffused morning light, calm and welcoming. Background artwork only: absolutely no text, logos, people, interface elements, cards, phone frames, borders or watermarks.
