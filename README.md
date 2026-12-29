# Snap

An image editor that runs in the browser: layers, selections, brushes, text, adjustments and effects, without the weight of a full studio program. The sibling of [Snip](https://github.com/Melkoh02/video-editor), with the same look. Made for desktop first, and it works on a phone too.

Pictures never leave your device.

## What it does

- **Layers** with opacity and 15 blend modes. Drag to reorder, double-click to rename, merge or flatten
- **Move, resize and turn** a layer, or only the part you selected
- **Masks** hide parts of a layer without erasing them: the eraser hides, the brush brings back, and a gradient fades
- **Select** by rectangle, ellipse, lasso, corner by corner, with a brush or by colour, then add, take away or keep the overlap. Grow, shrink, soften or invert it
- **Paint** with a brush, eraser, fill or gradient. The brush can also draw single pixels
- **Fix** with the clone tool, heal spots from what is around them, or blur, sharpen, lighten, darken and smudge by brush
- **Shapes and text**, each on its own layer. Text stays editable until you paint on it
- **Eleven adjustments, with curves, and eleven effects**, previewed as you move the sliders, and limited to the selection if there is one
- **Crop, resize, rotate and flip**, and change the canvas around the picture
- **History** to go back to any step
- **Projects** are kept in the browser as you work, layers included
- Install it as an app. Once opened, it also works without a connection
- Open, drop or paste pictures. Export as PNG, JPG or WebP

## Development

```sh
npm install
npm run dev
```

`npm run lint`, `npm test` and `npm run build` are the checks to pass before a commit.

| Folder | What is in it |
| --- | --- |
| `src/editor` | The document, tools, pixels and undo. Nothing here knows about React |
| `src/ui` | The interface |

A layer's canvas is never drawn on once it is part of the document. Every edit makes a new one, which is what lets undo keep the old. While something is being dragged, `live.ts` holds what is on screen.
