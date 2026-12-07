"""Contrast ratios for docs/pro-max/DESIGN.md (WCAG 2.x relative luminance), from the app's real tokens.

Committed as docs/pro-max/design/contrast.py. Run from the repository root:
    python3 -I docs/pro-max/design/contrast.py
It has no dependencies beyond the Python standard library and reads no files.

Reproduces Sass's darken()/lighten() (HSL lightness +/- N percentage points) on the
Primer palette in app/node_modules/primer-support/lib/variables/color-system.scss, so the
light (app/styles/_variables.scss) and dark (body.theme-dark, app/styles/themes/_dark.scss)
values below are the colours the app actually renders.

Pair labels start with L (light theme) or D (dark theme). A label ending in [rejected]
documents an option DESIGN.md does not use; it is expected to FAIL. A label ending in
[alternative, not used] passes but was not chosen. Every row not marked [rejected] must PASS.
"""
import colorsys

P = {
    "gray-000": "#fafbfc", "gray-100": "#f6f8fa", "gray-200": "#e1e4e8", "gray-300": "#d1d5da",
    "gray-400": "#959da5", "gray-500": "#6a737d", "gray-600": "#586069", "gray-700": "#444d56",
    "gray-800": "#2f363d", "gray-900": "#24292e",
    "blue-200": "#c8e1ff", "blue-300": "#79b8ff", "blue-400": "#2188ff", "blue-500": "#0366d6",
    "blue-600": "#005cc5",
    "green-400": "#34d058", "green-500": "#28a745", "green-600": "#22863a", "green-700": "#176f2c",
    "yellow-700": "#dbab09", "yellow-900": "#735c0f",
    "red-200": "#fdaeb7", "red-300": "#f97583", "red-400": "#ea4a5a", "red-500": "#d73a49", "red-600": "#cb2431",
    "orange-600": "#e36209", "white": "#ffffff", "black": "#1b1f23",
}


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def hexs(c):
    return "#%02x%02x%02x" % tuple(int(round(v)) for v in c)


def shift_l(h, pts):
    r, g, b = (v / 255 for v in rgb(h))
    hh, ll, ss = colorsys.rgb_to_hls(r, g, b)
    ll = min(1.0, max(0.0, ll + pts / 100))
    return hexs(tuple(v * 255 for v in colorsys.hls_to_rgb(hh, ll, ss)))


def darken(h, pts):
    return shift_l(h, -pts)


def lighten(h, pts):
    return shift_l(h, pts)


def over(fg, alpha, bg):
    """Composite fg at alpha over an opaque bg."""
    f, b = rgb(fg), rgb(bg)
    return hexs(tuple(alpha * fv + (1 - alpha) * bv for fv, bv in zip(f, b)))


def lum(h):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(v) for v in rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# Existing app tokens, resolved
LIGHT = {
    "--background-color": P["white"],
    "--box-alt-background-color": P["gray-100"],
    "--text-color": P["gray-900"],
    "--text-secondary-color": P["gray-500"],
    "--box-border-color": P["gray-200"],
    "--box-border-contrast-color": darken(P["gray-400"], 5),
    "--box-selected-border-color": P["gray-400"],
    "--focus-color": P["blue-500"],
    "--color-new": P["green-600"],
    "--error-color": P["red-500"],
    "--tab-bar-count-background-color": P["gray-200"],
    "--tab-bar-count-color": P["gray-900"],
    "--toolbar-background-color": P["gray-900"],
}
DARK = {
    "--background-color": P["gray-900"],
    "--box-background-color": darken(P["gray-900"], 3),
    "--box-alt-background-color": lighten(P["gray-900"], 3),
    "--text-color": P["gray-100"],
    "--text-secondary-color": P["gray-400"],
    "--box-border-color": "#141414",
    "--box-border-contrast-color": lighten(P["gray-500"], 3),
    "--box-selected-border-color": P["gray-400"],
    "--focus-color": P["blue-500"],
    "--link-button-color": "#2e8fff",
    "--color-new": P["green-500"],
    "--error-color": P["red-500"],
    "--tab-bar-count-background-color": P["gray-700"],
    "--tab-bar-count-color": P["gray-100"],
    "--toolbar-background-color": darken(P["gray-900"], 3),
}

