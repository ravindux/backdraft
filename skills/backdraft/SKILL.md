---
name: backdraft
description: Backdraft turns HTML into Figma. Rebuild a coded HTML page or prototype as editable Figma frames by writing a local Figma development plugin (manifest.json and code.js) that the user imports in the Figma desktop app. Use when someone wants an HTML page, prototype or website in Figma as real layers with auto layout, components and colour variables, especially without the Figma MCP server or after its call limit is reached. For the other direction, Figma designs to code, use the backdraft-read skill.
---

# Backdraft: HTML to editable Figma frames

You write a Figma plugin for one specific page. The scripts here measure the page in Chrome, add the shared base code and test the result against a strict mock of the Figma API. You write the page itself, so that layers, names and components make sense to a designer.

The coded page is the source of truth for text, sizes and colours. Do not call Figma MCP tools unless the user asks for them.

`SKILL` below stands for the folder of this file. `OUT` is the folder for the plugin, `figma-plugin/` in the user's project unless they name another. If `OUT` already holds a plugin that did not come from this skill, use another folder.

## 1. Set up

Needs Node 18 or newer and Google Chrome.

```
node SKILL/scripts/setup.js
```

This installs four pinned npm packages in `~/.cache/backdraft`, never in the user's project. Tell the user before the first install. If Chrome or Node is missing, say so and stop: without measurements the result would be a guess.

## 2. Read the page and choose the frames

Read the HTML, CSS and JavaScript completely. For a framework project, use the address of the running dev server as `page`.

Unless the user says otherwise, build:
- the full page at one mobile and one desktop width (390 and 1440 if the design gives no hint)
- states that matter and look different: open menu, scrolled header, other carousel slides
- a "Components" sheet for buttons, fields and other repeated controls

Ask only if the choice of frames is really unclear.

## 3. Write `OUT/figma-build.json`

`examples/demo/figma-plugin/` in the plugin's root folder (two levels above `SKILL`) is a complete example. Keys:

- `name`: project name, used for the plugin and the variable collection
- `page`: path relative to this file, or a URL
- `fonts`: every family and style, with Figma's style names. These can differ per font ("SemiBold" or "Semi Bold"); the plugin reports a missing font by name.
- `colours`: name to `#rrggbb`. Take the names from the CSS custom properties. Opacity is set where a colour is used.
- `images`: name to file. PNG, JPG or GIF, 4096 px at most. Convert WebP, AVIF and SVG pictures into a temporary file first.
- `frames`: one entry for each frame, except the components sheet
  - `name`, `width`, `height` (viewport), `selector` (`body` by default)
  - `sections`: layer name to CSS selector. The plugin compares these heights when it runs in Figma, so list every large section of the full pages.
  - `steps`: actions that bring the page into the state: `{"click": "sel"}`, `{"scrollTo": 640}`, `{"scrollLeft": ["sel", 2]}`, `{"type": ["sel", "text"]}`, `{"eval": "js"}`, `{"wait": 500}`
  - `allow`: known text offsets, as `{"text": "part of the line", "dx": 4, "dy": 0, "why": "reason"}`
  - `pixels`: highest share of differing pixels in percent, 1 by default
  - `tiles`: how many 16 px areas may differ in average colour, 0 by default

## 4. Measure

```
node SKILL/scripts/measure.js OUT/figma-build.json > <temporary file>
```

Prints position, size, font, colour, spacing and pseudo-elements of every element, per frame, and writes `OUT/measured.json`. The output is long, so save it and read the parts you need. Use these numbers with the CSS, never estimates.

## 5. Write `OUT/page.js`

Read `SKILL/assets/plugin-base.js` for the helpers and `SKILL/references/figma-pitfalls.md` for the rules. Then define `buildBoards()`, which returns columns of boards: `[[mobilePage], [mobileMenu, [slide1, slide2]], [desktopPage], [components]]`. Board names must equal the frame names in the config.

- Copy the text exactly, including special spaces, written as `\u00a0`. Legal text and numbers must not change by a character.
- One function per section, shared by the widths where the structure is the same.
- Auto layout everywhere. Use `pin()` for layers that CSS positions absolutely, `canvasFrame()` for sliders and charts.
- Name layers after their purpose ("Price", "Risk notice"), not their type.
- Build the components first. Link texts that change with `linkText()`; use variants for anything else, since the mock rejects other changes inside instances.
- Give parents a width before their children fill them. The helpers do this when you work from the outside in.

## 6. Build, test, fix

```
node SKILL/scripts/embed.js OUT/figma-build.json
node SKILL/scripts/test.js OUT/figma-build.json
```

The test compares text, line breaks, fonts, colours, positions, boxes, icons and pixels. It also covers a second run, existing content, a missing font and a run that fails halfway. `--all` lists the passed checks too.

Fix `page.js`, not the generated `code.js`, and repeat until everything passes. Look at the pictures in the folder that the test prints, at least the full pages and one state each: a check can miss what an eye sees.

Do not hide a real difference with `allow`, `pixels` or `tiles`. Use them only for something Figma cannot do, and mention it at handover. "MOCK: mock lacks …" means the mock does not support that property. Choose another way, or extend the mock strictly according to Figma's typings in `~/.cache/backdraft`.

## 7. Hand over

The mock is not Figma. Say plainly that the plugin has not run in Figma itself, and that line breaks, crops, gradients and icons need a look there. Give:

1. Figma desktop app → open the file and the page → **Plugins → Development → Import plugin from manifest…** → `OUT/manifest.json`
2. Run it from **Plugins → Development**.
3. Read the message at the bottom. It lists sections whose height differs from Chrome, and variables that were left alone.

Also mention: frames are added to the right of existing content, a second run adds a new set, only local variables with the same name and colour are reused, gradients have fixed colours, and changed images or texts need steps 5 and 6 again. List what was left out.

If the user reports an error from Figma, fix the cause and make the mock reject it as well.
