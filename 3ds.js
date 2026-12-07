(function (global) {
    /**
     * Nintendo 3DS Icon Parser (SMDH)
     * Supports:
     * - .smdh / icon.bin (raw SMDH)
     * - .3dsx (homebrew with extended SMDH header)
     * - .3ds / .cci (decrypted NCSD -> NCCH -> ExeFS -> icon)
     * - .cxi / .cfa (decrypted NCCH -> ExeFS -> icon)
     * - .cia (unencrypted Meta SMDH, or decrypted NCCH / DSiWare SRL content)
     */

    const MEDIA_UNIT = 0x200;
    const SMDH_SIZE = 0x36c0;
    const SMDH_LARGE_ICON_OFFSET = 0x24c0;
    const SMDH_LARGE_ICON_SIZE = 48;

    function readAscii(bytes, offset, length) {
        let out = "";
        for (let i = 0; i < length; i++) {
            const c = bytes[offset + i];
            if (c === 0) break;
            out += String.fromCharCode(c);
        }
        return out;
    }

    function readUtf16Le(view, offset, maxChars) {
        let out = "";
        for (let i = 0; i < maxChars; i++) {
            const code = view.getUint16(offset + i * 2, true);
            if (code === 0) break;
            out += String.fromCharCode(code);
        }
        return out.replace(/\r?\n/g, " — ").trim();
    }

    function align64(n) {
        return Math.ceil(n / 64) * 64;
    }

    function decodeSmdhTitle(view, fallbackName) {
        // Preferred order: English (1), Japanese (0), then remaining slots (2..15)
        const order = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
        for (const langIdx of order) {
            const base = 0x08 + langIdx * 0x200;
            const shortTitle = readUtf16Le(view, base, 64);
            if (shortTitle) return shortTitle;
            const longTitle = readUtf16Le(view, base + 0x80, 128);
            if (longTitle) return longTitle;
        }
        return fallbackName;
    }

    /**
     * Decode the 48x48 RGB565 Morton/Z-order tiled SMDH large icon.
     */
    function decodeSmdh(buffer, fallbackName) {
        if (buffer.byteLength < SMDH_SIZE) {
            throw new Error("SMDH icon block is truncated or invalid.");
        }

        const view = new DataView(buffer);
        const bytes = new Uint8Array(buffer);
        if (readAscii(bytes, 0, 4) !== "SMDH") {
            throw new Error("Invalid SMDH header magic.");
        }

        const title = decodeSmdhTitle(view, fallbackName);
        const size = SMDH_LARGE_ICON_SIZE;
        const rgba = new Uint8ClampedArray(size * size * 4);

        let dataOffset = SMDH_LARGE_ICON_OFFSET;

        // 48x48 = 6x6 tiles of 8x8 pixels each
        for (let tileY = 0; tileY < 6; tileY++) {
            for (let tileX = 0; tileX < 6; tileX++) {
                for (let localY = 0; localY < 8; localY++) {
                    for (let localX = 0; localX < 8; localX++) {
                        let mortonIdx = 0;
                        for (let b = 0; b < 3; b++) {
                            mortonIdx |= ((localX >> b) & 1) << (2 * b);
                            mortonIdx |= ((localY >> b) & 1) << (2 * b + 1);
                        }

                        const pixel = view.getUint16(dataOffset + mortonIdx * 2, true);
                        const r5 = (pixel >> 11) & 0x1f;
                        const g6 = (pixel >> 5) & 0x3f;
                        const b5 = pixel & 0x1f;

                        const gx = tileX * 8 + localX;
                        const gy = tileY * 8 + localY;
                        const dstIdx = (gy * size + gx) * 4;

                        rgba[dstIdx] = (r5 << 3) | (r5 >> 2);
                        rgba[dstIdx + 1] = (g6 << 2) | (g6 >> 4);
                        rgba[dstIdx + 2] = (b5 << 3) | (b5 >> 2);
                        rgba[dstIdx + 3] = 255;
                    }
                }
                dataOffset += 128; // 64 pixels * 2 bytes
            }
        }

        return {
            system: "3DS",
            title,
            width: size,
            height: size,
            isAnimated: false,
            frames: [
                {
                    imageData: new ImageData(rgba, size, size),
                    durationTicks: 0,
                },
            ],
        };
    }

    async function parseNcchIcon(file, ncchOffset, fallbackName) {
        if (ncchOffset + MEDIA_UNIT > file.size) {
            throw new Error("NCCH partition offset is out of bounds.");
        }

        const ncchBuf = await file.slice(ncchOffset, ncchOffset + MEDIA_UNIT).arrayBuffer();
        const ncchBytes = new Uint8Array(ncchBuf);
        const ncchView = new DataView(ncchBuf);

        if (readAscii(ncchBytes, 0x100, 4) !== "NCCH") {
            throw new Error("Invalid NCCH partition header.");
        }

        const noCrypto = (ncchBytes[0x18f] & 0x04) !== 0;
        if (!noCrypto) {
            throw new Error(
                "This 3DS ROM is encrypted. Please decrypt it first (e.g. with GodMode9) to extract its icon."
            );
        }

        const exefsOffsetUnits = ncchView.getUint32(0x1a0, true);
        const exefsSizeUnits = ncchView.getUint32(0x1a4, true);
        if (exefsOffsetUnits === 0 || exefsSizeUnits === 0) {
            throw new Error("This 3DS partition does not contain an ExeFS icon.");
        }

        const exefsStart = ncchOffset + exefsOffsetUnits * MEDIA_UNIT;
        if (exefsStart + MEDIA_UNIT > file.size) {
            throw new Error("ExeFS header is out of bounds.");
        }

        const exefsHeaderBuf = await file.slice(exefsStart, exefsStart + MEDIA_UNIT).arrayBuffer();
        const exefsBytes = new Uint8Array(exefsHeaderBuf);
        const exefsView = new DataView(exefsHeaderBuf);

        // ExeFS header has up to 10 file entries (16 bytes each)
        for (let i = 0; i < 10; i++) {
            const entryBase = i * 16;
            const name = readAscii(exefsBytes, entryBase, 8);
            if (name === "icon") {
                const iconOffset = exefsStart + MEDIA_UNIT + exefsView.getUint32(entryBase + 8, true);
                const iconSize = exefsView.getUint32(entryBase + 12, true);
                if (iconSize < SMDH_SIZE || iconOffset + SMDH_SIZE > file.size) {
                    throw new Error("ExeFS icon entry is truncated.");
                }
                const smdhBuf = await file.slice(iconOffset, iconOffset + SMDH_SIZE).arrayBuffer();
                return decodeSmdh(smdhBuf, fallbackName);
            }
        }

        throw new Error("No SMDH icon found in ExeFS.");
    }

    async function parseCia(file, headerView, fallbackName) {
        const headerSize = headerView.getUint32(0x00, true);
        const certSize = headerView.getUint32(0x08, true);
        const ticketSize = headerView.getUint32(0x0c, true);
        const tmdSize = headerView.getUint32(0x10, true);
        const metaSize = headerView.getUint32(0x14, true);
        const contentSize = Number(headerView.getBigUint64(0x18, true));

        const certOffset = align64(headerSize);
        const ticketOffset = certOffset + align64(certSize);
        const tmdOffset = ticketOffset + align64(ticketSize);
        const contentOffset = tmdOffset + align64(tmdSize);
        const metaOffset = contentOffset + align64(contentSize);

        // 1. Prefer CIA Meta section SMDH (works even when content NCCH is encrypted!)
        if (metaSize >= 0x3ac0 && metaOffset + 0x3ac0 <= file.size) {
            const metaSmdhBuf = await file.slice(metaOffset + 0x400, metaOffset + 0x3ac0).arrayBuffer();
            const metaBytes = new Uint8Array(metaSmdhBuf);
            if (readAscii(metaBytes, 0, 4) === "SMDH") {
                return decodeSmdh(metaSmdhBuf, fallbackName);
            }
        }

        // 2. Fallback: inspect first content chunk (NCCH or unencrypted DSiWare SRL)
        if (contentOffset + MEDIA_UNIT <= file.size) {
            const probeBuf = await file.slice(contentOffset, contentOffset + MEDIA_UNIT).arrayBuffer();
            const probeBytes = new Uint8Array(probeBuf);
            if (readAscii(probeBytes, 0x100, 4) === "NCCH") {
                return parseNcchIcon(file, contentOffset, fallbackName);
            }

            // Check for unencrypted DSiWare SRL content inside a .cia
            if (global.NdsIcon && contentSize >= 0x840) {
                try {
                    const srlSlice = file.slice(contentOffset, contentOffset + contentSize);
                    const srlFile = new File([srlSlice], file.name);
                    return await global.NdsIcon.parseNdsIcon(srlFile);
                } catch {
                    // Fall through to encrypted CIA message below.
                }
            }
        }

        throw new Error(
            "No unencrypted icon found in this .cia file. Decrypt it first (e.g. with GodMode9) or use a .cia with a Meta icon."
        );
    }

    /**
     * Detect if a file is a supported 3DS format and parse its icon.
     * Returns null if the file does not match any 3DS format.
     */
    async function tryParse3dsIcon(file) {
        if (file.size < 0x40) return null;

        const headBuf = await file.slice(0, Math.min(file.size, MEDIA_UNIT)).arrayBuffer();
        const headBytes = new Uint8Array(headBuf);
        const headView = new DataView(headBuf);
        const fallbackName = file.name.replace(/\.[^.]+$/, "");

        const magic0 = readAscii(headBytes, 0, 4);

        // Raw SMDH
        if (magic0 === "SMDH") {
            const smdhBuf = await file.slice(0, SMDH_SIZE).arrayBuffer();
            return decodeSmdh(smdhBuf, fallbackName);
        }

        // 3DSX Homebrew
        if (magic0 === "3DSX") {
            const headerSize = headView.getUint16(0x04, true);
            if (headerSize < 0x2c) {
                throw new Error("This .3dsx file does not contain an embedded SMDH icon.");
            }
            const smdhOffset = headView.getUint32(0x20, true);
            const smdhSize = headView.getUint32(0x24, true);
            if (smdhOffset === 0 || smdhSize < SMDH_SIZE || smdhOffset + SMDH_SIZE > file.size) {
                throw new Error("No embedded SMDH icon found in this .3dsx file.");
            }
            const smdhBuf = await file.slice(smdhOffset, smdhOffset + SMDH_SIZE).arrayBuffer();
            return decodeSmdh(smdhBuf, fallbackName);
        }

        // NCSD (.3ds / .cci)
        if (headBuf.byteLength >= 0x200) {
            const magic100 = readAscii(headBytes, 0x100, 4);
            if (magic100 === "NCSD") {
                const part0Offset = headView.getUint32(0x120, true) * MEDIA_UNIT;
                const part0Size = headView.getUint32(0x124, true) * MEDIA_UNIT;
                if (part0Offset < MEDIA_UNIT || part0Size === 0) {
                    throw new Error("NCSD partition 0 is missing or invalid.");
                }
                return parseNcchIcon(file, part0Offset, fallbackName);
            }

            // NCCH (.cxi / .cfa)
            if (magic100 === "NCCH") {
                return parseNcchIcon(file, 0, fallbackName);
            }
        }

        // CIA (standard header size 0x2020, type 0, version 0)
        if (
            headBuf.byteLength >= 0x20 &&
            headView.getUint32(0x00, true) === 0x2020 &&
            headView.getUint16(0x04, true) === 0 &&
            headView.getUint16(0x06, true) === 0 &&
            headView.getUint32(0x08, true) > 0 &&
            headView.getUint32(0x0c, true) > 0 &&
            headView.getUint32(0x10, true) > 0
        ) {
            return parseCia(file, headView, fallbackName);
        }

        return null;
    }

    global.CtrIcon = { tryParse3dsIcon };
})(window);
