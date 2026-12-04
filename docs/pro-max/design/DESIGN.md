# Workspace design spec: repository tabs and split panes

Status: Task 20 output, written 3 December 2026 against `pro-max/main` and revised the same day in fix round 1. It is binding for Task 21 (restyle), and for the Task 16a, 16b and 17 changes listed in 10.4. It replaces the provisional token block in `docs/pro-max/TASKS.md` Task 16a. The class names of 16a and 16b stay, and every addition is marked **NEW**.

Scope: the tab strip, panes, pane headers, dividers, the split drop zone and the states of each. The toolbar, the repository list and the repository view keep their upstream look, except where section 4.2 re-scopes toolbar buttons inside a pane header.

How to read the numbers. A sourced value carries one of four tags, the same legend as the research notes:

- **M** (measured): read by us from a reference, such as a screenshot or a page's computed styles. The source is named.
- **D** (documented): stated by a vendor or a document: Apple's HIG, WCAG, release notes, help pages, this repository's code, `PLAN.md` or `TASKS.md`.
- **E** (estimated): an approximation, such as a text width from an average character width.
- **C** (chosen): a decision, with its reason.

A value computed from other values is written `= formula` and carries no tag of its own. Appendix C lists the references. The research notes and screenshots stay in the git-ignored workspace `.superpowers/sdd/TASKS/design-study/` (`notes.md`, `refs/`).

Contrast ratios are WCAG 2.x, computed by `docs/pro-max/design/contrast.py`, which the controller commits with this spec. Run it from the repository root with `python3 -I docs/pro-max/design/contrast.py`. The script reproduces Sass `darken()` and `lighten()` on the Primer palette the app imports, so the hex values are the ones the app renders. Appendix A lists every pair.

Platform: macOS only, Electron 44 (`package.json`). Its Chromium supports `@starting-style`, `@container`, `:has()`, `mask-image`, `backdrop-filter`, `scrollbar-width` and `prefers-reduced-transparency`. All styling is SCSS plus CSS custom properties, with no new runtime dependency. Behaviour is TypeScript: the event handlers, the foldout clamp (4.2) and the theme-switch guard (8.4). "SCSS only" applies to styling.

Sizes are CSS pixels. App zoom scales them, so every pixel threshold in this spec is reached in a wider window when the app is zoomed in (4.7).

---

## 1. Principles

1. **The repository is the content; the chrome recedes.** Neutral surfaces come from the existing palette. Colour is reserved for state: the accent marks where keystrokes go, green means live, red means missing.
2. **One focus, always visible, never by colour alone.** The active pane has a raised header, a 2px top bar, a semibold title and the controls. The active tab is a raised card. Section 9.7 records the one cue that rests on luminance alone.
3. **Three levels of presence on the strip.** A background tab is flat, a tab shown in another pane is outlined, and the active tab is a raised card. This merges Fork's "the active tab is the content colour" with Safari 26's outlined capsule.
4. **Feedback lands on the input's frame; motion stays short.** Pressing, keyboard activation and resizing respond on the frame of the input. Surfaces that change state (the active-tab card, the active-pane bar, a closing tab) cross-fade colour or opacity over 100 to 120ms. Position moves only under the pointer's direct control: tabs slide aside during a drag (160ms). Nothing triggered from the keyboard slides or scales, and every animation has a reduced-motion form (section 7).
5. **Sizes step by 4px, and spacing comes from one short list.** Heights are 8, 16, 24, 28 and 36px. Gaps and paddings are 2, 4, 6, 8 or 10px (`--workspace-space-1` to `-5`). Lines are 1px at integer positions, radii are concentric, and the strip and pane headers share one 36px row.
6. **Built from the app's own tokens.** Every colour is an existing variable or an alpha composite of the Primer palette, and every text and indicator pair meets WCAG AA, with increased contrast too (Appendix A).
7. **Degrade honestly.** A narrow window hides panes from the right and says so with a "+N" chip. Reduced motion, reduced transparency and increased contrast each get their own fallback.

**What "feels designed, not default" means here**, as checks a reviewer can make:

- No browser-default focus ring (`outline: auto`) anywhere in the workspace. Every focusable part has the 2px accent ring of section 2.6.
- No ellipsis on tab titles. Text that does not fit fades over its last 16px.
- Nothing moves on hover. The close button takes the glyph's place, and title and badge widths never change.
- Numbers use `font-variant-numeric: tabular-nums`, so a count changing from 9 to 10 does not jitter its neighbours.
- Every hoverable control has a pressed state, and every state has a named colour pair with a computed ratio.
- A dragged tab lifts as a card with a deeper shadow, and the other tabs slide aside to show where it will land.
- A divider is a 1px line with an 8px grab area and a grip that appears only when the pointer rests on it.
- One tab means no strip: the app looks exactly like upstream until a second repository is opened.

---

## 2. Tokens

All tokens live in `app/styles/ui/_workspace.scss`, in this order:

1. **`:root`**: geometry, spacing, typography, z-index and motion tokens (2.1, 2.3, 2.4, the widths of 2.6, 2.8, 2.9). Their values are literals, or `var()` of tokens that never change with the theme.
2. **`body`**: every colour, overlay and shadow token (2.2, 2.5, `--workspace-focus-ring-color`).
3. **`body.theme-dark`**: the seventeen dark overrides listed in 2.10.
4. **The media blocks**, last: `prefers-contrast: more` (8.3) and `prefers-reduced-transparency: reduce` (2.7). Values shared by both themes use the selector `body, body.theme-dark`. In dark, its `body.theme-dark` part has the same specificity as the dark block, so it wins by coming later.

**Why `body` and not `:root`:** a custom property's `var()` is resolved on the element that declares it, and descendants inherit the result. `:root { --workspace-card-background: var(--background-color) }` would resolve against the light `--background-color` on `<html>`. `body.theme-dark` redefines `--background-color` on `body`, one level too late. The app already works around this: `_dark.scss` restates light expressions such as `--tab-bar-count-color: var(--text-color)`. 16a's provisional block, all on `:root`, has the same flaw: its badge, divider and live tokens would stay light in dark theme.

**A token resolved on `body` stays resolved.** `--workspace-pane-accent-bar` is computed on `body`, from `body`'s `--workspace-accent`. A descendant that redefines `--workspace-accent` does not change it. A state that needs another colour (the blurred window, increased contrast) therefore gets its own token or an explicit rule. It never redefines an input token on a descendant.

**Sass inside custom properties.** Dart Sass passes a custom property's value through as plain text, so a Sass expression there must be interpolated: `--workspace-hover-overlay: #{rgba($black, 0.06)};`. Without `#{}` the compiled CSS would contain the literal text `rgba($black, 0.06)`, which is invalid. Every Sass value in the tables below is written in this form.

**The dark overrides contradict 16a's "no new dark-theme rules needed."** The reason: the dark `--focus-color` is `$blue` `#0366d6`, which measures 2.99:1 on the dark strip and 2.71:1 on the dark card. Both are below the 3:1 that WCAG 1.4.11 requires for a focus indicator. The dark accent therefore uses `--link-button-color` (`#2e8fff`, 5.01 and 4.53). Section 2.10 lists all fourteen dark overrides.

### 2.1 Geometry and density (identical in both themes)

There is one density. Controls are 28px tall and rows are 36px tall; v1 has no density setting.

| Token | Value | Tag and reason |
|---|---|---|
| `--workspace-row-height` | `36px` | = control 28 + 2 x 4 padding. Shared by the strip and the pane headers, so the two chrome rows line up. |
| `--workspace-control-height` | `28px` | D: HIG, the default macOS control size is 28 pt. M: Safari 26's active tab is about 26 pt. |
| `--workspace-tab-strip-height` | `var(--workspace-row-height)` | M: Fork's strip is 26.6 pt and Safari 26's tab bar 35 pt. C: 36px sits at the Safari end, because the strip carries a badge and a close button. |
| `--workspace-tab-height` | `var(--workspace-control-height)` | 28px. 16a used `--tab-bar-height` (29px), which cannot centre in 36px (3.5px gaps). |
| `--workspace-tab-min-width` | `120px` | Kept from 16a. = 8 padding + 16 glyph + 6 gap + 82 label + 8 padding. E: 82px holds about 12 characters of 12px system-ui (about 6.5px per character). Section 3.3 gives the label budget when a badge shows. |
| `--workspace-tab-max-width` | `220px` | Kept from 16a. C: it holds about 27 characters (E), and two tabs never stretch to half the window each. |
| `--workspace-tab-radius` | `8px` | M: Arc's `.tab` radius is 8px. The close button sits 2px inside the tab, so its radius is = 8 - 2 = 6px = `--workspace-control-radius` (concentric). |
| `--workspace-control-radius` | `var(--border-radius)` | 6px (**NEW** token). Tab close, overflow button, pane close, header controls. |
| `--workspace-tab-gap` | `var(--workspace-space-2)` | 4px. C: equals the strip's vertical padding, so the active card sits in an even 4px moat. 16a had 5px. |
| `--workspace-tab-padding-inline` | `var(--workspace-space-4)` | 8px. C: two 4px steps. M: Arc uses 9px around 16px favicons. |
| `--workspace-tab-inner-gap` | `var(--workspace-space-3)` | 6px. M: Arc's tab `gap` is 6px. Between glyph, label, ahead/behind and badge. |
| `--workspace-glyph-size` | `16px` | M: Arc's favicons are 16px. D: the octicon default size. Tab and pane-header glyphs. |
| `--workspace-close-size` | `24px` | D: WCAG 2.5.8 minimum target 24 x 24; HIG minimum control 20 pt. Tab close, pane close, and the height of the hidden-panes chip. |
| `--workspace-fade-width` | `16px` | M: Arc's title mask fades over 18px. C: 16 keeps the 4px steps. |
| `--workspace-strip-padding-block` | `var(--workspace-space-2)` | 4px = (36 - 28) / 2. |
| `--workspace-strip-padding-inline` | `var(--workspace-space-5)` | 10px. D: the app's standard gutter, `--spacing`. |
| `--workspace-strip-overflow-fade` | `24px` | C: 1.5 x the title fade, so the strip's edge fade reads as a different thing from a title fade. |
| `--workspace-pane-min-width` | `480px` | D: `MinPaneWidth` in the plan. `.workspace-pane` uses it as its `min-width` (4.1). |
| `--workspace-pane-header-height` | `var(--workspace-row-height)` | 36px, the same for active and inactive headers, so pane bodies start at the same y. |
| `--workspace-pane-accent-width` | `2px` | C: the thinnest bar that reads as a shape at 1x scale. |
| `--workspace-divider-line-width` | `1px` | D: HIG, a "thin" divider is 1 pt. |
| `--workspace-divider-active-line-width` | `2px` | C: dragging and keyboard focus double the line. |
| `--workspace-divider-hit-width` | `8px` | C: 16a's 6px matches `.resize-handle`, but a pane divider is a primary control. 8 is even, so `translateX(-50%)` lands on a whole pixel (-4px). |
| `--workspace-divider-grip-width` | `4px` | C: twice the active line. |
| `--workspace-divider-grip-height` | `24px` | C: 6 x the width, which reads as a handle and not a dot. |
| `--workspace-split-zone-width` | `64px` | D: 16b. |
| `--workspace-badge-height` | `16px` | = 11px text on a 16px line. The existing `.tab-bar .counter` is 13px tall with 9px text, below HIG's 10 pt minimum. |
| `--workspace-badge-min-width` | `16px` | = the height, so a one-digit badge is a circle. |
| `--workspace-badge-padding-inline` | `var(--workspace-space-2)` | 4px. D: the existing `.tab-bar .counter` uses 5px. C: 4 keeps the spacing list of principle 5. |
| `--workspace-dot-size` | `8px` | C: the live dot (4.4) and the changes dot of narrow tabs (6). At 8px a 2px ring still leaves a visible 4px hole. |
| `--workspace-drag-preview-padding` | `16px` | = shadow offset 4 + blur 12, so the lifted shadow of 2.5 fits inside the drag image (5.4). |

### 2.2 Colour (light | dark)

Each value is an existing variable or a composite. Resolved hex values are in brackets.

| Token | Light | Dark | Reason |
|---|---|---|---|
| `--workspace-chrome-background` | `var(--box-alt-background-color)` [`#f6f8fa`] | `var(--box-background-color)` [`#1d2125`] | Strip, panes behind inactive headers. In dark, chrome equals the toolbar colour and the active surfaces lift out of it (lighter = higher). |
| `--workspace-card-background` | `var(--background-color)` [`#ffffff`] | `var(--background-color)` [`#24292e`] | Active tab, active header, split pill, drag preview. Step against chrome: 1.06 light, 1.10 dark. That is why the card also gets a ring and a shadow. |
| `--workspace-border-color` | `var(--box-border-color)` [`#e1e4e8`] | `var(--box-border-color)` [`#141414`] | Strip and header bottom lines, the divider line, the card ring. |
| `--workspace-border-strong-color` | `var(--box-border-contrast-color)` [`#879099`] | `var(--box-border-contrast-color)` [`#717b85`] | Outline of a tab shown in another pane at rest (3.04 / 3.76 on the strip), divider hover (3.24 / 3.40 on the card), increased contrast. |
| `--workspace-text-color` | `var(--text-color)` [`#24292e`] | `var(--text-color)` [`#f6f8fa`] | |
| `--workspace-text-secondary-color` | `#{$gray-600}` [`#586069`] | `var(--text-secondary-color)` [`#959da5`] | Background-tab titles, summaries, ahead/behind, glyphs, the changes dot, outlines under the pointer. The light `--text-secondary-color` (`#6a737d`) is 4.52 on the strip and 4.03 on hover, which fails. `$gray-600` gives 5.99 and 5.34. |
| `--workspace-hover-overlay` | `#{rgba($black, 0.06)}` [on strip `#e9ebed`] | `#{rgba($white, 0.06)}` [on strip `#2b2e32`] | An overlay works on every surface. 16a's `--tab-bar-hover-background-color` is `#f6f8fa` in light, which equals the strip, so hover would be invisible. |
| `--workspace-pressed-overlay` | `#{rgba($black, 0.10)}` [`#e0e2e4`] | `#{rgba($white, 0.08)}` [`#2f3336`] | Dark is 0.08, not 0.10: at 0.10 the secondary title falls to 4.35. At 0.08 it is 4.64; light is 4.91. |
| `--workspace-accent` | `var(--focus-color)` [`#0366d6`] | `var(--link-button-color)` [`#2e8fff`] | Focus ring, pane top bar, insertion bar, split zone and ghost edges. Light 5.09 strip / 5.42 card; dark 5.01 / 4.53. |
| `--workspace-accent-blurred` | `var(--box-border-contrast-color)` [`#879099`] | `var(--box-border-contrast-color)` [`#717b85`] | The accent while the window is not key (D: HIG, selection turns grey when the window is inactive). 3.24 / 3.40 on the card. `--box-selected-border-color` fails in light (2.75). |
| `--workspace-live-color` | `var(--color-new)` [`#22863a`] | `var(--color-new)` [`#28a745`] | Kept from 16a. Light 4.63 card, 4.35 chrome, 3.87 header hover; dark 4.68, 5.17, 4.35. |
| `--workspace-polling-color` | `var(--text-secondary-color)` [`#6a737d`] | `var(--text-secondary-color)` [`#959da5`] | Kept from 16a. Non-text, so it needs 3:1: 4.52 / 5.90 on chrome, 4.03 / 4.97 on header hover. |
| `--workspace-error-color` | `var(--error-color)` [`#d73a49`] | `#{$red-400}` [`#ea4a5a`] | The `alert` icon in the error pill (at least 3.02 / 3.05) and in the missing summary (at least 3.83 / 3.65). Dark `--error-color` would fail on the refused tint (2.94). |
| `--workspace-error-tint` (**NEW**) | `#{rgba($red-500, 0.12)}` [over strip `#f2e1e5`] | `#{rgba($red-400, 0.12)}` [over strip `#36262b`] | The error pill's fill (section 6). C: 0.12, because at 0.16 the dark icon falls to 2.92 over the pressed fill. |
| `--workspace-ci-pending-color` (**NEW**) | `#{$yellow-900}` [`#735c0f`] | `#{$yellow-700}` [`#dbab09`] | The CI glyph in the header's PR badge (4.2). Upstream's `$yellow-700` is 2.13 on the light card. At least 4.01 / 3.27 on every header surface, increased contrast included. |
| `--workspace-ci-failure-color` (**NEW**) | `#{$red-600}` [`#cb2431`] | `#{$red-300}` [`#f97583`] | Upstream's `$red-500` is 3.21 on the dark card but 2.67 on its hover. At least 3.41 / 3.82; dark moves to `$red-200` with increased contrast (8.3). |
| `--workspace-ci-success-color` (**NEW**) | `#{$green-700}` [`#176f2c`] | `#{$green-400}` [`#34d058`] | Upstream's `$green-500` is 2.79 on the light hover. At least 3.91 / 3.43. |
| `--workspace-badge-background` | `var(--tab-bar-count-background-color)` [`#e1e4e8`] | `var(--tab-bar-count-background-color)` [`#444d56`] | Kept from 16a. |
| `--workspace-badge-color` | `var(--tab-bar-count-color)` [`#24292e`] | `var(--tab-bar-count-color)` [`#f6f8fa`] | Kept from 16a. 11.50 / 8.08. |
| `--workspace-split-zone-idle` | `#{rgba($blue-500, 0.06)}` [solid `#f0f6fd`] | `#{rgba($blue-400, 0.08)}` [solid `#24313f`] | Zone while an eligible tab is dragged but not over it; the ghost pane's fill. |
| `--workspace-split-zone-over` | `#{rgba($blue-500, 0.12)}` [solid `#e1edfa`] | `#{rgba($blue-400, 0.16)}` [solid `#24384f`] | Zone under the pointer. The label sits on the opaque pill (2.7); text directly on the solid version would still measure 12.36 / 11.25. |
| `--workspace-split-zone-refused` | `#{rgba($red-500, 0.08)}` [solid `#fceff0`] | `#{rgba($red-500, 0.12)}` [solid `#392b31`] | The refused zone at three panes (5.3). |
| `--workspace-split-zone-idle-solid` | `#f0f6fd` | `#24313f` | = the idle tint composited over the card. Opaque fallback (2.7). |
| `--workspace-split-zone-over-solid` | `#e1edfa` | `#24384f` | = the over tint composited over the card. |
| `--workspace-split-zone-refused-solid` | `#fceff0` | `#392b31` | = the refused tint composited over the card. |

The three `-solid` tokens are the only colour literals in `_workspace.scss`, apart from the alpha keywords `#000` and `transparent` in masks and transparent fills (11.1 item 3). Each carries a comment naming its formula, for example `// rgba($blue-500, 0.12) over $white`.

### 2.3 Spacing scale

The app's scale is 10-based (`--spacing` 10px, `--spacing-half` 5px, `--spacing-third` 3.33px, `--spacing-double` 20px). Workspace internals use the list below, because 28px controls and 16px glyphs do not divide by 5. Gaps, paddings and margins in the workspace rules use these tokens or the component tokens of 2.1 that point at them.

| Token | Value | Used for |
|---|---|---|
| `--workspace-space-1` | `2px` | Close-button top inset; ahead/behind icon-to-number gap; branch icon to branch name in the summary |
| `--workspace-space-2` | `4px` | Strip vertical padding, tab gap, header control gap, header `.icon` and `.text` margins, badge inline padding, the split ghost's edge |
| `--workspace-space-3` | `6px` | Tab inner gap; header gaps between dot, glyph and title; summary gaps; header right padding |
| `--workspace-space-4` | `8px` | Tab inline padding; header margins around the controls; header button inline padding |
| `--workspace-space-5` | `var(--spacing)` (10px) | Strip inline padding and header left padding: the app gutter |
| `--workspace-space-6` | `var(--spacing-double)` (20px) | Missing-repository view padding inside a pane |

### 2.4 Typography

| Token | Value | Tag and reason |
|---|---|---|
| `--workspace-tab-font-size` | `var(--font-size)` (12px) | E: Fork's titles look about 12-13 pt in its screenshots. C: matches the app's body size. |
| `--workspace-tab-line-height` | `16px` | = 28 - 2 x 6, so text centres in the tab. |
| `--workspace-tab-font-weight` | `400` | C: the same in every state. A weight change on activation widens the title and jitters the strip; state is carried by surface, ring and colour. |
| `--workspace-meta-font-size` | `var(--font-size-sm)` (11px) | Badge, ahead/behind, hint, summary. D: HIG minimum text size 10 pt. |
| `--workspace-header-title-weight-active` | `var(--font-weight-semibold)` (600) | A non-colour cue for the active pane. |
| `--workspace-header-title-weight-inactive` | `400` | |

### 2.5 Borders, dividers and shadows

| Token | Light | Dark |
|---|---|---|
| `--workspace-card-shadow` | `0 0 0 1px var(--workspace-border-color), 0 1px 3px var(--shadow-color), inset 0 0 0 0 transparent` | `0 0 0 1px var(--workspace-border-color), 0 1px 3px var(--shadow-color), inset 0 1px 0 #{rgba($white, 0.04)}` |
| `--workspace-card-shadow-blurred` | `0 0 0 1px var(--workspace-border-color), 0 0 0 0 transparent, inset 0 0 0 0 transparent` | same |
| `--workspace-tab-shadow-flat` (**NEW**) | `0 0 0 0 transparent, 0 0 0 0 transparent, inset 0 0 0 0 transparent` | same |
| `--workspace-tab-outline-width` (**NEW**) | `1px` (2px with increased contrast, 8.3) | same |
| `--workspace-drag-shadow` (**NEW**) | `0 0 0 1px var(--workspace-border-color), 0 4px 12px var(--shadow-color)` | same |
| `--workspace-chrome-bottom-line` | `inset 0 -1px 0 var(--workspace-border-color)` | same |
| `--workspace-pane-accent-bar` | `inset 0 var(--workspace-pane-accent-width) 0 var(--workspace-accent)` | same |
| `--workspace-pane-accent-bar-blurred` (**NEW**) | `inset 0 var(--workspace-pane-accent-width) 0 var(--workspace-accent-blurred)` | same |
| `--workspace-pane-accent-bar-none` (**NEW**) | `inset 0 var(--workspace-pane-accent-width) 0 transparent` | same |