# New workspace surfaces (see DESIGN.md section 2); hover is an overlay composited on the strip
L_STRIP = LIGHT["--box-alt-background-color"]
D_STRIP = DARK["--box-background-color"]
L_HOVER = over(P["black"], 0.06, L_STRIP)
D_HOVER = over(P["white"], 0.06, D_STRIP)
L_PRESSED = over(P["black"], 0.10, L_STRIP)
D_PRESSED = over(P["white"], 0.08, D_STRIP)
L_CARD = LIGHT["--background-color"]
D_CARD = DARK["--background-color"]
L_HDR_INACTIVE = LIGHT["--box-alt-background-color"]
D_HDR_INACTIVE = DARK["--box-background-color"]
# Increased contrast (prefers-contrast: more, DESIGN.md 8.3): stronger overlays
L_HC_HOVER = over(P["black"], 0.12, L_STRIP)
L_HC_PRESSED = over(P["black"], 0.16, L_STRIP)
D_HC_HOVER = over(P["white"], 0.12, D_STRIP)
D_HC_PRESSED = over(P["white"], 0.16, D_STRIP)

# Active-header surfaces for the PR badge's CI glyph (DESIGN.md 4.2, fix round 2). The badge fills with the card
# at rest; hovering it stacks its hover overlay on the branch button's hover overlay ("double hover"); with the
# branch foldout open the badge is transparent over the pressed overlay ("open").
L_HDR_HOVER = over(P["black"], 0.06, L_CARD)
D_HDR_HOVER = over(P["white"], 0.06, D_CARD)
L_HDR_DOUBLE = over(P["black"], 0.06, L_HDR_HOVER)
D_HDR_DOUBLE = over(P["white"], 0.06, D_HDR_HOVER)
L_HDR_OPEN = over(P["black"], 0.10, L_CARD)
D_HDR_OPEN = over(P["white"], 0.08, D_CARD)
L_HDR_HC_DOUBLE = over(P["black"], 0.12, over(P["black"], 0.12, L_CARD))
D_HDR_HC_DOUBLE = over(P["white"], 0.12, over(P["white"], 0.12, D_CARD))

CI_SURFACES_LIGHT = (("card", L_CARD), ("hover", L_HDR_HOVER), ("double hover", L_HDR_DOUBLE), ("open", L_HDR_OPEN))
CI_SURFACES_DARK = (("card", D_CARD), ("hover", D_HDR_HOVER), ("double hover", D_HDR_DOUBLE), ("open", D_HDR_OPEN))


def ci_rows():
    """CI status glyph colours inside the header's PR badge: upstream (rejected) and chosen, on every surface."""
    rows = []
    upstream = (
        ("L", "pending yellow-700", P["yellow-700"], CI_SURFACES_LIGHT[:2]),
        ("L", "success green-500", P["green-500"], CI_SURFACES_LIGHT[:2]),
        ("L", "neutral gray-400", P["gray-400"], CI_SURFACES_LIGHT[:2]),
        ("D", "failure red-500", P["red-500"], CI_SURFACES_DARK[:2]),
    )
    for th, name, col, surfaces in upstream:
        for sname, bg in surfaces:
            tag = "[rejected]" if ratio(col, bg) < 3.0 else "[alternative, not used: fails on hover]"
            rows.append(("%s CI glyph upstream %s on header %s %s" % (th, name, sname, tag), col, bg, 3.0))
    chosen = (
        ("L", "pending (yellow-900)", P["yellow-900"], CI_SURFACES_LIGHT, L_HDR_HC_DOUBLE),
        ("L", "failure (red-600)", P["red-600"], CI_SURFACES_LIGHT, L_HDR_HC_DOUBLE),
        ("L", "success (green-700)", P["green-700"], CI_SURFACES_LIGHT, L_HDR_HC_DOUBLE),
        ("L", "neutral (workspace secondary gray-600)", P["gray-600"], CI_SURFACES_LIGHT, None),
        ("D", "pending (yellow-700)", P["yellow-700"], CI_SURFACES_DARK, D_HDR_HC_DOUBLE),
        ("D", "failure (red-300)", P["red-300"], CI_SURFACES_DARK, None),
        ("D", "success (green-400)", P["green-400"], CI_SURFACES_DARK, D_HDR_HC_DOUBLE),
        ("D", "neutral (workspace secondary)", DARK["--text-secondary-color"], CI_SURFACES_DARK, None),
    )
    for th, name, col, surfaces, hc in chosen:
        for sname, bg in surfaces:
            rows.append(("%s CI glyph %s on header %s" % (th, name, sname), col, bg, 3.0))
        if hc is not None:
            rows.append(("%s CI glyph %s on header HC double hover" % (th, name), col, hc, 3.0))
    # Increased contrast: neutral follows --workspace-text-secondary-color (= text colour); dark failure moves up.
    rows.append(("L CI glyph neutral, HC (text) on header HC double hover", LIGHT["--text-color"], L_HDR_HC_DOUBLE, 3.0))
    rows.append(("D CI glyph neutral, HC (text) on header HC double hover", DARK["--text-color"], D_HDR_HC_DOUBLE, 3.0))
    rows.append(("D CI glyph failure (red-300) on header HC double hover [rejected]", P["red-300"], D_HDR_HC_DOUBLE, 3.0))
    rows.append(("D CI glyph failure, HC (red-200) on header HC double hover", P["red-200"], D_HDR_HC_DOUBLE, 3.0))
    rows.append(("D CI glyph failure, HC (red-200) on header card", P["red-200"], D_CARD, 3.0))
    rows.append(("L header PR badge text (text) on double hover", LIGHT["--text-color"], L_HDR_DOUBLE, 4.5))
    rows.append(("D header PR badge text (text) on double hover", DARK["--text-color"], D_HDR_DOUBLE, 4.5))
    return rows

