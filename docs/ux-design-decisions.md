# ReFocus UI/UX design decisions

Recorded 14 October 2026 from the UI/UX branch chat; updated 15 October 2026. The refined **Quiet care** web direction and **Guided Home** mobile direction are approved and locked by the project owner, including the final request-type and Device Logs refinements below. This document records design agreement; it does not assert that the proposed features are implemented in the production app.

## Shared visual direction

- Preferred public brand spelling: **re:Focus**, as specified by the owner at the logo-design stage. Use this capitalization and colon in logo/login design proposals. The project/repository name remains ReFocus; apply public-facing copy changes during implementation.
- **Logo locked:** the owner selected **Reframe**. Use its overlapping rounded frames, dark green/sage palette and geometric wordmark with the exact spelling **re:Focus**. The selected symbol source is `design/branding/reframe-symbol.svg`; the approved wordmark/spacing and light/reversed applications are shown in the Reframe variant of `refocus-logo-concepts.html` in this chat's visualization directory. Colon remains an unselected exploration. Use Reframe for the upcoming web/mobile login designs and for production brand assets, including app icon, favicon and headers. Platform-specific exports and final font outlines remain asset-preparation work rather than a new concept-selection step.
- Retain the green-and-cream palette, with dark green primary actions and readable neutral text.
- Use softer, rounded typography, comfortable spacing, restrained borders and clear headings. Nunito is the current mockup candidate; validate English and Tamil font fallbacks on the target handset before selecting production typography.
- Share visual tokens and result language across browser and native Android; adapt navigation and components to each platform.
- Keep loading, empty, unavailable, error, stale-data and saved states visible and understandable. Preserve drafts and records through failed delivery.
- Fixture/synthetic records remain visibly distinguishable from real hardware records. Mockup data is illustrative.
- Person and speech observations are independent. Device findings, patient self-reports and clinician observations have distinct provenance.

## Role and platform boundaries

- The patient interface belongs in the native Android app only. The redesigned web workspace serves clinicians and caregivers.
- A clinician can see only assigned patients. Their landing page is an assigned-patient directory; each patient opens a dedicated workspace.
- A caregiver sees only their assigned patient's shared information. Access rules must be enforced by the backend as well as reflected in navigation.
- Clinicians edit clinical records, treatment/medication records and appointments. Caregivers view shared treatment instructions and handle support acknowledgements and permitted contact/care updates.
- Profile settings do not allow a user to grant themselves roles or patient access.

## Approved web navigation

The clinician's main sidebar contains **Patients**, **Calendar** and **Notifications**.

- Place the account entry at the bottom of the sidebar. Display the clinician/caregiver's name and avatar; clicking it opens Profile and settings.
- Place Sign out directly below the account entry. Remove the duplicate doctor-name control from the top-right header.
- Caregivers open directly into their assigned patient's workspace; their global navigation should reflect that single-patient scope.
- Inside a patient workspace, keep a visible patient name/ID and a persistent selector for clinicians. Switching patients keeps the currently selected page, filters where appropriate, and updates the patient context.
- Local patient pages in the current prototype are Overview, History, Treatment, Observations, Reports, Support & requests, Appointments and Patient details.
- Reports and Support & requests are patient-local pages, not global sidebar entries.
- Family/emergency contacts should be directly reachable from the patient header. The existing prototype currently shows them under Patient details; the header shortcut is an approved implementation addition.

## Calendars and device activity

- The global appointment Calendar is a full event calendar with actual patient names, start/end times and session details. Use Month, Week and Agenda views; small screens may use an agenda presentation.
- Scope caregiver calendar events to their assigned patient.
- Keep past visits and scheduled appointments distinguishable. Appointment states should include scheduled, completed, cancelled and missed; rescheduling should preserve change history.
- Show an explicit timezone when creating or displaying appointments. Store timestamps consistently and format dates appropriately for each user.
- Show Device check activity as a heatmap **only in Patient Overview**. Include daily trigger counts, a legend, a period total and selectable day details.
- Heatmap shade represents check/trigger frequency. It does not measure clinical severity, verified incidents, improvement or wellbeing.
- Do not duplicate the heatmap in the global calendar, Reports or other pages. Reports may contain patient-specific charts of actual records.

## Notifications and requests

- Notifications is an inbox with selection checkboxes, read/unread state, importance flags, filters and bulk actions.
- Each message carries patient identity and a clear source. Clicking it takes the user into the relevant patient context/record.
- Reading a notification and acknowledging its underlying support request are separate actions and states.
- Appointment reminders, incoming patient requests and permitted family/care updates are potential sources.
- Urgent/emergency notifications require an explicit, defined source and routing behavior. A patient-marked urgent request is one possible source; a model observation or repeated device triggers alone must not generate an emergency claim.
- Keep acknowledgement actor and time. Do not describe acknowledgement as resolution or a guaranteed immediate response.
- Family-request submission needs a defined path. Patient mobile submission or a caregiver recording a family update are candidates; a separate family account/portal has not been approved.