- `--shadow-color` is light `rgba(71, 83, 95, 0.19)` and dark `rgba(0, 0, 0, 0.5)`.
- The dark inset top highlight is C: on a dark card the drop shadow is barely visible, and a 4% white top edge gives the card its lift (Apple's "light catching the material").
- M: Arc's active tab uses one soft shadow, `0 0.4px 19.3px rgba(0,0,0,.12)`. C: the card here uses 3px, because the strip is only 36px tall. The drag preview floats above everything, so it gets the deeper 12px shadow.
- **Tab shadows have three slots in every state**: an outer ring, an outer drop shadow, and an inset edge, in that order. An unused slot is a transparent zero shadow. CSS interpolates two shadow lists only when each slot pair agrees on `inset`. Otherwise the transition is discrete: the ring would snap while the fill fades, for example between a tab shown in another pane (an inset outline) and the active card (an outer ring). The states fill the slots like this: default, background, offscreen and dragging use `--workspace-tab-shadow-flat`; active uses `--workspace-card-shadow` (dark puts its top highlight in the inset slot); blurred active uses `--workspace-card-shadow-blurred`; shown in another pane puts its outline in the inset slot (3.4).
- Inactive headers use `--workspace-pane-accent-bar-none`, so active and inactive headers have shadow lists of the same shape. The 120ms cross-fade (7) then interpolates only the bar's colour; with lists of different lengths, Chromium would morph the bottom line into the top bar.
- Bottom lines are inset shadows, not borders, so the strip and headers stay exactly 36px and their content stays centred.

### 2.6 Focus ring

| Token | Value | Reason |
|---|---|---|
| `--workspace-focus-ring-width` | `2px` | D: WCAG 2.4.13 (AAA) asks for an indicator at least as large as a 2px perimeter. |
| `--workspace-focus-ring-offset` | `1px` | = 2 + 1 = 3px outside the tab, inside the 4px moat. The ring is never clipped by the scrolling strip and never touches a neighbour. |
| `--workspace-focus-ring-color` | `var(--workspace-accent)` | 5.09 / 5.42 light, 5.01 / 4.53 dark. |

Rule: `outline: var(--workspace-focus-ring-width) solid var(--workspace-focus-ring-color); outline-offset: var(--workspace-focus-ring-offset);` on `:focus-visible`. This replaces `_globals.scss`'s `outline: auto` inside `.workspace`. Chromium draws the outline along `border-radius`, so the ring is concentric with the tab. Two parts differ: the divider shows focus as a doubled line (4.6), and the header's toolbar buttons get the ring inset by 2px (4.2).

### 2.7 Translucency and fallback

Only the split zone is translucent, because it is the only workspace surface with content underneath it. The strip and headers are opaque, since nothing scrolls beneath them.

- Default: `background-color: var(--workspace-split-zone-over); backdrop-filter: blur(8px) saturate(1.4);`. C: 8px keeps diff text recognisable as text.
- Fallback 1, `@supports not (backdrop-filter: blur(1px))`: no blur, same tint.
- Fallback 2, `@media (prefers-reduced-transparency: reduce)`: `backdrop-filter: none`, and the zone and the ghost pane use the `-solid` tokens of 2.2.
- The pill holding the zone's icon and label is always opaque (`--workspace-card-background`), so its contrast never depends on the content below.

### 2.8 Z-index layers

| Token | Value | Sits above | Sits below |
|---|---|---|---|
| `--workspace-tab-focus-layer` | `1` | sibling tabs, so the focus ring is not covered | the drop target |
| `--workspace-tab-indicator-layer` | `2` | the focused tab | |
| `--workspace-divider-z-index` | `12` | `--list-sticky-header-top-level-z-index` (11) inside panes | `--side-panel-z-index` (14) |
| `--workspace-split-preview-z-index` | `12` | pane content | the split zone |
| `--workspace-split-zone-z-index` | `13` | dividers, the ghost pane | `--side-panel-z-index` (14), `--drag-overlay-z-index` (15), `--foldout-z-index` (17) |

The two tab layers go on the tab element itself (`position: relative` gives it a z-index). A tab is a size container (3.3), and that containment makes it a stacking context, so a `z-index` on its `::before` alone could not lift the drop bar above the next tab's card shadow.

**Constraint for Task 21:** `.workspace-pane`, `.workspace-pane__body`, `.workspace-pane-header`, `.workspace-pane-header__controls` and all their ancestors (`.workspace-pane-area`, `.workspace__body`, `.workspace`, `#desktop-app-contents`) must not get `transform`, `filter`, `backdrop-filter`, `perspective`, any `contain` other than `none`, any `container-type` other than `normal`, `will-change: transform` or `isolation: isolate`.

The reason: the worktree, branch and push/pull dropdowns in the active pane header render their foldouts with `position: fixed` (`app/src/ui/toolbar/dropdown.tsx`, `getFoldoutContainerStyle`). Any of those properties would make that element the containing block or a stacking context. The foldout would then be confined to the 36px header, or painted under the next pane. `container-type: inline-size` counts, because it applies layout containment. This is why the header's compact mode is a class and not a container query (4.2), and why panes enter with opacity only (section 7).

Allowed: `overflow: hidden` on `.workspace-pane` and `.workspace-pane-area` (overflow does not clip a fixed-position descendant whose containing block is the viewport), and `opacity` below 1 during a pane's 200ms enter fade (it makes a stacking context but not a containing block).

What the pane's `overflow: hidden` does clip is content positioned inside the pane that reaches past its edge, and that is the intent: a pane's content must not paint over its neighbour. The pop-ups inside a pane are not clipped, because they are fixed: the commit-message autocompletion renders through `Popover` (`autocompleting-text-input.tsx` ~302), which floating-ui places with `strategy: 'fixed'`, and the header foldouts are fixed as above. Task 21 checks this with checklist item 36.

Tabs may use `container-type` (3.3): their only fixed-position content is the tooltip, and `Tooltip` portals to `document.body` (`tooltipHostFor` in `app/src/ui/lib/tooltip.tsx`; only dialogs are `.tooltip-host`). The drag preview is not inside a tab (5.4).

### 2.9 Motion tokens (detail in section 7)

| Token | Value | Tag |
|---|---|---|
| `--workspace-ease-out` | `var(--easing-ease-out-quint)` = `cubic-bezier(0.23, 1, 0.32, 1)` | D: an existing app token. M: Arc's site uses the similar `cubic-bezier(0.16, 1, 0.3, 1)`. |
| `--workspace-duration-hover` | `100ms` | C: hover fills of small buttons and the divider; hover happens tens of times a day. |
| `--workspace-duration-card` | `100ms` | C: the tab's fill, ring and title colour, on hover and on activation (the active-tab card cross-fade). |
| `--workspace-duration-crossfade` | `120ms` | C: the pane header's surface and accent bar when focus moves between panes. A larger surface than a tab, so a little longer. |
| `--workspace-duration-close` | `120ms` | C: a tab closed with the pointer fades out before it is removed. |
| `--workspace-duration-reorder` | `160ms` | C: tabs sliding aside during a drag, and settling after a close. Inside the 125 to 200ms band for small elements. |
| `--workspace-duration-enter` | `160ms` | C: a newly opened tab. |
| `--workspace-duration-badge` | `160ms` | C: the count bump. |
| `--workspace-duration-pane` | `200ms` | C: a pane created by a split; a larger surface, top of the band. |
| `--workspace-duration-zone` | `120ms` | C: the split zone must be there before the pointer reaches the edge. |
| `--workspace-duration-reduced` | `100ms` | C: the opacity-only form of an enter under reduced motion. |
| `--workspace-divider-hover-delay` | `100ms` | C: a pointer crossing the divider should not flash the grip. |

### 2.10 What each theme mode does

- **Light** (`body`): chrome `#f6f8fa` under a dark toolbar, white cards with a ring and a soft shadow, and the blue `#0366d6` accent.
- **Dark** (`body.theme-dark`): chrome `#1d2125`, the toolbar colour, so toolbar, strip and inactive headers read as one dark band. Cards are `#24292e` with a 4% white top edge, and the accent is `#2e8fff`. Exactly seventeen tokens are overridden:
  - `--workspace-chrome-background`, `--workspace-text-secondary-color`, `--workspace-accent` (a different variable);
  - `--workspace-hover-overlay`, `--workspace-pressed-overlay`, `--workspace-error-color`, `--workspace-error-tint`, `--workspace-card-shadow` (different values);
  - `--workspace-ci-pending-color`, `--workspace-ci-failure-color`, `--workspace-ci-success-color` (different palette steps);
  - `--workspace-split-zone-idle`, `-over`, `-refused`, and their three `-solid` versions.

  Every other colour token has the same expression in both themes and resolves correctly because it is declared on `body`.
- **System**: follows whichever of the two the app applies; nothing workspace-specific.
- **Increased contrast** (`@media (prefers-contrast: more)`; the app has no high-contrast theme): section 8.3.

---

## 3. Tab strip

### 3.1 When it shows

`shouldShowTabStrip` is true from two tabs (ruling 4). With one tab, `.workspace` is not rendered and the window is pixel-identical to upstream. The strip appears and disappears instantly: it is a 36px layout shift caused by the user's own action, and animating a height would re-layout every pane on each frame. Phase 3 (Task 19h) also shows the strip with one tab while several windows are open; every rule here applies unchanged, and the single tab is the active card.

### 3.2 Strip layout

```scss
.workspace-tab-strip {
  display: flex;
  align-items: center;
  height: var(--workspace-tab-strip-height);
  background: var(--workspace-chrome-background);
  box-shadow: var(--workspace-chrome-bottom-line);
}
.workspace-tab-strip__tabs { // NEW: the scroller, and the element with role="tablist" (9.1)
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  gap: var(--workspace-tab-gap);
  padding: var(--workspace-strip-padding-block) var(--workspace-strip-padding-inline);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  scroll-padding-inline: var(--workspace-strip-overflow-fade);
}
.workspace-tab {
  position: relative; // anchors the close button, the drop bar and the dashed outline
  display: flex;
  align-items: center;
  gap: var(--workspace-tab-inner-gap);
  flex: 0 1 var(--workspace-tab-max-width);
  min-width: var(--workspace-tab-min-width);
  height: var(--workspace-tab-height);
  padding: 0 var(--workspace-tab-padding-inline);
  border-radius: var(--workspace-tab-radius);
  font-size: var(--workspace-tab-font-size);
  font-weight: var(--workspace-tab-font-weight);
  line-height: var(--workspace-tab-line-height);
  cursor: default; // a desktop tab is not a link
  container: workspace-tab / inline-size;
}
```

Tabs are left-aligned, equal width, and shrink together. M: Fork and Safari both use equal-width tabs.

Capacity, for a strip W px wide with 220px tabs, 4px gaps and 2 x 10px padding:

- tabs stay at full width while N <= floor((W - 16) / 224);
- overflow starts when N > floor((W - 16) / 124);
- at 1280px: up to 5 full-width tabs, shrinking from 6 to 10, overflow from 11. At the 960px window minimum (D: `app/src/main-process/app-window.ts`): 4, then 5 to 7, overflow from 8.

### 3.3 Anatomy (left to right, tab at 220px)

```
x:  0     8               24    30                                  W-8
    |pad 8| glyph 16x16    |gap 6| label: title + hint (flex, 16px fade) |6| ahead/behind |6| badge |pad 8|
    | close 24x24 at x 4..28, y 2..26, replaces the glyph on hover       |
```

| Part | Class | Spec |
|---|---|---|
| Glyph | `.workspace-tab__glyph` (**NEW** wrapper) | 16 x 16 at x 8, y 6, `flex: none`. The symbol is the one the repository list uses: `iconForRepository` (`app/src/ui/octicons/repository.ts`), or the Desktop Plus custom icon from `getCustomRepositoryIconProps` (`app/src/ui/octicons/repository-icon.ts`). Colour: `color: var(--repository-icon-color, var(--workspace-text-secondary-color))`. The wrapper carries the inline style returned by `getRepositoryIconColorStyle(color)`, which sets `--repository-icon-color`; with no Plus colour it returns `undefined` and the fallback applies. All 12 Plus colours measure 3.97 or more (light) and 3.75 or more (dark) on every tab and header surface, increased contrast included; the default is 5.99 / 5.90 on the strip. Missing and cloning tabs keep their repository symbol in the default colour; their state shows in the badge slot (section 6). |
| Close | `.workspace-tab__close` | A `button`, `position: absolute; left: var(--workspace-space-2); top: var(--workspace-space-1); width: var(--workspace-close-size); height: var(--workspace-close-size); border-radius: var(--workspace-control-radius)`, out of the flex flow so it overlays the glyph. Octicon `x` at 16px in `--workspace-text-secondary-color`. It is visible when `.workspace-tab:hover:not(:active)`, or when the close button itself is hovered or pressed; then the glyph gets `visibility: hidden`, so nothing moves. Hover: `--workspace-hover-overlay` stacked on the tab's hover, with the icon in `--workspace-text-color`. Pressed: `--workspace-pressed-overlay`. It has `tabindex="-1"` and `aria-hidden="true"`, and keeps `aria-label="Close <title>"` for the 16a tests; because it is `aria-hidden`, tests find it by class or by `[aria-label="Close <title>"]`, not by role. A click closes without activating (16a), after the 120ms fade of section 7. A middle click anywhere on the tab also closes it (**NEW**). C: on the leading edge, because the trailing edge holds the badge, and macOS puts a window's close button on the left. Hiding it while the tab body is pressed keeps it out of the fallback drag image (5.4). |
| Label | `.workspace-tab__label` (**NEW**) | `flex: 1 1 0; min-width: 0; overflow: hidden; white-space: nowrap; mask-image: linear-gradient(to right, #000 calc(100% - var(--workspace-fade-width)), transparent);`. In a mask, `#000` and `transparent` are alpha values, not colours. A title shorter than the label never reaches the fade. |
| Title | `.workspace-tab__title` | `--workspace-tab-font-size` / `--workspace-tab-line-height`, weight `--workspace-tab-font-weight`, colour by presence state (3.4). It shows the alias when set, else the name (16a `title`). |
| Hint | `.workspace-tab__hint` (**NEW**) | `margin-left: var(--workspace-space-3)`, `--workspace-meta-font-size`, `--workspace-text-secondary-color`. At most one hint, chosen by the rules below the table. |
| Ahead/behind | `.workspace-tab__ahead-behind` | `display: inline-flex; gap: var(--workspace-space-2)`. Each part is an octicon `arrow-up` or `arrow-down` at 10px, a `--workspace-space-1` gap, then the number at 11px with `tabular-nums`, in `--workspace-text-secondary-color` (5.99 strip / 6.38 card light; 5.90 / 5.34 dark). A part is rendered only when its number is above 0, and the group not at all when both are 0. Numbers cap at 99+ (section 6). |
| Badge | `.workspace-tab__badge` | Section 6: the changed-files count, the changes dot, the error pill or the cloning spinner. |

**Hint rules** (a pure function in `app/src/ui/workspace/workspace-view.ts`, unit-tested):

1. **Disambiguation** (`.workspace-tab__hint--disambiguation`), when another open tab has exactly the same title. D: Fork 2.58's release notes describe the same idea. The algorithm:
   - Group the open tabs by title. A group of one gets no disambiguation.
   - For each tab, list the names of the folders that contain the repository, nearest first: `/Volumes/dev/work/api` gives `work`, `dev`, `Volumes`.
   - Find the smallest depth at which every tab in the group has a folder and all those names differ. If there is one, each tab's hint is its folder name at that depth.
   - Otherwise each tab's hint is its shortest run of folders, starting at depth 1, that no other tab in the group has at the same depths. It is written outermost first and joined with `/`.
   - Examples: `~/work/api` and `~/oss/api` give `work` and `oss`. `~/a/x/api`, `~/a/y/api` and `~/b/x/api` have no single depth that separates all three, so they give `a/x`, `y` and `b/x`.
   - A disambiguation is never hidden, at any tab width.
2. **Branch** (`.workspace-tab__hint--branch`), only when no disambiguation applies:
   - no hint when `branchName` is null (detached HEAD, an unborn branch, a missing or cloning repository);
   - when `defaultBranchName` is known, the hint shows if `branchName` differs from it;
   - when `defaultBranchName` is null (no remote default yet), the hint shows unless `branchName` is `main` or `master`;
   - it is hidden on tabs narrower than 200px (container query below).

**Label budget.** At the 120px minimum the content box is 104px, so the label gets 104 - 16 glyph - 6 gap = 82px with no badge (about 12 characters, E). A badge takes its width plus a 6px gap: 60px of label with a one-digit badge, 48px with `99+` (about 7 characters). So below 160px the count collapses to an 8px dot and the label keeps 68px (about 10 characters). The exact count stays in the tooltip and the tab's `aria-label`. The 16px error pill does not collapse; a missing tab keeps a 60px label.

**Container queries.** Priority is title, then badge, then ahead/behind, then branch hint:

```scss
@container workspace-tab (max-width: 183px) {
  .workspace-tab__hint--branch { display: none; }
}
@container workspace-tab (max-width: 143px) {
  .workspace-tab__ahead-behind { display: none; }
  .workspace-tab__badge--count {
    width: var(--workspace-dot-size);
    min-width: 0;
    height: var(--workspace-dot-size);
    padding: 0;
    font-size: 0;
    background: var(--workspace-text-secondary-color);
  }
}
```

A container query measures the container's content box. The tab has 8px of inline padding on each side, so a 200px tab has a 184px content box and a 160px tab a 144px one. `(max-width: 183px)` therefore holds for tabs 199px wide or narrower, and `(max-width: 143px)` for tabs 159px or narrower. The thresholds are CSS pixels, so they move with app zoom (4.7).

### 3.4 States

There is exactly one active pane (PLAN, "Focus model"), so no tab can be "active in an unfocused pane". The equivalent on the strip is the window losing key status, which the app already marks with `#desktop-app-chrome.blurred` (`app/src/ui/app.tsx`); row 6 specifies it. "Background" is a tab shown in no pane; its repository refreshes about every 60 seconds (`BackgroundPollMs`). It renders exactly like the default.

| # | State | Selector | Fill | Edge | Title colour (ratio light / dark) | Non-colour cue |
|---|---|---|---|---|---|---|
| 1 | Default | `.workspace-tab` | transparent | none (`--workspace-tab-shadow-flat`) | `--workspace-text-secondary-color` (5.99 / 5.90) | flat, no shape |
| 2 | Background (in no pane) | same as 1 | transparent | none | same as 1 | same as 1; the tooltip states it |
| 3 | Hover | `:hover` (not on `--active`) | `--workspace-hover-overlay` | an outline, if any, turns `--workspace-text-secondary-color` (5.34 / 4.97) | unchanged (secondary titles 5.34 / 4.97) | the close button replaces the glyph |
| 4 | Pressed | `:active` (not on `--active`) | `--workspace-pressed-overlay` | an outline, if any, stays secondary (4.91 / 4.64) | unchanged (4.91 / 4.64) | the glyph returns, the close button hides |
| 5 | Active in the focused pane | `--active` (`aria-selected="true"`) | `--workspace-card-background` | `--workspace-card-shadow` | `--workspace-text-color` (14.67 / 13.78) | raised card with ring and shadow |
| 6 | Active while the window is not key | `#desktop-app-chrome.blurred .workspace-tab--active` | card | `--workspace-card-shadow-blurred` (ring only) | `--workspace-text-color` | the card shape stays |
| 7 | Shown in another pane | `--visible:not(.workspace-tab--active)` | transparent | a `--workspace-tab-outline-width` (1px) inset outline in `--workspace-border-strong-color`, in the third shadow slot (3.04 / 3.76) | `--workspace-text-color` (13.78 / 15.21) | outline |
| 8 | In a pane hidden because the window is too narrow (**NEW**) | `--offscreen` | transparent | a 1px dashed `::after` border in `--workspace-border-strong-color` (3.04 / 3.76) | `--workspace-text-color` | dashed outline |
| 9 | Drag source (**NEW**) | `--dragging` | transparent | the dashed `::after` border of row 8 | children `visibility: hidden` | an empty dashed slot that moves to the landing position (5.1) |
| 10 | Drop target, reduced motion only (**NEW**) | `--drop-before` / `--drop-after` | unchanged | a 2 x 20px accent bar in the gap (5.09 / 5.01) | unchanged | the bar's position |
| 11 | Has changes | the badge rendered when `changedFiles > 0` | unchanged | unchanged | unchanged | the number, or the dot on narrow tabs |
| 12 | Error: missing folder | `--missing` | by presence | by presence | by presence | the error pill with an `alert` icon in the badge slot (section 6); ahead/behind not rendered |
| 13 | Cloning | `--cloning` | by presence | by presence | by presence | the spinning `sync` icon in the badge slot; ahead/behind not rendered |
| 14 | Keyboard focus | `:focus-visible` | unchanged | plus the 2px accent outline at a 1px offset | unchanged | the ring |
| 15 | Closing (**NEW**) | `--closing` | fades to `opacity: 0` over 120ms | | | section 7 |

The dashed border is a pseudo-element, not an `outline`, so it never competes with the focus ring:

```scss
.workspace-tab--offscreen::after,
.workspace-tab--dragging::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 1px dashed var(--workspace-border-strong-color);
  border-radius: inherit;
  pointer-events: none;
}
// Three shadow slots in every state (2.5): outer ring, outer drop shadow, inset edge.
.workspace-tab { box-shadow: var(--workspace-tab-shadow-flat); }
.workspace-tab--active { box-shadow: var(--workspace-card-shadow); }
#desktop-app-chrome.blurred .workspace-tab--active { box-shadow: var(--workspace-card-shadow-blurred); }
.workspace-tab--visible:not(.workspace-tab--active) {
  box-shadow: 0 0 0 0 transparent, 0 0 0 0 transparent,
    inset 0 0 0 var(--workspace-tab-outline-width) var(--workspace-border-strong-color);
}
// Under the pointer the overlays lower the border colour's contrast (2.71 / 2.50 light hover / pressed,
// 2.96 dark pressed: Appendix A), so the edge switches to the secondary text colour.
.workspace-tab--visible:not(.workspace-tab--active):hover,
.workspace-tab--visible:not(.workspace-tab--active):active {
  box-shadow: 0 0 0 0 transparent, 0 0 0 0 transparent,
    inset 0 0 0 var(--workspace-tab-outline-width) var(--workspace-text-secondary-color);
}
.workspace-tab--offscreen:not(.workspace-tab--active):hover::after,
.workspace-tab--offscreen:not(.workspace-tab--active):active::after {
  border-color: var(--workspace-text-secondary-color);
}
```

How states combine:

- **Presence** sets the fill, edge and title colour. In priority: active (5, 6), then offscreen (8), then visible (7), then default (1).
- **Content** (11, 12, 13) changes only the badge slot and the meta parts.
- **Pointer** (3, 4) applies only when presence is not active. The active card has no hover or pressed change.
- **Drag** (9, 10), **focus** (14) and **closing** (15) layer on top. A focused tab gets `z-index: var(--workspace-tab-focus-layer)`, a drop target `z-index: var(--workspace-tab-indicator-layer)`.
- **Split zone eligibility**: dragging a tab shows the split zone only when the tab is in no pane (rows 1 and 2). Dragging an active (5, 6), visible (7) or offscreen (8) tab only reorders. For such a tab `splitTab` would just focus the pane that already shows it (`findPaneShowing` in `app/src/lib/workspace/workspace-reducers.ts`), so a split zone would promise something the drop does not do.

Drop bar geometry (row 10, reduced motion only): `::before` on the target, `position: absolute; top: 4px; width: 2px; height: 20px; border-radius: 1px; background: var(--workspace-accent)`. It sits at `left: -3px` for `--drop-before` and `right: -3px` for `--drop-after`, which centres the 2px bar in the 4px gap (= gap / 2 + bar / 2 = 2 + 1 = 3px).

The side follows the drag direction, because a drop moves the dragged tab to the target's index (an array move). When the source is left of the target, the tab lands after it: `--drop-after`. When the source is right of the target, it lands before it: `--drop-before`. Over the empty strip after the last tab, the last tab shows `--drop-after` and the drop index is the last index. Over the source itself there is no bar, and a drop there does nothing.

### 3.5 Single tab

The strip is not rendered (3.1): no glyph, no badge and no close button anywhere. The repository's changed count stays in the upstream Changes tab, and Cmd+W closes the window (ruling 3).

### 3.6 Overflow

- `data-overflow` on `.workspace-tab-strip` (**NEW**) takes `none`, `start`, `end` or `both`. It is computed from `scrollLeft`, `scrollWidth` and `clientWidth`, with 1px tolerance, on `scroll` and through a `ResizeObserver`. The observer is created only when `typeof ResizeObserver !== 'undefined'`; otherwise the value is computed on `scroll` and on the window's `resize`. The unit tests run in jsdom (`global-jsdom/register`, `app/test/globals.mts`), which has no `ResizeObserver`, and an unguarded `new ResizeObserver` would throw in every 16a and 16b strip test.
- Edge fades go on the scroller, `--workspace-strip-overflow-fade` (24px) each:
  - `end`: `mask-image: linear-gradient(to right, #000 calc(100% - var(--workspace-strip-overflow-fade)), transparent)`;
  - `start`: `linear-gradient(to left, #000 calc(100% - var(--workspace-strip-overflow-fade)), transparent)`;
  - `both`: `linear-gradient(to right, transparent, #000 var(--workspace-strip-overflow-fade), #000 calc(100% - var(--workspace-strip-overflow-fade)), transparent)`.
- `.workspace-tab-strip__overflow` (**NEW**) renders only when `data-overflow` is not `none`. It is a sibling of `.workspace-tab-strip__tabs` inside `.workspace-tab-strip`, never inside the tablist (9.1).
  - A button of `--workspace-control-height` x `--workspace-control-height` (28 x 28), `margin: 0 var(--workspace-space-5) 0 var(--workspace-space-2)`, radius `--workspace-control-radius`. Octicon `chevron-down` at 16px in `--workspace-text-secondary-color`; hover and pressed overlays as on tabs.
  - `aria-label="All open repositories"`, `aria-haspopup="menu"`.
  - It opens a native menu through `showContextualMenu`: one item per tab in strip order, labelled with the title, plus " - " and the hint when the hint is a disambiguation. Items are `type: 'checkbox'`, with `checked: true` on the active tab. Choosing one activates that tab.
- Mouse wheel: when `deltaX` is 0, `deltaY` scrolls the strip horizontally (**NEW**).
- Activation scrolls the active tab into view instantly: `scrollIntoView({ block: 'nearest', inline: 'nearest' })`, and `scroll-padding-inline` lands it clear of the fade. There is no smooth scrolling, because activation is often keyboard-driven.
- Close streak (**NEW**): when a tab is closed with its close button while tabs are narrower than 220px, the remaining tabs keep their current pixel widths (inline `flex: 0 0 <px>`) until the pointer leaves the strip, then relax instantly. C: the next tab's close button then lands under the pointer, so several tabs can be closed in a row.
- Drag auto-scroll (**NEW**): while a local tab drag's pointer is within `--workspace-strip-overflow-fade` (24px) of a faded edge, a `requestAnimationFrame` loop scrolls the strip 4px per frame toward that edge (= 240px per second at 60Hz). The loop starts on a `dragover` in that band, and stops on a `dragover` outside it, on `dragleave` of the strip, or on `dragend`.

### 3.7 Tooltip

The tooltip uses the existing `Tooltip` (`app/src/ui/lib/tooltip.tsx`) with the default 400ms delay, placed below the tab. Lines are omitted when empty, and numbers are exact (no cap). While a tab drag runs (`.workspace--dragging-tab`), the strip passes `disabled` to its tooltips (`Tooltip`'s existing prop), because a tooltip portals to `document.body`, where a CSS rule under `.workspace` cannot reach it.

1. The full title, semibold.
2. The repository path.
3. `On <branch>`, then ` · <a> ahead`, ` · <b> behind`, ` · <n> changed file` or `files`. A missing repository shows `Can't find this repository on disk` instead; a cloning one shows `Cloning`.
4. Presence:
   - `Focused pane` (with 2+ panes only);
   - `Shown in pane <k>`;
   - `In pane <k>, hidden because the window is too narrow`;
   - `In the background, checked about every minute`.

   For the first two, ` · Live` or ` · Checking every 10 seconds` is appended from the live mode.

`<k>` is the 1-based position of the tab's pane from the left. It needs a **NEW** view-model field (10.3).

---

## 4. Panes

### 4.1 When panes render, and the containers

`isMultiPane` (2+ panes). With one pane there is no pane area and no pane header, and the toolbar is upstream's. With 2+ panes the toolbar keeps only the repository dropdown, and the active pane's header hosts the worktree, branch and push/pull controls, one instance only (ruling 5).

`.workspace` replaces upstream's `#repository` inside `#desktop-app-contents`, which is a flex column (toolbar, banner, repository, popups). The containers:

```scss
.workspace { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.workspace-tab-strip { flex: none; }
.workspace__body { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.workspace-pane-area { position: relative; display: flex; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.workspace-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: none; // the width is inline, from computePaneLayout (16a)
  min-width: var(--workspace-pane-min-width);
  min-height: 0;
  overflow: hidden;
  background: var(--workspace-chrome-background); // shows through the inactive header
}
.workspace-pane-header { flex: none; }
.workspace-pane__body { // NEW
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  background: var(--background-color);
}
.workspace #repository { flex: 1 1 auto; height: auto; min-height: 0; border-top: none; }
```

- `flex: none` on the pane stops flexbox from re-dividing the inline widths. `min-width` keeps the 480px rule if an inline width is ever stale, and `overflow: hidden` on the pane area clips such a moment instead of scrolling the window.
- `.workspace-pane__body` (**NEW**) wraps whatever the pane shows: `#repository`, `#missing-repository-view`, `#cloning-repository-view`, or nothing before the selection loads, when its fill is all that shows (4.8).
- Upstream gives `#repository` `border-top: var(--base-border)` and `height: 100%`. Inside `.workspace` the strip's bottom line (one pane) or the pane header's bottom line (2+ panes) already draws that hairline, so the border would double. `flex: 1 1 auto` sizes it, so `height: 100%` is not needed. With one pane, `#repository` is a direct child of `.workspace__body`; with 2+ panes it is inside `.workspace-pane__body`.

### 4.2 Active pane header

```
|10| dot 8 |6| glyph 16 |6| Title (600) |8| [worktree v][branch v][push/pull] |8| [+N] |4| [x] 24 |6|
```

- Box: `height: var(--workspace-pane-header-height); display: flex; align-items: center; padding: 0 var(--workspace-space-3) 0 var(--workspace-space-5); background-color: var(--workspace-card-background); box-shadow: var(--workspace-pane-accent-bar), var(--workspace-chrome-bottom-line);`. The right padding is 6px because the close icon sits 4px inside its 24px button: = 6 + 4 = 10px from the pane edge to the visible icon, matching the left.
- Live dot `.workspace-pane-header__live`: section 4.4.
- Glyph `.workspace-pane-header__glyph` (**NEW**): `margin-left: var(--workspace-space-3)`, 16 x 16, the same symbol, colour rule and inline `--repository-icon-color` style as the tab glyph (3.3). The default colour is 6.38 / 5.34 on the card.
- Title `.workspace-pane-header__title`: `margin-left: var(--workspace-space-3)`, `--workspace-tab-font-size` / `--workspace-tab-line-height`, weight `--workspace-header-title-weight-active`, `--workspace-text-color`, `flex: 0 1 auto; min-width: 72px; max-width: 20%`, with the 16px fade. E: 72px holds about 10 characters at weight 600 (about 7px each). C: 20% leaves the controls their budget at 480px (below).
- Controls `.workspace-pane-header__controls`: `display: flex; align-items: center; gap: var(--workspace-space-2); flex: 1 1 auto; min-width: 0; margin: 0 var(--workspace-space-4)`.
- When the active pane's repository is missing or cloning, the header shows the summary of 4.3 in place of the controls (the `alert` icon is 4.57 / 3.93 on the card).
- Hidden-panes chip: section 4.7. Close pane `.workspace-pane-header__close`: `--workspace-close-size` square, radius `--workspace-control-radius`, octicon `x` at 16px in the secondary colour; hover overlay with the icon in `--workspace-text-color`; `margin-left: var(--workspace-space-2)` after the chip.

**Width budget at the 480px minimum.** Fixed parts are = 10 + 8 + 6 + 16 + 6 + 8 + 8 + 24 + 6 = 92px. The title takes at most 20% = 96px. (A percentage `max-width` resolves against the header's content box, = W - 16 for the 10px and 6px paddings, so the real cap is 92.8px at 480 and 137.6px at 704: about 3px less than 20% of W. The budgets here and in the compact arithmetic use 20% of W, so they are about 3px conservative.) The controls get at least = 480 - 92 - 96 = 292px. Each control has its own flex rule:

| Control | Rule | Width at 480px (compact) |
|---|---|---|
| Worktree | `flex: 0 0 auto; max-width: 160px` | = 8 padding + 16 icon + 4 margin + 16 arrow + 8 padding = 52px. Upstream's transparent 1px `border-right` on `.toolbar-button > button` (`_button.scss` ~111) would make it 53; the header sets `border-right: none`, since that border is transparent there anyway. |
| Push/pull | `flex: 0 0 auto; max-width: 160px` | E: about 70px (= 8 + 16 + 4 + an ahead/behind pill of about 34 + 8), plus a 24px arrow button in the states where upstream shows one (`ToolbarDropdownStyle.MultiOption`) |
| Branch | `flex: 1 1 0; max-width: 240px` | the rest: = 292 - 52 - 70 - 2 x 4 = 162px (138px with the push/pull arrow button) |

The branch text gets the branch button's width minus 56px (= 8 + 16 + 4 + 4 + 16 + 8: padding, icon, icon margin, text margin, arrow, padding):

- 106px, about 16 characters (E);
- 82px, about 12 characters, with the push/pull arrow button;
- 49px, about 7 characters, if the "+N" chip (about 29px, E, plus a 4px gap) also shows. That needs three panes open in a window under 1408px; the full name is in the button's tooltip.

**Compact mode** is the class `.workspace-pane-header--compact` (**NEW**), set when the pane's `widthPx < 704` (the TypeScript constant `PaneHeaderCompactWidthPx = 704`, beside `MinPaneWidth`). Below it, the worktree and push/pull buttons show only their icon (and ahead/behind), and the branch button keeps its text. Why 704: without compact mode, worktree and push/pull may each take their 160px maximum. At 704px the controls get = 704 - 92 - 141 (20%) = 471px, so the branch button still gets = 471 - 160 - 160 - 8 = 143px, which is 87px of text, about 13 characters. At 600px it would get 60px, which is 4px of text. Both panes of a 1439px window ([720, 719], 4.7) keep their labels. `renderPane` already receives `widthPx`. It is a class, not a container query, because `container-type` would trap the header's fixed-position foldouts (2.8).

**Toolbar buttons re-scoped for a light surface.** C: upstream toolbar buttons assume a dark bar in both themes.

```scss
.workspace-pane-header__controls {
  --toolbar-background-color: var(--workspace-card-background);        // the PR badge's fill
  --toolbar-badge-background-color: var(--workspace-badge-background); // ahead/behind pill, PR badge border
  --toolbar-text-color: var(--workspace-text-color);
  --toolbar-text-secondary-color: var(--workspace-text-secondary-color);
  --toolbar-button-color: var(--workspace-text-color);
  --toolbar-button-secondary-color: var(--workspace-text-secondary-color);
  --toolbar-button-background-color: transparent;
  --toolbar-button-border-color: transparent;
  --toolbar-button-hover-color: var(--workspace-text-color);
  --toolbar-button-hover-background-color: var(--workspace-hover-overlay);
  --toolbar-button-hover-border-color: transparent;
  --toolbar-button-focus-background-color: var(--workspace-hover-overlay);
  --toolbar-button-active-color: var(--workspace-text-color);
  --toolbar-button-active-background-color: var(--workspace-pressed-overlay);
  --toolbar-button-active-border-color: transparent;
  --toolbar-button-progress-color: var(--workspace-hover-overlay);
  --toolbar-button-focus-progress-color: var(--workspace-pressed-overlay);
  --toolbar-button-hover-progress-color: var(--workspace-pressed-overlay);
  --toolbar-dropdown-open-progress-color: var(--workspace-pressed-overlay);

  > .resizable-component {
    flex: 0 0 auto;
    width: auto !important;
    min-width: 0 !important;
    max-width: 160px !important;
  }
  > .resizable-component:has(.branch-toolbar-button) {
    flex: 1 1 0;
    max-width: 240px !important;
  }
  > .resizable-component > .resize-handle { display: none; }

  .toolbar-button { height: var(--workspace-control-height); max-height: var(--workspace-control-height); border-radius: var(--workspace-control-radius); }
  .toolbar-button > button { height: var(--workspace-control-height); padding: 0 var(--workspace-space-4); border-right: none; }
  .toolbar-button .icon { width: var(--workspace-glyph-size); margin-right: var(--workspace-space-2); }
  .toolbar-button .text { margin-right: var(--workspace-space-2); }
  .toolbar-button .text .title { font-size: var(--workspace-tab-font-size); line-height: var(--workspace-tab-line-height); }
  // Visually hidden, not display: none, so it stays in the button's accessible name (the declarations of .sr-only, _app.scss ~113)
  .toolbar-button .text .description {
    position: absolute; width: 1px; height: 1px; overflow: hidden; white-space: nowrap;
    clip: rect(0 0 0 0); clip-path: inset(50%);
  }
  .toolbar-dropdown-arrow-button { width: var(--workspace-close-size); }
  .ahead-behind { color: var(--workspace-badge-color); }

  // CI glyph in the PR badge (pull-request-badge.tsx ~97 renders <CIStatus> inside .pr-badge). _ci-status.scss and
  // _pull-request-badge.scss use Sass colours that the --toolbar-* re-scope cannot reach. (0,4,0) beats upstream's
  // `.toolbar-dropdown.open .ci-status-*` (0,3,0) whatever the import order.
  .toolbar-dropdown .pr-badge {
    .ci-status-pending { color: var(--workspace-ci-pending-color); }
    .ci-status-timed-out, .ci-status-action-required, .ci-status-failure { color: var(--workspace-ci-failure-color); }
    .ci-status-cancelled, .ci-status-stale, .ci-status-skipped, .ci-status-neutral { color: var(--workspace-text-secondary-color); }
    .ci-status-success { color: var(--workspace-ci-success-color); }
  }

  // (0,3,1) beats upstream's `.toolbar-button > button:focus { outline-offset: -4px }` at (0,2,1)
  .toolbar-button > button:focus-visible {
    outline: var(--workspace-focus-ring-width) solid var(--workspace-focus-ring-color);
    outline-offset: calc(-1 * var(--workspace-focus-ring-width));
  }
}
// Compact: the label is visually hidden, not removed, so the accessible name is the same as at full width.
.workspace-pane-header--compact .worktree-button .text,
.workspace-pane-header--compact .push-pull-button .text {
  position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; white-space: nowrap;
  clip: rect(0 0 0 0); clip-path: inset(50%);
}
```

- **Badges inside the controls** (C1 of the review). Upstream's `.toolbar-dropdown .pr-badge` fills with `--toolbar-background-color`, and `.ahead-behind` (in push/pull) fills with `--toolbar-badge-background-color`. Left at their toolbar values, the light header would show the PR number at 1.00:1 (`#24292e` on `#24292e`) and ahead/behind at 2.30:1. Re-scoped: PR badge text 14.67 / 13.78 on the card and 13.08 / 11.46 on the hover overlay; ahead/behind 11.50 / 8.08.
- **CI glyph inside the PR badge.** In the dark toolbar upstream's CI colours pass; on the card they do not: light pending `$yellow-700` 2.13 on the card and 1.90 on hover, success `$green-500` 2.79 on hover, neutral `$gray-400` 2.75 on the card; dark failure `$red-500` 2.67 on hover. The glyph sits on four surfaces: the badge's card fill at rest; the hover overlay; a "double hover" when the pointer is on the badge, whose own hover overlay (`.toolbar-dropdown .pr-badge:hover`) stacks on the branch button's; and, with the branch foldout open, the pressed overlay under a transparent badge (`.toolbar-dropdown.open .pr-badge { background: none }`). The header tokens (2.2) keep upstream's hues one or more Primer steps darker in light and lighter in dark. Worst case on any of those surfaces, increased contrast included: light pending 4.01, failure 3.41, success 3.91, neutral 5.06 (9.15 with increased contrast, where it is the text colour); dark pending 3.27, failure 3.82 (3.96 with increased contrast, `$red-200`), success 3.43, neutral 3.70 (Appendix A). Colour is not the only cue: each status has its own symbol (`ci-status.tsx`: a dot for pending, `x` for failure, `check` for success, a square for neutral, `stop`, `skip`, `alert` and `issue-reopened` for the rest), which matters because light pending (`#735c0f`) is close to a neutral olive.
- PR number text on the double hover: 11.63 / 9.54.
- Text on the hover overlay is 13.08 / 11.46; the caret (non-text) is 5.69 / 4.44.
- `!important` is needed because `Resizable` writes `width`, `min-width` and `max-width` inline (`app/src/ui/resizable/resizable.tsx`). All three controls are `Resizable`s that are direct children of the controls box: `worktree-dropdown.tsx` ~206, `branch-dropdown.tsx` ~244 and `push-pull-button.tsx` ~465. The `:has(.branch-toolbar-button)` selector finds the branch one by its button class (`branch-dropdown.tsx` ~229).
- `.toolbar-dropdown { flex-grow: 1 }` is global, but inside a `Resizable` (a flex column) it only fills the width set here. `#desktop-app-toolbar .toolbar-button { flex-grow: 1 }` is scoped to the toolbar and does not reach headers.
- The ring is inset by 2px, as upstream insets its toolbar rings. An outset ring would touch the pane bar, which ends 2px above the button.
- **Names and tooltips.** The header hides the second lines ("Current branch", "Current Worktree", "Last fetched ..."), and compact mode also hides the worktree and push/pull titles. Both are visually hidden, never `display: none`, so each button keeps exactly the accessible name it has at full width in the toolbar: its title, description and ahead/behind text. What a sighted user loses goes to tooltips:
  - worktree: upstream already passes `Current worktree is <name>` (`worktree-dropdown.tsx` ~189), shown whenever the foldout is closed;
  - branch: the branch name stays visible (the branch button is never compact), and upstream's `Current branch is <name>` tooltip shows when the title is truncated (`onlyShowTooltipWhenOverflowed`, measured on `.title`, which this spec does not hide);
  - push/pull: upstream passes no tooltip, so Task 16a adds one (TypeScript, 10.4 item 19): `<title> · Last fetched <relative time>` or `<title> · Never fetched`, for example `Pull origin · Last fetched 2 minutes ago`, with `relative time` = `getRelativeTimeInfoFromDate(lastFetched).relativeText` (`relative-time.tsx`) and `undefined` while the foldout is open (the `isOpen ? undefined : ...` pattern of the other two). The string is computed at render, so it is as fresh as the button's last render, which is good enough for a tooltip.
  - No `ariaLabel` is added to the main buttons. `ToolbarDropdown` forwards its `ariaLabel` only to the MultiOption arrow button (`dropdown.tsx` ~299), never to the main button (~477), so on the worktree dropdown it would do nothing without a new prop. On push/pull's `ToolbarButton` an `aria-label` would replace the content name and drop the "Last fetched" text and the ahead/behind counts that the visually hidden text keeps. Checklist 64 (Task 18, in the running app) asserts that each name at 480px equals the name at 1280px.

**Foldouts.** `getFoldoutContainerStyle` (`app/src/ui/toolbar/dropdown.tsx`) returns a fixed full-window layer below the button: `position: fixed; top: rect.bottom; left: 0; width: 100%`. `getFoldoutStyle` places the foldout in it with `marginLeft: rect.left` and then applies `foldoutStyleOverrides`. A header-hosted dropdown therefore opens directly below its button. The branch and worktree dropdowns override the foldout's size with `{ width, maxWidth, minWidth: 365 }` (`branch-dropdown.tsx` ~236, `worktree-dropdown.tsx` ~197), so from a right-hand pane the foldout runs past the window's right edge.

**Push/pull foldout width.** For a `ToolbarDropdownStyle.MultiOption` dropdown, `getFoldoutStyle` sets `width: rect.width`, the width of the whole `.toolbar-dropdown` (button and arrow), and push/pull passes no `foldoutStyleOverrides` (`push-pull-button.tsx` ~276, `defaultDropdownProps`). Neither `_foldout.scss` nor `_push-pull-button.scss` sets a `min-width`. In the toolbar the button is 230px by default (`defaultPushPullButtonWidth`, `app-store.ts` ~707), so the foldout is 230px wide. In a header the button is about 94px (70 + the 24px arrow) and at most 160px, so the foldout shrinks to 94-160px and its items (10px padding, 16px icon, 10px gap, `white-space: normal`) wrap a word or two per line. Fix (TypeScript, 10.4 item 19): `defaultDropdownProps()` gains `foldoutStyleOverrides: { minWidth: PushPullFoldoutMinWidth }`, with **NEW** `export const PushPullFoldoutMinWidth = 230` in `push-pull-button.tsx`. D: 230 is upstream's default width, the width the items were written for, leaving a text column of = 230 - 10 - 16 - 10 - 10 = 184px. The clamp below then keeps it inside the window. It applies in the single-pane toolbar too: a push/pull button the user has narrowed below 230px now opens a 230px foldout instead of a narrower one. That is an upstream-visible change, and an improvement.

**Foldout clamp (Task 17, TypeScript in `getFoldoutStyle`).** This is the one layout rule that is not SCSS:

```ts
const o = this.props.foldoutStyleOverrides ?? {}
const px = (v: unknown) => (typeof v === 'number' ? v : undefined)
// The width the foldout will take: its width (else the button's), capped by maxWidth, floored by minWidth.
const foldoutWidth = Math.max(px(o.minWidth) ?? 0, Math.min(px(o.width) ?? rect.width, px(o.maxWidth) ?? Infinity))
const marginLeft = Math.max(0, Math.min(rect.left, window.innerWidth - foldoutWidth - 8))
```

- Rule: the foldout's right edge stays at least 8px inside the window. C: 8px = the tab radius, which clears the window's rounded corner.
- Its left edge never goes below 0. A foldout that fits keeps `marginLeft = rect.left` exactly, so the upstream toolbar is unchanged.
- The tests (Task 17) set the dropdown width to 300 so the 365px minimum applies:
  - 960 x 660 window, two panes of 480, pane 2 active. Its worktree button starts at about x 606 (= 480 + 10 + 8 + 6 + 16 + 6 + 72 + 8) and its branch button at about x 662 (+ 52 + 4). Unclamped, the foldouts would end at 971 and 1027. Clamped, both get `marginLeft` = 960 - 365 - 8 = 587 and end at 952.
  - 1440 x 900 window, three panes of 480, pane 3 active. The buttons start at about x 1086 and 1142; unclamped they end at 1451 and 1507. Clamped, `marginLeft` is 1067 and both end at 1432.
  - The branch foldout from the upstream toolbar (one pane) at 1280px keeps `marginLeft === rect.left`.
  - Push/pull (a Task 17 test; the `minWidth` comes from 16a, which runs first): two panes at 960px with pane 2 active, and three panes at 1440px with pane 3 active, each with the branch ahead so the button is a MultiOption dropdown. The foldout's computed width is 230px (not the button's width), and it ends at 952 and 1432. The button starts at about x 804 and 1284 (E), so unclamped it would end near 1034 and 1514.

### 4.3 Inactive pane header

```
|10| dot 8 |6| glyph 16 |6| Title (400) |8| (b) main  ^2 v1  3      (summary, fades) |8| [+N] |4| [x] |6|
```

- Background `transparent`, so the pane's chrome fill shows; the same bottom line; `box-shadow: var(--workspace-pane-accent-bar-none), var(--workspace-chrome-bottom-line)`.
- Glyph: as in the active header; default 5.99 / 5.90 on chrome, 5.34 / 4.97 on hover.
- Title weight `--workspace-header-title-weight-inactive`, `--workspace-text-color` (13.78 / 15.21), `max-width: 40%`.
- Summary `.workspace-pane-header__summary`: `display: flex; align-items: center; gap: var(--workspace-space-3); flex: 1 1 0; min-width: 0`, with the 16px fade. In order:
  1. an octicon `git-branch` at 12px, a `--workspace-space-1` gap, then the branch name at 11px;
  2. the ahead/behind component of 3.3;
  3. the changed-files badge `.workspace-pane-header__badge` (**NEW**), the tab badge's look (section 6), when the count is above 0.

  All in `--workspace-text-secondary-color` (5.99 / 5.90; 5.34 / 4.97 on hover), numbers capped at 99+.
  - Missing: an `alert` octicon at 12px in `--workspace-error-color` (4.30 / 4.34; 3.83 / 3.65 on hover), then `Missing` in the secondary colour (5.99 / 5.90). C: `Missing` is text, and the error colour fails 4.5:1 for text (4.30 / 4.34, Appendix A), so the colour stays on the icon.
  - Cloning: an octicon `sync` at 12px with the global `.spin` class, then `Cloning`, both secondary.
- The whole header is a click target that focuses the pane (16a `onFocus`). Hover: `background-color: var(--workspace-hover-overlay)`, composited on the pane's chrome fill. Cursor `default`.
- The inactive pane's body is not dimmed. C: dimming would push secondary text below 4.5:1, and the header already marks the state.

### 4.4 Live dot

`.workspace-pane-header__live`: `--workspace-dot-size` square (8px), `border-radius: 50%`, `flex: none`, vertically centred (= (36 - 8) / 2 = 14px from the top). It shows in both active and inactive headers.

| `data-mode` | Shape | Colour (ratios) | `title` and `aria-label` |
|---|---|---|---|
| `live` | filled | `--workspace-live-color`: light 4.63 card, 4.35 chrome, 3.87 hover; dark 4.68, 5.17, 4.35 | `Live` |
| `polling` | ring, `box-shadow: inset 0 0 0 2px` | `--workspace-polling-color`: light 4.52 chrome, 4.03 hover; dark 5.90, 4.97 | `Checking every 10 seconds` |
| `background` (**NEW**, defensive: a visible pane should never be in it) | ring, `inset 0 0 0 1px` | `--workspace-border-strong-color`: 3.24 / 3.40 on the card | `Checking about every minute` |
| `liveMode` null, missing or cloning | not rendered; the 8px slot keeps `visibility: hidden` so the title does not shift | | |

No pulse or animation. C, with D: Apple's motion guidance warns against oscillation near 0.2 Hz, which is what a looping pulse at a 1 to 5 second period is, and the dot sits in peripheral vision all day. Mode changes are instant. The three modes differ in shape (filled, thick ring, thin ring), not only in colour.

### 4.5 The active-pane affordance (not colour alone)

The active pane is marked by six cues; only the first is purely colour:

1. Header surface: card versus chrome.
2. A 2px accent bar across the full top of the active header. It is a shape as well as a colour. While the window is not key it turns `--workspace-accent-blurred` (3.24 / 3.40) and stays a bar:

   ```scss
   // An explicit rule: --workspace-pane-accent-bar is already resolved on body (section 2).
   #desktop-app-chrome.blurred .workspace-pane-header--active {
     box-shadow: var(--workspace-pane-accent-bar-blurred), var(--workspace-chrome-bottom-line);
   }
   ```
3. Title weight 600 versus 400.
4. Content: the active header holds the controls, inactive ones a summary.
5. The active tab in the strip is the raised card.
6. `aria-current="true"` on the active `.workspace-pane` (section 9).

Test: in a greyscale screenshot, cues 2 to 5 still identify the active pane. When focus moves, the old and new headers cross-fade surface and bar over 120ms (section 7).

### 4.6 Divider

The class is `.workspace-pane-divider` (16a and the e2e tests). The brief's name `.workspace-divider` is not used; see 10.4.

- Box: `position: absolute; top: 0; bottom: 0; width: var(--workspace-divider-hit-width); left: <offset>px; transform: translateX(-50%); z-index: var(--workspace-divider-z-index); cursor: col-resize;`. `<offset>` is `Math.round` of `dividerOffsetsPx` (**NEW** rounding), so the line lands on a whole pixel. The divider spans the headers as well as the bodies. Its `transform` is allowed: the divider contains no foldout.
- DOM order is interleaved, pane, divider, pane, divider, pane, so Tab order follows the screen (9.4). Dividers are still absolutely positioned.
- Line `::before`: `top: 0; bottom: 0; left: calc(var(--workspace-divider-hit-width) / 2); width: var(--workspace-divider-line-width);`. That is the first pixel column of the right pane.
- Grip `::after`: `left: calc((var(--workspace-divider-hit-width) - var(--workspace-divider-grip-width)) / 2); top: 50%; width: var(--workspace-divider-grip-width); height: var(--workspace-divider-grip-height); margin-top: calc(var(--workspace-divider-grip-height) / -2); border-radius: 2px; opacity: 0`.

| State | Line | Grip | Notes |
|---|---|---|---|
| Rest | 1px `--workspace-border-color` | hidden | cursor `col-resize` at once |
| Hover | 1px `--workspace-border-strong-color` (3.24 / 3.40) | visible, same colour | appears after `--workspace-divider-hover-delay` and fades in over `--workspace-duration-hover`; leaves with no delay |
| Dragging (**NEW** `--dragging` on the divider and `.workspace--resizing` on `.workspace`) | `--workspace-divider-active-line-width` of `--workspace-accent`, at `left: calc(var(--workspace-divider-hit-width) / 2 - 1px)` (5.42 / 4.53) | visible, accent | `.workspace--resizing, .workspace--resizing * { cursor: col-resize !important; user-select: none; }` |
| Keyboard focus (`:focus-visible`) | 2px accent | visible, accent | no outline box; the doubled accent line is the focus indicator |
| A neighbour at 480px | unchanged | unchanged | the divider stops; the pointer may run ahead; no rubber band |

Interactions:

- **Drag**: mousedown on the divider, then document `mousemove`/`mouseup` (16a, the `resizable.tsx` pattern). Panes resize live from local state on every move, which is 1:1 direct manipulation, and the store is written once on release (16a test). If Task 18 measures more than 16ms per frame during a live drag, the fallback is a ghost line: a 2px accent line follows the pointer and the panes update on release.
- **Double-click**: equalise every visible pane (**NEW**). C: one predictable result, like `Resizable`'s double-click reset.
- **Keyboard**: Left and Right arrows move 16px (`KeyboardResizeStepPx`). Shift+Left/Right move 64px (**NEW**; = 4 x 16). Home and End move the divider until the left or the right neighbour is at 480px (**NEW**). Enter equalises (**NEW**).
- **Context menu** (**NEW**), through `showContextualMenu`. Let L and R be the two neighbours' widths and T = L + R:

  | Item | Effect | Enabled when |
  |---|---|---|
  | `Make Panes Equal Width` | every visible pane gets an equal share (as double-click) | the visible widths differ by more than 1px |
  | `Make Left Pane Two Thirds` | L = round(2T / 3), R = T - L | T >= 1440, so R stays at least 480 |
  | `Make Right Pane Two Thirds` | R = round(2T / 3), L = T - R | T >= 1440 |
  | separator | | |
  | `Widen Left Pane` | the divider moves 64px right, or until R is 480 | R > 480 |
  | `Widen Right Pane` | the divider moves 64px left, or until L is 480 | L > 480 |

  Each item writes the store once, through the same path as a keyboard step. This is the single-pointer alternative to dragging that WCAG 2.5.7 asks for. It reaches widths in 64px steps plus the presets. A position between those steps needs the keyboard (16px steps) or a drag. The spec claims 2.5.7 at 64px granularity, not more.
- **Hit area against scrollbars**: the 8px box covers the last 4px of the left pane, where an overlay scrollbar can sit. The rest of the scrollbar stays usable. The divider wins those 4px, as it does in Finder's column view.

### 4.7 Layouts and the too-narrow window

`computePaneLayout` shows panes left to right while each visible pane gets at least 480px, and hides the rest from the right. Container width = window width (the repository list is a foldout, not a column).

| Window width (equal fractions) | 3 panes open | 2 panes open |
|---|---|---|
| 1440px and wider | 3 visible, 480px or more each | 2 visible |
| 960 to 1439px | 2 visible, pane 3 hidden | 2 visible |
| under 960px | cannot happen: 960px is the window minimum | |

The table follows from n x 480 <= W. The fractions do not change the count: `computePaneLayout` (`pane-layout.ts` ~120) takes `visibleCount = min(max(floor(W / 480), 1), n)` and then pins any visible pane whose share would fall under 480px at 480px (`splitPixels`), so unequal fractions never hide a pane earlier. At 1439px, two equal visible panes get [720, 719] (`computePaneLayout` gives the odd pixel to the left pane).

**Split zone by width** (controller ruling, round 2). A drop on the split zone adds a pane at the far right, and the rightmost pane is the first one hidden. So the zone offers the split only when the new pane would be visible, that is when `floor(W / 480) >= n + 1`, where n is `max(panes.length, 1)` and W is the `containerWidth` the workspace passes to `computePaneLayout`:

| Window width | 1 pane | 2 panes | 3 panes |
|---|---|---|---|
| 1440px and wider | split (ghost) | split (ghost) | refused: `3 panes max` |
| 960 to 1439px | split (ghost) | refused: `Window too narrow` | refused: `3 panes max` |

Without this rule, a drop with two panes in a 1280px window would create pane 3, make it active (`splitTab` activates the new pane), and the layout would hide it at once. `onActivePaneHidden` would then focus pane 2, and the user would see only a `+1` chip. The keyboard and Cmd+click splits (Cmd+\, Cmd+Enter on a tab, Cmd+click) obey the same rule (controller ruling, 4 December: Task 16b's `splitFitsWindow`): the menu item is disabled and Cmd+click and Cmd+Enter fall back to a plain activate, as at three panes.

**App zoom.** Every width here is in CSS pixels, and app zoom scales CSS pixels. At 110%, a window 1440 points wide is = 1440 / 1.1 = 1309 CSS px, so only two panes fit, and three need a window of = 3 x 480 x 1.1 = 1584 points. The 704px compact threshold and the tab container queries move the same way.

Hidden-panes chip `.workspace-pane-header__hidden` (**NEW**):

- Rendered in the header of the rightmost visible pane, active or inactive, when at least one pane is hidden.
- A `button`, `height: var(--workspace-close-size)`, `padding: 0 var(--workspace-space-4)`, `border-radius: 12px`, `--workspace-badge-background` and `--workspace-badge-color` (11.50 / 8.08), `--workspace-meta-font-size` at 600 with `tabular-nums`. Text `+1` or `+2`.
- Tooltip: `1 pane hidden: <name>. Widen the window to show it.` or `2 panes hidden: <a>, <b>. Widen the window to show them.`
- `aria-label`: `1 more pane hidden: <name>` or `2 more panes hidden: <a>, <b>`; `aria-haspopup="menu"`.
- A click opens a native menu with one item per hidden pane, `Close <name> Pane`. Closing it keeps the tab, now in the background, so the layout fits the window again.
- The tabs of hidden panes show state 8 (dashed outline) in the strip. That is the second way to see that they exist.
- When the number of visible panes changes because the window was resized, the existing `AriaLiveContainer` announces `<name> pane hidden, the window is too narrow` or `<name> pane shown` (**NEW**). The message waits until the width has been stable for 1000ms.

### 4.8 Empty and missing states

- **Before the first measurement**: `MeasuredPaneArea` renders an empty container (16a) in `--background-color`, for one frame. No spinner.
- **Pane whose selection is not loaded yet**: the header renders from the tab view model; `.workspace-pane__body` shows only its `--background-color` fill, with no spinner. C: ruling 8 expects under 200ms, and a spinner shown for less than about 300ms reads as a flash.
- **Missing repository**: the upstream `#missing-repository-view` renders in the pane body. Upstream gives it `width: 600px` and `margin-top: -60px`, which overflow a 480px pane and slide under the header. Override:

  ```scss
  .workspace-pane #missing-repository-view,
  .workspace-pane #cloning-repository-view {
    width: auto;
    max-width: 600px;
    margin-top: 0;
    padding: var(--workspace-space-6);
  }
  ```

  The header shows the missing summary (4.3); the live dot is not rendered.
- **Cloning repository**: the upstream cloning view, with the same width override; the summary reads `Cloning`.
- **No repositories at all**: the upstream no-repositories view, unchanged (16a). No `.workspace` exists then.

---

## 5. Drag and drop

All drags are HTML5 drag and drop with `TabDragMimeType = 'application/x-promax-workspace-tab'` (16b). Section 7 gives the timings; this section gives the mechanics.

### 5.1 Reorder

The strip has two modes, chosen once per drag at `dragstart` from `typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches`. jsdom has no `matchMedia` and the app has no earlier use of it, so the feature check is part of the rule: without it every 16b drag test would throw. In tests the check is false, so slide mode applies; a bar-mode test stubs `window.matchMedia` on `globalThis`, as `tooltip-test.tsx` (~61-96) stubs `requestAnimationFrame`. Tests of step 3, auto-scroll (3.6) and the settle (7) stub `requestAnimationFrame` the same way. The modes: **slide mode** (default), in which the other tabs slide aside to open a slot where the tab will land, and **bar mode** (reduced motion), in which nothing moves and an insertion bar marks the landing side.

1. **pointerdown** on a tab: the strip fills the drag preview with that tab (5.4), so the preview is rendered before the pointer has moved far enough to start a drag.
2. **dragstart** on `.workspace-tab` (`draggable="true"`):
   - `dataTransfer.setData(TabDragMimeType, tabId)`, the only `setData` call (Task 19j), and `effectAllowed = 'move'`;
   - `dataTransfer.setDragImage(preview, x + 16, y + 16)`, where x and y are the pointer's offset inside the source tab and 16 is `--workspace-drag-preview-padding` (5.4);
   - measure the slots: `pitch` = the source tab's width + `--workspace-tab-gap` (tabs are equal width, 3.2), and `origin` = slot 0's left edge in the scroller's content coordinates. Write `--workspace-drag-pitch: <pitch>px` inline on the scroller and set `data-drag="slide"` or `data-drag="bar"` on it (**NEW**);
   - call `onDragStateChange(tabId)` (10.4); `Workspace` sets `.workspace--dragging-tab` while a dragged tab is reported.
3. **One frame later** (`requestAnimationFrame`): add `--dragging` to the source. Chromium takes the fallback drag image during `dragstart` (5.4), so a class added in the same task would turn that image into an empty dashed slot.
4. **dragover on the scroller**, for a local drag only (one that started in this strip; drags from another window, Task 19j, get no preview): `preventDefault()`, `dropEffect = 'move'`, then compute the preview index `p = clamp(floor((clientX - scroller.left + scrollLeft - origin) / pitch), 0, n - 1)`. When `pitch` is 0 (jsdom has no layout), there is no preview index. When `p` changes, with `s` the source index:
   - **slide mode**: the tabs from s + 1 to p get `.workspace-tab--shift-left` when p > s, and the tabs from p to s - 1 get `.workspace-tab--shift-right` when p < s (both **NEW**). The source gets the inline `--workspace-drag-slots: <p - s>` and moves to slot p as the dashed slot (3.4 row 9).
   - **bar mode**: no tab moves. The tab at p gets `--drop-after` when p > s and `--drop-before` when p < s (3.4 row 10).
   - At p = s nothing is shifted and no bar shows.
5. **Leaving the strip** (a `dragleave` of the scroller towards an element outside it): the preview index is cleared, so shifted tabs slide back. Over the split zone, the zone takes over (5.2).
6. **drop on the scroller**: `onReorder(tabId, index)`, where `index` is the last preview index, or, when there is none, the index of the tab under the pointer. The second case keeps the 16b test valid: a drop on the third tab, with no layout, calls `onReorder(id, 2)`. The strip also sets a local `dropHandled` flag.
   - The strip keeps `--dragging`, the shift classes, the source's offset and `data-drag` until the render in which its `tabs` prop arrives in the new order, and clears them all in that same render. In that render each tab's new layout slot is exactly where it was already drawn, and the transition has gone with `data-drag`, so nothing jumps or slides.
   - If the order has not changed 500ms after the drop (a refused reorder), the strip removes `--dragging` and the source's offset and clears the shift classes, so the tabs slide back, and removes `data-drag` 160ms later.
   - A drop at the source's own index changes no order and waits for nothing: the strip calls no `onReorder` and clears `--dragging`, the offset, the shift classes and `data-drag` at once.
7. **dragend** fires after every drag, including one that ended in a handled drop. It always removes any drop class and calls `onDragStateChange(null)`. Then:
   - after a handled drop (`dropHandled` is set), it leaves `--dragging`, the shift classes, the source's offset and `data-drag` alone: step 6 clears them in the render that brings the new order, or after its 500ms fallback. Clearing them here would draw the source back in its old slot for the frames before the reordered `tabs` arrive. It then resets `dropHandled`;
   - after a cancel (Escape, or a drop outside the strip), it removes `--dragging` and clears the shift classes at once (the tabs slide back), and removes `data-drag` 160ms later.
8. Edge auto-scroll (3.6) works in both modes. The slot geometry is in the scroller's content coordinates, so scrolling does not break the index.

Keyboard and single-pointer reorder: Alt+Left and Alt+Right on a focused tab, and Move Tab Left / Move Tab Right in the tab's context menu (9.2, 9.5). Both call `reorderTab` and are instant.

### 5.2 Split by dragging to the right edge

`.workspace__split-zone` renders while a tab is dragged **and the dragged tab is in no pane** (3.4, split zone eligibility). `Workspace` learns which tab from `onDragStateChange(tabId)` and checks it with `findPaneShowing`. The zone then takes one of two forms:

- **ready** (this section): `canSplit` is true **and the new pane fits**, `floor(W / 480) >= n + 1` (4.7). Whenever tabs exist there is at least one pane: `openTab` builds a one-pane workspace from zero panes (`singlePaneWorkspace`, `workspace-reducers.ts` ~168 and ~179), and `deserializeWorkspace` restores a pane when every saved pane was lost (`workspace-persistence.ts` ~114). So n is `panes.length`; `max(panes.length, 1)` is only a guard, and if `panes` were ever empty the zone would not render;
- **refused** (5.3): `canSplit` is false (`data-reason="panes"`), or the new pane would not fit (`data-reason="width"`).

- **Position**: absolute inside `.workspace__body`: `top: 0; right: 0; bottom: 0; width: var(--workspace-split-zone-width); z-index: var(--workspace-split-zone-z-index)`. It covers the pane area only, not the strip, so reordering near the strip's right end never triggers a split.
- **dragenter and dragover on the zone** call `preventDefault()` and set `dropEffect = 'move'`. Without `preventDefault()` on `dragover`, Chromium never fires `drop` on the zone.
- **Idle** (an eligible drag in progress, pointer elsewhere): `background: var(--workspace-split-zone-idle); border-left: 1px dashed var(--workspace-accent)` (5.42 / 4.53 on the card). The pill shows.
- **Over** (`.workspace__split-zone--over`, **NEW**, toggled on `dragenter` and `dragleave` with a counter, so child elements do not flicker it):
  - `background: var(--workspace-split-zone-over); backdrop-filter: blur(8px) saturate(1.4); border-left: 2px solid var(--workspace-accent)`. Fallbacks in 2.7.
  - The ghost pane `.workspace__split-ghost` (**NEW**) shows where the new pane will go. A drop on this zone inserts the new pane at the far right (controller ruling on question 1; reducer option `placement: 'end'` in 16b), so the ghost covers the right-hand share the new pane will take:

    ```scss
    .workspace__split-ghost { // rendered only while the zone is --over; left is inline
      position: absolute; top: 0; right: 0; bottom: 0;
      background: var(--workspace-split-zone-idle);
      box-shadow: inset var(--workspace-space-2) 0 0 var(--workspace-accent);
      z-index: var(--workspace-split-preview-z-index);
      pointer-events: none;
    }
    ```

    Its `left` comes from the layout the drop will produce: `left = W - last(computePaneLayout(W, splitWidths).widthsPx)`, where W is the container width of 4.7, n = `max(panes.length, 1)`, and `splitWidths` are the fractions `splitTab` would write with `placement: 'end'`: each existing fraction x n / (n + 1), then 1 / (n + 1) appended. With equal fractions this is round(W x n / (n + 1)) within 1px: at 1280px with one pane, 640; at 1440px with two panes, 960. With unequal fractions `splitPixels` may pin a pane at 480px, and only the layout itself gives the new pane's true edge. The ghost exists only in the ready form, so it always shows a pane that will be visible. Its 4px accent edge measures 4.98 / 4.09 against the idle tint.
- **Pill** `.workspace__split-zone-pill` (**NEW**), centred in the zone:
  - `width: 48px; padding: var(--workspace-space-4) 0; display: flex; flex-direction: column; align-items: center; gap: var(--workspace-space-2); border-radius: var(--workspace-tab-radius); background: var(--workspace-card-background); box-shadow: var(--workspace-card-shadow)`;
  - octicon `split-view` at 16px in `--workspace-accent` (5.42 / 4.53), then the label `Split` at 11px 600 in `--workspace-text-color` (14.67 / 13.78);
  - height = 8 + 16 + 4 + 16 + 8 = 52px.
- **Drop**: `dispatcher.splitTab(tabId, { placement: 'end' })`. As `splitTab` does today, the new pane becomes the active pane. The zone and the ghost disappear instantly, and the new pane fades in (section 7).
- **Zone size**: 64px is 16b's value, kept. It is 4.4% of a 1440px window: wide enough to hit without aiming, and too narrow to catch a drag that is only passing through. D: Arc creates a split by dragging a tab into the centre of the window; here the edge is used, because the centre of a pane is busy content.

### 5.3 Drop refused: three panes, or no room

Controller rulings on question 2 and in round 2: the refused zone is shown. `.workspace__split-zone--refused` (**NEW**) renders instead of the ready zone, under the same eligibility rule (the dragged tab is in no pane), with `data-reason` (**NEW**) saying why:

| `data-reason` | When | Pill label (11px 600, wrapped in the 56px pill) | Pill height |
|---|---|---|---|
| `panes` | `canSplit` is false (3 panes open) | `3 panes max` (`3 panes` / `max`) | = 8 + 16 + 4 + 2 x 16 + 8 = 68px |
| `width` | `canSplit` is true, but `floor(W / 480) < n + 1` (4.7) | `Window too narrow` (`Window` / `too` / `narrow`) | = 8 + 16 + 4 + 3 x 16 + 8 = 84px |

`panes` wins when both apply. Both forms:

- `background: var(--workspace-split-zone-refused); border-left: 1px dashed var(--workspace-error-color)`;
- the pill is 56px wide (= 64 - 2 x 4) and holds an octicon `circle-slash` at 16px in `--workspace-error-color` (4.57 / 3.93 on the card) above the label. C: `Window too narrow` names the cause in the user's terms, and the `+1` chip's tooltip (4.7) already tells people to widen the window. "Window" is the longest line at about 40px (E), so it fits the pill's 56px;
- `dragover` does not call `preventDefault()`, so the OS shows its no-drop cursor and no `drop` fires; there is no ghost;
- the 16b test `the split zone is absent when canSplit is false` becomes `the split zone is refused when canSplit is false`, and a new test `the split zone is refused when the window has no room for another pane` renders two panes at a 1280px container (10.4).

### 5.4 Drag image

- `.workspace-tab-drag-preview` (**NEW**) is a child of `.workspace-tab-strip`, outside the scroller and the tablist, `aria-hidden="true"`. It stays mounted while the strip renders, holding the tab last pressed; the strip fills it on `pointerdown` (5.1). If it does not show the dragged tab at `dragstart`, the strip fills it with `flushSync` before calling `setDragImage`.

  ```scss
  .workspace-tab-drag-preview {
    position: fixed; top: 0; left: -10000px; // off-screen but laid out: setDragImage needs a rendered element
    padding: var(--workspace-drag-preview-padding);
    pointer-events: none;
  }
  .workspace-tab-drag-preview__card {
    display: flex;
    align-items: center;
    gap: var(--workspace-tab-inner-gap);
    width: <the source tab's width>px; // inline
    height: var(--workspace-tab-height);
    padding: 0 var(--workspace-tab-padding-inline);
    border-radius: var(--workspace-tab-radius);
    background: var(--workspace-card-background);
    box-shadow: var(--workspace-drag-shadow);
    color: var(--workspace-text-color);
    font-size: var(--workspace-tab-font-size);
    line-height: var(--workspace-tab-line-height);
  }
  ```

- Content: the tab's glyph, title (with the 16px fade) and badge, never the close button or the hint. The title is 14.67 / 13.78 on the card.
- The preview is always a lifted card, whatever the source's presence state: a deeper shadow (4px down, 12px blur) than the resting card (1px, 3px). The 16px padding holds that shadow inside the image. macOS draws the image partly transparent; CSS cannot change that.
- C: a deliberate preview instead of the browser's snapshot, following PLAN T4.2 ("smooth reorder"). The snapshot would carry the pressed overlay, and a background tab would have no surface at all.
- Fallback: if `setDragImage` cannot be called, the browser snapshots the source tab. It is `:active` at that moment, so it shows the pressed fill and the glyph; the close button is hidden by the `:not(:active)` rule of 3.3.

### 5.5 Drop outside the window (reserved for Phase 3)

- `.workspace--drag-outside` (**NEW**, reserved) is set on `.workspace` while a local tab drag's pointer is outside the window: a `dragleave` on `document.documentElement` whose `relatedTarget` is null sets it, and the next `dragenter` clears it.
- In Phase 2 no style rule uses it. The preview index is already cleared (the pointer left the strip), so the tabs have slid back. A drop outside does nothing, and macOS slides the drag image back to the source.
- Cursor: outside the window the OS draws the cursor. With no drop target there, it shows its no-drop form; the app cannot style it.
- Phase 3 (PLAN T3.2, Task 19j): a drag that ends in this state moves the tab, to another window or to a new one at the drop point. macOS animates the new window; this class is the hook for any change inside the source window during that drag.

### 5.6 Repository-list rows (not in v1)

Controller ruling on question 3: not in v1; 16b gives the repository list Cmd+click only (`onOpenInSplit`). Recorded for a later version:

- Rows would become `draggable` with a **NEW** type `application/x-promax-repository` carrying the repository id.
- When the drag starts, the repository foldout and its overlay would get `pointer-events: none; opacity: 0` and close on `dragend`. They must not be unmounted: unmounting the source mid-drag loses its `dragend` event.
- The strip would accept the type (a drop opens the repository as a tab at that slot), and the split zone would accept it (a drop calls `openRepositoryInSplit`). The visuals are those of 5.1 to 5.3.

---

## 6. Badges

| Badge | Class | Shape | Text | Colours (ratio light / dark) | Shown when |
|---|---|---|---|---|---|
| Changed files | `.workspace-tab__badge.workspace-tab__badge--count`, `.workspace-pane-header__badge` (**NEW**) | `height: var(--workspace-badge-height); min-width: var(--workspace-badge-min-width); padding: 0 var(--workspace-badge-padding-inline); border-radius: 8px; box-sizing: border-box`, content centred | 11px / 16px, 600, `tabular-nums` | `--workspace-badge-color` on `--workspace-badge-background` (11.50 / 8.08) | `changedFiles > 0` (not rendered at 0, 16a), and not missing or cloning |
| Changes dot (**NEW**) | the count badge in a tab 159px wide or narrower (3.3) | `--workspace-dot-size` circle, no text | none | `--workspace-text-secondary-color`: light 5.99 strip, 4.91 pressed, 6.38 card; dark 5.90, 4.64, 5.34 | as above |
| Error (**NEW**) | `.workspace-tab__badge.workspace-tab__badge--error` | 16 x 16 circle, octicon `alert` at 10px centred | none | icon `--workspace-error-color` on `--workspace-error-tint`: light 3.63 strip, 3.27 hover, 3.02 pressed, 3.85 card; dark 3.83, 3.26, 3.05, 3.48 | missing |
| Cloning (**NEW**) | `.workspace-tab__badge.workspace-tab__badge--cloning` | no fill; octicon `sync` at 12px with the global `.spin` class | none | `--workspace-text-secondary-color`, as the dot | cloning |
| Ahead / behind | `.workspace-tab__ahead-behind` | no pill; 10px arrow, 2px gap, number | 11px, 400, `tabular-nums` | `--workspace-text-secondary-color` on the tab surface (5.99 strip, 5.34 hover, 6.38 card; dark 5.90, 4.97, 5.34) | each part above 0 |
| Hidden panes | `.workspace-pane-header__hidden` | 24px tall, `padding: 0 8px`, radius 12px | 11px, 600, `tabular-nums` | badge colours (11.50 / 8.08) | panes hidden by width (4.7) |

The error pill is the one badge with a colour. A missing repository is the only error a tab can show, and the red tint makes it distinct from a count at a glance. Its icon is the indicator (non-text, 3:1), and every surface keeps it at 3.02 or more. With increased contrast the pill turns card-coloured (8.3).

Formatting:

- `n` for 1 to 99, and `99+` from 100 (M: Fork's tab badges are short counts). The cap applies to the tab badge, the tab's ahead/behind numbers, and the badge and ahead/behind in the inactive header's summary.
- The active header's push/pull button is upstream's component. It keeps upstream's `formatCompactNumber` (`push-pull-button.tsx`, for example `1.2k`), and this spec does not change it. The same repository can therefore read `99+` in its tab and `1.2k` in the active header; both say "a lot", and the tooltips and `aria-label`s give exact numbers.
- The badge itself is `aria-hidden="true"` in a tab (the tab's `aria-label` has the number). In the inactive header it has `role="img"` and `aria-label="<n> changed file"` or `files`.
- Widths (E: about 6.6px per 11px tabular digit at 600): = 16px for one digit (the minimum), 2 x 6.6 + 8 = about 22px for two, and about 28px for `99+`.

**Count changes** (**NEW**): when the count of a tab that is already rendered changes, the badge plays a 160ms bump from `scale(1.15)` back to its size. A count going from 0 to n counts as a change (the badge mounts with the bump). A tab's first render does not bump: at launch, when the strip appears, or for a newly opened tab. To restart the animation without forcing a reflow, two identical keyframes alternate: the badge toggles between `--bump-a` and `--bump-b` (**NEW**) on each change (section 7 has the SCSS). The narrow-tab dot bumps the same way. Under reduced motion there is no bump. Tabular numerals mean a change from 9 to 10 widens the badge by exactly one digit and nothing inside it jitters.

The count badge is neutral grey on purpose. C: colour is reserved for state, and the number itself is the signal. A green or blue badge on every busy repository would compete with the accent that marks the active pane.

---

## 7. Motion

Durations and easing come from 2.9. Only `opacity` and `transform` animate, plus colour cross-fades (`background-color`, `color`, `border-color`, and `box-shadow` between lists of the same shape). There is never a `transition: all`.

**Relation to PLAN T4.2.** D: T4.2 asks for "soft rounded tab styling, smooth reorder and tear-off animation, calm pane focus indication". The first version of this spec made reorder instant, which deviated from T4.2 without saying so. This version follows it: reorder slides (5.1) and lifts a deliberate drag preview (5.4); tear-off has its reserved state (5.5), with the new-window animation left to macOS in Phase 3; and pane focus cross-fades over 120ms.

| Element | Trigger | Animated properties | Duration and easing | `prefers-reduced-motion: reduce` |
|---|---|---|---|---|
| Tab fill, ring and title (the active-tab card cross-fade) | hover in and out; activation by click, Enter, Ctrl+Tab, Cmd+Opt+digit or the overflow menu; presence changes | `background-color`, `box-shadow`, title `color`, dashed `border-color` | `--workspace-duration-card` (100ms) `ease` | unchanged (colour is not motion) |
| Tab pressed | pointer down | none: `:active` sets `transition-duration: 0s` | instant | instant |
| Close button replacing the glyph | hover | none | instant | instant |
| Tab enters (`--entering`) | a tab added to the workspace after launch | `opacity` 0 to 1, `transform: scale(0.96)` to `none`, via `@starting-style` | `--workspace-duration-enter` (160ms) `--workspace-ease-out` | `opacity` only, `--workspace-duration-reduced` (100ms) `linear` |
| Tab closes (`--closing`) | close button or middle click | `opacity` to 0, then the tab is removed | `--workspace-duration-close` (120ms) `ease` | unchanged (opacity) |
| Tabs settle after a close (`--settling`) | the tabs after a pointer-closed tab | `transform` from their old offset to `none` | `--workspace-duration-reorder` (160ms) `--workspace-ease-out` | instant |
| Reorder slide | the preview index changes (5.1) | `transform: translateX` | `--workspace-duration-reorder` (160ms) `--workspace-ease-out` | not used: bar mode |
| Badge bump | the count of a rendered tab changes (6) | `transform: scale(1.15)` to `none` (keyframes) | `--workspace-duration-badge` (160ms) `--workspace-ease-out` | none |
| Pane header focus change | the active pane changes | `background-color`, `box-shadow` (bar colour to and from transparent) | `--workspace-duration-crossfade` (120ms) `ease` | unchanged |
| Pane enters (`--entering`) | a pane created by a split | `opacity` 0 to 1 via `@starting-style` (no transform: 2.8) | `--workspace-duration-pane` (200ms) `--workspace-ease-out` | `opacity` 100ms `linear` |
| Split zone appears | an eligible drag starts | `opacity` 0 to 1 via `@starting-style` | `--workspace-duration-zone` (120ms) `--workspace-ease-out` | `opacity` 100ms `linear` |
| Split zone idle to over | `dragenter` | `background-color` | `--workspace-duration-hover` (100ms) `ease` | unchanged |
| Small buttons (tab close, overflow, pane close, chip) | hover | `background-color` | `--workspace-duration-hover` (100ms) `ease`; pressed instant | unchanged |
| Divider hover | the pointer rests | line `background-color`, grip `opacity` | 100ms `ease`, `--workspace-divider-hover-delay` (100ms) before the fade in, none before the fade out | unchanged (a delay and a colour are not motion) |
| Cloning icon | cloning | the existing `.spin` (rotate, 1s linear, infinite) | | `animation: none` (a static `sync`) |

**Never animated**: closing a tab from the keyboard or a menu (Delete or Backspace, Cmd+W, Close Tab: no fade, no settle); closing a pane; reordering from the keyboard or the context menu; divider drag and keyboard resize; window resize and panes hiding or showing; the strip appearing or disappearing; overflow fades; scroll-into-view; live-dot mode changes; theme switches (8.4); launch. C: each happens many times a day or comes from the keyboard, and the user's own action is the transition. The scale starts are 0.96 and 1.15, never 0, and scale applies only to tabs and badges, which never contain fixed-position children.

**Which tabs and panes enter.** A pure rule, computed where `App` renders the workspace: `App` keeps the last `IWorkspaceState` it rendered once the workspace was restored.

- The store starts with `emptyWorkspace` and replaces it from `localStorage` in `restoreWorkspace()` after the repositories load (`app-store.ts` ~1890). That restore lands in a later render than the first. So the baseline is not the first render but the first render in which `IAppState.isWorkspaceRestored` (**NEW**, 10.3) is `true`. Nothing enters in that render or in any render before it: restored tabs and panes, and a tab a selection opened while the app was loading, appear at once.
- After the baseline, a tab is entering when its id is in the new `tabs` and was not in the previous `tabs`. A pane is entering when its id is in the new `panes` and was not in the previous `panes`.
- Panes hidden by the window's width stay in `panes`, so a pane shown again after the window widens never enters.
- `.workspace-tab--entering` and `.workspace-pane--entering` (both **NEW**) stay on for the enter duration (160 and 200ms), then a timer removes them. The view-model's `isEntering` is recomputed on every render, so the next store emit makes it false, often within a frame. Dropping the class then would change `transition-property` mid-transition, which cancels the fade and jumps to the end. So the tab and pane components latch it: an entering tab or pane is always newly mounted (a new id is a new React key), and the component reads `isEntering` once, in its constructor, into local state. A `setTimeout` of 160ms (tab) or 200ms (pane) clears that state, and the timer is cleared on unmount. The class follows the local state, never the prop.

**Pointer close.** The close button (or a middle click) adds `--closing` and starts a 120ms `setTimeout`. When it fires, the strip calls `onClose(tabId)`. A timer, not `transitionend`, because jsdom never fires `transitionend`. The timer is cancelled if the tab leaves the props before it fires, and a second click during the fade does nothing. When the store has removed the tab, the strip compares each following tab's left edge before and after. It sets that difference as an inline `transform` with no transition, then on the next frame adds `--settling` and clears the inline transform, so the tabs glide into place. `--settling` is removed on `transitionend` or after 160ms. The 16a test `the close button closes without activating` advances fake timers by 120ms (10.4).

**SCSS form.** The app compiles with Dart Sass 1.27 (`node_modules/sass`). Write `@starting-style`, `@container` and `@keyframes` at the top level, or directly inside a top-level `@media`, so the output does not depend on how that version bubbles unknown at-rules.

```scss
// Tabs: colour cross-fades (hover, activation, presence). Pressing is instant.
.workspace-tab {
  transition-property: background-color, box-shadow;
  transition-duration: var(--workspace-duration-card);
  transition-timing-function: ease;
}
.workspace-tab:active { transition-duration: 0s; }
.workspace-tab__title { transition: color var(--workspace-duration-card) ease; }
.workspace-tab::after { transition: border-color var(--workspace-duration-card) ease; }

// A tab added after launch (160ms, then the class is removed).
.workspace-tab--entering {
  transition-property: background-color, box-shadow, opacity, transform;
  transition-duration: var(--workspace-duration-card), var(--workspace-duration-card),
    var(--workspace-duration-enter), var(--workspace-duration-enter);
  transition-timing-function: ease, ease, var(--workspace-ease-out), var(--workspace-ease-out);
}
@starting-style {
  .workspace-tab--entering { opacity: 0; transform: scale(0.96); }
}

// Reorder: tabs slide only while the strip is in slide mode (5.1).
.workspace-tab-strip__tabs[data-drag='slide'] .workspace-tab {
  transition-property: background-color, box-shadow, transform;
  transition-duration: var(--workspace-duration-card), var(--workspace-duration-card),
    var(--workspace-duration-reorder);
  transition-timing-function: ease, ease, var(--workspace-ease-out);
}
.workspace-tab--shift-left { transform: translateX(calc(-1 * var(--workspace-drag-pitch))); }
.workspace-tab--shift-right { transform: translateX(var(--workspace-drag-pitch)); }
.workspace-tab--dragging { transform: translateX(calc(var(--workspace-drag-slots, 0) * var(--workspace-drag-pitch, 0px))); }

// Pointer close: fade out, then removal; the tabs after it settle.
.workspace-tab--closing {
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--workspace-duration-close) ease;
}
.workspace-tab--settling { transition: transform var(--workspace-duration-reorder) var(--workspace-ease-out); }

// Badge bump: two identical keyframes, alternated, restart the animation on every change.
@keyframes workspace-badge-bump-a { from { transform: scale(1.15); } }
@keyframes workspace-badge-bump-b { from { transform: scale(1.15); } }
.workspace-tab__badge--bump-a, .workspace-pane-header__badge--bump-a {
  animation: workspace-badge-bump-a var(--workspace-duration-badge) var(--workspace-ease-out);
}
.workspace-tab__badge--bump-b, .workspace-pane-header__badge--bump-b {
  animation: workspace-badge-bump-b var(--workspace-duration-badge) var(--workspace-ease-out);
}

// Pane focus: the header's surface and bar cross-fade (same-shape shadow lists, 2.5).
.workspace-pane-header {
  transition: background-color var(--workspace-duration-crossfade) ease,
    box-shadow var(--workspace-duration-crossfade) ease;
}

// A pane created by a split (200ms, then the class is removed).
.workspace-pane--entering { transition: opacity var(--workspace-duration-pane) var(--workspace-ease-out); }
@starting-style {
  .workspace-pane--entering { opacity: 0; }
}

// The split zone mounts only during an eligible drag, so it needs no gating class.
.workspace__split-zone {
  transition: opacity var(--workspace-duration-zone) var(--workspace-ease-out),
    background-color var(--workspace-duration-hover) ease;
}
@starting-style {
  .workspace__split-zone { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .workspace-tab--entering {
    transition-property: background-color, box-shadow, opacity;
    transition-duration: var(--workspace-duration-card), var(--workspace-duration-card),
      var(--workspace-duration-reduced);
    transition-timing-function: ease, ease, linear;
  }
  @starting-style {
    .workspace-tab--entering { opacity: 0; transform: none; }
  }
  .workspace-tab--settling { transition: none; }
  .workspace-tab__badge--bump-a, .workspace-tab__badge--bump-b,
  .workspace-pane-header__badge--bump-a, .workspace-pane-header__badge--bump-b { animation: none; }
  .workspace-pane--entering,
  .workspace__split-zone { transition-duration: var(--workspace-duration-reduced); transition-timing-function: linear; }
  .workspace .spin { animation: none; }
}
```

Bar mode needs no reduced-motion rule: in it the strip never sets the shift classes or `data-drag="slide"`.

---

## 8. Themes

### 8.1 Light and dark side by side

| Surface or element | Light | Dark |
|---|---|---|
| Toolbar (upstream, unchanged) | `#24292e` | `#1d2125` |
| Strip, and panes behind inactive headers (chrome) | `#f6f8fa` | `#1d2125` |
| Active tab card and active header | `#ffffff` + ring `#e1e4e8` + shadow `rgba(71,83,95,0.19)` | `#24292e` + ring `#141414` + shadow `rgba(0,0,0,0.5)` + top edge `rgba(255,255,255,0.04)` |
| Tab hover / pressed (on chrome) | `#e9ebed` / `#e0e2e4` | `#2b2e32` / `#2f3336` |
| Title, active and visible tabs | `#24292e` | `#f6f8fa` |
| Title, background tabs; glyphs; summaries; meta | `#586069` | `#959da5` |
| Outline of a tab shown in another pane, at rest | `#879099` | `#717b85` |
| The same outline under the pointer | `#586069` | `#959da5` |
| Accent (focus ring, pane bar, insertion bar, zone and ghost edges) | `#0366d6` | `#2e8fff` |
| Accent while the window is not key | `#879099` | `#717b85` |
| Live / polling | `#22863a` / `#6a737d` | `#28a745` / `#959da5` |
| Error icon / error pill fill (over the strip) | `#d73a49` / `#f2e1e5` | `#ea4a5a` / `#36262b` |
| Count badge | `#24292e` on `#e1e4e8` | `#f6f8fa` on `#444d56` |
| CI glyph in the header's PR badge: pending / failure / success / neutral | `#735c0f` / `#cb2431` / `#176f2c` / `#586069` | `#dbab09` / `#f97583` / `#34d058` / `#959da5` |
| Divider rest / hover | `#e1e4e8` / `#879099` | `#141414` / `#717b85` |
| Split zone over (solid fallback) | `#e1edfa` | `#24384f` |

Light reads as a pale grey band holding white cards under a dark toolbar. Dark reads as one continuous dark band (toolbar, strip, inactive headers) with lighter cards raised out of it.

### 8.2 How the colours derive from the palette

No new hue enters the app. Each workspace colour is one of these:

1. **Surfaces** are existing surface tokens. Chrome is the app's alternate box surface in light and its box surface in dark, both chosen so the active surfaces are the lightest. The card is `--background-color`.
2. **Text** is existing text tokens. The one exception is light secondary text, which moves one Primer step darker (`$gray-500` to `$gray-600`) to pass on hover.
3. **Overlays** are `$black` (light) or `$white` (dark) at 6% (hover) and 10% / 8% (pressed); 12% and 16% with increased contrast.
4. **The accent** is the app's focus blue in light, and the app's dark link blue in dark (the only dark blue that passes 3:1 on dark surfaces).
5. **Semantic colours** reuse `--color-new`, `--error-color` (dark: `$red-400`; `$red-300` with increased contrast) and `--tab-bar-count-*`. The CI glyphs keep upstream's CI hues (yellow, red, green, grey) at other Primer steps: `$yellow-900`, `$red-600`, `$green-700` in light; `$yellow-700`, `$red-300` (`$red-200` with increased contrast), `$green-400` in dark.
6. **Tints** are `$blue-500` / `$blue-400` and `$red-500` / `$red-400` at 6% to 16%.

### 8.3 Increased contrast (`@media (prefers-contrast: more)`)

The app has no high-contrast theme, so the workspace follows the macOS "Increase contrast" setting. The block comes after the theme blocks. Shared values use `body, body.theme-dark`; the overlays, the dark error colour and the dark CI failure colour are set separately on `body` and `body.theme-dark`.

| Token or rule | Value | Ratio light / dark |
|---|---|---|
| `--workspace-text-secondary-color` | `var(--text-color)` | background-tab titles 13.78 / 15.21 on chrome; outlines under the pointer 10.87 / 10.46 |
| `--workspace-hover-overlay` | `#{rgba($black, 0.12)}` / `#{rgba($white, 0.12)}` | text on it 10.87 / 10.46 |
| `--workspace-pressed-overlay` | `#{rgba($black, 0.16)}` / `#{rgba($white, 0.16)}` | text on it 9.97 / 9.09 |
| `--workspace-border-color` | `var(--box-border-contrast-color)` | strip line 3.04 / 3.76; divider line 3.24 / 3.40 |
| `--workspace-error-color` (dark only) | `#{$red-300}` | `alert` in the summary 6.09 on chrome, 4.19 on hover, 3.64 pressed; refused icon 5.05. `$red-400` would fall to 2.98 on the stronger hover. |
| Error pill | `.workspace-tab__badge--error { background: var(--workspace-card-background); }` | icon 4.57 / 5.52 on every surface. The red tint over the stronger overlays would fall to 2.68 / 2.38. |
| `--workspace-tab-outline-width` | `2px`: the shown-in-another-pane outline, at rest and under the pointer, keeps its inset slot (2.5) | 3.04 / 3.76 at rest |
| `--workspace-card-shadow` | `0 0 0 1px var(--workspace-border-strong-color), 0 1px 3px var(--shadow-color), inset 0 0 0 0 transparent` (three slots, 2.5) | ring 3.04 / 3.76 against chrome |
| `--workspace-ci-failure-color` (dark only) | `#{$red-200}` | 3.96 on the header's increased-contrast double hover, 8.32 on the card. `$red-300` would fall to 2.63. The other CI tokens pass unchanged (at least 3.41 / 3.27), and neutral follows `--workspace-text-secondary-color` (9.15 / 6.56). |
| Split zone | solid tints, no `backdrop-filter` | the pill label stays on the card: 14.67 / 13.78 |

The live dot (3.43 / 3.55), the polling ring (3.57 / 4.05) and the Desktop Plus glyph colours (3.97 / 3.75 at worst) stay above 3:1 on the stronger hover and pressed fills.

### 8.4 Theme switching and reduced transparency

Switching themes is instant. The workspace's colour cross-fades (section 7) would otherwise make the tabs and headers lag the rest of the app by 100 to 120ms on every switch, including the automatic ones of the System theme. A guard (Task 21, TypeScript in `app/src/ui/app-theme.tsx`, `ensureTheme`): add `theme-switching` to `body` before swapping the theme classes, and remove it two animation frames later.

```scss
body.theme-switching .workspace,
body.theme-switching .workspace *,
body.theme-switching .workspace *::after {
  transition: none !important;
}
```

Reduced transparency is covered in 2.7.

---

## 9. Accessibility

### 9.1 Roles and attributes

| Element | Role and attributes |
|---|---|
| `.workspace-tab-strip` | no role: a plain container for the tablist, the overflow button and the drag preview |
| `.workspace-tab-strip__tabs` | `role="tablist"`, `aria-label="Open repositories"`, `aria-orientation="horizontal"`. Moved here from `.workspace-tab-strip` (10.4), because a tablist may own only tabs, and the overflow button is not one. |
| `.workspace-tab` | `role="tab"`, `id="workspace-tab-<tabId>"`, `aria-selected` (true only for the active tab), `aria-label` (9.5), roving `tabindex` (0 on the active tab, or on the focused tab while focus is in the strip; -1 elsewhere). `aria-controls="workspace-pane-<paneId>"` when the tab is in a pane and pane elements exist (2+ panes); omitted otherwise. |
| `.workspace-tab__close` | `button`, `tabindex="-1"`, `aria-hidden="true"`, `aria-label="Close <title>"` (16a) |
| `.workspace-tab__badge`, `__ahead-behind`, `__hint`, `__glyph` | `aria-hidden="true"`; their content is in the tab's label |
| `.workspace-tab-strip__overflow` | `button`, `aria-label="All open repositories"`, `aria-haspopup="menu"`; a sibling of the tablist |
| `.workspace-tab-drag-preview` | `aria-hidden="true"` |
| `.workspace-pane` | `role="region"`, `id="workspace-pane-<paneId>"`, `aria-label="<title>, pane <k> of <n>"`, `aria-current="true"` on the active pane only |
| `.workspace-pane-header__live` | `role="img"`, `aria-label` and `title` as in 4.4 |
| `.workspace-pane-header__glyph` | `aria-hidden="true"` |
| `.workspace-pane-header__badge` | `role="img"`, `aria-label="<n> changed file"` or `files` |
| `.workspace-pane-header__close` | `button`, `aria-label="Close pane"` (16a) |
| `.workspace-pane-header__hidden` | `button`, `aria-label` as in 4.7, `aria-haspopup="menu"` |
| `.workspace-pane-divider` | `role="separator"`, `aria-orientation="vertical"`, `tabindex="0"`, `aria-label="Resize <left title> and <right title>"`, `aria-controls="workspace-pane-<left paneId>"`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-valuetext` (9.5) |
| `.workspace__split-zone`, `.workspace__split-ghost` | `aria-hidden="true"` (pointer only; the keyboard equivalents are Cmd+\ and Cmd+Enter on a tab) |

**Panes are regions on purpose, not tab panels.** A `tabpanel` belongs to one tab and is shown only while that tab is selected. Here up to three panes show at once, each for a different tab, and only one tab is `aria-selected`. Labelled regions say what each pane is, and a tab still points at its pane with `aria-controls`.

**The close button stays inside the tab** (a decision, no longer an open question). Inside a `role="tab"` children are presentational, so the close button is `aria-hidden`, and keyboard users close a tab with Delete or Backspace, or Cmd+W (9.2). Moving it beside the tab would add a tab stop per tab and break the single-stop roving tablist.

### 9.2 Keyboard map

| Keys | Action | Condition | Source |
|---|---|---|---|
| Cmd+Opt+1 ... Cmd+Opt+8 | Activate tab 1 ... 8 | that tab exists | ruling 1 |
| Cmd+Opt+9 | Activate the last tab | 1+ tabs | ruling 1 |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab, wrapping | 2+ tabs; with one tab, upstream's Changes/History toggle | ruling 2 |
| Cmd+Shift+] / Cmd+Shift+[ | Show next / previous tab (View menu) | 2+ tabs | 16b |
| Cmd+W | Close the active tab (File > Close Tab) | 2+ tabs; with 0 or 1 tabs it closes the window | ruling 3 |
| Cmd+Opt+Shift+W | Close the window | always | ruling 3 |
| Cmd+\ | Split Tab Right: show the next hidden tab in a new pane | under 3 panes and a hidden tab exists | 16b |
| Cmd+click on a tab or a repository-list row | Open in a split | under 3 panes; at 3 panes it acts as a plain click | ruling 6 |
| Left / Right (in the strip) | Move focus to the previous / next tab, wrapping | focus in the strip | 16a |
| Home / End (in the strip) | Focus the first / last tab | focus in the strip | **NEW** |
| Enter or Space (in the strip) | Activate the focused tab (manual activation) | focus in the strip | 16a |
| Cmd+Enter (in the strip) | Open the focused tab in a split. At 3 panes it activates the tab; for a tab already shown, `splitTab` focuses its pane. | focus in the strip; the handler always calls `preventDefault()` and `stopPropagation()` | **NEW**, keyboard twin of Cmd+click |
| Alt+Left / Alt+Right (on a tab) | Move the focused tab one place left / right (`reorderTab`), instantly; focus stays on it | not at that end of the strip | **NEW** |
| Delete or Backspace (in the strip) | Close the focused tab. The key labelled "delete" on a Mac keyboard sends `Backspace`; Fn+Delete sends `Delete`. The handler accepts both `event.key` values. | 2+ tabs | **NEW** |
| Shift+F10 or the context-menu key (in the strip) | Open the focused tab's context menu | focus in the strip | **NEW** |
| Left / Right (on a divider) | Resize by 16px | focus on the divider | 16a |
| Shift+Left / Shift+Right (on a divider) | Resize by 64px | focus on the divider | **NEW** |
| Home / End (on a divider) | Left / right neighbour to 480px | focus on the divider | **NEW** |
| Enter (on a divider) | Equalise visible panes | focus on the divider | **NEW** |
| Escape (during a drag) | Cancel the drag | dragging | native |

**Cmd+Enter must not commit.** `CommitMessage` listens for `keydown` on `window` (`app/src/ui/changes/commit-message.tsx`, `onKeyDown`). It returns early when `event.defaultPrevented` is set; otherwise, for Cmd+Enter, `canExcecuteCommitShortcut` lets the shortcut through from outside the commit box whenever no foldout or modal is open, and it commits. Without `preventDefault()`, Cmd+Enter on a focused tab would open the split and also commit in the active pane. The strip's `keydown` handler (on `.workspace-tab-strip__tabs`) therefore calls `preventDefault()` and `stopPropagation()` on every Cmd+Enter it receives, before anything else.

Alt+Left and Alt+Right are handled on `.workspace-tab` itself, so they act only while a tab has focus. In text fields the same keys keep their macOS meaning (move by word).

### 9.3 Focus management

- **Pointer activation** never moves keyboard focus into the strip, and pointer focus never shows a ring (`:focus-visible` only).
- **After Ctrl+Tab, Cmd+Opt+digit or the overflow menu**, focus goes to the element upstream focuses after a repository switch in the active pane. The strip is not focused.
- **After Delete or Backspace in the strip**, focus moves to the tab the reducer activates next. **After Cmd+W, the header's close-pane button or a context-menu close**, focus goes to the new active pane's repository view, as after a repository switch.
- **After Alt+Left/Right or Move Tab Left/Right**, focus stays on (or returns to) the moved tab. A drag-and-drop reorder leaves focus where it was.
- **Tabbing into an inactive pane** (its header or body) makes it active (16a `onFocus`). The element that received focus keeps it, even though the header re-renders with controls. React keys must keep the close button and the body elements mounted.
- **Window blur and refocus** restore focus to the element that had it (upstream behaviour). The blurred styling of 3.4 row 6 and 4.5 cue 2 applies meanwhile.

### 9.4 Focus order (Tab key)

1. The toolbar, in upstream order. With 2+ panes it holds only the repository dropdown.
2. The tablist, one stop (roving tabindex).
3. The overflow button, when shown: its own stop after the tablist.
4. Pane 1: header controls (worktree, branch, push/pull when active), hidden chip, close; then the pane body in upstream order.
5. Divider 1.
6. Pane 2, then divider 2, then pane 3, in the same pattern.

This works because panes and dividers are interleaved in the DOM (4.6).

### 9.5 Screen-reader and menu strings (exact)

| Element | String |
|---|---|
| Tablist | `Open repositories` |
| Tab, `aria-label` | `<title>` + `, missing` + `, cloning` + `, <n> changed file` or `files` + `, <a> ahead` + `, <b> behind` + `, shown in pane <k>` or `, in pane <k>, hidden`. A part is omitted when it does not apply. Selection is announced through `aria-selected`, not the label. Example: `desktop, 3 changed files, 2 ahead, shown in pane 2`. |
| Tab close (hidden from the tree; for tests) | `Close <title>` |
| Tab context menu | `Open in New Window`, separator, `Move Tab Left`, `Move Tab Right`, separator, `Close Tab`. The first and last come from 16b; the Move items are **NEW**, disabled at the matching end of the strip. Phase 3 (Task 19h) adds its Move to Window items after `Open in New Window`. |
| Overflow button | `All open repositories` |
| Overflow menu items | `<title>`, or `<title> - <disambiguation>` |
| Pane region | `<title>, pane <k> of <n>` |
| Live dot | `Live`, `Checking every 10 seconds`, `Checking about every minute` |
| Inactive-header badge | `<n> changed file` / `<n> changed files` |
| Pane close | `Close pane` |
| Hidden chip | `1 more pane hidden: <name>` / `2 more panes hidden: <a>, <b>` |
| Hidden chip menu items | `Close <name> Pane` |
| Divider label | `Resize <left title> and <right title>` |
| Divider value | `aria-valuenow` = round(100 x left px / (left px + right px)); `aria-valuemin` = ceil(100 x 480 / (left px + right px)); `aria-valuemax` = 100 - `aria-valuemin`; `aria-valuetext` = `<left title> <p>%, <right title> <100 - p>%` |
| Divider context menu | `Make Panes Equal Width`, `Make Left Pane Two Thirds`, `Make Right Pane Two Thirds`, separator, `Widen Left Pane`, `Widen Right Pane` |
| Live region, panes hidden or shown by a resize | `<name> pane hidden, the window is too narrow` / `<name> pane shown` |
| Split-zone pill (visual only; the zone is `aria-hidden`) | `Split`; refused: `3 panes max` (`data-reason="panes"`) / `Window too narrow` (`data-reason="width"`) |
| Push/pull tooltip | `<title> · Last fetched <relative time>` / `<title> · Never fetched` (4.2) |

`aria-valuenow` here is the left pane's share of the two neighbours, not of the whole window. 10.4 records this as a contract change.

### 9.6 Minimum target sizes

| Target | Size | Meets |
|---|---|---|
| Tab | 28px tall, 120 to 220px wide | WCAG 2.5.8 (24px); HIG default 28 pt. Reordering without a drag: Move Tab Left/Right, Alt+Left/Right. |
| Tab close | 24 x 24 | WCAG 2.5.8; above HIG's 20 pt minimum |
| Overflow button | 28 x 28 | both |
| Header controls | 28px tall, at least 52px wide | both |
| Pane close | 24 x 24 | WCAG 2.5.8 |
| Hidden chip | 24px tall, at least 28px wide | WCAG 2.5.8 |
| Divider | 8px wide, full height | **Below 24px wide.** It is the same known shortfall as every native split view. Mitigations: keyboard resizing (16 and 64px steps); the context menu (presets and 64px steps, the single-pointer alternative, 4.6); double-click to equalise. |
| Split zone | 64px wide, full pane height | both |

### 9.7 Known limitation: the active tab's own cue

The active tab differs from a background tab by surface luminance (card against chrome: 1.06 light, 1.10 dark), a 1px ring in `--workspace-border-color`, a soft shadow, and its title colour (both title colours pass 4.5:1). None of these is a 3:1 non-text indicator on its own. This is accepted, for three reasons:

1. The active tab always belongs to the active pane, which carries the 2px accent bar (5.42 / 4.53) and the 600-weight title.
2. The state most easily confused with it, a tab shown in another pane, has a 3:1 outline (3.04 / 3.76) that the active tab does not have.
3. Assistive technology gets `aria-selected`.

With increased contrast (8.3) the card's ring becomes 3:1 (3.04 / 3.76).

---

## 10. DOM and class contract

### 10.1 Tree

16a and 16b names are unchanged. **NEW** marks additions.

```
div.workspace  [--resizing NEW] [--dragging-tab NEW] [--drag-outside NEW, reserved]
  div.workspace-tab-strip[data-overflow=none|start|end|both NEW]
    div.workspace-tab-strip__tabs[role=tablist][aria-label="Open repositories"][aria-orientation=horizontal]   NEW (scroller; tablist moved here)
        [data-drag=slide|bar NEW] [style=--workspace-drag-pitch]
      div.workspace-tab[role=tab][id][data-repository-name][aria-selected][aria-controls][aria-label][tabindex][draggable]
          modifiers: --active --visible --cloning --missing (16a)
                     --offscreen --dragging --drop-before --drop-after --shift-left --shift-right
                     --entering --closing --settling (NEW)
        span.workspace-tab__glyph[style=--repository-icon-color] > svg.octicon                      NEW wrapper
        button.workspace-tab__close[aria-label="Close <title>"][aria-hidden=true][tabindex=-1]
        span.workspace-tab__label                                                                    NEW
          span.workspace-tab__title
          span.workspace-tab__hint.workspace-tab__hint--branch|--disambiguation                      NEW
        span.workspace-tab__ahead-behind[aria-hidden=true]
        span.workspace-tab__badge[aria-hidden=true]  [--count|--error|--cloning NEW] [--bump-a|--bump-b NEW]
    button.workspace-tab-strip__overflow                                                             NEW (sibling of the tablist)
    div.workspace-tab-drag-preview[aria-hidden=true] > div.workspace-tab-drag-preview__card          NEW
  div.workspace__body
    div.workspace-pane-area
      div.workspace-pane.workspace-pane--active|--inactive[id][data-pane-id][data-repository-name][role=region][aria-label][aria-current]
          [--entering NEW]  (inline width)
        div.workspace-pane-header.workspace-pane-header--active|--inactive  [--compact NEW]
          span.workspace-pane-header__live[data-mode=live|polling|background(NEW)][role=img][aria-label][title]
          span.workspace-pane-header__glyph[style=--repository-icon-color] > svg.octicon             NEW
          span.workspace-pane-header__title
          div.workspace-pane-header__controls   (active, repository present)  > upstream toolbar buttons
          span.workspace-pane-header__summary   (inactive; active when missing or cloning)
            span.workspace-pane-header__badge[role=img][aria-label]  [--bump-a|--bump-b]             NEW
          button.workspace-pane-header__hidden                                                       NEW
          button.workspace-pane-header__close[aria-label="Close pane"]
        div.workspace-pane__body                                                                     NEW
          #repository | #missing-repository-view | #cloning-repository-view
      div.workspace-pane-divider[role=separator][aria-orientation=vertical][tabindex=0][aria-valuenow]...  [--dragging NEW]
      div.workspace-pane ...   (panes and dividers interleaved)
    div.workspace__split-ghost[aria-hidden=true]  (only while the zone is --over)                    NEW
    div.workspace__split-zone[aria-hidden=true]  [--over NEW] [--refused NEW] [data-reason=panes|width NEW, refused only]
      div.workspace__split-zone-pill > svg.octicon + span                                            NEW
```

With one pane (2+ tabs), `.workspace__body` holds the upstream `#repository` directly, with no pane area.

### 10.2 Classes, state modifiers and the tokens they consume

| Class | State modifiers | Tokens |
|---|---|---|
| `.workspace` | `--resizing` (cursor rules), `--dragging-tab` (set while a tab drag runs: the split zone renders and tab tooltips are disabled), `--drag-outside` (reserved, no rules) | none of its own |
| `.workspace-tab-strip` | `[data-overflow]` | `--workspace-tab-strip-height`, `--workspace-chrome-background`, `--workspace-chrome-bottom-line` |
| `.workspace-tab-strip__tabs` | `[data-drag]` | `--workspace-tab-gap`, `--workspace-strip-padding-block`, `--workspace-strip-padding-inline`, `--workspace-strip-overflow-fade`, `--workspace-drag-pitch` (inline), `--workspace-duration-reorder` |
| `.workspace-tab-strip__overflow` | `:hover`, `:active`, `:focus-visible` | `--workspace-control-height`, `--workspace-control-radius`, `--workspace-space-2`, `--workspace-space-5`, `--workspace-hover-overlay`, `--workspace-pressed-overlay`, `--workspace-text-secondary-color`, `--workspace-duration-hover`, focus-ring tokens |
| `.workspace-tab` (`[data-repository-name]`) | `--active`, `--visible`, `--offscreen`, `--cloning`, `--missing`, `--dragging`, `--drop-before`, `--drop-after`, `--shift-left`, `--shift-right`, `--entering`, `--closing`, `--settling`, `:hover`, `:active`, `:focus-visible`; `#desktop-app-chrome.blurred` ancestor | `--workspace-tab-height`, `--workspace-tab-min-width`, `--workspace-tab-max-width`, `--workspace-tab-radius`, `--workspace-tab-padding-inline`, `--workspace-tab-inner-gap`, `--workspace-tab-font-size`, `--workspace-tab-font-weight`, `--workspace-tab-line-height`, `--workspace-card-background`, `--workspace-card-shadow`, `--workspace-card-shadow-blurred`, `--workspace-tab-shadow-flat`, `--workspace-tab-outline-width`, `--workspace-border-strong-color`, `--workspace-hover-overlay`, `--workspace-pressed-overlay`, `--workspace-text-color`, `--workspace-text-secondary-color`, `--workspace-accent`, `--workspace-tab-focus-layer`, `--workspace-tab-indicator-layer`, `--workspace-drag-slots` (inline), focus-ring and motion tokens |
| `.workspace-tab__glyph` | (by tab state) | `--workspace-glyph-size`, `--repository-icon-color` (inline, Plus), `--workspace-text-secondary-color` |
| `.workspace-tab__close` | `:hover`, `:active` | `--workspace-close-size`, `--workspace-control-radius`, `--workspace-space-1`, `--workspace-space-2`, overlays, text tokens |
| `.workspace-tab__label` / `__title` / `__hint` | `__hint--branch`, `__hint--disambiguation` | `--workspace-fade-width`, `--workspace-tab-font-size`, `--workspace-tab-line-height`, `--workspace-meta-font-size`, `--workspace-space-3`, text tokens |
| `.workspace-tab__ahead-behind` | | `--workspace-meta-font-size`, `--workspace-space-1`, `--workspace-space-2`, `--workspace-text-secondary-color` |
| `.workspace-tab__badge` | `--count`, `--error`, `--cloning`, `--bump-a`, `--bump-b` | `--workspace-badge-height`, `--workspace-badge-min-width`, `--workspace-badge-padding-inline`, `--workspace-badge-background`, `--workspace-badge-color`, `--workspace-meta-font-size`, `--workspace-dot-size`, `--workspace-error-color`, `--workspace-error-tint`, `--workspace-text-secondary-color`, `--workspace-duration-badge` |
| `.workspace-tab-drag-preview`, `__card` | | `--workspace-drag-preview-padding`, `--workspace-drag-shadow`, `--workspace-card-background`, `--workspace-text-color`, tab geometry and type tokens |
| `.workspace-pane` (`[data-repository-name]`) | `--active`, `--inactive`, `--entering` | `--workspace-pane-min-width`, `--workspace-chrome-background`, `--workspace-duration-pane` |
| `.workspace-pane__body` | | `--background-color` |
| `.workspace-pane-header` | `--active`, `--inactive`, `--compact`, `:hover` (inactive) | `--workspace-pane-header-height`, `--workspace-card-background`, `--workspace-pane-accent-bar`, `--workspace-pane-accent-bar-blurred`, `--workspace-pane-accent-bar-none`, `--workspace-chrome-bottom-line`, `--workspace-hover-overlay`, `--workspace-space-3`, `--workspace-space-5`, `--workspace-duration-crossfade` |
| `.workspace-pane-header__glyph` | (by header state) | `--workspace-glyph-size`, `--repository-icon-color` (inline), `--workspace-text-secondary-color`, `--workspace-space-3` |
| `.workspace-pane-header__title` | (by header state) | `--workspace-header-title-weight-active`, `--workspace-header-title-weight-inactive`, `--workspace-fade-width`, `--workspace-tab-font-size`, `--workspace-tab-line-height`, text tokens |
| `.workspace-pane-header__controls` | `--compact` ancestor | re-scopes the `--toolbar-*` variables (4.2); `--workspace-control-height`, `--workspace-control-radius`, `--workspace-glyph-size`, `--workspace-close-size`, `--workspace-space-2`, `--workspace-space-4`, `--workspace-badge-color`, focus-ring tokens |
| `.pr-badge .ci-status-*` (inside `.workspace-pane-header__controls .toolbar-dropdown`) | `-pending`, `-failure`, `-timed-out`, `-action-required`, `-success`, `-neutral`, `-cancelled`, `-stale`, `-skipped` (upstream classes) | `--workspace-ci-pending-color`, `--workspace-ci-failure-color`, `--workspace-ci-success-color`, `--workspace-text-secondary-color` |
| `.workspace-pane-header__summary` | | `--workspace-meta-font-size`, `--workspace-space-1`, `--workspace-space-3`, `--workspace-fade-width`, `--workspace-text-secondary-color`, `--workspace-error-color` |
| `.workspace-pane-header__badge` | `--bump-a`, `--bump-b` | the count-badge tokens of `.workspace-tab__badge` |
| `.workspace-pane-header__live` | `[data-mode]` | `--workspace-dot-size`, `--workspace-live-color`, `--workspace-polling-color`, `--workspace-border-strong-color` |
| `.workspace-pane-header__hidden` | `:hover`, `:active`, `:focus-visible` | `--workspace-close-size`, `--workspace-space-4`, `--workspace-badge-background`, `--workspace-badge-color`, `--workspace-meta-font-size`, `--workspace-duration-hover` |
| `.workspace-pane-header__close` | `:hover`, `:active`, `:focus-visible` | `--workspace-close-size`, `--workspace-control-radius`, `--workspace-space-2`, overlays, text tokens, `--workspace-duration-hover` |
| `.workspace-pane-divider` | `:hover`, `--dragging`, `:focus-visible` | `--workspace-divider-hit-width`, `--workspace-divider-line-width`, `--workspace-divider-active-line-width`, `--workspace-divider-grip-width`, `--workspace-divider-grip-height`, `--workspace-border-color`, `--workspace-border-strong-color`, `--workspace-accent`, `--workspace-divider-z-index`, `--workspace-divider-hover-delay`, `--workspace-duration-hover` |
| `.workspace__split-ghost` | | `--workspace-split-zone-idle`, `--workspace-split-zone-idle-solid` (reduced transparency), `--workspace-accent`, `--workspace-space-2`, `--workspace-split-preview-z-index` |
| `.workspace__split-zone` | `--over`, `--refused`, `[data-reason]` | `--workspace-split-zone-width`, `--workspace-split-zone-idle`, `--workspace-split-zone-over`, `--workspace-split-zone-refused`, `--workspace-split-zone-idle-solid`, `--workspace-split-zone-over-solid` and `--workspace-split-zone-refused-solid` (reduced transparency), `--workspace-accent`, `--workspace-error-color`, `--workspace-split-zone-z-index`, `--workspace-duration-zone`, `--workspace-duration-hover`, `--workspace-duration-reduced` |
| `.workspace__split-zone-pill` | | `--workspace-card-background`, `--workspace-card-shadow`, `--workspace-tab-radius`, `--workspace-space-2`, `--workspace-space-4`, `--workspace-accent`, `--workspace-text-color` |
| `#missing-repository-view`, `#cloning-repository-view` (inside `.workspace-pane`) | | `--workspace-space-6` |
| `#repository` (inside `.workspace`) | | none: `border-top: none` and flex sizing (4.1) |

### 10.3 View-model additions (NEW)

Task 21 extends `IWorkspaceTabView` (`app/src/ui/workspace/workspace-view.ts`) with:

- `path: string`;
- `branchName: string | null` and `defaultBranchName: string | null` (from `ILocalRepositoryState`);
- `disambiguation: string | null`, from the pure function of 3.3;
- `paneIndex: number | null` (1-based position of its pane from the left);
- `isOffscreen: boolean`;
- `isEntering: boolean` (section 7);
- the glyph source: the `Repository | CloningRepository` itself, or a precomputed `{ symbol, style }` from `iconForRepository`, `getCustomRepositoryIconProps` and `getRepositoryIconColorStyle`.

`IPaneHeaderProps` gains:

- `paneIndex` and `paneCount`;
- `isCompact: boolean` (`widthPx < PaneHeaderCompactWidthPx`, 704);
- the glyph source, `branchName`, the ahead/behind counts and `changedFiles`, for the summary;
- `hiddenPaneTitles: ReadonlyArray<string>` (non-empty only on the rightmost visible pane);
- `isMissing` and `isCloning`;
- `liveMode` may be `'background'`.

`IPaneProps` gains `isEntering: boolean`.

`IAppState` (`app/src/lib/app-state.ts`) gains `isWorkspaceRestored: boolean`. `AppStore` already keeps a private `workspaceRestored` flag (~872), set at the start of `restoreWorkspace()`. Today `getState()` (~2119) does not expose it; Task 21 adds it there, next to `workspace` (10.4 item 18). Section 7 uses it as the baseline for entering tabs and panes.

### 10.4 Contract changes to fold into the task text

The controller folds these into Tasks 16a, 16b, 17, 18, 19h and 21 before 16a starts (ruling of 3 December). Each item names its task; item 19 lists files that are in no task's file list yet.

1. **Divider name** (16a). The task brief names it `.workspace-divider`; 16a's DOM contract and the e2e tests use `.workspace-pane-divider`. This spec uses `.workspace-pane-divider` and does not define `.workspace-divider`. Never ship both.
2. **Tablist location** (16a). `role="tablist"`, its `aria-label` and `aria-orientation` move from `.workspace-tab-strip` to `.workspace-tab-strip__tabs`, and the overflow button is a sibling of the tablist, not a child. Tests that use `getByRole('tablist')` are unaffected. Any test that reads the role from `.workspace-tab-strip` changes.
3. **Token placement and renames** (16a). Every colour token moves from `:root` to `body` (section 2). `--workspace-pane-active-outline` is retired in favour of `--workspace-accent`, and `--workspace-tab-active-color` is retired outright. `--workspace-tab-background`, `--workspace-tab-hover-background` and `--workspace-divider-color` are replaced as Appendix B lists. Any 16a rule that reads a retired token moves to its replacement.
4. **Divider `aria-valuenow` base** (16a). 16a says "left pane percent" without saying percent of what. This spec defines it as the left pane's share of the two panes next to the divider (9.5), because a divider moves only those two (`resizeAtDivider`). Any 16a test that asserts a window-based percentage needs updating.
5. **Close-button queries** (16a). The close button is `aria-hidden` (9.1), so tests find it by class or `aria-label`, not by role.
6. **Pointer close is delayed by 120ms** (16a). The test `the close button closes without activating` advances fake timers by 120ms before asserting `onClose`.
7. **Compact threshold** (16a). `--compact` is set below 704px, not 600px as ruled earlier; the controller accepted 704 in round 2. The reason is the arithmetic in 4.2: with per-control flex and the new glyph, 600px leaves the branch button 4px of text.
8. **Containers** (16a). `.workspace-pane__body`, `.workspace-pane-header__glyph` and `.workspace-pane-header__badge` are new elements. `PaneHeader` shows the summary instead of `controls` when the active repository is missing or cloning.
9. **Split zone only for tabs shown in no pane** (16b). `onDragStateChange(isDragging: boolean)` becomes `onDragStateChange(draggedTabId: TabId | null)`. The 16b tests `the split zone appears while a tab is dragged` and `dropping on the split zone splits the dragged tab` must drag a tab that is shown in no pane. A new test, `dragging a tab shown in a pane shows no split zone`, covers the rule; it applies to the refused zone too.
10. **Refused zone and far-right placement** (16b, rulings on questions 1 and 2, and round 2). `the split zone is absent when canSplit is false` becomes `the split zone is refused when canSplit is false`. A new test, `the split zone is refused when the window has no room for another pane`, renders two panes in a 1280px container. The zone takes `data-reason="panes"` or `"width"` (5.3). `Workspace` needs the container width it already passes to `computePaneLayout`. A zone drop calls `splitTab(tabId, { placement: 'end' })`. `placement` is a **NEW** reducer option: `'end'` inserts the pane after the last one instead of right of the active one, and, as `splitTab` does today (`workspace-reducers.ts` ~343), the new pane becomes the active pane.
11. **Cmd+Enter in the strip** (16b). The handler calls `preventDefault()` and `stopPropagation()` (9.2), with the unit test of 11.1 item 59.
12. **Single-pointer and keyboard reorder** (16b, 19h). Alt+Left/Right on a tab and the context-menu items Move Tab Left / Move Tab Right, both through `reorderTab` (`workspace-reducers.ts` ~287, `dispatcher.ts` ~486). 16b's `buildTabContextMenu(view, tabCount, { openInNewWindow, close })` (TASKS.md ~615) has no tab index and no move actions. It becomes `buildTabContextMenu(view, index, tabCount, { openInNewWindow, moveLeft, moveRight, close })`: Move Tab Left is enabled when `index > 0`, Move Tab Right when `index < tabCount - 1`. Task 19h's signature (TASKS.md ~1376) takes the same `index`, and `ITabContextMenuActions` gains `moveLeft` and `moveRight`. The 16b test `has Open in New Window and Close Tab` still passes. Task 19h's test `lists Open in New Window, Move to New Window, Move to Window and Close Tab` must include the two Move Tab items and their separators.
13. **Divider context menu** (16a/16b). Six items instead of one (4.6).
14. **Reorder mechanics** (16b). Slide and bar modes, `data-drag`, the shift classes and the drag preview (5.1, 5.4). The 16b test `dragging a tab onto another reorders it` keeps passing through the fallback index.
15. **Foldout clamp** (Task 17). `getFoldoutStyle` in `dropdown.tsx`, with the tests of 4.2.
16. **Theme-switch guard** (Task 21). `body.theme-switching` set in `app-theme.tsx` (8.4).
17. **Repeated ids** (Task 17, already planned). With 2+ panes, each pane renders upstream's `#repository` and `#repository-sidebar`, so those ids repeat. Styles still apply. The one id lookup that matters, `#repository-sidebar button.commit-button` in `onPopupDismissed` (`app.tsx` ~1654), is already assigned to Task 17, which switches it to `queryInActivePane` (TASKS.md ~545 and ~657). Nothing changes in 16a. Task 17's test should open and dismiss a popup with two panes and the second one active, and assert that focus returns to that pane's commit button.
18. **Restore flag** (Task 21, store change). Task 21 adds `IAppState.isWorkspaceRestored`, filled in `getState()` from the store's existing private `workspaceRestored` flag (10.3); today nothing exposes it. The entering rule (section 7) needs it, because the restored workspace arrives in a later render than the first. Its test: a store harness renders before and after `restoreWorkspace()` and the restored tabs are not entering. `app-store.ts` is currently being changed by Task 15b, so this lands after 15b.
19. **Header buttons outside the workspace files** (TypeScript; the controller adds these files to Task 16a):
    - `app/src/ui/toolbar/push-pull-button.tsx`: (a) **NEW** `export const PushPullFoldoutMinWidth = 230`, and `defaultDropdownProps()` (~276) gains `foldoutStyleOverrides: { minWidth: PushPullFoldoutMinWidth }` (4.2, push/pull foldout width). (b) Every main button passes `tooltip`, `<title> · Last fetched <relative time>` or `<title> · Never fetched`, `undefined` while the foldout is open: the `fetchButton` `ToolbarButton` (~676) and the pull, push, force-push and publish-branch `ToolbarDropdown`s (~631, ~710, ~735, ~758). No `ariaLabel` is added (4.2, names and tooltips). Tests: the tooltip strings, `Never fetched`, no `ariaLabel` on the main button, and the foldout's `minWidth` (the clamp test of 4.2 is Task 17's; the accessible-name comparison, checklist 64, is Task 18's).
    - `app/src/ui/toolbar/worktree-dropdown.tsx`: **no change needed**. It already passes the tooltip `Current worktree is <name>` (~189), and with the SCSS of 4.2 its accessible name stays its visually hidden title and description. An `ariaLabel` would not reach its main button anyway (`dropdown.tsx` ~299 forwards it only to a MultiOption arrow).
    - `app/src/ui/toolbar/dropdown.tsx`: no change for this item; Task 17 already edits `getFoldoutStyle` for the clamp.

### 10.5 Wireframes

Legend:

- `[= x =]` raised card (active tab); `[- x -]` 1px outline (shown in another pane); `[: x :]` dashed outline (hidden pane, or the drag slot)
- `[~ x ~]` hover overlay; `[% x %]` pressed overlay
- bare text: a flat background tab
- `(g)` repository glyph, `(x)` close button, `(!)` error pill, `(s)` spinning sync, `(.)` changes dot
- `3` count badge, `^2 v1` ahead/behind
- `====` the accent bar on the active pane header
- `*` live, `o` polling, `.` background dot
- `|` (in the strip) the drop insertion bar; `#` the split zone; `/` the ghost pane
- header controls: `[(w)v]` worktree button (icon and arrow; with its name when not compact, `[(w) wt v]`), `[(b) main v]` branch button, `[(^) 1]` push/pull button (icon and ahead count; `[(^) Push 1]` when not compact), `v` a dropdown arrow
- in summaries, `(b) main` is the branch glyph and name; `[+N]` the hidden-panes chip
- in the split pill, `(sv)` the `split-view` octicon and `(/)` the `circle-slash` octicon

**A. One tab (strip hidden), 1280 x 800, identical to upstream**

```
+----------------------------------------------------------------------------------------------+
| o o o  [Current repository: desktop v][Current worktree v][Current branch: main v][Fetch origin] | toolbar 50
+----------------------------------------------------------------------------------------------+
| Changes | History              |                                                              |
| (upstream repository view)     |                                                              |
+----------------------------------------------------------------------------------------------+
```

**B. Three tabs, one pane, 1280px**

```
+----------------------------------------------------------------------------------------------+
| toolbar 50 (upstream: repository, worktree, branch, push/pull)                                 |
+----------------------------------------------------------------------------------------------+
|  [= (g) desktop            3 =]  (g) api  ^2                  (g) docs                         | strip 36
+----------------------------------------------------------------------------------------------+
| (upstream repository view; no pane header with one pane; no second hairline)                   |
+----------------------------------------------------------------------------------------------+
   tab boxes: x 10-230, 234-454, 458-678 (220px each, 4px gaps)
```

**C. Two panes, 1280px (640 + 640, both compact)**

```
+----------------------------------------------------------------------------------------------+
| toolbar 50: [Current repository: desktop v]                                                    |
+----------------------------------------------------------------------------------------------+
|  [= (g) desktop            3 =]  [- (g) api  ^2              -]  (g) docs                      | strip 36
+===============================================+----------------------------------------------+
| * (g) desktop [(w)v][(b) main v][(^) 1]    (x)| * (g) api  (b) main ^2  3                 (x)| headers 36
+-----------------------------------------------+----------------------------------------------+
| pane 1 (active), 640px                        | pane 2, 640px                                |
|                                               |                                              |
+-----------------------------------------------+----------------------------------------------+
                                                ^ divider: 1px line at x 640, 8px grab area 636-644
```

**D. Three panes, 1440px (480 + 480 + 480, all compact)**

```
+-------------------------------------------------------------------------------------------------------------+
| toolbar 50: [Current repository: api v]                                                                       |
+-------------------------------------------------------------------------------------------------------------+
|  [- (g) desktop  3 -]  [= (g) api  ^2 =]  [- (g) docs -]  (g) web                                            | strip 36
+-----------------------------------+====================================+------------------------------------+
| * (g) desktop  (b) main  3   (x)  | o (g) api[(w)v][(b)main v][(^)2](x)| * (g) docs  (b) main            (x)| headers 36
+-----------------------------------+------------------------------------+------------------------------------+
| 480                               | 480 (active)                       | 480                                |
+-----------------------------------+------------------------------------+------------------------------------+
   below 704px a header shows worktree and push/pull as icons only (4.2)
```

**E. Three panes, window 1439px: pane 3 hidden**

```
+-------------------------------------------------------------------------------------------------------------+
|  [= (g) desktop  3 =]  [- (g) api  ^2 -]  [: (g) docs :]  (g) web                                            | strip 36
+====================================================+--------------------------------------------------------+
| * (g) desktop [(w) wt v][(b) main v][(^) Push 1](x)| * (g) api  (b) main ^2                     [+1] (x)    |
+----------------------------------------------------+--------------------------------------------------------+
| pane 1, 720px                                      | pane 2, 719px                                          |
+----------------------------------------------------+--------------------------------------------------------+
   "+1" tooltip: "1 pane hidden: docs. Widen the window to show it."   The docs tab has a dashed outline.
```

**F. Tab strip states (each row is one tab)**

```
default / background      (g) web
hover                    [~ (x) web           ~]   hover overlay; close replaces the glyph
pressed                  [% (g) web           %]   pressed overlay; glyph back
active                   [= (g) desktop     3 =]   card + ring + shadow
active, window not key   [= (g) desktop     3 =]   card + ring only; pane bar grey
shown in another pane    [- (g) api  ^2       -]   1px outline (secondary colour under the pointer)
in a hidden pane         [: (g) docs          :]   dashed outline
drag source              [:                   :]   empty dashed slot at the landing position
drop target (reduced motion, moving ->)  [- (g) api -]|  2 x 20 accent bar after the target
has changes               (g) web            12    badge (99+ from 100)
has changes, narrow tab   (g) web     (.)          8px dot under 160px
missing                   (g) old-repo       (!)   error pill; no ahead/behind
cloning                   (g) new-repo       (s)   spinning sync
keyboard focus          {[= (g) desktop     3 =]}  2px accent ring, 1px outside
```

**G. Overflow (12 tabs at 1280px)**

```
+----------------------------------------------------------------------------------------------+
| <fade (g) ci   (g) api   [= (g) desktop 3 =]   (g) docs   (g) web   (g) site  fade>  [v]    |
+----------------------------------------------------------------------------------------------+
   tabs at 120px (counts shown as dots), data-overflow="both", 24px fades, [v] = all-open-repositories menu
```

**H. Dragging "api" (shown in no pane) to split, one pane open, 1280px**

```
+----------------------------------------------------------------------------------------------+
|  [= (g) desktop 3 =]  [:              :]  (g) docs   (g) web                                 | strip 36
+----------------------------------------------////////////////////////////////////############+
| (upstream repository view of desktop;        / ghost: where the new pane        /#          #|
| one pane, so no pane header)                 / will go, the right half,         /# .------. #|
|                                              / 640px (x 640 to 1280)            /# | (sv) | #|
|                                              /                                  /# |Split | #|
|                                              /                                  /# '------' #|
|                                              /                                  /#          #|
+----------------------------------------------////////////////////////////////////############+
   zone 64px, over state. n = 1 and floor(1280 / 480) = 2 >= n + 1, so the new pane fits. A drop inserts it
   at the far right: the ghost starts at x = 1280 - 640 = 640 (= round(1280 x 1 / 2)) with a 4px accent
   edge. The api tab's slot stays dashed.
```

**I. Reorder in slide mode: "api" dragged two slots right**

```
before:   [= (g) desktop =]  (g) api   (g) docs   (g) web
during:   [= (g) desktop =]  (g) docs   (g) web   [:        :]     docs and web slid left one pitch;
                                                                    the dashed slot is where api lands
after:    [= (g) desktop =]  (g) docs   (g) web   (g) api           drop: the new order, nothing jumps
```


**J. Dragging "web" (shown in no pane) with two panes open, 1280px: no room for a third**

```
+----------------------------------------------------------------------------------------------+
|  [= (g) desktop 3 =]  [- (g) api  ^2 -]  (g) docs   [:          :]                           | strip 36
+===============================================+----------------------------------############+
| * (g) desktop [(w)v][(b) main v][(^) 1]    (x)| * (g) api  (b) main ^2  3        #          #| headers 36
+-----------------------------------------------+----------------------------------# .------. #|
| pane 1 (active), 640px                        | pane 2, 640px                    # | (/)  | #|
|                                               |                                  # |Window| #|
|                                               |                                  # | too  | #|
|                                               |                                  # |narrow| #|
|                                               |                                  # '------' #|
+-----------------------------------------------+----------------------------------############+
   refused zone, data-reason="width": floor(1280 / 480) = 2 < n + 1 = 3, so pane 3 would be hidden at once.
   No ghost; the OS shows its no-drop cursor. (/) = circle-slash in the error colour; the label wraps to
   three lines in the 56px pill. At 1440px the same drag shows the ghost of 5.2 instead.
```
---

## 11. Component checklist for Task 21

Each item can be checked by a unit test, a computed-style assertion in a component test, or a named screenshot (11.2). Items marked 16a, 16b or 17 belong to those tasks' tests (10.4).

### 11.1 Checklist

**Tokens and themes**

1. `app/styles/ui/_workspace.scss` defines geometry, spacing, typography, z-index and motion tokens on `:root`, and every colour, overlay and shadow token on `body` (section 2). The 16a token block is gone.
2. A `body.theme-dark` block overrides exactly the seventeen tokens listed in 2.10.
3. Colour literals in `_workspace.scss` are limited to: the light and dark values of the three `-solid` tokens, each with a formula comment; the Sass palette references inside `#{}` (`$gray-600`, `$red-200`, `$red-300`, `$red-400`, `$red-500`, `$red-600`, `$yellow-700`, `$yellow-900`, `$green-400`, `$green-700`, `$black`, `$white`, `$blue-500`, `$blue-400`); and the alpha keywords `#000` and `transparent` inside `mask-image` gradients, plus `transparent` as a fill or a shadow colour (including the unused slots of the three-slot tab shadows, 2.5).
4. Derived tokens resolve per theme. In dark, `getComputedStyle(document.querySelector('.workspace')).getPropertyValue('--workspace-card-background')` is `#24292e` and `--workspace-badge-color` is `#f6f8fa`; in light they are `#ffffff` and `#24292e`. These fail if the tokens sit on `:root`.
5. The `prefers-contrast: more` block comes after the theme blocks, uses `body, body.theme-dark` for shared values, and sets exactly the values of 8.3. There is no `forced-colors` block.
6. `@starting-style`, `@container` and `@keyframes` blocks are at the top level, or directly inside a top-level `@media` (section 7). The compiled CSS contains no `$` (every Sass value in a custom property is inside `#{}`).
7. Every `--workspace-*` token declared in `_workspace.scss` is read by at least one rule: each name occurs at least twice in the file, or once there and once as an inline style named in 10.2 (`--workspace-drag-pitch`, `--workspace-drag-slots`).

**Containers**

8. `.workspace`, `.workspace__body`, `.workspace-pane-area`, `.workspace-pane` and `.workspace-pane__body` have the computed `display`, `flex` and `min-height` of 4.1. `#repository` inside `.workspace` has `border-top-width: 0`, so exactly one 1px line separates the strip (or a pane header) from the content (screenshot 02, checked at 200%).

**Tab strip**

9. With one tab, no element matching `.workspace` exists. The existing app-launch e2e passes unchanged.
10. The strip is 36px tall. Each tab is 28px tall, the first tab starts 10px from the strip's left edge, and gaps are 4px.
11. At 1280px: 3 tabs are 220px each; 8 tabs are equal and between 120 and 220px (within 1px); 12 tabs set `data-overflow` to something other than `none` and show `.workspace-tab-strip__overflow`.
12. No workspace element uses `text-overflow: ellipsis` (header controls excepted, since they are upstream components). `.workspace-tab__label` has the 16px `mask-image`.
13. At rest, `.workspace-tab__close` is not visible. On hover it is visible and the glyph is `visibility: hidden`. The title's left edge does not move between rest and hover.
14. `.workspace-tab__close` is 24 x 24 with `aria-hidden="true"`, `tabindex="-1"` and `aria-label="Close <title>"`. Clicking it closes without activating (after 120ms; 16a test with fake timers), and a middle click on the tab closes it.
15. Each row of the state table (3.4) yields its fill, edge and title colour, asserted by computed style for `--active`, `--visible`, `--offscreen`, `--dragging`, `--missing` and `--cloning`. On `:hover` and `:active`, a `--visible` tab's outline and an `--offscreen` tab's dashed border use `--workspace-text-secondary-color`.
16. Under `#desktop-app-chrome.blurred`, the active tab's `box-shadow` equals `--workspace-card-shadow-blurred`, and the active header's equals `--workspace-pane-accent-bar-blurred` plus the bottom line.
17. The count badge is absent at 0, shows `7` for 7 and `99+` for 100, uses `tabular-nums` and is 16px tall. A missing tab shows `.workspace-tab__badge--error` with an `alert` icon; a cloning tab shows `--cloning` with a spinning `sync`. The tab's `aria-label` carries the exact count.
18. Container thresholds: at a tab width of 200px the branch hint shows, and at 199px it is hidden. At 160px the ahead/behind and the full count badge show; at 159px the ahead/behind is hidden and the count badge is an 8px dot (the error pill stays 16px). Two open repositories with the same title both show a disambiguation hint at 120px.
19. Hint rules, as unit tests of the pure function: the two disambiguation examples of 3.3; the branch hint with `defaultBranchName` null for `main`, `master` and `feature`; no hint when `branchName` is null.
20. A Desktop Plus-coloured repository's `.workspace-tab__glyph` carries the inline `--repository-icon-color`, and its computed `color` equals it. Without a Plus colour it is the secondary colour.
21. Tooltip content matches 3.7, as a unit test of the content builder for active, visible, offscreen, background, missing and cloning tabs. No tooltip opens while `.workspace--dragging-tab` is set.
22. `data-overflow` updates on scroll. A vertical wheel scrolls the strip horizontally. Activating a tab outside the viewport brings it fully into view, at least 24px from the edge. The overflow button is not a descendant of `[role=tablist]`.
23. Close streak: after a close-button close with compressed tabs, the other tabs keep their widths until `mouseleave` on the strip.
24. Drag auto-scroll: with a local drag held within 24px of a faded edge, the strip scrolls 4px per animation frame toward it, and stops on `dragend`.

**Panes and headers**

25. With one pane there is no `.workspace-pane-header`, and the toolbar is upstream's.
26. With 2+ panes the toolbar holds only the repository dropdown, and the DOM holds exactly one worktree, one branch and one push/pull button, all inside `.workspace-pane-header--active`.
27. Every header is 36px tall, and all pane bodies start at the same y.
28. The active header has the card background, a 2px accent bar, the glyph and a 600-weight title. Inactive headers have a transparent background over the chrome fill, `--workspace-pane-accent-bar-none`, the glyph, a 400-weight title and a summary with branch, ahead/behind and the count badge.
29. In a greyscale screenshot of D, the active pane is identifiable without colour (checked by hand).
30. Header controls are 28px tall and `.description` is not visible. The worktree and push/pull `Resizable`s are at most 160px wide, and the branch one at most 240px, taking the remaining space. A pane gets `--compact` exactly when its width is under 704px; then the worktree button is 52px wide (its `button` has `border-right-style: none`) and its `.text` is visually hidden: 1px wide, `clip-path: inset(50%)`, never `display: none`. `.description` is visually hidden the same way at every width.
31. Header badges (both themes): `.pr-badge` has the card background, and `.ahead-behind` has `--workspace-badge-background` with `--workspace-badge-color` text.
32. A keyboard-focused header button shows a 2px accent outline at `outline-offset: -2px`, which beats upstream's `-4px` rule.
33. Foldout clamp (Task 17): the four cases of 4.2 (branch and worktree foldouts, two panes at a 960px window and three panes at 1440px) end at 952 and 1432; the toolbar case keeps `marginLeft === rect.left`.
34. The live dot's shape follows `data-mode` (live, polling, background). Strings follow 4.4. Its computed `animation-name` is `none`.
35. A missing repository in a 480px pane shows `#missing-repository-view` with no horizontal overflow and its top below the header. If that pane is active, its header shows the missing summary instead of the controls.
36. At rest, none of `transform`, `filter`, `backdrop-filter`, `perspective`, `isolation: isolate`, `will-change: transform`, a `contain` other than `none` or a `container-type` other than `normal` is computed on `.workspace-pane`, `.workspace-pane__body`, `.workspace-pane-header`, `.workspace-pane-header__controls` or any of their ancestors. A branch foldout opened from a pane header is taller than the header and paints above the next pane. In the rightmost pane of three at 1440px, an `@` mention in the commit summary opens the autocompletion popup unclipped by the pane's `overflow: hidden`.

**Divider**

37. The divider's computed width is 8px, its `left` is a whole number, and the line sits at x 4 within it.
38. Hover shows the grip after 100ms. A drag adds `.workspace--resizing` and `--dragging`, and writes the store once on release (16a).
39. Keyboard: arrows move 16px, Shift+arrows 64px, Home/End take a neighbour to 480px, Enter equalises. Double-click equalises. The context menu has the six items of 4.6, each enabled by its rule: at 1440px with three panes, both Two Thirds items are disabled.
40. `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-valuetext` and `aria-label` follow 9.5.
41. The divider paints above sticky list headers inside a pane (z-index 12).

**Narrow window**

42. At 1439px with three panes: two panes are visible at [720, 719], neither compact; `+1` appears in pane 2's header; the docs tab is `--offscreen`; the chip menu holds `Close docs Pane`; the live region announces `docs pane hidden, the window is too narrow` after 1000ms of stable width.

**Drag and drop**

43. Slide mode (16b): with layout, dragging the first tab (index 0) over the third slot (index 2) puts `--shift-left` on the second and third tabs and `--workspace-drag-slots: 2` on the source; the drop calls `onReorder(id, 2)`, and the `dragend` that follows leaves `--dragging` and the shift classes in place until the reordered render. Without layout (jsdom), a drop on the third tab calls `onReorder(id, 2)`. After the drop, the render with the new order has no shift class and no `data-drag`. After a cancel, the shift classes go at once and `data-drag` 160ms later.
44. Bar mode, under reduced motion: no tab gets a shift class, and the target shows `--drop-before` or `--drop-after` by drag direction.
45. Drag preview: `setDragImage` is called with `.workspace-tab-drag-preview` and an offset of the pointer position + 16. The preview card has the card background and `--workspace-drag-shadow`, and holds no close button.
46. The split zone exists only while a tab shown in no pane is dragged; dragging an active, visible or offscreen tab shows none. It is ready only when `canSplit` is true and `floor(W / 480) >= n + 1` (one pane at 1280px; two panes at 1440px). Then its `dragover` is `defaultPrevented`, and `--over` adds the tint, the blur and the 2px edge and renders `.workspace__split-ghost` with `left` = W minus the new pane's width from `computePaneLayout` (640 for one pane at 1280px, 960 for two at 1440px). A drop calls `splitTab(tabId, { placement: 'end' })`, and the new pane is visible and active.
47. At three panes the refused zone renders with `data-reason="panes"` and `3 panes max`; with two panes at 1280px (and at 1439px) it renders with `data-reason="width"` and `Window too narrow`. Same eligibility; its `dragover` is not `defaultPrevented`; there is never a ghost.
48. `.workspace--drag-outside` is set when a local drag leaves the window and cleared on re-entry. No style rule references it.

**Motion**

49. Only a tab added after the baseline (the first render with `isWorkspaceRestored === true`, section 7) gets `--entering` (opacity 0 and scale 0.96 to rest, 160ms). Tabs restored at launch, and tabs opened while the app was loading, have none. Under reduced motion only the opacity changes, over 100ms.
50. Only a pane created by a split after the baseline gets `--entering` (opacity only, 200ms). Panes restored at launch, and a pane shown again after the window widens, do not.
51. Tab activation cross-fades `background-color` and `box-shadow` over 100ms, and `:active` makes pressing instant. Every tab state's computed `box-shadow` has three shadows with the inset pattern (no, no, yes), in light, dark and increased contrast, so default to active, visible to active and visible to hover all interpolate. The pane header cross-fades over 120ms, and its active and inactive `box-shadow` lists have the same number of shadows. Verify in Chromium (Task 21, a screen recording at 0.25x of a click from a visible tab to the active card): the outline fades rather than snapping.
52. A pointer close adds `--closing`, fades over 120ms, then calls `onClose`; the following tabs get `--settling` and glide from their old offset over 160ms. Keyboard and menu closes are instant. Under reduced motion the settle is instant.
53. A count change on a rendered tab toggles `--bump-a` / `--bump-b`. A tab's first render does not bump, and under reduced motion `animation-name` is `none`.
54. With `body.theme-switching`, the computed `transition-duration` of `.workspace-tab` and `.workspace-pane-header` is `0s`; the class is gone two frames after the switch.
55. Under reduced motion, the cloning icon's `animation-name` is `none`.

**Accessibility**

56. Roles, attributes and strings match 9.1 and 9.5 exactly, as unit tests with literal strings. `role="tablist"` is on `.workspace-tab-strip__tabs`, and panes are `role="region"`.
57. The new keys of 9.2 work: Home/End, Cmd+Enter, Alt+Left/Right, Delete and Backspace (both `event.key` values) and Shift+F10 in the strip, and the divider keys. Alt+Right on the last tab and Alt+Left on the first do nothing.
58. The tab context menu reads `Open in New Window`, separator, `Move Tab Left`, `Move Tab Right`, separator, `Close Tab`; Move Tab Left is disabled on the first tab and Move Tab Right on the last.
59. **Cmd+Enter in the strip does not commit** (16b). Render the strip with focus on a tab, and add a `window` `keydown` listener that mimics `CommitMessage.onKeyDown` (`if (e.defaultPrevented) return; commit()`). Press Meta+Enter: `onSplit` is called, `commit` is not, and the event is `defaultPrevented`. Task 18 adds the end-to-end form: with a filled commit summary in the active pane, Cmd+Enter on a focused tab adds no commit.
60. Every focusable workspace element shows a 2px solid accent outline on keyboard focus (1px outside, or 2px inside on header buttons), none on pointer focus, and the strip's scroller never clips it.
61. `contrast.py` reports no FAIL except rows marked `[rejected]`, and computed colours in both themes match 8.1.
62. Target sizes match 9.6.

**Added in review round 2**

63. CI glyph in the header's PR badge, both themes: for `.ci-status-pending`, `-failure`, `-success` and `-neutral` inside `.workspace-pane-header__controls .pr-badge`, the computed `color` is the token of 2.2 (`#735c0f`, `#cb2431`, `#176f2c`, `#586069` light; `#dbab09`, `#f97583`, `#34d058`, `#959da5` dark), also with the branch foldout open (`.toolbar-dropdown.open`), and `#fdaeb7` for dark failure with increased contrast. In the single-pane toolbar the upstream colours are unchanged. Appendix A's CI rows all pass.
64. Accessible names (Task 18, in the running app, because 16a's jsdom tests load no stylesheet and could not tell `display: none` from visually hidden): with a repository that is ahead and has been fetched, the computed accessible name of the worktree, branch and push/pull buttons in a 480px compact header equals the name of the same buttons in a 1280px single-pane toolbar (title, description and ahead/behind text). `.text` and `.description` are never `display: none` in a header.
65. Push/pull tooltip (16a): `Pull origin · Last fetched <relative time>`, `Push origin · Never fetched` and so on, and no tooltip while the foldout is open. The worktree tooltip is upstream's `Current worktree is <name>`.
66. Push/pull foldout (16a and 17): the push/pull foldout's computed width is 230px in a 480px header, and with two panes at 960px (pane 2 active) and three panes at 1440px (pane 3 active) it ends at 952 and 1432. Its items do not wrap more than they do in the 230px toolbar foldout.
67. Entering latch: a tab added after the baseline keeps `--entering` for 160ms even when a store update re-renders it within that time (render, emit, then advance fake timers by 159ms and by 1ms); a pane the same with 200ms.
68. Test environment: the strip renders, drags and computes `data-overflow` in jsdom with no `matchMedia` and no `ResizeObserver` defined (no throw; slide mode); with `window.matchMedia` stubbed to match reduced motion, a drag uses bar mode.
69. A dragend after a handled drop does not remove `--dragging` or the shift classes before the reordered `tabs` arrive; if the order does not change, the 500ms fallback removes `--dragging`, the offset and the shift classes; a drop at the source's own index clears everything at once with no `onReorder`; a dragend after Escape removes them at once.

### 11.2 Screenshots (each in light and dark: 36 files)

Name them `NN-slug-light.png` and `NN-slug-dark.png`.

| # | Slug | Window | Content |
|---|---|---|---|
| 01 | `one-tab` | 1280 x 800 | wireframe A (must match upstream) |
| 02 | `three-tabs-one-pane` | 1280 x 800 | wireframe B (one hairline under the strip) |
| 03 | `strip-states` | 1440 x 800 | one strip holding active, visible, offscreen, background, hover, missing (error pill), cloning, badge `3`, badge `99+`, and keyboard focus on a background tab |
| 04 | `window-blurred` | 1280 x 800 | wireframe C with another app focused |
| 05 | `two-panes` | 1280 x 800 | wireframe C |
| 06 | `three-panes` | 1440 x 900 | wireframe D |
| 07 | `narrow-hidden-pane` | 1439 x 900 | wireframe E, chip tooltip open |
| 08 | `divider-hover` | 1280 x 800 | grip visible |
| 09 | `divider-keyboard-focus` | 1280 x 800 | 2px accent line |
| 10 | `reorder-drag` | 1280 x 800 | wireframe I mid-drag: tabs slid aside, dashed slot |
| 11 | `split-drag-over` | 1280 x 800 | wireframe H: one pane, the ghost on the right half |
| 12 | `three-pane-drag` | 1440 x 900 | dragging a background tab at three panes: the refused zone |
| 13 | `overflow` | 1280 x 800 | wireframe G (narrow tabs with dots) |
| 14 | `missing-in-pane` | 1440 x 900 | a missing repository in a 480px pane |
| 15 | `header-480-branch-open` | 1440 x 900 | rightmost pane active, branch foldout open, its right edge 8px inside the window |
| 16 | `increased-contrast` | 1440 x 900 | screenshot 06 with macOS Increase contrast on, one tab missing |
| 17 | `reduced-transparency` | 1280 x 800 | screenshot 11 with macOS Reduce transparency on |
| 18 | `split-too-narrow` | 1280 x 800 | wireframe J: two panes, the zone refused with `Window too narrow`, no ghost |

---

## 12. Questions for the owner

Seven questions. The controller ruled on six of them on 3 December so the build can proceed; the owner confirms or overturns them in the Phase 4 visual review. Question 4 is new in this revision. The earlier question about the close button's place is now a decision (9.1).

1. **Where does a drag to the right edge put the new pane?** Ruled: at the far right (`placement: 'end'`), shown by the ghost pane (5.2), and only when the new pane fits the window; otherwise the zone is refused with `Window too narrow` (round 2 ruling, 4.7). Cmd+\ and Cmd+click keep "right of the active pane". **Recommended:** keep the ruling. The zone sits at the far right, so that is where people expect the pane.
2. **Show a refused zone at three panes?** Ruled: yes, the red "3 panes max" zone of 5.3; round 2 adds the same zone with `Window too narrow` when a new pane would be hidden. **Recommended:** keep. It explains the limit at the moment someone hits it.
3. **Drag repository-list rows to split?** Ruled: not in v1; Cmd+click covers it. This narrows the owner's earlier answer ("Cmd+click or drag to the right edge = split"): tab drags to the edge are built, row drags are not. **Recommended:** keep for v1. The repository list is a foldout over a full-window overlay, so a row drag must hide the foldout mid-drag without unmounting it (5.6), which is fragile.
4. **Chrome height with panes: 122px or 114px?** With 2+ panes, the chrome above the content is the toolbar (50) + the strip (36) + a pane header (36) = 122px; with one pane it is 86px. A 32px strip and 32px headers would give 114px. Tabs and controls would stay 28px, leaving 2px above and below instead of 4px. The focus ring (3px outside a tab) would then have to turn inset, the active card's shadow would be clipped at the strip's edge, and header buttons would sit 2px from the accent bar. On an 800px-tall window the content area grows from 678px to 686px (1.2%). **Recommended:** keep 36px. The 4px moat is what makes the active card read as raised, and 8px is a small gain. Look again after Task 21's screenshots.
5. **Compact controls in the pane header?** Ruled: yes. The header hides upstream's second lines ("Current branch", "Last fetched 2 minutes ago"), and below a threshold shows only icons for worktree and push/pull. This revision moves the threshold from 600px to 704px (4.2, 10.4 item 7). **Recommended:** yes, at 704px (accepted by the controller in round 2). The hidden labels stay in the accessible names (visually hidden), the worktree and branch tooltips already carry them, push/pull gains a tooltip (4.2), and the 36px header stays one row down to the 480px minimum.
6. **Hint text in tabs?** Ruled: a disambiguation folder for repositories with the same name (always), and the branch name when it is not the default branch (only on tabs at least 200px wide). **Recommended:** keep both. Fork has shipped the disambiguation since 2.58, and the branch hint costs nothing on narrow tabs because it hides.
7. **The brighter dark accent: workspace only, or app-wide?** Ruled: workspace only now, with an app-wide follow-up. The app's dark `--focus-color` (`#0366d6`) is 2.99:1 on the dark toolbar-coloured surfaces, below the 3:1 WCAG requires for focus indicators; the workspace uses `#2e8fff` (5.01). **Recommended:** keep, so this task does not restyle upstream screens.

---

## Appendix A. Contrast ratios

Computed by `docs/pro-max/design/contrast.py` (WCAG 2.x relative luminance); run `python3 -I docs/pro-max/design/contrast.py` from the repository root. "Needs" is 4.5 for text and 3.0 for non-text indicators. Rows marked `[rejected]` document an option this spec does not use; they are why the chosen value differs from the obvious one, and they are expected to fail. Rows marked `[alternative, not used]` pass but were not chosen. Overlays are composited over the surface named. "HC" is increased contrast (`prefers-contrast: more`, 8.3), with 12% hover and 16% pressed overlays.

| Pair | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|
| Light: background-tab title (text-secondary) on strip [alternative, not used: 4.52 passes on the strip but fails on hover] | `#6a737d` | `#f6f8fa` | 4.52 | 4.5 | pass |
| Light: background-tab title (text-secondary) on hover [rejected] | `#6a737d` | `#e9ebed` | 4.03 | 4.5 | FAIL |
| Light: background-tab title (gray-600) on strip | `#586069` | `#f6f8fa` | 5.99 | 4.5 | pass |
| Light: background-tab title (gray-600) on hover | `#586069` | `#e9ebed` | 5.34 | 4.5 | pass |
| Light: active/visible title (text) on card | `#24292e` | `#ffffff` | 14.67 | 4.5 | pass |
| Light: visible-tab title (text) on strip | `#24292e` | `#f6f8fa` | 13.78 | 4.5 | pass |
| Light: badge text on badge bg | `#24292e` | `#e1e4e8` | 11.50 | 4.5 | pass |
| Light: ahead/behind (gray-600) on strip | `#586069` | `#f6f8fa` | 5.99 | 4.5 | pass |
| Light: ahead/behind (gray-600) on card | `#586069` | `#ffffff` | 6.38 | 4.5 | pass |
| Light: branch hint (gray-600) on card | `#586069` | `#ffffff` | 6.38 | 4.5 | pass |
| Light: focus ring on strip | `#0366d6` | `#f6f8fa` | 5.09 | 3.0 | pass |
| Light: focus ring on card | `#0366d6` | `#ffffff` | 5.42 | 3.0 | pass |
| Light: pane accent bar on active header (card) | `#0366d6` | `#ffffff` | 5.42 | 3.0 | pass |
| Light: visible-tab ring (border-contrast) on strip | `#879099` | `#f6f8fa` | 3.04 | 3.0 | pass |
| Light: divider hover (border-contrast) on card | `#879099` | `#ffffff` | 3.24 | 3.0 | pass |
| Light: live dot (color-new) on card | `#22863a` | `#ffffff` | 4.63 | 3.0 | pass |
| Light: live dot (color-new) on inactive header | `#22863a` | `#f6f8fa` | 4.35 | 3.0 | pass |
| Light: polling ring (text-secondary) on inactive header | `#6a737d` | `#f6f8fa` | 4.52 | 3.0 | pass |
| Light: inactive header summary (gray-600) on inactive header | `#586069` | `#f6f8fa` | 5.99 | 4.5 | pass |
| Light: inactive header title (text) on inactive header | `#24292e` | `#f6f8fa` | 13.78 | 4.5 | pass |
| Light: blurred accent (box-selected-border) on card [rejected] | `#959da5` | `#ffffff` | 2.75 | 3.0 | FAIL |
| Light: blurred accent (border-contrast, chosen) on card | `#879099` | `#ffffff` | 3.24 | 3.0 | pass |
| Light: text on split-zone over tint (solid fallback; the label itself sits on the pill) | `#24292e` | `#e1edfa` | 12.36 | 4.5 | pass |
| Dark: background-tab title (text-secondary) on strip | `#959da5` | `#1d2125` | 5.90 | 4.5 | pass |
| Dark: background-tab title (text-secondary) on hover | `#959da5` | `#2b2e32` | 4.97 | 4.5 | pass |
| Dark: active/visible title (text) on card | `#f6f8fa` | `#24292e` | 13.78 | 4.5 | pass |
| Dark: visible-tab title (text) on strip | `#f6f8fa` | `#1d2125` | 15.21 | 4.5 | pass |
| Dark: badge text on badge bg | `#f6f8fa` | `#444d56` | 8.08 | 4.5 | pass |
| Dark: ahead/behind (text-secondary) on card | `#959da5` | `#24292e` | 5.34 | 4.5 | pass |
| Dark: focus ring (focus-color) on strip [rejected] | `#0366d6` | `#1d2125` | 2.99 | 3.0 | FAIL |
| Dark: focus ring (link-button #2e8fff) on strip | `#2e8fff` | `#1d2125` | 5.01 | 3.0 | pass |
| Dark: focus ring (link-button #2e8fff) on card | `#2e8fff` | `#24292e` | 4.53 | 3.0 | pass |
| Dark: pane accent bar (focus-color) on active header [rejected] | `#0366d6` | `#24292e` | 2.71 | 3.0 | FAIL |
| Dark: pane accent bar (#2e8fff) on active header | `#2e8fff` | `#24292e` | 4.53 | 3.0 | pass |
| Dark: visible-tab ring (border-contrast) on strip | `#717b85` | `#1d2125` | 3.76 | 3.0 | pass |
| Dark: divider hover (border-contrast) on card | `#717b85` | `#24292e` | 3.40 | 3.0 | pass |
| Dark: live dot (color-new) on card | `#28a745` | `#24292e` | 4.68 | 3.0 | pass |
| Dark: live dot (color-new) on inactive header | `#28a745` | `#1d2125` | 5.17 | 3.0 | pass |
| Dark: polling ring (text-secondary) on inactive header | `#959da5` | `#1d2125` | 5.90 | 3.0 | pass |
| Dark: missing alert icon (error red-500) on inactive header [alternative, not used] | `#d73a49` | `#1d2125` | 3.54 | 3.0 | pass |
| Dark: inactive header summary (text-secondary) on inactive header | `#959da5` | `#1d2125` | 5.90 | 4.5 | pass |
| Dark: blurred accent (box-selected-border) on card [alternative, not used] | `#959da5` | `#24292e` | 5.34 | 3.0 | pass |
| Dark: blurred accent (border-contrast, chosen) on card | `#717b85` | `#24292e` | 3.40 | 3.0 | pass |
| Dark: text on split-zone over tint (solid fallback; the label itself sits on the pill) | `#f6f8fa` | `#24384f` | 11.25 | 4.5 | pass |
| Light: background-tab title (gray-600) on pressed | `#586069` | `#e0e2e4` | 4.91 | 4.5 | pass |
| Dark: background-tab title (text-secondary) on pressed 0.10 [rejected] | `#959da5` | `#34373b` | 4.35 | 4.5 | FAIL |
| Dark: background-tab title (text-secondary) on pressed 0.08 (chosen) | `#959da5` | `#2f3336` | 4.64 | 4.5 | pass |
| Light: default glyph (workspace secondary = gray-600) on strip | `#586069` | `#f6f8fa` | 5.99 | 3.0 | pass |
| Dark: default glyph (workspace secondary = text-secondary) on strip | `#959da5` | `#1d2125` | 5.90 | 3.0 | pass |
| Light: insertion bar (accent) on strip | `#0366d6` | `#f6f8fa` | 5.09 | 3.0 | pass |
| Dark: insertion bar (#2e8fff) on strip | `#2e8fff` | `#1d2125` | 5.01 | 3.0 | pass |
| Light: refused icon (error) directly on refused tint | `#d73a49` | `#fceff0` | 4.08 | 3.0 | pass |
| Dark: refused icon (error red-500) on refused tint [rejected] | `#d73a49` | `#392b31` | 2.94 | 3.0 | FAIL |
| Dark: refused icon (red-400, chosen) directly on refused tint | `#ea4a5a` | `#392b31` | 3.60 | 3.0 | pass |
| Light: text directly on refused tint | `#24292e` | `#fceff0` | 13.09 | 4.5 | pass |
| Dark: text directly on refused tint | `#f6f8fa` | `#392b31` | 12.61 | 4.5 | pass |
| Light: header button text (text) on box-hover gray-100 [alternative, not used] | `#24292e` | `#f6f8fa` | 13.78 | 4.5 | pass |
| Dark: header button text (text) on box-hover gray-800 [alternative, not used] | `#f6f8fa` | `#2f363d` | 11.50 | 4.5 | pass |
| Light: header button text on header hover overlay (0.06 over card) | `#24292e` | `#f1f2f2` | 13.08 | 4.5 | pass |
| Dark: header button text on header hover overlay (0.06 over card) | `#f6f8fa` | `#31363b` | 11.46 | 4.5 | pass |
| Light: header dropdown caret (gray-600, non-text) on header hover overlay | `#586069` | `#f1f2f2` | 5.69 | 3.0 | pass |
| Dark: header dropdown caret (text-secondary, non-text) on header hover overlay | `#959da5` | `#31363b` | 4.44 | 3.0 | pass |
| Light: split pill icon (accent) on pill (card) | `#0366d6` | `#ffffff` | 5.42 | 3.0 | pass |
| Dark: split pill icon (#2e8fff) on pill (card) | `#2e8fff` | `#24292e` | 4.53 | 3.0 | pass |
| Light: split pill label (text) on pill (card) | `#24292e` | `#ffffff` | 14.67 | 4.5 | pass |
| Dark: split pill label (text) on pill (card) | `#f6f8fa` | `#24292e` | 13.78 | 4.5 | pass |
| Light: refused pill icon (error) on pill (card) | `#d73a49` | `#ffffff` | 4.57 | 3.0 | pass |
| Dark: refused pill icon (red-400) on pill (card) | `#ea4a5a` | `#24292e` | 3.93 | 3.0 | pass |
| Light: split-zone edge (accent) on card | `#0366d6` | `#ffffff` | 5.42 | 3.0 | pass |
| Dark: split-zone edge (#2e8fff) on card | `#2e8fff` | `#24292e` | 4.53 | 3.0 | pass |
| Light: hidden-panes chip text (badge) on badge bg | `#24292e` | `#e1e4e8` | 11.50 | 4.5 | pass |
| Dark: hidden-panes chip text (badge) on badge bg | `#f6f8fa` | `#444d56` | 8.08 | 4.5 | pass |
| Light: background-tab title, high contrast (text) on hover 0.12 | `#24292e` | `#dcdee0` | 10.87 | 4.5 | pass |
| Dark: background-tab title, high contrast (text) on hover 0.12 | `#f6f8fa` | `#383c3f` | 10.46 | 4.5 | pass |
| Light: background-tab title, high contrast (text) on pressed 0.16 | `#24292e` | `#d3d5d8` | 9.97 | 4.5 | pass |
| Dark: background-tab title, high contrast (text) on pressed 0.16 | `#f6f8fa` | `#414548` | 9.09 | 4.5 | pass |
| Light: strip border, high contrast (border-contrast) on strip | `#879099` | `#f6f8fa` | 3.04 | 3.0 | pass |
| Dark: strip border, high contrast (border-contrast) on strip | `#717b85` | `#1d2125` | 3.76 | 3.0 | pass |
| Light: background mode ring (border-contrast) on card | `#879099` | `#ffffff` | 3.24 | 3.0 | pass |
| Dark: background mode ring (border-contrast) on card | `#717b85` | `#24292e` | 3.40 | 3.0 | pass |
| Light: visible-tab outline (border-contrast) on hover [rejected] | `#879099` | `#e9ebed` | 2.71 | 3.0 | FAIL |
| Light: visible-tab outline (border-contrast) on pressed [rejected] | `#879099` | `#e0e2e4` | 2.50 | 3.0 | FAIL |
| Dark: visible-tab outline (border-contrast) on hover | `#717b85` | `#2b2e32` | 3.17 | 3.0 | pass |
| Dark: visible-tab outline (border-contrast) on pressed [rejected] | `#717b85` | `#2f3336` | 2.96 | 3.0 | FAIL |
| Light: visible-tab outline on hover (workspace secondary gray-600, chosen) | `#586069` | `#e9ebed` | 5.34 | 3.0 | pass |
| Light: visible-tab outline on pressed (workspace secondary gray-600, chosen) | `#586069` | `#e0e2e4` | 4.91 | 3.0 | pass |
| Dark: visible-tab outline on hover (workspace secondary, chosen) | `#959da5` | `#2b2e32` | 4.97 | 3.0 | pass |
| Dark: visible-tab outline on pressed (workspace secondary, chosen) | `#959da5` | `#2f3336` | 4.64 | 3.0 | pass |
| Light: header PR badge text before re-scope (text on toolbar bg #24292e) [rejected] | `#24292e` | `#24292e` | 1.00 | 4.5 | FAIL |
| Light: header ahead/behind before re-scope (text on toolbar badge gray-600) [rejected] | `#24292e` | `#586069` | 2.30 | 4.5 | FAIL |
| Light: header PR badge text (text) on card (re-scoped toolbar bg) | `#24292e` | `#ffffff` | 14.67 | 4.5 | pass |
| Light: header PR badge text (text) on hover overlay | `#24292e` | `#f1f2f2` | 13.08 | 4.5 | pass |
| Dark: header PR badge text (text) on card (re-scoped toolbar bg) | `#f6f8fa` | `#24292e` | 13.78 | 4.5 | pass |
| Dark: header PR badge text (text) on hover overlay | `#f6f8fa` | `#31363b` | 11.46 | 4.5 | pass |
| Light: header ahead/behind (badge colour) on badge background (re-scoped) | `#24292e` | `#e1e4e8` | 11.50 | 4.5 | pass |
| Dark: header ahead/behind (badge colour) on badge background (re-scoped) | `#f6f8fa` | `#444d56` | 8.08 | 4.5 | pass |
| Light: error badge icon (error) on pill over strip | `#d73a49` | `#f2e1e5` | 3.63 | 3.0 | pass |
| Light: error badge icon (error) on pill over hover | `#d73a49` | `#e7d6d9` | 3.27 | 3.0 | pass |
| Light: error badge icon (error) on pill over pressed | `#d73a49` | `#dfced1` | 3.02 | 3.0 | pass |
| Light: error badge icon (error) on pill over card | `#d73a49` | `#fae7e9` | 3.85 | 3.0 | pass |
| Dark: error badge icon (red-400) on pill over strip | `#ea4a5a` | `#36262b` | 3.83 | 3.0 | pass |
| Dark: error badge icon (red-400) on pill over hover | `#ea4a5a` | `#423137` | 3.26 | 3.0 | pass |
| Dark: error badge icon (red-400) on pill over pressed | `#ea4a5a` | `#45363a` | 3.05 | 3.0 | pass |
| Dark: error badge icon (red-400) on pill over card | `#ea4a5a` | `#3c2d33` | 3.48 | 3.0 | pass |
| Light: changes dot (gray-600) on strip | `#586069` | `#f6f8fa` | 5.99 | 3.0 | pass |
| Light: changes dot (gray-600) on pressed | `#586069` | `#e0e2e4` | 4.91 | 3.0 | pass |
| Light: changes dot (gray-600) on card | `#586069` | `#ffffff` | 6.38 | 3.0 | pass |
| Dark: changes dot (text-secondary) on strip | `#959da5` | `#1d2125` | 5.90 | 3.0 | pass |
| Dark: changes dot (text-secondary) on pressed | `#959da5` | `#2f3336` | 4.64 | 3.0 | pass |
| Dark: changes dot (text-secondary) on card | `#959da5` | `#24292e` | 5.34 | 3.0 | pass |
| Light: header glyph default (gray-600) on active header (card) | `#586069` | `#ffffff` | 6.38 | 3.0 | pass |
| Light: header glyph default (gray-600) on inactive header hover | `#586069` | `#e9ebed` | 5.34 | 3.0 | pass |
| Dark: header glyph default (text-secondary) on active header (card) | `#959da5` | `#24292e` | 5.34 | 3.0 | pass |
| Dark: header glyph default (text-secondary) on inactive header hover | `#959da5` | `#2b2e32` | 4.97 | 3.0 | pass |
| Light: 'Missing' summary text in error colour [rejected] | `#d73a49` | `#f6f8fa` | 4.30 | 4.5 | FAIL |
| Dark: 'Missing' summary text in red-400 [rejected] | `#ea4a5a` | `#1d2125` | 4.34 | 4.5 | FAIL |
| Light: 'Missing' summary text (workspace secondary) | `#586069` | `#f6f8fa` | 5.99 | 4.5 | pass |
| Dark: 'Missing' summary text (workspace secondary) | `#959da5` | `#1d2125` | 5.90 | 4.5 | pass |
| Light: drag preview title (text) on card | `#24292e` | `#ffffff` | 14.67 | 4.5 | pass |
| Dark: drag preview title (text) on card | `#f6f8fa` | `#24292e` | 13.78 | 4.5 | pass |
| Light: missing alert icon (error) on inactive header | `#d73a49` | `#f6f8fa` | 4.30 | 3.0 | pass |
| Light: missing alert icon (error) on inactive header hover | `#d73a49` | `#e9ebed` | 3.83 | 3.0 | pass |
| Light: missing alert icon (error) on active header (card) | `#d73a49` | `#ffffff` | 4.57 | 3.0 | pass |
| Dark: missing alert icon (red-400) on inactive header | `#ea4a5a` | `#1d2125` | 4.34 | 3.0 | pass |
| Dark: missing alert icon (red-400) on inactive header hover | `#ea4a5a` | `#2b2e32` | 3.65 | 3.0 | pass |
| Dark: missing alert icon (red-400) on active header (card) | `#ea4a5a` | `#24292e` | 3.93 | 3.0 | pass |
| Light: live dot (color-new) on inactive header hover | `#22863a` | `#e9ebed` | 3.87 | 3.0 | pass |
| Dark: live dot (color-new) on inactive header hover | `#28a745` | `#2b2e32` | 4.35 | 3.0 | pass |
| Light: polling ring (text-secondary) on inactive header hover | `#6a737d` | `#e9ebed` | 4.03 | 3.0 | pass |
| Dark: polling ring (text-secondary) on inactive header hover | `#959da5` | `#2b2e32` | 4.97 | 3.0 | pass |
| Light: split ghost edge (accent) on idle tint (solid) | `#0366d6` | `#f0f6fd` | 4.98 | 3.0 | pass |
| Dark: split ghost edge (#2e8fff) on idle tint (solid) | `#2e8fff` | `#24313f` | 4.09 | 3.0 | pass |
| Light: error pill icon on red tint over HC hover [rejected] | `#d73a49` | `#dbcace` | 2.91 | 3.0 | FAIL |
| Light: error pill icon on red tint over HC pressed [rejected] | `#d73a49` | `#d3c2c7` | 2.68 | 3.0 | FAIL |
| Dark: error pill icon on red tint over HC hover [rejected] | `#ea4a5a` | `#4d3e42` | 2.70 | 3.0 | FAIL |
| Dark: error pill icon on red tint over HC pressed [rejected] | `#ea4a5a` | `#55464a` | 2.38 | 3.0 | FAIL |
| Light: error pill icon, HC (error on card pill) | `#d73a49` | `#ffffff` | 4.57 | 3.0 | pass |
| Dark: error pill icon, HC (red-300 on card pill) | `#f97583` | `#24292e` | 5.52 | 3.0 | pass |
| Light: missing alert icon (error) on inactive header HC hover | `#d73a49` | `#dcdee0` | 3.39 | 3.0 | pass |
| Light: missing alert icon (error) on inactive header HC pressed | `#d73a49` | `#d3d5d8` | 3.11 | 3.0 | pass |
| Dark: missing alert icon (red-400) on inactive header HC hover [rejected] | `#ea4a5a` | `#383c3f` | 2.98 | 3.0 | FAIL |
| Dark: missing alert icon (red-300) on inactive header HC hover | `#f97583` | `#383c3f` | 4.19 | 3.0 | pass |
| Dark: missing alert icon (red-300) on inactive header HC pressed | `#f97583` | `#414548` | 3.64 | 3.0 | pass |
| Dark: missing alert icon (red-300) on inactive header, HC | `#f97583` | `#1d2125` | 6.09 | 3.0 | pass |
| Dark: refused icon (red-300) on refused tint (solid), HC | `#f97583` | `#392b31` | 5.05 | 3.0 | pass |
| Light: live dot (color-new) on inactive header HC hover | `#22863a` | `#dcdee0` | 3.43 | 3.0 | pass |
| Dark: live dot (color-new) on inactive header HC hover | `#28a745` | `#383c3f` | 3.55 | 3.0 | pass |
| Light: polling ring (text-secondary) on inactive header HC hover | `#6a737d` | `#dcdee0` | 3.57 | 3.0 | pass |
| Dark: polling ring (text-secondary) on inactive header HC hover | `#959da5` | `#383c3f` | 4.05 | 3.0 | pass |
| Dark: active card vs strip (surface step, info only) | `#24292e` | `#1d2125` | 1.10 | - | info only |
| Light: active card vs strip (surface step, info only) | `#ffffff` | `#f6f8fa` | 1.06 | - | info only |
| Light: CI glyph upstream pending yellow-700 on header card [rejected] | `#dbab09` | `#ffffff` | 2.13 | 3.0 | FAIL |
| Light: CI glyph upstream pending yellow-700 on header hover [rejected] | `#dbab09` | `#f1f2f2` | 1.90 | 3.0 | FAIL |
| Light: CI glyph upstream success green-500 on header card [alternative, not used: fails on hover] | `#28a745` | `#ffffff` | 3.13 | 3.0 | pass |
| Light: CI glyph upstream success green-500 on header hover [rejected] | `#28a745` | `#f1f2f2` | 2.79 | 3.0 | FAIL |
| Light: CI glyph upstream neutral gray-400 on header card [rejected] | `#959da5` | `#ffffff` | 2.75 | 3.0 | FAIL |
| Light: CI glyph upstream neutral gray-400 on header hover [rejected] | `#959da5` | `#f1f2f2` | 2.45 | 3.0 | FAIL |
| Dark: CI glyph upstream failure red-500 on header card [alternative, not used: fails on hover] | `#d73a49` | `#24292e` | 3.21 | 3.0 | pass |
| Dark: CI glyph upstream failure red-500 on header hover [rejected] | `#d73a49` | `#31363b` | 2.67 | 3.0 | FAIL |
| Light: CI glyph pending (yellow-900) on header card | `#735c0f` | `#ffffff` | 6.43 | 3.0 | pass |
| Light: CI glyph pending (yellow-900) on header hover | `#735c0f` | `#f1f2f2` | 5.73 | 3.0 | pass |
| Light: CI glyph pending (yellow-900) on header double hover | `#735c0f` | `#e4e5e6` | 5.10 | 3.0 | pass |
| Light: CI glyph pending (yellow-900) on header open | `#735c0f` | `#e8e9e9` | 5.28 | 3.0 | pass |
| Light: CI glyph pending (yellow-900) on header HC double hover | `#735c0f` | `#ccccce` | 4.01 | 3.0 | pass |
| Light: CI glyph failure (red-600) on header card | `#cb2431` | `#ffffff` | 5.47 | 3.0 | pass |
| Light: CI glyph failure (red-600) on header hover | `#cb2431` | `#f1f2f2` | 4.88 | 3.0 | pass |
| Light: CI glyph failure (red-600) on header double hover | `#cb2431` | `#e4e5e6` | 4.34 | 3.0 | pass |
| Light: CI glyph failure (red-600) on header open | `#cb2431` | `#e8e9e9` | 4.50 | 3.0 | pass |
| Light: CI glyph failure (red-600) on header HC double hover | `#cb2431` | `#ccccce` | 3.41 | 3.0 | pass |
| Light: CI glyph success (green-700) on header card | `#176f2c` | `#ffffff` | 6.28 | 3.0 | pass |
| Light: CI glyph success (green-700) on header hover | `#176f2c` | `#f1f2f2` | 5.59 | 3.0 | pass |
| Light: CI glyph success (green-700) on header double hover | `#176f2c` | `#e4e5e6` | 4.97 | 3.0 | pass |
| Light: CI glyph success (green-700) on header open | `#176f2c` | `#e8e9e9` | 5.16 | 3.0 | pass |
| Light: CI glyph success (green-700) on header HC double hover | `#176f2c` | `#ccccce` | 3.91 | 3.0 | pass |
| Light: CI glyph neutral (workspace secondary gray-600) on header card | `#586069` | `#ffffff` | 6.38 | 3.0 | pass |
| Light: CI glyph neutral (workspace secondary gray-600) on header hover | `#586069` | `#f1f2f2` | 5.69 | 3.0 | pass |
| Light: CI glyph neutral (workspace secondary gray-600) on header double hover | `#586069` | `#e4e5e6` | 5.06 | 3.0 | pass |
| Light: CI glyph neutral (workspace secondary gray-600) on header open | `#586069` | `#e8e9e9` | 5.24 | 3.0 | pass |
| Dark: CI glyph pending (yellow-700) on header card | `#dbab09` | `#24292e` | 6.87 | 3.0 | pass |
| Dark: CI glyph pending (yellow-700) on header hover | `#dbab09` | `#31363b` | 5.72 | 3.0 | pass |
| Dark: CI glyph pending (yellow-700) on header double hover | `#dbab09` | `#3d4247` | 4.76 | 3.0 | pass |
| Dark: CI glyph pending (yellow-700) on header open | `#dbab09` | `#363a3f` | 5.37 | 3.0 | pass |
| Dark: CI glyph pending (yellow-700) on header HC double hover | `#dbab09` | `#555a5d` | 3.27 | 3.0 | pass |
| Dark: CI glyph failure (red-300) on header card | `#f97583` | `#24292e` | 5.52 | 3.0 | pass |
| Dark: CI glyph failure (red-300) on header hover | `#f97583` | `#31363b` | 4.59 | 3.0 | pass |
| Dark: CI glyph failure (red-300) on header double hover | `#f97583` | `#3d4247` | 3.82 | 3.0 | pass |
| Dark: CI glyph failure (red-300) on header open | `#f97583` | `#363a3f` | 4.31 | 3.0 | pass |
| Dark: CI glyph success (green-400) on header card | `#34d058` | `#24292e` | 7.20 | 3.0 | pass |
| Dark: CI glyph success (green-400) on header hover | `#34d058` | `#31363b` | 5.99 | 3.0 | pass |
| Dark: CI glyph success (green-400) on header double hover | `#34d058` | `#3d4247` | 4.98 | 3.0 | pass |
| Dark: CI glyph success (green-400) on header open | `#34d058` | `#363a3f` | 5.62 | 3.0 | pass |
| Dark: CI glyph success (green-400) on header HC double hover | `#34d058` | `#555a5d` | 3.43 | 3.0 | pass |
| Dark: CI glyph neutral (workspace secondary) on header card | `#959da5` | `#24292e` | 5.34 | 3.0 | pass |
| Dark: CI glyph neutral (workspace secondary) on header hover | `#959da5` | `#31363b` | 4.44 | 3.0 | pass |
| Dark: CI glyph neutral (workspace secondary) on header double hover | `#959da5` | `#3d4247` | 3.70 | 3.0 | pass |
| Dark: CI glyph neutral (workspace secondary) on header open | `#959da5` | `#363a3f` | 4.17 | 3.0 | pass |
| Light: CI glyph neutral, HC (text) on header HC double hover | `#24292e` | `#ccccce` | 9.15 | 3.0 | pass |
| Dark: CI glyph neutral, HC (text) on header HC double hover | `#f6f8fa` | `#555a5d` | 6.56 | 3.0 | pass |
| Dark: CI glyph failure (red-300) on header HC double hover [rejected] | `#f97583` | `#555a5d` | 2.63 | 3.0 | FAIL |
| Dark: CI glyph failure, HC (red-200) on header HC double hover | `#fdaeb7` | `#555a5d` | 3.96 | 3.0 | pass |
| Dark: CI glyph failure, HC (red-200) on header card | `#fdaeb7` | `#24292e` | 8.32 | 3.0 | pass |
| Light: header PR badge text (text) on double hover | `#24292e` | `#e4e5e6` | 11.63 | 4.5 | pass |
| Dark: header PR badge text (text) on double hover | `#f6f8fa` | `#3d4247` | 9.54 | 4.5 | pass |

Desktop Plus repository icon colours (`app/styles/ui/_repository-icon-colors.scss`, 12 hues) as 16px glyphs on every tab and header surface (strip, hover, pressed, card, HC hover, HC pressed), needing 3.0: light: worst 3.97 (purple on HC pressed); dark: worst 3.75 (teal on HC pressed). All pass.

## Appendix B. Changes to the 16a provisional tokens

| 16a token | 16a value | This spec | Reason |
|---|---|---|---|
| `--workspace-tab-height` | `var(--tab-bar-height)` (29px) | `28px` | D: HIG 28 pt control; 29 cannot centre in 36 |
| `--workspace-tab-background` | `var(--tab-bar-background-color)` | retired; a background tab is transparent over `--workspace-chrome-background` | background tabs are flat; only the active tab is a card |
| `--workspace-tab-hover-background` | `var(--tab-bar-hover-background-color)` | retired; hover uses `--workspace-hover-overlay` | light `#f6f8fa` equals the strip, so hover was invisible |
| `--workspace-tab-active-color` | `var(--tab-bar-active-color)` | retired | the active tab is shown by surface, ring and shadow; blue is reserved for focus and the pane bar |
| `--workspace-tab-radius` | `var(--border-radius)` (6px) | `8px` | M: Arc 8px; concentric with the 6px close button |
| `--workspace-tab-gap` | `var(--spacing-half)` (5px) | `var(--workspace-space-2)` (4px) | the 4px moat around the card |
| `--workspace-tab-min-width` | `120px` | `120px` | kept |
| `--workspace-tab-max-width` | `220px` | `220px` | kept |
| `--workspace-badge-background` | `var(--tab-bar-count-background-color)` | same | kept (11.50 / 8.08) |
| `--workspace-badge-color` | `var(--tab-bar-count-color)` | same | kept |
| `--workspace-divider-color` | `var(--box-border-color)` | retired; the line uses `--workspace-border-color` | one border token for the strip, headers and divider, which increased contrast raises in one place (8.3) |
| `--workspace-divider-hit-width` | `6px` | `8px` | an even width centres on a whole pixel; a primary control |
| `--workspace-pane-active-outline` | `var(--focus-color)` | retired; `--workspace-accent` | dark `--focus-color` fails 3:1 (2.71 on the card) |
| `--workspace-live-color` | `var(--color-new)` | same | kept |
| `--workspace-polling-color` | `var(--text-secondary-color)` | same | kept |

## Appendix C. References used

Read from public product pages and documentation on 2 December 2026. The screenshots and the full notes are in the git-ignored workspace. No brand asset, logo, icon or artwork is reused: only proportions, timings and behaviours.

| Source | Tag | What it gave | Used in |
|---|---|---|---|
| Fork, macOS screenshots (scale 1.73 px/pt from the window controls) | M (title size E) | Toolbar 50.9 pt; tab strip 26.6 pt; 1 pt separators; 6 tabs at about 143 pt each; equal widths; the active tab is the toolbar colour; titles about 12-13 pt | 2.1 strip height, 2.4, 3.2 equal widths, 6 |
| Fork release notes | D | Tab badges for uncommitted changes (2.45); absolute path in the tab tooltip (1.0.50); first differing path component for same-name repositories (2.58); close button on hover without delay (1.0.15); Cmd+W closes the window at the last tab; Ctrl+Tab and Cmd+Shift+[ ] switching | 3.3, 3.7, 6, question 6 |
| Arc, the tab mock CSS on arc.net | M | Tab 34px tall, padding 9px, radius 8px, gap 6px; active tab radius 10px with shadow `0 0.4px 19.3px rgba(0,0,0,.12)`; title fade mask over 18px, no ellipsis; favicon 16px; easing `cubic-bezier(0.16,1,0.3,1)` | 2.1 radius, gap, glyph, fade; 2.5 shadow; 2.9 easing |
| Arc, site-wide computed styles | M | Most common UI duration 0.2s; radii 8px most common; hairline rings; `blur(20px)` materials | 2.9, 2.7 |
| Arc, Split View help (archived 2025-12-04) | D | A split is created by dragging a tab into the centre of the window; each panel has its own close button | 5.2, 4.2 close |
| Safari 26, apple.com images (1.325 px/pt) | M | Tab bar 35 pt; active tab about 26 pt, radius 9 pt, 1px border on white; equal widths | 2.1 control height, 3.4 card |
| Safari User Guide | D | Close on hover; drag to reorder; Control-click for Close Other Tabs | 3.3, 5.1 |
| Apple HIG | D | Thin divider 1 pt; keep the divider visible with minimum pane sizes; provide several ways to reveal hidden panes; macOS controls 28 x 28 pt default, 20 x 20 pt minimum; text 13 pt default, 10 pt minimum; avoid motion on frequent interactions; avoid oscillation near 0.2 Hz; selection turns grey when the window is inactive | 2.1, 2.2, 4.4, 4.6, 4.7, 7, 9.6 |
| WCAG 2.2 | D | 1.4.3 and 1.4.11 contrast; 2.4.13 focus appearance; 2.5.7 dragging movements; 2.5.8 target size | 2.6, 4.6, 9.6, Appendix A |
| This repository | D | `PLAN.md` (T4.2, T3.2, `MinPaneWidth`), `TASKS.md` (16a, 16b, 17, 19h, 19j), and the source files cited in each section | throughout |