PAIRS = [
    # (label, fg, bg, minimum)
    ("L background-tab title (text-secondary) on strip [alternative, not used: 4.52 passes on the strip but fails on hover]", LIGHT["--text-secondary-color"], L_STRIP, 4.5),
    ("L background-tab title (text-secondary) on hover [rejected]", LIGHT["--text-secondary-color"], L_HOVER, 4.5),
    ("L background-tab title (gray-600) on strip", P["gray-600"], L_STRIP, 4.5),
    ("L background-tab title (gray-600) on hover", P["gray-600"], L_HOVER, 4.5),
    ("L active/visible title (text) on card", LIGHT["--text-color"], L_CARD, 4.5),
    ("L visible-tab title (text) on strip", LIGHT["--text-color"], L_STRIP, 4.5),
    ("L badge text on badge bg", LIGHT["--tab-bar-count-color"], LIGHT["--tab-bar-count-background-color"], 4.5),
    ("L ahead/behind (gray-600) on strip", P["gray-600"], L_STRIP, 4.5),
    ("L ahead/behind (gray-600) on card", P["gray-600"], L_CARD, 4.5),
    ("L branch hint (gray-600) on card", P["gray-600"], L_CARD, 4.5),
    ("L focus ring on strip", LIGHT["--focus-color"], L_STRIP, 3.0),
    ("L focus ring on card", LIGHT["--focus-color"], L_CARD, 3.0),
    ("L pane accent bar on active header (card)", LIGHT["--focus-color"], L_CARD, 3.0),
    ("L visible-tab ring (border-contrast) on strip", LIGHT["--box-border-contrast-color"], L_STRIP, 3.0),
    ("L divider hover (border-contrast) on card", LIGHT["--box-border-contrast-color"], L_CARD, 3.0),
    ("L live dot (color-new) on card", LIGHT["--color-new"], L_CARD, 3.0),
    ("L live dot (color-new) on inactive header", LIGHT["--color-new"], L_HDR_INACTIVE, 3.0),
    ("L polling ring (text-secondary) on inactive header", LIGHT["--text-secondary-color"], L_HDR_INACTIVE, 3.0),
    ("L inactive header summary (gray-600) on inactive header", P["gray-600"], L_HDR_INACTIVE, 4.5),
    ("L inactive header title (text) on inactive header", LIGHT["--text-color"], L_HDR_INACTIVE, 4.5),
    ("L blurred accent (box-selected-border) on card [rejected]", LIGHT["--box-selected-border-color"], L_CARD, 3.0),
    ("L blurred accent (border-contrast, chosen) on card", LIGHT["--box-border-contrast-color"], L_CARD, 3.0),
    ("L text on split-zone over tint (solid fallback; the label itself sits on the pill)", LIGHT["--text-color"], over(P["blue-500"], 0.12, L_CARD), 4.5),
    ("D background-tab title (text-secondary) on strip", DARK["--text-secondary-color"], D_STRIP, 4.5),
    ("D background-tab title (text-secondary) on hover", DARK["--text-secondary-color"], D_HOVER, 4.5),
    ("D active/visible title (text) on card", DARK["--text-color"], D_CARD, 4.5),
    ("D visible-tab title (text) on strip", DARK["--text-color"], D_STRIP, 4.5),
    ("D badge text on badge bg", DARK["--tab-bar-count-color"], DARK["--tab-bar-count-background-color"], 4.5),
    ("D ahead/behind (text-secondary) on card", DARK["--text-secondary-color"], D_CARD, 4.5),
    ("D focus ring (focus-color) on strip [rejected]", DARK["--focus-color"], D_STRIP, 3.0),
    ("D focus ring (link-button #2e8fff) on strip", DARK["--link-button-color"], D_STRIP, 3.0),
    ("D focus ring (link-button #2e8fff) on card", DARK["--link-button-color"], D_CARD, 3.0),
    ("D pane accent bar (focus-color) on active header [rejected]", DARK["--focus-color"], D_CARD, 3.0),
    ("D pane accent bar (#2e8fff) on active header", DARK["--link-button-color"], D_CARD, 3.0),
    ("D visible-tab ring (border-contrast) on strip", DARK["--box-border-contrast-color"], D_STRIP, 3.0),
    ("D divider hover (border-contrast) on card", DARK["--box-border-contrast-color"], D_CARD, 3.0),
    ("D live dot (color-new) on card", DARK["--color-new"], D_CARD, 3.0),
    ("D live dot (color-new) on inactive header", DARK["--color-new"], D_HDR_INACTIVE, 3.0),
    ("D polling ring (text-secondary) on inactive header", DARK["--text-secondary-color"], D_HDR_INACTIVE, 3.0),
    ("D missing alert icon (error red-500) on inactive header [alternative, not used]", DARK["--error-color"], D_STRIP, 3.0),
    ("D inactive header summary (text-secondary) on inactive header", DARK["--text-secondary-color"], D_HDR_INACTIVE, 4.5),
    ("D blurred accent (box-selected-border) on card [alternative, not used]", DARK["--box-selected-border-color"], D_CARD, 3.0),
    ("D blurred accent (border-contrast, chosen) on card", DARK["--box-border-contrast-color"], D_CARD, 3.0),
    ("D text on split-zone over tint (solid fallback; the label itself sits on the pill)", DARK["--text-color"], over(P["blue-400"], 0.16, D_CARD), 4.5),
    ("L background-tab title (gray-600) on pressed", P["gray-600"], over(P["black"], 0.10, L_STRIP), 4.5),
    ("D background-tab title (text-secondary) on pressed 0.10 [rejected]", DARK["--text-secondary-color"], over(P["white"], 0.10, D_STRIP), 4.5),
    ("D background-tab title (text-secondary) on pressed 0.08 (chosen)", DARK["--text-secondary-color"], over(P["white"], 0.08, D_STRIP), 4.5),
    ("L default glyph (workspace secondary = gray-600) on strip", P["gray-600"], L_STRIP, 3.0),
    ("D default glyph (workspace secondary = text-secondary) on strip", DARK["--text-secondary-color"], D_STRIP, 3.0),
    ("L insertion bar (accent) on strip", LIGHT["--focus-color"], L_STRIP, 3.0),
    ("D insertion bar (#2e8fff) on strip", DARK["--link-button-color"], D_STRIP, 3.0),
    ("L refused icon (error) directly on refused tint", LIGHT["--error-color"], over(P["red-500"], 0.08, L_CARD), 3.0),
    ("D refused icon (error red-500) on refused tint [rejected]", DARK["--error-color"], over(P["red-500"], 0.12, D_CARD), 3.0),
    ("D refused icon (red-400, chosen) directly on refused tint", P["red-400"], over(P["red-500"], 0.12, D_CARD), 3.0),
    ("L text directly on refused tint", LIGHT["--text-color"], over(P["red-500"], 0.08, L_CARD), 4.5),
    ("D text directly on refused tint", DARK["--text-color"], over(P["red-500"], 0.12, D_CARD), 4.5),
    ("L header button text (text) on box-hover gray-100 [alternative, not used]", LIGHT["--text-color"], P["gray-100"], 4.5),
    ("D header button text (text) on box-hover gray-800 [alternative, not used]", DARK["--text-color"], P["gray-800"], 4.5),
    ("L header button text on header hover overlay (0.06 over card)", LIGHT["--text-color"], over(P["black"], 0.06, L_CARD), 4.5),
    ("D header button text on header hover overlay (0.06 over card)", DARK["--text-color"], over(P["white"], 0.06, D_CARD), 4.5),
    ("L header dropdown caret (gray-600, non-text) on header hover overlay", P["gray-600"], over(P["black"], 0.06, L_CARD), 3.0),
    ("D header dropdown caret (text-secondary, non-text) on header hover overlay", DARK["--text-secondary-color"], over(P["white"], 0.06, D_CARD), 3.0),
    ("L split pill icon (accent) on pill (card)", LIGHT["--focus-color"], L_CARD, 3.0),
    ("D split pill icon (#2e8fff) on pill (card)", DARK["--link-button-color"], D_CARD, 3.0),
    ("L split pill label (text) on pill (card)", LIGHT["--text-color"], L_CARD, 4.5),
    ("D split pill label (text) on pill (card)", DARK["--text-color"], D_CARD, 4.5),
    ("L refused pill icon (error) on pill (card)", LIGHT["--error-color"], L_CARD, 3.0),
    ("D refused pill icon (red-400) on pill (card)", P["red-400"], D_CARD, 3.0),
    ("L split-zone edge (accent) on card", LIGHT["--focus-color"], L_CARD, 3.0),
    ("D split-zone edge (#2e8fff) on card", DARK["--link-button-color"], D_CARD, 3.0),
    ("L hidden-panes chip text (badge) on badge bg", LIGHT["--tab-bar-count-color"], LIGHT["--tab-bar-count-background-color"], 4.5),
    ("D hidden-panes chip text (badge) on badge bg", DARK["--tab-bar-count-color"], DARK["--tab-bar-count-background-color"], 4.5),
    ("L background-tab title, high contrast (text) on hover 0.12", LIGHT["--text-color"], over(P["black"], 0.12, L_STRIP), 4.5),
    ("D background-tab title, high contrast (text) on hover 0.12", DARK["--text-color"], over(P["white"], 0.12, D_STRIP), 4.5),
    ("L background-tab title, high contrast (text) on pressed 0.16", LIGHT["--text-color"], over(P["black"], 0.16, L_STRIP), 4.5),
    ("D background-tab title, high contrast (text) on pressed 0.16", DARK["--text-color"], over(P["white"], 0.16, D_STRIP), 4.5),
    ("L strip border, high contrast (border-contrast) on strip", LIGHT["--box-border-contrast-color"], L_STRIP, 3.0),
    ("D strip border, high contrast (border-contrast) on strip", DARK["--box-border-contrast-color"], D_STRIP, 3.0),
    ("L background mode ring (border-contrast) on card", LIGHT["--box-border-contrast-color"], L_CARD, 3.0),
    ("D background mode ring (border-contrast) on card", DARK["--box-border-contrast-color"], D_CARD, 3.0),
    # Fix round 1: outline of a tab shown in another pane, on its own hover and pressed fills (M1)
    ("L visible-tab outline (border-contrast) on hover [rejected]", LIGHT["--box-border-contrast-color"], L_HOVER, 3.0),
    ("L visible-tab outline (border-contrast) on pressed [rejected]", LIGHT["--box-border-contrast-color"], L_PRESSED, 3.0),
    ("D visible-tab outline (border-contrast) on hover", DARK["--box-border-contrast-color"], D_HOVER, 3.0),
    ("D visible-tab outline (border-contrast) on pressed [rejected]", DARK["--box-border-contrast-color"], D_PRESSED, 3.0),
    ("L visible-tab outline on hover (workspace secondary gray-600, chosen)", P["gray-600"], L_HOVER, 3.0),
    ("L visible-tab outline on pressed (workspace secondary gray-600, chosen)", P["gray-600"], L_PRESSED, 3.0),
    ("D visible-tab outline on hover (workspace secondary, chosen)", DARK["--text-secondary-color"], D_HOVER, 3.0),
    ("D visible-tab outline on pressed (workspace secondary, chosen)", DARK["--text-secondary-color"], D_PRESSED, 3.0),
    # Fix round 1: upstream toolbar badges inside the active pane header (C1)
    ("L header PR badge text before re-scope (text on toolbar bg #24292e) [rejected]", LIGHT["--text-color"], LIGHT["--toolbar-background-color"], 4.5),
    ("L header ahead/behind before re-scope (text on toolbar badge gray-600) [rejected]", LIGHT["--text-color"], P["gray-600"], 4.5),
    ("L header PR badge text (text) on card (re-scoped toolbar bg)", LIGHT["--text-color"], L_CARD, 4.5),
    ("L header PR badge text (text) on hover overlay", LIGHT["--text-color"], over(P["black"], 0.06, L_CARD), 4.5),
    ("D header PR badge text (text) on card (re-scoped toolbar bg)", DARK["--text-color"], D_CARD, 4.5),
    ("D header PR badge text (text) on hover overlay", DARK["--text-color"], over(P["white"], 0.06, D_CARD), 4.5),
    ("L header ahead/behind (badge colour) on badge background (re-scoped)", LIGHT["--tab-bar-count-color"], LIGHT["--tab-bar-count-background-color"], 4.5),
    ("D header ahead/behind (badge colour) on badge background (re-scoped)", DARK["--tab-bar-count-color"], DARK["--tab-bar-count-background-color"], 4.5),
    # Fix round 1: error (missing) badge: alert icon on a red tint pill, over each tab surface
    ("L error badge icon (error) on pill over strip", LIGHT["--error-color"], over(P["red-500"], 0.12, L_STRIP), 3.0),
    ("L error badge icon (error) on pill over hover", LIGHT["--error-color"], over(P["red-500"], 0.12, L_HOVER), 3.0),
    ("L error badge icon (error) on pill over pressed", LIGHT["--error-color"], over(P["red-500"], 0.12, L_PRESSED), 3.0),
    ("L error badge icon (error) on pill over card", LIGHT["--error-color"], over(P["red-500"], 0.12, L_CARD), 3.0),
    ("D error badge icon (red-400) on pill over strip", P["red-400"], over(P["red-400"], 0.12, D_STRIP), 3.0),
    ("D error badge icon (red-400) on pill over hover", P["red-400"], over(P["red-400"], 0.12, D_HOVER), 3.0),
    ("D error badge icon (red-400) on pill over pressed", P["red-400"], over(P["red-400"], 0.12, D_PRESSED), 3.0),
    ("D error badge icon (red-400) on pill over card", P["red-400"], over(P["red-400"], 0.12, D_CARD), 3.0),
    # Fix round 1: changes dot on narrow tabs (badge collapses to a dot under 160px)
    ("L changes dot (gray-600) on strip", P["gray-600"], L_STRIP, 3.0),
    ("L changes dot (gray-600) on pressed", P["gray-600"], L_PRESSED, 3.0),
    ("L changes dot (gray-600) on card", P["gray-600"], L_CARD, 3.0),
    ("D changes dot (text-secondary) on strip", DARK["--text-secondary-color"], D_STRIP, 3.0),
    ("D changes dot (text-secondary) on pressed", DARK["--text-secondary-color"], D_PRESSED, 3.0),
    ("D changes dot (text-secondary) on card", DARK["--text-secondary-color"], D_CARD, 3.0),
    # Fix round 1: header glyph and the missing summary text
    ("L header glyph default (gray-600) on active header (card)", P["gray-600"], L_CARD, 3.0),
    ("L header glyph default (gray-600) on inactive header hover", P["gray-600"], L_HOVER, 3.0),
    ("D header glyph default (text-secondary) on active header (card)", DARK["--text-secondary-color"], D_CARD, 3.0),
    ("D header glyph default (text-secondary) on inactive header hover", DARK["--text-secondary-color"], D_HOVER, 3.0),
    ("L 'Missing' summary text in error colour [rejected]", LIGHT["--error-color"], L_HDR_INACTIVE, 4.5),
    ("D 'Missing' summary text in red-400 [rejected]", P["red-400"], D_HDR_INACTIVE, 4.5),
    ("L 'Missing' summary text (workspace secondary)", P["gray-600"], L_HDR_INACTIVE, 4.5),
    ("D 'Missing' summary text (workspace secondary)", DARK["--text-secondary-color"], D_HDR_INACTIVE, 4.5),
    # Fix round 1: tab drag preview card (lifted) and header glyph on dark inactive chrome
    ("L drag preview title (text) on card", LIGHT["--text-color"], L_CARD, 4.5),
    ("D drag preview title (text) on card", DARK["--text-color"], D_CARD, 4.5),
    # Fix round 1: the missing summary's alert icon (12px, non-text) on every header surface
    ("L missing alert icon (error) on inactive header", LIGHT["--error-color"], L_HDR_INACTIVE, 3.0),
    ("L missing alert icon (error) on inactive header hover", LIGHT["--error-color"], L_HOVER, 3.0),
    ("L missing alert icon (error) on active header (card)", LIGHT["--error-color"], L_CARD, 3.0),
    ("D missing alert icon (red-400) on inactive header", P["red-400"], D_HDR_INACTIVE, 3.0),
    ("D missing alert icon (red-400) on inactive header hover", P["red-400"], D_HOVER, 3.0),
    ("D missing alert icon (red-400) on active header (card)", P["red-400"], D_CARD, 3.0),
    # Fix round 1: live and polling dots on an inactive header under the pointer
    ("L live dot (color-new) on inactive header hover", LIGHT["--color-new"], L_HOVER, 3.0),
    ("D live dot (color-new) on inactive header hover", DARK["--color-new"], D_HOVER, 3.0),
    ("L polling ring (text-secondary) on inactive header hover", LIGHT["--text-secondary-color"], L_HOVER, 3.0),
    ("D polling ring (text-secondary) on inactive header hover", DARK["--text-secondary-color"], D_HOVER, 3.0),
    # Fix round 1: split ghost (new pane preview) edge on the idle tint
    ("L split ghost edge (accent) on idle tint (solid)", P["blue-500"], "#f0f6fd", 3.0),
    ("D split ghost edge (#2e8fff) on idle tint (solid)", DARK["--link-button-color"], "#24313f", 3.0),
    # Fix round 1: increased contrast. The error pill becomes a card-coloured pill; dark error moves to red-300.
    ("L error pill icon on red tint over HC hover [rejected]", LIGHT["--error-color"], over(P["red-500"], 0.12, L_HC_HOVER), 3.0),
    ("L error pill icon on red tint over HC pressed [rejected]", LIGHT["--error-color"], over(P["red-500"], 0.12, L_HC_PRESSED), 3.0),
    ("D error pill icon on red tint over HC hover [rejected]", P["red-400"], over(P["red-400"], 0.12, D_HC_HOVER), 3.0),
    ("D error pill icon on red tint over HC pressed [rejected]", P["red-400"], over(P["red-400"], 0.12, D_HC_PRESSED), 3.0),
    ("L error pill icon, HC (error on card pill)", LIGHT["--error-color"], L_CARD, 3.0),
    ("D error pill icon, HC (red-300 on card pill)", P["red-300"], D_CARD, 3.0),
    ("L missing alert icon (error) on inactive header HC hover", LIGHT["--error-color"], L_HC_HOVER, 3.0),
    ("L missing alert icon (error) on inactive header HC pressed", LIGHT["--error-color"], L_HC_PRESSED, 3.0),
    ("D missing alert icon (red-400) on inactive header HC hover [rejected]", P["red-400"], D_HC_HOVER, 3.0),
    ("D missing alert icon (red-300) on inactive header HC hover", P["red-300"], D_HC_HOVER, 3.0),
    ("D missing alert icon (red-300) on inactive header HC pressed", P["red-300"], D_HC_PRESSED, 3.0),
    ("D missing alert icon (red-300) on inactive header, HC", P["red-300"], D_HDR_INACTIVE, 3.0),
    ("D refused icon (red-300) on refused tint (solid), HC", P["red-300"], "#392b31", 3.0),
    ("L live dot (color-new) on inactive header HC hover", LIGHT["--color-new"], L_HC_HOVER, 3.0),
    ("D live dot (color-new) on inactive header HC hover", DARK["--color-new"], D_HC_HOVER, 3.0),
    ("L polling ring (text-secondary) on inactive header HC hover", LIGHT["--text-secondary-color"], L_HC_HOVER, 3.0),
    ("D polling ring (text-secondary) on inactive header HC hover", DARK["--text-secondary-color"], D_HC_HOVER, 3.0),
    ("D active card vs strip (surface step, info only)", D_CARD, D_STRIP, 1.0),
    ("L active card vs strip (surface step, info only)", L_CARD, L_STRIP, 1.0),
]
# Fix round 2: CI status glyphs inside the header's PR badge (I1 of the re-review)
PAIRS += ci_rows()