## Data-entry workflows

The first mockups focused on reading existing records. The approved refined design also includes entry points for:

- Add a patient and update patient details/assignments, with duplicate checks and explicit access management.
- Create, reschedule and update appointments; prevent accidental overlapping clinician sessions.
- Edit treatment plans and recorded medication/prescription instructions.
- Write clinician observations, distinct from immutable sensor findings and patient self-reports.
- Edit personal profile/contact details and workspace preferences.

Preserve author, timestamp and previous versions for care-record changes. Decide archival behavior before implementing removal of patients or historic records. Confirm edits, retain unsaved drafts and present delivery failure honestly.

## Mobile direction: Guided Home locked — 15 October 2026

The owner confirmed **Google Health / Fitbit** as the mobile design reference. Its dashboard and tab organization inform the proposal, while ReFocus retains its own palette, terminology and workflow.

Primary reference: [Google's introduction to the Google Health app](https://blog.google/products-and-platforms/products/google-health/google-health-app/) (7 May 2026). The source describes Today, Fitness, Sleep and Health tabs and customizable summary dashboards. ReFocus is proposing domain-appropriate tabs rather than adopting fitness metrics.

The owner selected **Guided Home**, preferring its cleaner presentation. The mobile layout uses Home, History, Notes and Support, with Profile/language/settings reachable from an account control. It emphasizes:

- Current device connection and freshness, latest check and a prominent request-check action.
- Independent person/speech results with timestamps and plain-language capture/quality limitations.
- History with check details; no invented scores or fitness-style goals for check frequency.
- Patient experience notes with optional check linkage, preserved drafts and explicit save/retry state.
- Support requests with delivery and caregiver acknowledgement status.
- Profile/settings, English/Tamil selection and comfortable touch targets.
- Representative checking, unavailable-device, failed-submission, recovered-connection and acknowledged-request states.
- Optional appointment/care details are proposed additions backed by the new care-record APIs, rather than current mobile capability.

## Implementation sequence and limits

1. **Complete:** agree on mobile layout and the required failure/empty states; record the selected direction here.
2. **Complete:** logo and both login pages approved. Reframe / **re:Focus** is the selected brand, the pastel woodland layout is the selected web login, and **Form Sheet** is the selected Android login. See [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md).
3. Implement visual/navigation changes for existing functionality, including patient switching and web role boundaries.
4. Define and implement new domain models/APIs for patient onboarding/assignments, appointments, treatment/medication records, clinician observations, profiles/settings and notifications.
5. Connect the approved web/native entry flows to those APIs; add backend permission and lifecycle tests appropriate to each new workflow.
6. Verify desktop/responsive browser behavior, English/Tamil layouts, keyboard/focus behavior and Android handset accessibility, network recovery and draft retention.

The current backend already supports authentication/assignments, device status/checks, patient notes/support, caregiver acknowledgement, clinician filters/CSV and remote-check lifecycle. Most care-management, profile and notification features listed above expand the original demonstrator scope and need deliberate implementation priorities. UI-only prototype interactions are not backend persistence or hardware evidence.

The web mockups live in the current chat's visualization directory. The selected refined reference is `refocus-quiet-care-refined.html`; the earlier alternatives are in `refocus-web-directions.html`. The first production web implementation is recorded in [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md), including the working flows, validation and remaining API-dependent features. The mockups still contain illustrative future workflows that are not yet implemented.

## Mobile review pack

`refocus-mobile-directions.html` contains the **Today cards** and **Guided home** alternatives in this chat's visualization directory. Both include check history/details, note entry, support requests/acknowledgement, profile settings and selectable preview scenarios.

The browser review covered check request/acceptance/result states, limited sensor findings, device unavailability separately from loss of app connectivity, draft retention, note retry, support acknowledgement, a partial Tamil preview and larger text. Navigation/layout checks passed at normal conversation width and narrow widths around 360px and 320px. This is HTML prototype verification, not verification of native Android components or a complete Tamil localization.

### Guided Home refinement requirements

The owner selected Guided Home and requested the following refinements. The revised prototype is `refocus-guided-home-premium.html`; the earlier alternatives remain available for comparison.

- Device state uses a prominent ring centered on Home instead of a nested status panel. A full green ring means connected/device ready; a red ring means device unavailable; yellow means the app connection is lost. Center text identifies the state independently of color.
- A slowly filling clockwise ring indicates connection/check activity. It must not represent measured completion percentage unless firmware/API progress telemetry is explicitly added. Completion/readiness follows the authoritative command/result/heartbeat state.
- Preserve a compact, labeled status ring on other app pages, so status remains accessible without duplicating the large Home indicator everywhere.
- History starts with a device trigger heatmap with counts. Under it, show three recent checks and a link to a separate full-history page. The mobile heatmap belongs in History; the web heatmap remains only in Patient Overview.
- "The most common three" was interpreted as the three recent checks, since the requested section is Recent checks; ranking common observation types would be a separate chart.
- Rework Profile with a personal identity header and grouped rows for personal details, care team, family/emergency contacts, appearance/language, privacy/shared records and device connection.
- Draw layout inspiration from [Apple Health's profile](https://support.apple.com/en-in/104997). ReFocus's contacts do not claim operating-system Medical ID or emergency-call integration.
- Use a floating, translucent, frosted navigation bar inspired by [Apple's floating tab bars](https://www.apple.com/newsroom/2025/06/apple-elevates-the-iphone-experience-with-ios-26/). Apply the visual approach within the native Android app rather than changing the platform scope.
- Preserve text/icon contrast and safe touch areas. Provide a solid fallback/reduced-transparency option and respect reduced-motion preferences. The native implementation must keep navigation above the system gesture area and content/keyboard clear of the dock.

The desired feel is premium, clean and responsive. Reference styles are design inspiration; final animation, blur performance, contrast and native behavior still require handset verification.

### Final refinements and design lock — 15 October 2026

- Support > New Request > Request Type keeps exactly two options: Check-in and Special request. Give the two pills equal width, center their text and span the full available row with a consistent gap. Switching the option preserves the request draft.
- Profile includes a **Logs** section under Development & troubleshooting. It opens a read-only copy of the assigned external device's system logs, with device identity, boot/firmware context and the last synchronization time.
- Keep a stored log copy available when the device is unavailable. Clearly distinguish a cached copy from live/current device state, and visibly label illustrative logs in design/development previews.
- System-log transport, storage, retention and authorized read access are new implementation work; the current heartbeat/check API does not provide a system-log stream. Agree this addition with the hardware workstream and keep device credentials out of log payloads.
- The owner authorized locking the design once these final two changes were included. Both have been incorporated into the refined Guided Home prototype. Web and mobile layout decisions are now the implementation baseline; feedback from native accessibility/performance checks may still require targeted adjustments.

## Login review: web proposal

The owner supplied `refernce_login_page.png` and requested the same layout: a full-bleed soothing oil-pastel landscape, top-left branding, a cream sign-in card on the left, and softer/rounded typography. Remove the Google sign-in option and divider. The first web proposal uses the approved Reframe / re:Focus brand, Nunito form type, email/password fields, an access-help footer and English/Tamil controls. It preserves the desktop composition and adapts the single card for narrow browser widths.

The editable preview is `refocus-web-login-pastel.html` in the chat visualization directory. Its landscape and generation provenance/prompt are saved under `design/login/`. **The owner approved this web login design.** The preview does not submit credentials or change the production authentication flow.

## Login review: Android alternatives

Subsequent handset feedback overrides the earlier blur/12-week choices for mobile: the floating dock uses a single opaque cream surface; History shows one full calendar month with previous/next month navigation and blank zero-count cells. The WebUI heatmap remains unchanged. The login must scroll the focused input into view when the keyboard opens, including the discreet Connection settings field. The owner reviewed and explicitly approved the softer Reframe launcher icon (cream interiors, lighter green/sage outlines and increased spacing) before its inclusion in the app bundle; see `design/branding/proposals/` for the reviewed preview and `design/branding/reframe-app-symbol.svg` for the native icon source.

The owner requested a similar calming direction for Android, using a different painting and a couple of mobile layout options. `refocus-mobile-login.html` compares **Scenic card** (cream form over a full portrait painting) and **Form sheet** (painted header above a cream form sheet). Both use the same new lakeside painting to make the layout comparison consistent, along with Reframe branding, rounded type, visible field labels, 52px inputs/sign-in action, password visibility, English/Tamil switching and a secondary connection-settings section.

**The owner selected and explicitly locked Form Sheet.** Use the pastel lakeside header above a full-width cream form, the Reframe brand, rounded typography and the reviewed field/action arrangement. Shorten the illustrated header as appropriate when the native keyboard opens, keeping form fields and the primary action reachable.

This remains a patient-only sign-in design. No social login, public registration or new session-persistence behavior has been added. The mockups do not submit credentials. Production web and native implementations now follow the approved directions; see [UI_UX_SESSION_CHECKPOINT.md](UI_UX_SESSION_CHECKPOINT.md). Native safe-area, keyboard/autofill, accessibility and blur behavior still require handset acceptance. Optional system-log transport is implemented as documented in [device-logs.md](device-logs.md), pending firmware adoption.
