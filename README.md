# NDS Icon Extractor

A lightweight, client-side web tool for extracting icons from Nintendo DS, DSi/DSiWare, and Nintendo 3DS files directly in your browser. Everything runs locally with no server uploads or external dependencies.

## Features

- **DS & DSiWare Support** (`.nds`, `.dsi`, `.srl`, `.ids`, `.app`, raw banner `.bin`)
  - Extracts static DS icons as **PNG**
  - Extracts animated DSi/DSiWare icons as looping **GIF** with native `1/60s` frame timing
  - Fills transparent pixels with a solid white background
- **3DS Support** (`.smdh`, `.3dsx`, `.3ds`, `.cci`, `.cxi`, `.cfa`, `.cia`)
  - Decodes SMDH icons as **PNG**
  - Supports `.cia` files with an unencrypted Meta SMDH section even when the game content is encrypted
  - *Note: Standard encrypted `.3ds` / `.cxi` files (or `.cia` files without a Meta icon) must be decrypted first (e.g. with GodMode9).*
- **Live Pixel-Art Preview & Scaling**
  - Nearest-neighbor scaling (`1x`–`16x` for DS/DSiWare; `1x`–`12x` for 3DS)
- **Batch Upload & ZIP Export**
  - Upload or drag-and-drop multiple files at once
  - Click any game in the list to switch the live preview
  - Scale all icons together or toggle **Individual sizes** to pick a separate size per game
  - Downloads multiple icons bundled into `icons.zip`

## Usage

Open [this page](http://www.officialjh.com/nds-icon-extractor/) to use the tool, or download the files in the repo to run it locally.

## AI Disclosure

Portions of this project's code and documentation were developed with the assistance of AI, but all code was inspected manually to ensure it actually works and doesn't suck.
