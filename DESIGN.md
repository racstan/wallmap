# Wallmap uses Lineage's look (copied from C:\Programming\design-md\designs\product\lineage\DESIGN.md, commit 385d771).
# Read Lineage's terms as Wallmap's: a Person card is an Image (picture fills the card, Caption below in the serif),
# a Lineage Link's gold line is a Wallmap Link, a Group frame is a Stack, the tree canvas is a Board (with its Backdrop
# drawn under everything). Roles with no Wallmap meaning (mythical, perspective, anonymous) stay unused.
---
version: alpha
name: Lineage
description: "A family-tree tool that feels like a private archive: ivory paper, deep ink, names set in a refined serif, and one thin gold line wherever descent crosses generations nobody knows."
colors:
  light:
    background: "#FAF7F0"
    canvas: "#F6F2E9"
    surface: "#FFFDF8"
    surface-2: "#F0EBDF"
    sidebar: "#F4F0E6"
    accent-surface: "#ECE5D6"
    border: "#E4DDCE"
    border-strong: "#D5CCB8"
    text: "#16192B"
    text-muted: "#5B5C6B"
    primary: "#1F2A4A"
    on-primary: "#FAF7F0"
    ring: "#3C5A99"
    gold: "#A5792A"
    gold-wash: "#F3E8CB"
    mythical: "#7B3FA0"
    mythical-wash: "#EBDDF5"
    perspective: "#2F5D9E"
    anonymous: "#8A8374"
    success: "#2F6F52"
    warning: "#9A5B10"
    danger: "#B02F2F"
  dark:
    background: "#12141C"
    canvas: "#0E1017"
    surface: "#181B25"
    surface-2: "#222633"
    sidebar: "#0F1118"
    accent-surface: "#272B3A"
    border: "#2A2E3C"
    border-strong: "#363B4D"
    text: "#F4EFE3"
    text-muted: "#A5A69F"
    primary: "#C9D3EE"
    on-primary: "#12141C"
    ring: "#7B97D6"
    gold: "#DDB867"
    gold-wash: "#2D2616"
    mythical: "#B98BE0"
    mythical-wash: "#271C33"
    perspective: "#7FA8E6"
    anonymous: "#8D8A80"
    success: "#6BBF98"
    warning: "#E3A94A"
    danger: "#E27676"
  colour-blind-safe:
    note: "Replaces the colour roles below when the setting is on. Meaning is carried by line pattern and icons first, colour second; no red/green pairs; blue and orange are the only two hue signals."
    light: { gold: "#9A6B00", mythical: "#9B2F82", mythical-wash: "#F4DDEC", perspective: "#0072B2", warning: "#B25A00", danger: "#7A1F1F", success: "#1F5F7A" }
    dark: { gold: "#F0C24B", mythical: "#E58FCB", mythical-wash: "#33202D", perspective: "#56B4E9", warning: "#E69F00", danger: "#F0A0A0", success: "#56B4E9" }
typography:
  name-display:
    fontFamily: Cormorant Garamond
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.01em
  name-card:
    fontFamily: Cormorant Garamond
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.2
  name-chip:
    fontFamily: Cormorant Garamond
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.2
  page-title:
    fontFamily: Cormorant Garamond
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.015em
  heading-md:
    fontFamily: Figtree
    fontSize: 17px
    fontWeight: 600
    lineHeight: 1.4
  body-md:
    fontFamily: Figtree
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
  body-sm:
    fontFamily: Figtree
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
  label-sm:
    fontFamily: Figtree
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
  label-caps:
    fontFamily: Figtree
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.09em
  dates:
    fontFamily: Figtree
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    fontFeatureSettings: "tnum"
  span-label:
    fontFamily: Cormorant Garamond
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1
    fontStyle: italic
rounded:
  sm: 6px
  md: 10px
  lg: 14px
  card: 14px
  chip: 9999px
  panel: 16px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 40px
  3xl: 64px
  control-height: 36px
  header-height: 56px
  sidebar-width: 248px
  sidebar-rail: 48px
  card-width: 220px
  card-height: 84px
  chip-height: 28px
  generation-gap: 72px
  sibling-gap: 28px
  gold-gap: 120px
motion:
  quick:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  base:
    duration: 260ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  zoom:
    duration: 340ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  perspective:
    duration: 420ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 1, 1)
