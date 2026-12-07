(function (global) {
    /**
     * Pure-JS Lossless Animated GIF89a Encoder for 16-color indexed DS/DSiWare icons.
     * Uses per-frame Local Color Tables and 4-bit LZW compression with solid white background (index 0).
     */

const ICON_SIZE = 32;

function pushUint16LE(out, value) {
    out.push(value & 0xff, (value >> 8) & 0xff);
}

function pushAscii(out, str) {
    for (let i = 0; i < str.length; i++) {
        out.push(str.charCodeAt(i));
    }
}

function scaleIndicesNearest(indices, targetSize) {
    if (targetSize === ICON_SIZE) return indices;

    const scaled = new Uint8Array(targetSize * targetSize);
    const scale = targetSize / ICON_SIZE;

    for (let y = 0; y < targetSize; y++) {
        const srcRow = Math.floor(y / scale) * ICON_SIZE;
        const dstRow = y * targetSize;
        for (let x = 0; x < targetSize; x++) {
            scaled[dstRow + x] = indices[srcRow + Math.floor(x / scale)];
        }
    }
    return scaled;
}

function lzwEncode4Bit(pixels) {
    const minCodeSize = 4;
    const clearCode = 1 << minCodeSize; // 16
    const eoiCode = clearCode + 1;      // 17

    const table = new Int16Array(65536);
    table.fill(-1);

    let codeSize = minCodeSize + 1; // 5
    let nextCode = eoiCode + 1;     // 18

    const compressed = [];
    let bitBuf = 0;
    let bitCount = 0;

    function writeBits(code, size) {
        bitBuf |= code << bitCount;
        bitCount += size;
        while (bitCount >= 8) {
            compressed.push(bitBuf & 0xff);
            bitBuf >>>= 8;
            bitCount -= 8;
        }
    }

    writeBits(clearCode, codeSize);

    let prefix = pixels[0];
    for (let i = 1; i < pixels.length; i++) {
        const k = pixels[i];
        const key = (prefix << 4) | k;
        const match = table[key];

        if (match !== -1) {
            prefix = match;
        } else {
            writeBits(prefix, codeSize);

            if (nextCode < 4095) {
                table[key] = nextCode++;
                if (nextCode > (1 << codeSize) && codeSize < 12) {
                    codeSize++;
                }
            } else {
                writeBits(clearCode, codeSize);
                table.fill(-1);
                codeSize = minCodeSize + 1;
                nextCode = eoiCode + 1;
            }

            prefix = k;
        }
    }

    writeBits(prefix, codeSize);
    writeBits(eoiCode, codeSize);

    if (bitCount > 0) {
        compressed.push(bitBuf & 0xff);
    }

    return compressed;
}

/**
 * Encode decoded DSiWare frames into a transparent looping GIF Blob.
 * @param {Array<{indices: Uint8Array, palette: Array<number[]>, durationTicks: number}>} frames
 * @param {number} targetSize - Output width and height in pixels (multiple of 32)
 * @returns {Blob}
 */
function encodeAnimatedGif(frames, targetSize) {
    const out = [];

    // Header
    pushAscii(out, "GIF89a");

    // Logical Screen Descriptor (no Global Color Table; each frame uses a 16-color LCT)
    pushUint16LE(out, targetSize);
    pushUint16LE(out, targetSize);
    out.push(0x70, 0x00, 0x00);

    // Netscape 2.0 Looping Extension (0 = infinite loop)
    out.push(0x21, 0xff, 0x0b);
    pushAscii(out, "NETSCAPE2.0");
    out.push(0x03, 0x01, 0x00, 0x00, 0x00);

    let delayAccumulator = 0;

    for (const frame of frames) {
        // Convert 1/60s ticks to 1/100s centiseconds while avoiding browser <=10ms clamp.
        const exactCentiseconds = (frame.durationTicks * 100) / 60;
        delayAccumulator += exactCentiseconds;
        const rounded = Math.round(delayAccumulator);
        delayAccumulator -= rounded;
        const delayCs = Math.max(2, rounded);

        // Graphic Control Extension: disposal = 1 (do not dispose), no transparency (index 0 is white)
        out.push(0x21, 0xf9, 0x04, 0x04);
        pushUint16LE(out, delayCs);
        out.push(0x00, 0x00);

        // Image Descriptor: Local Color Table present (size = 3 => 16 colors)
        out.push(0x2c);
        pushUint16LE(out, 0);
        pushUint16LE(out, 0);
        pushUint16LE(out, targetSize);
        pushUint16LE(out, targetSize);
        out.push(0x83);

        // Local Color Table (16 RGB triples)
        for (let i = 0; i < 16; i++) {
            const [r, g, b] = frame.palette[i];
            out.push(r, g, b);
        }

        // LZW Minimum Code Size = 4
        out.push(4);

        const scaledPixels = scaleIndicesNearest(frame.indices, targetSize);
        const compressed = lzwEncode4Bit(scaledPixels);

        // Write GIF sub-blocks (max 255 bytes each)
        for (let offset = 0; offset < compressed.length; offset += 255) {
            const len = Math.min(255, compressed.length - offset);
            out.push(len);
            for (let j = 0; j < len; j++) {
                out.push(compressed[offset + j]);
            }
        }
        out.push(0x00); // Block terminator
    }

    // GIF Trailer
    out.push(0x3b);

    return new Blob([new Uint8Array(out)], { type: "image/gif" });
}

    global.GifEncoder = { encodeAnimatedGif };
})(window);
