(function (global) {
    /**
     * Nintendo DS / DSiWare ROM & Banner Icon Parser
     * Supports static DS icons (banner versions 0x0001-0x0003)
     * and animated DSi/DSiWare icons (banner version 0x0103).
     */

const ICON_SIZE = 32;
const STATIC_BITMAP_OFFSET = 0x0020;
const STATIC_PALETTE_OFFSET = 0x0220;
const TITLE_JP_OFFSET = 0x0240;
const TITLE_EN_OFFSET = 0x0340;
const MIN_BANNER_SIZE = 0x0840;

const ANIM_BITMAPS_OFFSET = 0x1240;
const ANIM_PALETTES_OFFSET = 0x2240;
const ANIM_SEQUENCE_OFFSET = 0x2340;
const ANIM_SEQUENCE_COUNT = 64;
const MIN_DSI_BANNER_SIZE = 0x23C0;

const VALID_VERSIONS = new Set([0x0001, 0x0002, 0x0003, 0x0103]);

/**
 * Decode a 16-color BGR555 palette (32 bytes) into RGB triples.
 * Index 0 is transparent in DS/DSi icons and is filled with solid white (#ffffff).
 */
function decodePalette(view, offset) {
    const palette = new Array(16);
    palette[0] = [255, 255, 255];
    for (let i = 1; i < 16; i++) {
        const bgr = view.getUint16(offset + i * 2, true);
        const r5 = bgr & 0x1f;
        const g5 = (bgr >> 5) & 0x1f;
        const b5 = (bgr >> 10) & 0x1f;
        palette[i] = [
            (r5 << 3) | (r5 >> 2),
            (g5 << 3) | (g5 >> 2),
            (b5 << 3) | (b5 >> 2),
        ];
    }
    return palette;
}

/**
 * Decode a 32x32 4bpp tiled DS icon bitmap (512 bytes) into indexed pixels and RGBA bytes.
 */
function decodeBitmap(bytes, bitmapOffset, palette, flipH = false, flipV = false) {
    const indices = new Uint8Array(ICON_SIZE * ICON_SIZE);
    const rgba = new Uint8ClampedArray(ICON_SIZE * ICON_SIZE * 4);

    for (let ty = 0; ty < 4; ty++) {
        for (let tx = 0; tx < 4; tx++) {
            const tileOffset = bitmapOffset + (ty * 4 + tx) * 32;
            for (let py = 0; py < 8; py++) {
                const srcY = ty * 8 + py;
                const dstY = flipV ? ICON_SIZE - 1 - srcY : srcY;

                for (let px = 0; px < 8; px += 2) {
                    const packed = bytes[tileOffset + py * 4 + (px >> 1)];
                    const pair = [packed & 0x0f, (packed >> 4) & 0x0f];

                    for (let i = 0; i < 2; i++) {
                        const srcX = tx * 8 + px + i;
                        const dstX = flipH ? ICON_SIZE - 1 - srcX : srcX;
                        const dstIdx = dstY * ICON_SIZE + dstX;
                        const colorIdx = pair[i];

                        indices[dstIdx] = colorIdx;
                        const rgbaOffset = dstIdx * 4;
                        const [r, g, b] = palette[colorIdx];
                        rgba[rgbaOffset] = r;
                        rgba[rgbaOffset + 1] = g;
                        rgba[rgbaOffset + 2] = b;
                        rgba[rgbaOffset + 3] = 255;
                    }
                }
            }
        }
    }

    return {
        indices,
        palette,
        imageData: new ImageData(rgba, ICON_SIZE, ICON_SIZE),
    };
}

/**
 * Read a null-terminated UTF-16LE banner title (up to 128 chars).
 */
function readBannerTitle(view, offset) {
    if (offset + 256 > view.byteLength) return "";
    let chars = "";
    for (let i = 0; i < 128; i++) {
        const code = view.getUint16(offset + i * 2, true);
        if (code === 0) break;
        chars += String.fromCharCode(code);
    }
    return chars.replace(/\r?\n/g, " — ").trim();
}

/**
 * Parse a DS/DSiWare file (ROM or raw banner) and extract its icon frames.
 * @param {File} file
 * @returns {Promise<{title: string, version: number, isAnimated: boolean, frames: Array}>}
 */
    async function parseNdsIcon(file) {
    if (file.size < MIN_BANNER_SIZE) {
        throw new Error("File is too small to contain a DS/DSiWare icon banner.");
    }

    const headerBuf = await file.slice(0, Math.min(file.size, 0x200)).arrayBuffer();
    const headerView = new DataView(headerBuf);

    let bannerOffset = 0;
    const rawVersion = headerView.getUint16(0, true);
    const romBannerOffset = headerBuf.byteLength >= 0x6c ? headerView.getUint32(0x68, true) : 0;

    if (romBannerOffset >= 0x200 && romBannerOffset + MIN_BANNER_SIZE <= file.size) {
        bannerOffset = romBannerOffset;
    } else if (VALID_VERSIONS.has(rawVersion) && file.size <= 0x10000) {
        // Fallback: allow raw extracted banner files.
        bannerOffset = 0;
    } else {
        throw new Error(
            "No valid DS/DSiWare icon banner found. Encrypted DSi SD exports (.bin) must be decrypted to .nds, .dsi, or .srl first."
        );
    }

    const bannerLen = Math.min(0x2400, file.size - bannerOffset);
    const bannerBuf = await file.slice(bannerOffset, bannerOffset + bannerLen).arrayBuffer();
    const view = new DataView(bannerBuf);
    const bytes = new Uint8Array(bannerBuf);

    const version = view.getUint16(0, true);
    if (!VALID_VERSIONS.has(version)) {
        throw new Error(`Unsupported or invalid banner version (0x${version.toString(16).padStart(4, "0")}).`);
    }

    const title =
        readBannerTitle(view, TITLE_EN_OFFSET) ||
        readBannerTitle(view, TITLE_JP_OFFSET) ||
        file.name.replace(/\.[^.]+$/, "");

    const staticPalette = decodePalette(view, STATIC_PALETTE_OFFSET);
    const staticFrame = {
        ...decodeBitmap(bytes, STATIC_BITMAP_OFFSET, staticPalette, false, false),
        durationTicks: 0,
    };

    if (version !== 0x0103 || bannerLen < MIN_DSI_BANNER_SIZE) {
        return {
            system: "DS",
            title,
            width: ICON_SIZE,
            height: ICON_SIZE,
            version,
            isAnimated: false,
            frames: [staticFrame],
        };
    }

    // Parse 8 animation palettes.
    const animPalettes = new Array(8);
    for (let i = 0; i < 8; i++) {
        animPalettes[i] = decodePalette(view, ANIM_PALETTES_OFFSET + i * 0x20);
    }

    // Parse up to 64 animation sequence tokens.
    const frames = [];
    for (let i = 0; i < ANIM_SEQUENCE_COUNT; i++) {
        const token = view.getUint16(ANIM_SEQUENCE_OFFSET + i * 2, true);
        if (token === 0) break;

        const durationTicks = Math.max(1, token & 0xff);
        const bitmapIndex = (token >> 8) & 0x07;
        const paletteIndex = (token >> 11) & 0x07;
        const flipH = (token & 0x4000) !== 0;
        const flipV = (token & 0x8000) !== 0;

        const decoded = decodeBitmap(
            bytes,
            ANIM_BITMAPS_OFFSET + bitmapIndex * 0x200,
            animPalettes[paletteIndex],
            flipH,
            flipV
        );

        frames.push({
            ...decoded,
            durationTicks,
        });
    }

    if (frames.length === 0) {
        return {
            system: "DS",
            title,
            width: ICON_SIZE,
            height: ICON_SIZE,
            version,
            isAnimated: false,
            frames: [staticFrame],
        };
    }

    const isAnimated = frames.length > 1;
    return {
        system: isAnimated ? "DSiWare" : "DS",
        title,
        width: ICON_SIZE,
        height: ICON_SIZE,
        version,
        isAnimated,
        frames,
    };
}

    global.NdsIcon = { parseNdsIcon };
})(window);