canvas:
  line-weight:
    certain: 2px
    probable: 1.5px
    uncertain: 1px
    unknown: 1px
  line-style:
    biological: "solid"
    adoptive: "solid, 1.5px, with a small open ring at the child end"
    step: "long dash (8 3)"
    foster: "short dash (4 3)"
    donor-surrogate: "dot-dash (1 3 6 3)"
    unknown: "dotted (1 4), muted colour"
    partnership: "double hairline between the two Persons, never a parent line"
  gold-spine: { width: 2px, glow: "gold at 18% blur 6px", ghost-tick-gap: 14px }
  alternative: { opacity: 0.35, width: 1px }
  faded: { opacity: 0.22 }
  hit-area: 12px
components:
  button-primary:
    backgroundColor: "{colors.light.primary}"
    textColor: "{colors.light.on-primary}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 8px 16px
  button-outline:
    backgroundColor: transparent
    textColor: "{colors.light.text}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 8px 16px
    borderColor: "{colors.light.border-strong}"
  button-ghost:
    backgroundColor: transparent
    textColor: "{colors.light.text}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 8px 16px
  card:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.text}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 24px
    borderColor: "{colors.light.border}"
  input:
    backgroundColor: transparent
    textColor: "{colors.light.text}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 4px 12px
    borderColor: "{colors.light.border-strong}"
  input-focus:
    borderColor: "{colors.light.ring}"
  person-card:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.text}"
    typography: "{typography.name-card}"
    rounded: "{rounded.card}"
    width: 220px
    height: 84px
    padding: 14px 16px
    borderColor: "{colors.light.border}"
  person-card-selected:
    borderColor: "{colors.light.primary}"
  name-chip:
    backgroundColor: "{colors.light.surface}"
    textColor: "{colors.light.text}"
    typography: "{typography.name-chip}"
    rounded: "{rounded.chip}"
    height: 28px
    padding: 4px 12px
    borderColor: "{colors.light.border}"
  folded-cluster:
    backgroundColor: "{colors.light.surface-2}"
    textColor: "{colors.light.text}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.chip}"
    height: 32px
    padding: 4px 14px
    borderColor: "{colors.light.border-strong}"
  anonymous-knot:
    backgroundColor: "{colors.light.canvas}"
    textColor: "{colors.light.anonymous}"
    typography: "{typography.label-caps}"
    rounded: "{rounded.full}"
    width: 28px
    height: 28px
    borderColor: "{colors.light.anonymous}"
  generation-span-label:
    backgroundColor: "{colors.light.gold-wash}"
    textColor: "{colors.light.gold}"
    typography: "{typography.span-label}"
    rounded: "{rounded.chip}"
    padding: 3px 10px
    borderColor: "{colors.light.gold}"
  ghost:
    backgroundColor: transparent
    textColor: "{colors.light.anonymous}"
    typography: "{typography.name-chip}"
    rounded: "{rounded.chip}"
    height: 24px
    padding: 2px 12px
    borderColor: "{colors.light.gold}"
  warning-note:
    backgroundColor: "color-mix(in srgb, #9A5B10 6%, transparent)"
    textColor: "{colors.light.text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px 12px
    borderColor: "color-mix(in srgb, #9A5B10 30%, transparent)"
  settings-row:
    backgroundColor: transparent
    textColor: "{colors.light.text}"
    typography: "{typography.body-md}"
    padding: 16px 0
    borderColor: "{colors.light.border}"
  settings-preview:
    backgroundColor: "{colors.light.canvas}"
    rounded: "{rounded.lg}"
    padding: 24px
    borderColor: "{colors.light.border}"
  tooltip:
    backgroundColor: "{colors.light.primary}"
    textColor: "{colors.light.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 6px 12px
---

# Lineage

## Overview

Lineage is a private archive of who came from whom, and it is dressed like one: warm ivory paper, deep blue-black ink, names set in a refined serif, and a single thin line of gold wherever descent runs through generations nobody knows. The canvas is the product. Everything else (sidebar, header, panels, settings) stays quiet and out of its way so a tree of ten thousand people still feels calm.

Three rules shape every choice:

1. **Names are the only loud thing.** A Person is a name in a serif and a line of dates in a small sans. Nothing else on a card competes with it.
2. **Gold means one thing: a Lineage Link.** Descent across unknown generations is the idea of the product, so it alone gets the accent colour. Gold is never used for buttons, selection, warnings or decoration.
3. **Less ink as the tree grows.** Zooming out removes detail in steps (card, chip, dot, cluster) rather than shrinking everything. Lines thin and fade with distance; only the Perspective and Lineage Links stay legible.

