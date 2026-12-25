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

Ask, for example:

> Build this Figma design as a web page.

1. The first time, Claude puts the reader in `~/backdraft-reader`. In Figma: **Plugins → Development → Import plugin from manifest…** and choose `manifest.json` in that folder.
2. Select your frames, for example mobile and desktop. Run **Backdraft Reader**, click **Read frames**, then **Save file**.
3. Tell Claude where the file is.

The file holds the layers, texts, images, icons, variables and a picture of each frame. The reader changes nothing in Figma and has no network access. Claude then compares the finished page with those pictures in Chrome.

You need edit access to the Figma file. Fonts are named but not included. Prototype links, animations and video are not read.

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
