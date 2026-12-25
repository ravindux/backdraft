# Backdraft

**HTML to editable Figma frames, and Figma frames to code.** Backdraft is a Claude Code plugin that works in both directions. It needs no Figma MCP server, no access token and no paid Figma plan.

From HTML to Figma, Claude measures your page in Chrome and writes a small Figma plugin for it. You import that plugin in the Figma desktop app and run it. You get auto layout, named layers, editable text, components and colour variables.

From Figma to code, a small reader plugin saves the frames you select as a file, and Claude builds the page from it.

## Install

In Claude Code:

```
/plugin marketplace add ravindux/backdraft
/plugin install backdraft@backdraft
```

You also need [Node](https://nodejs.org) 18 or newer, Google Chrome and the Figma desktop app.

## HTML to Figma

Open your project in Claude Code and ask, for example:

> Rebuild index.html as Figma frames, mobile and desktop, plus the open menu.

Claude creates a `figma-plugin` folder. Then, in Figma: **Plugins → Development → Import plugin from manifest…**, choose `figma-plugin/manifest.json`, and run it.

New frames appear to the right of what is on the page. Nothing existing is changed, and a second run adds a second set.

## Figma to code

### 1. Import the reader, once

Ask Claude:

> Set up the Backdraft Reader.

Claude puts a small Figma plugin in `~/backdraft-reader`. In the Figma desktop app: **Plugins → Development → Import plugin from manifest…** and choose `manifest.json` in that folder.

### 2. Save your frames to a file

1. Select one or more frames, for example the mobile and desktop version of a page.
2. Run **Plugins → Development → Backdraft Reader**.
3. Click **Read frames**, then **Save file**. You get a file such as `backdraft-mobile-390.json`.

The file holds the layers, texts, images, icons, variables and a picture of each frame. The reader changes nothing in Figma and has no network access.

### 3. Let Claude read the file

If it is in your Downloads folder, ask:

> Build the Figma frames I just saved as a web page.

Claude takes the newest `backdraft-*.json` there. For a file somewhere else, give the path:

> Read ~/Desktop/backdraft-mobile-390.json and build it with the components in this project.

You can also ask about a design without building it:

> Read the Figma frames I just saved and list the colours, fonts and spacing.

After building, Claude compares the page with the pictures from Figma in Chrome and tells you what differs.

### Read a file without Claude

From a copy of this repository:

```
node skills/backdraft-read/scripts/read.js ~/Downloads/backdraft-mobile-390.json --out design
```

The `design` folder then contains:

| File | Content |
|---|---|
| `design.md` | Every visible layer with its size, layout, colours and text |
| `tokens.json` | The variables in use, with a value for each mode |
| `frames/` | A picture of each frame |
| `images/`, `icons/` | Original images, and icons as SVG |
| `tree.json` | The full layer data |

### Good to know

- You need edit access to the Figma file. With view access, duplicate it to your drafts first, if the owner allows it.
- After changes in Figma, save the frames again. The file does not update itself.
- The file contains your design's texts and images, so think before you commit or share it.
- Fonts are named but not included. Prototype links, animations and video are not read.

## What is checked before you get it

This part is about HTML to Figma. The generated plugin runs against a strict imitation of the Figma API in Chrome. Text, line breaks, fonts, colours, positions, borders, icons and pixels are compared with your page. A second run, a missing font and a run that fails halfway are tested too.

This is not a test in Figma itself. Look over line breaks, photo crops and gradients after the first run.

## Limits of HTML to Figma

- Claude builds each page by hand, so this takes longer than an automatic importer. In return the layers are clean.
- Fonts must be available in Figma.
- Images must be PNG, JPG or GIF, 4096 px at most. Claude can convert others.
- Animations, videos and hover effects are left out. Gradients keep fixed colours.

## What it installs

The first use installs four npm packages (Playwright, Figma's typings, TypeScript, Acorn) in `~/.cache/backdraft`. For HTML to Figma, your project gets only the `figma-plugin` folder. For Figma to code, the reader plugin goes in `~/backdraft-reader`. Figma plugins made with this have no network access.

## Example

`examples/demo` holds a small page and its finished plugin. Import `examples/demo/figma-plugin/manifest.json` to try it.

## Licence

MIT. The demo includes the Inter font under the SIL Open Font License.