Controls are the Bindery/NertiaKit app shell in a calmer key (sidebar, 56px header, 36px controls). Only the canvas vocabulary below is new.

## Colors

- **Ivory and ink.** Light mode: page `#FAF7F0`, canvas a shade deeper `#F6F2E9` so cards lift off it, cards `#FFFDF8`, text deep ink `#16192B`. Dark mode is a blue-black night (`#12141C`, canvas `#0E1017`) with warm ivory text `#F4EFE3`, so it never goes cold.
- **Muted text is allowed here**, but only for dates, hints and labels, and it stays above 4.5:1 contrast (`#5B5C6B` on ivory). Names are always full ink.
- **Primary** is ink navy `#1F2A4A` (soft periwinkle `#C9D3EE` in dark) for buttons, the selected Person and links. Focus rings use `ring`.
- **Gold** (`#A5792A` light, `#DDB867` dark) with a pale `gold-wash` fill. Used only for the Lineage Link spine, the Generation Span label, Ghost outlines and the "link" icon in the Link editor. Nowhere else.
- **Mythical purple** (`#7B3FA0` light, `#B98BE0` dark, wash `#EBDDF5` / `#271C33`; reddish `#9B2F82` / `#E58FCB` in the colour-blind-safe variant) marks Mythical Descent (ADR 0007): Mythical Relationships and Lineage Links, and the card edge of a Mythical Person. It sits well apart from gold (hue) and Perspective blue (hue and lightness). Confidence weights and dotting stay on purple lines; only the colour changes.
- **Perspective blue** (`#2F5D9E` light, `#7FA8E6` dark) marks the chosen Person's direct line. It is deliberately a different hue from the navy primary and from gold, so the three roles never blur.
- **Anonymous stone** (`#8A8374`) is for Anonymous Persons and Ghosts: a warm grey that reads as "someone, unnamed".
- **Status:** success forest green, warning deep amber, danger brick. Warnings are quiet (see Components) and always carry an icon and words.
- **Relationship kind is never a colour.** Kinds differ by line pattern (below); colour is reserved for gold, Perspective and status. This keeps the picture readable for everyone and calm for everyone.

### Colour-blind-safe variant

A setting (with a live preview) swaps in the `colour-blind-safe` roles. It already rests on patterns, so the changes are small and targeted:

- Hues are limited to blue and orange/amber (Okabe-Ito family); no red/green pairs. Success becomes blue, danger a dark claret plus an icon.
- Gold becomes a stronger amber (`#9A6B00` / `#F0C24B`) and the Lineage Link spine is drawn as **two parallel hairlines** instead of one gold line, so it is recognisable by shape even in greyscale.
- Perspective blue (`#0072B2` / `#56B4E9`) gains a **2px halo** around the highlighted line.
- Warning and the gold spine never share a hue family cue alone: warnings carry a triangle icon, the spine carries the Generation Span label.
- Confidence keeps its line-weight and dotting cues unchanged; nothing about Confidence ever depended on colour.

## Typography

- **Names in Cormorant Garamond** (free): the refined serif. Semibold 600 so it holds up at small chip size. Display 28px for the Person page title, 20px on cards, 15px on chips, italic 14px for the Generation Span label. Page titles are 32px.
- **Everything else in Figtree** (free): 15px body, 13px small and labels, 11px caps labels with wide tracking (section headings, Evidence kind).
- **Dates** (Fuzzy Dates such as "c. 1840", "1812–1820", "before 600 BCE") are 13px Figtree in tabular figures, always on their own line under the name, never bold.
- Hierarchy comes from size, weight and spacing; names are never tinted.
- At the smallest zoom the label drops out before it gets illegible: below 11px effective size, text is hidden rather than shrunk.

## Layout

- **App shell:** collapsible sidebar (248px, 48px rail; remembered), 56px header, one detail panel that slides in from the right and is also collapsible and remembered. The canvas fills everything else edge to edge.
- **Canvas spacing:** generations are 72px apart, siblings 28px, a Partnership pair sits 16px apart under a shared hairline. Generous gaps are the luxury; the layout never packs cards tighter to fit more on screen, it folds instead (see Folded clusters).
- **A Lineage Link needs room:** its vertical run is at least 120px so the spine, its Span label and (when expanded) Ghost ticks can breathe.
- **Settings pages:** a single 640px column. Each setting is a row: label, one-line hint beneath in muted text, control on the right. A **live preview** pane (a tiny canvas on `canvas` colour with real sample Persons) sits at the top and changes as the control changes. Group headings are caps labels.
- **Density:** medium and airy. Controls 36px (32 small). Panels pad 24px.

