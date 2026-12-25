# Backdraft

**HTML to editable Figma frames.** Backdraft is a Claude Code plugin that rebuilds a coded HTML page as editable Figma frames.

Claude measures your page in Chrome and writes a small Figma plugin for it. You import that plugin in the Figma desktop app and run it. You get auto layout, named layers, editable text, components and colour variables. It needs no Figma MCP server and no paid Figma plan.

## Install

In Claude Code:

```
/plugin marketplace add ravindux/backdraft
/plugin install backdraft@backdraft
```

You also need [Node](https://nodejs.org) 18 or newer, Google Chrome and the Figma desktop app.

## Use

Open your project in Claude Code and ask, for example:

> Rebuild index.html as Figma frames, mobile and desktop, plus the open menu.

Claude creates a `figma-plugin` folder. Then, in Figma: **Plugins → Development → Import plugin from manifest…**, choose `figma-plugin/manifest.json`, and run it.

New frames appear to the right of what is on the page. Nothing existing is changed, and a second run adds a second set.

## What is checked before you get it

The generated plugin runs against a strict imitation of the Figma API in Chrome. Text, line breaks, fonts, colours, positions, borders, icons and pixels are compared with your page. A second run, a missing font and a run that fails halfway are tested too.

This is not a test in Figma itself. Look over line breaks, photo crops and gradients after the first run.

## Limits

- Claude builds each page by hand, so this takes longer than an automatic importer. In return the layers are clean.
- Fonts must be available in Figma.
- Images must be PNG, JPG or GIF, 4096 px at most. Claude can convert others.
- Animations, videos and hover effects are left out. Gradients keep fixed colours.

## What it installs

The first use installs four npm packages (Playwright, Figma's typings, TypeScript, Acorn) in `~/.cache/backdraft`. Your project gets only the `figma-plugin` folder. Figma plugins made with this have no network access.

## Example

`examples/demo` holds a small page and its finished plugin. Import `examples/demo/figma-plugin/manifest.json` to try it.

## Licence

MIT. The demo includes the Inter font under the SIL Open Font License.
