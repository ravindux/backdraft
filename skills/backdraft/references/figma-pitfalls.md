# Figma plugin pitfalls

The helpers in `plugin-base.js` already deal with most of these. Read this before writing calls of your own.

## Sizing
- `resize()` switches hugging off on both axes. Resize first, then set `layoutSizingHorizontal` and `layoutSizingVertical`.
- `resize()` rejects a size of 0. An empty hugging frame can report 0.
- `FILL` works only after the node is inside an auto layout parent, and collapses if that parent hugs on the same axis.
- `HUG` works only on auto layout frames and on text inside them.
- Absolute layers cannot use `FILL`. Give them a size and constraints.
- `counterAxisAlignItems` has no "stretch". Let the children fill instead.
- Side by side with equal height, where the text decides the height: build the text side first, read its `height`, and give that number to the other side.

## Borders and spacing
- A CSS border takes up space. Add it to the padding: border 1 and padding 16 become 17. For this, `strokesIncludedInLayout` must be `false`, or Figma counts the border twice. The helpers set it; set it yourself, after `layoutMode`, on frames you create without them.
- Margins do not exist. Use the gap, or a wrapping frame with padding if the gaps differ.
- `justify-content: space-between` maps to `SPACE_BETWEEN`. Often it is steadier to let one child fill.
- Overlapping borders (`margin-left: -1px`) become a gap of -1.
- CSS grid columns become rows of children that fill, or have fixed widths.

## Text
- Load every font before touching text, and set `fontName` before `characters`.
- `lineHeight` and `letterSpacing` are objects. CSS `-.04em` is -4 percent.
- New text sizes itself on both axes. For wrapping text, set the width and then `textAutoResize = 'HEIGHT'`.
- One text layer has one paragraph layout. Split a heading whose lines differ in size into several text layers.
- Inline text in a block with a larger line height takes the line height of the block. Use the measured height.
- Padding around inline elements, such as footnote marks, cannot be copied. If it decides where a line breaks, add the same padding to the frame around the text.

## Colours and images
- Colours run from 0 to 1. Solid paints have no alpha in `color`; use `opacity`. Gradient stops, shadows and variables do have an alpha.
- `setBoundVariableForPaint()` returns a new paint, and works only for solid paints.
- `object-fit: cover` with `object-position` is image mode `CROP` with a transform from layer space to image space. For a visible share `w` of the width and a position `x`, the first row is `[w, 0, (1 - w) * x]`. The helper `photo()` does this.
- A gradient with stops in px is easiest as a layer of exactly that height.
- `currentColor` in an SVG becomes black. Recolour the shapes afterwards.

## Components
- Add component properties to each variant before combining, and read the generated keys from the instance.
- `combineAsVariants()` needs components with the same property names. Every combination has to exist.
- After combining, all variants lie on top of each other until the set gets a layout.

## The sandbox
- Keep to ES2017. The build step checks this.
- With `documentAccess: "dynamic-page"`, use the async versions of the variable and node getters.
- There is no DOM, no `atob` and no network. Use `figma.base64Decode()` for embedded images.
- Every created node lands on the page until it is appended, so a failed run leaves loose layers unless they are removed.