## Elevation & Depth

Almost flat. Person cards have a 1px warm border and no shadow at rest; selected gets the primary border and a faint 8px soft shadow. Panels, menus and popovers use one soft shadow (`0 8px 24px` at 8% ink). In dark mode depth is tonal: cards a step lighter than the canvas, sidebar a step darker. No glass or blur on the canvas itself (it must stay fast and calm); a faint gold glow (blur 6px, 18% gold) is allowed only behind the Lineage Link spine.

## Shapes

14px corners on Person cards and large panels, 10px on buttons and inputs, full pills for name chips, folded clusters and the Span label, circles for Anonymous knots. Lines have round caps; nothing on the canvas has a sharp corner except the line joins of the tree itself, which turn in soft 10px elbows.

## Motion & Micro-interaction

- One easing everywhere (`cubic-bezier(0.22, 1, 0.36, 1)`): 160ms hover and menus, 260ms panels and expanding a cluster or Link, 340ms zoom level changes (cards fold to chips with a cross-fade, never a pop), 420ms for the Perspective shift.
- **Perspective** fades everyone else to 22% over 420ms while the direct line sharpens; changing Perspective eases, it does not jump.
- **Expanding a Lineage Link** unfolds the Ghosts one at a time, top to bottom, 60ms apart; collapsing reverses it.
- Panning and zooming are direct (no easing lag on the pointer). Hover reveals a line's Evidence summary after 400ms.
- **Reduced motion:** all movement drops to instant or a plain cross-fade; nothing slides or staggers.

## Canvas vocabulary

All terms are from `GLOSSARY.md`.

### Person card (near zoom)
Ivory-white card, 220×84px, 14px corners, 1px warm border. Name in serif 20px (up to two lines, then an ellipsis), life dates beneath in 13px tabular Figtree, and nothing else. Persons known only by evidence ("Burial 14") use that as their name. A tiny corner dot appears only if the Person has an open warning. Selected: 1.5px primary border. Hover: border darkens one step; no movement.

### Name chip (middle zoom)
A 28px pill with the name only, serif 15px, same border and surface as a card. No dates. Lines attach to the chip's top and bottom edge.

### Dot (far zoom)
A 6px ink dot for a Person who is not in the Perspective; name shown on hover only. The Perspective line keeps its chips so the direct line stays readable at any zoom.

### Folded cluster ("+342")
When a group of Persons is too many to show, they fold into one pill: a count in Figtree 13px ("+342"), on `surface-2`, strong border, 32px tall, with a stacked-edge hint (two offset hairlines behind it). Click or Enter unfolds it with the 260ms expand; a small caret on hover tells the user it opens. A cluster never uses gold, even if it contains a Lineage Link.

### Lineage Link (gold spine)
A **2px gold line** running from the ancestor straight down to the descendant, with a soft gold glow. Midway sits the **Generation Span label**, a gold-outlined pill on `gold-wash` with the span in serif italic: "3", "4–7", or "?" when unknown. When the user expands the Link, the spine becomes a dotted run of **Ghosts**: one small outlined pill per unknown generation (gold 1px outline, `anonymous` text "generation"), on the line 14px apart. Ghosts are visibly "not people": hollow, no fill, no card. A Split drops a real Person onto the spine and the spine becomes two shorter ones.

### Anonymous Person (knot)
A 28px hollow circle in `anonymous` stone with a "?" in caps-label type and a 1px border. Lines from two or more descent paths meet at the knot, so a shared unknown ancestor reads as a point where lines tie together. It is solid-lined (it is a Person), never gold. If it is named later it simply grows into a chip.

### Relationship lines, by kind
Colour is never used for kind; all are ink at 70% (muted stone when the kind is unknown).

| Kind | Line |
|---|---|
| Biological | solid |
| Adoptive | solid, with a small open ring at the child end |
| Step | long dash |
| Foster | short dash |
| Donor / surrogate | dot-dash |
| Unknown | dotted, in stone |
| Tree-defined kind | its own pattern, chosen in settings from the same set |
| Partnership | double hairline between partners (not a parent line) |