ICONS_LIGHT = {
    "red": "#c22520", "orange": "#a34c0d", "yellow": "#806003", "green": "#22732f", "teal": "#107161",
    "cyan": "#0e6e82", "blue": "#1063c3", "indigo": "#4350ea", "purple": "#8836db", "pink": "#b7277b",
    "brown": "#885a3a", "gray": "#5d666e",
}
ICONS_DARK = {
    "red": "#ea8581", "orange": "#ef863c", "yellow": "#cc9a05", "green": "#36b94b", "teal": "#1ab59c",
    "cyan": "#17b0cf", "blue": "#62a5f2", "indigo": "#929af3", "purple": "#bc8deb", "pink": "#e481bb",
    "brown": "#c59878", "gray": "#9ba2aa",
}


# Every surface a repository glyph sits on: tab (strip, hover, pressed, card) and header (card, chrome, hover),
# plus the increased-contrast hover and pressed overlays.
ICON_SURFACES_LIGHT = {"strip": L_STRIP, "hover": L_HOVER, "pressed": L_PRESSED, "card": L_CARD,
                       "HC hover": L_HC_HOVER, "HC pressed": L_HC_PRESSED}
ICON_SURFACES_DARK = {"strip": D_STRIP, "hover": D_HOVER, "pressed": D_PRESSED, "card": D_CARD,
                      "HC hover": D_HC_HOVER, "HC pressed": D_HC_PRESSED}


