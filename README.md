# Pixel Art Studio

A pixel art editor that runs entirely in the browser: <https://pixelart.eastongibson.com>

No build step and no dependencies. Your work is autosaved in the browser and never uploaded.

## Features

- Canvas from 1×1 to 512×512, with resize, scale, crop, flip and rotate
- Pencil (pixel-perfect mode), eraser, fill, color picker, line, rectangle, ellipse, select/move
- Shift every pixel up, down, left or right (all layers and frames, or just one), with wrap-around
- Any color with opacity, hex input, preset palettes, `.gpl` / `.hex` palette import
- Layers, animation frames, onion skinning, mirror drawing, tiled preview, undo/redo
- Import: project files, PNG, JPEG, WebP, BMP, animated GIF, palettes (drag and drop or paste)
- Export: PNG, animated GIF, sprite sheet, SVG; save and reopen `.pxl` projects
- Mouse, keyboard (press `?`) and touch
- A minimal view on phones: full-screen canvas with a few tools, and the rest one tap away

## Development

    npm start   # http://localhost:8000
    npm test    # needs Node 20+

## Deployment (GitHub Pages)

1. **Settings → Pages**: source *Deploy from a branch*, branch `main`, folder `/ (root)`.
2. At the DNS provider for `eastongibson.com`, add a `CNAME` record: `pixelart` → `easton873.github.io`.
3. In **Settings → Pages**, confirm the custom domain is `pixelart.eastongibson.com`,
   then enable **Enforce HTTPS** once the certificate has been issued.

Every push to `main` then redeploys the site.