Biological, adoptive and step are the three the eye should tell apart at a glance; the rest are intentionally subtle.

### Confidence
Shown by **weight and dotting**, never by colour: certain 2px solid, probable 1.5px, uncertain 1px, unknown 1px with wide gaps. It stacks with the kind pattern (an uncertain adoptive line is thin, solid, with its ring). A small caps "Evidence" label appears only in the detail panel and on hover.

### Mythical Descent (purple)
A tie is drawn purple when it is marked Mythical or either Person on it is Mythical. A Mythical Lineage Link keeps the spine, Span label and Ghosts, in purple instead of gold. A Mythical Person has a 2.5px purple card edge. The **Handover Point** (a non-Mythical Person with a Mythical tie above them) wears a small half-purple disc on the top-right corner of their card: the line changes from purple to normal there. The personal setting "Show mythical descent" (on by default) hides Mythical Persons and ties from the Canvas without deleting anything.

### Alternatives (faint threads)
A competing Relationship or Lineage Link is drawn as a **faint 1px thread at 35% opacity**, following the same kind pattern, joining the same Person to the alternative parent. They stay quiet until hovered or until the user selects the Person, when they rise to 70% and show their own Evidence. They never receive gold or a bold line.

### Perspective
The chosen Person gets a 2px **Perspective blue** ring. Direct biological ancestors and descendants draw in Perspective blue at full strength with their chips full opacity; **everyone else fades to 22%** and loses their names below near zoom. A thin caps label in the header reads "Perspective: <name>". Leaving the Perspective restores everything with the same 420ms ease. Lineage Links in the direct line stay gold (blue sits on the Persons and lines, gold on the spine), so both meanings survive together.

### Warnings and the marked loop
Warnings are **quiet and dismissable**: a one-line `warning-note` (amber wash, thin amber border, small triangle icon, plain words, a "Dismiss" ghost button). They live in the detail panel and as a 6px amber dot on the card corner, never as modals and never as toasts that cover the canvas. A **loop** (a Person who is their own ancestor) is marked on the canvas with a dashed amber ring around the loop's members and one amber note, not blocked: Lineage refuses nothing, it only tells. Dismissing remembers the choice for that warning.

### Settings with hints and live preview
Every setting has a label, a one-line hint explaining what it changes in plain words, and a live preview of real sample Persons updating as the control moves. Defaults need no reading. A "Reset this" ghost button sits at the row's right and appears only when changed.

## Voice & Content Strategy

- **Tone:** calm, exact, never alarmist. A warning says what it noticed and offers an action ("This person appears as their own ancestor. Review").
- **Capitalization:** sentence case; glossary terms are used exactly (Lineage Link, Generation Span, Ghost, Perspective) and not renamed in the interface.
- **Buttons:** verb plus object ("Add Person", "Split link", "Expand link").
- **Empty state:** a single faint gold line over a circle, a serif title ("No one here yet"), one line on what goes here and the action that fills it.
- **Numbers and dates:** tabular figures; Fuzzy Dates shown exactly as recorded ("c. 1840", "before 600 BCE").

## Components (shell)

- **`button-primary`**: ink-navy fill, ivory text, 36px, 10px corners; outline and ghost variants like Bindery's.
- **`input`**: transparent, strong border, 36px, focus shows a 1px `ring`.
- **`card`**: panels and settings groups, 14px corners, warm border, 24px padding.
- **`person-card`, `name-chip`, `folded-cluster`, `anonymous-knot`, `generation-span-label`, `ghost`, `warning-note`, `settings-row`, `settings-preview`**: as described under Canvas vocabulary.
- **`tooltip`**: ink fill, ivory text.

## Do's and Don'ts

- Do keep names in the serif and everything else in the sans.
- Do reserve gold for Lineage Links (spine, Span label, Ghosts) and nothing else.
- Do show kind by line pattern and Confidence by weight, so the tree reads in greyscale.
- Do fold and fade before shrinking; a huge tree should look sparser, not denser.
- Do keep warnings dismissable and out of the way.
- Don't use colour alone to carry meaning (kind, Confidence, status); pair with pattern, icon or words.
- Don't put gold on buttons, selection, charts or warnings.
- Don't use red/green pairs; the colour-blind-safe variant must work in greyscale.
- Don't animate faster than 160ms or with bounce; panning and zooming follow the pointer directly.
- Don't add shadows, gradients or blur to cards on the canvas.