def icon_report():
    """Desktop Plus repository icon colours (app/styles/ui/_repository-icon-colors.scss) as tab glyphs."""
    for theme, icons, surfaces in (
        ("light", ICONS_LIGHT, ICON_SURFACES_LIGHT),
        ("dark", ICONS_DARK, ICON_SURFACES_DARK),
    ):
        worst = min(((ratio(c, bg), name, sname) for name, c in icons.items() for sname, bg in surfaces.items()))
        print("  %-5s icon glyphs: worst %.2f (%s on %s), all >= 3.0: %s" % (
            theme, worst[0], worst[1], worst[2], "yes" if worst[0] >= 3.0 else "NO"))


def main():
    print("Desktop Plus icon colours as 16 px tab glyphs (non-text, need 3:1):")
    icon_report()
    print()
    print("Resolved derived tokens:")
    for name, val in [
        ("L --box-border-contrast-color", LIGHT["--box-border-contrast-color"]),
        ("D --box-background-color", DARK["--box-background-color"]),
        ("D --box-alt-background-color", DARK["--box-alt-background-color"]),
        ("D --box-border-contrast-color", DARK["--box-border-contrast-color"]),
        ("D --toolbar-background-color", DARK["--toolbar-background-color"]),
        ("L hover composite", L_HOVER),
        ("D hover composite", D_HOVER),
        ("L split-zone tint composite", over(P["blue-500"], 0.12, L_CARD)),
        ("D split-zone tint composite", over(P["blue-400"], 0.16, D_CARD)),
    ]:
        print("  %-34s %s" % (name, val))
    print()
    print("%-62s %-8s %-8s %6s  %s" % ("pair", "fg", "bg", "ratio", "result"))
    for label, fg, bg, need in PAIRS:
        r = ratio(fg, bg)
        verdict = "info" if need == 1.0 else ("PASS" if r >= need else "FAIL")
        print("%-62s %-8s %-8s %6.2f  %s (>= %.1f)" % (label, fg, bg, r, verdict, need))


if __name__ == "__main__":
    main()
