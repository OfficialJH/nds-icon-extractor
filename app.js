(function () {
    const fileInput = document.getElementById("romInput");
    const uploadBox = document.getElementById("uploadBox");
    const sizeSelect = document.getElementById("sizeSelect");
    const previewCanvas = document.getElementById("previewCanvas");
    const previewPlaceholder = document.getElementById("previewPlaceholder");
    const iconMeta = document.getElementById("iconMeta");
    const errorMsg = document.getElementById("errorMsg");
    const batchBox = document.getElementById("batchBox");
    const batchCount = document.getElementById("batchCount");
    const batchList = document.getElementById("batchList");
    const individualSizesToggle = document.getElementById("individualSizesToggle");
    const downloadBtn = document.getElementById("downloadBtn");
    const aboutModal = document.getElementById("aboutModal");

    const previewCtx = previewCanvas.getContext("2d");
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = 32;
    frameCanvas.height = 32;
    const frameCtx = frameCanvas.getContext("2d");

    let items = [];
    let selectedIndex = 0;
    let currentSizeMode = "32";
    let animFrameId = null;
    let animIndex = 0;
    let nextSwitchTime = 0;

    function stopAnimation() {
        if (animFrameId !== null) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    }

    function getGlobalScale() {
        return Number(sizeSelect.value) || 4;
    }

    function getScalesForBase(baseSize) {
        return baseSize === 48 ? [1, 2, 4, 8, 12] : [1, 2, 4, 8, 16];
    }

    function getEffectiveSize(item) {
        if (items.length > 1 && individualSizesToggle.checked && item.customSize) {
            return item.customSize;
        }
        return item.parsed.width * getGlobalScale();
    }

    function detectBatchSizeMode() {
        const has32 = items.some((item) => item.parsed.width === 32);
        const has48 = items.some((item) => item.parsed.width === 48);
        if (has32 && has48) return "mixed";
        if (has48) return "48";
        return "32";
    }

    function updateGlobalSizeOptions() {
        const mode = detectBatchSizeMode();
        if (mode === currentSizeMode && sizeSelect.options.length > 0) return;

        const prevScale = getGlobalScale();
        currentSizeMode = mode;

        const scales = mode === "32" ? [1, 2, 4, 8, 16] : [1, 2, 4, 8, 12];
        sizeSelect.innerHTML = "";

        for (const scale of scales) {
            const opt = document.createElement("option");
            opt.value = String(scale);
            if (mode === "mixed") {
                opt.textContent = `${scale}x (${32 * scale}px / ${48 * scale}px)`;
            } else {
                const base = Number(mode);
                const dim = base * scale;
                opt.textContent = `${dim}×${dim} (${scale}x)`;
            }
            sizeSelect.appendChild(opt);
        }

        // Keep closest matching scale factor (fallback to 4x)
        const targetScale = scales.includes(prevScale) ? prevScale : 4;
        sizeSelect.value = String(targetScale);
    }

    function renderFrame(item, frame) {
        const size = getEffectiveSize(item);
        if (frameCanvas.width !== item.parsed.width || frameCanvas.height !== item.parsed.height) {
            frameCanvas.width = item.parsed.width;
            frameCanvas.height = item.parsed.height;
        }
        if (previewCanvas.width !== size || previewCanvas.height !== size) {
            previewCanvas.width = size;
            previewCanvas.height = size;
        }

        frameCtx.putImageData(frame.imageData, 0, 0);
        previewCtx.imageSmoothingEnabled = false;
        previewCtx.clearRect(0, 0, size, size);
        previewCtx.drawImage(frameCanvas, 0, 0, size, size);
    }

    function updateMetaLabel() {
        const item = items[selectedIndex];
        if (!item) {
            iconMeta.textContent = "";
            return;
        }

        const { parsed } = item;
        const typeLabel = parsed.isAnimated
            ? `Animated DSiWare (${parsed.frames.length} frames)`
            : `${parsed.system || "DS"} (${parsed.width}×${parsed.height})`;
        const countSuffix = items.length > 1 ? ` [${selectedIndex + 1}/${items.length}]` : "";
        iconMeta.textContent = `${parsed.title} — ${typeLabel}${countSuffix}`;
    }

    function startPreviewLoop() {
        stopAnimation();
        const item = items[selectedIndex];
        if (!item || item.parsed.frames.length === 0) return;

        animIndex = 0;
        renderFrame(item, item.parsed.frames[0]);

        if (!item.parsed.isAnimated) return;

        nextSwitchTime = performance.now() + (item.parsed.frames[0].durationTicks * 1000) / 60;

        function tick(now) {
            const activeItem = items[selectedIndex];
            if (!activeItem || !activeItem.parsed.isAnimated) return;

            if (now >= nextSwitchTime) {
                animIndex = (animIndex + 1) % activeItem.parsed.frames.length;
                const frame = activeItem.parsed.frames[animIndex];
                renderFrame(activeItem, frame);

                const frameMs = (frame.durationTicks * 1000) / 60;
                // Avoid catch-up bursts if the tab was backgrounded.
                nextSwitchTime = Math.max(now + frameMs * 0.5, nextSwitchTime + frameMs);
            }

            animFrameId = requestAnimationFrame(tick);
        }

        animFrameId = requestAnimationFrame(tick);
    }

    function updateDownloadButton() {
        if (items.length === 0) {
            downloadBtn.disabled = true;
            downloadBtn.textContent = "Download Icon";
            return;
        }

        downloadBtn.disabled = false;
        if (items.length === 1) {
            downloadBtn.textContent = items[0].parsed.isAnimated ? "Download GIF" : "Download PNG";
        } else {
            downloadBtn.textContent = `Download ZIP (${items.length} icons)`;
        }
    }

    function renderBatchList() {
        const isBatch = items.length > 1;
        batchBox.hidden = !isBatch;
        sizeSelect.disabled = isBatch && individualSizesToggle.checked;

        if (!isBatch) {
            batchList.innerHTML = "";
            return;
        }

        batchCount.textContent = `${items.length} Games`;
        const showIndividual = individualSizesToggle.checked;
        batchList.innerHTML = "";

        items.forEach((item, index) => {
            const row = document.createElement("div");
            row.className = index === selectedIndex ? "batch-item active" : "batch-item";

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "batch-item-btn";
            btn.title = `${item.parsed.title} (${item.fileName})`;

            const titleSpan = document.createElement("span");
            titleSpan.className = "batch-item-title";
            titleSpan.textContent = item.parsed.title;

            const tagSpan = document.createElement("span");
            tagSpan.className = "batch-item-tag";
            tagSpan.textContent = item.parsed.isAnimated ? "GIF" : item.parsed.system;

            btn.appendChild(titleSpan);
            btn.appendChild(tagSpan);

            btn.addEventListener("click", () => {
                if (selectedIndex === index) return;
                selectedIndex = index;
                updateBatchActiveRow();
                updateMetaLabel();
                startPreviewLoop();
            });

            row.appendChild(btn);

            if (showIndividual) {
                const itemSelect = document.createElement("select");
                itemSelect.className = "item-size-select";
                itemSelect.setAttribute("aria-label", `Size for ${item.parsed.title}`);

                const base = item.parsed.width;
                const scales = getScalesForBase(base);
                for (const scale of scales) {
                    const dim = base * scale;
                    const opt = document.createElement("option");
                    opt.value = String(dim);
                    opt.textContent = `${dim}×${dim} (${scale}x)`;
                    itemSelect.appendChild(opt);
                }

                const currentVal = item.customSize || base * getGlobalScale();
                itemSelect.value = String(currentVal);

                itemSelect.addEventListener("change", () => {
                    item.customSize = Number(itemSelect.value);
                    if (index === selectedIndex) {
                        const activeFrame = item.parsed.frames[animIndex] || item.parsed.frames[0];
                        renderFrame(item, activeFrame);
                    }
                });

                row.appendChild(itemSelect);
            }

            batchList.appendChild(row);
        });
    }

    function updateBatchActiveRow() {
        const rows = batchList.children;
        for (let i = 0; i < rows.length; i++) {
            rows[i].classList.toggle("active", i === selectedIndex);
        }
    }

    function clearLoadedState(message) {
        stopAnimation();
        items = [];
        selectedIndex = 0;
        previewCanvas.hidden = true;
        previewPlaceholder.hidden = false;
        iconMeta.textContent = "";
        errorMsg.textContent = message;
        sizeSelect.disabled = false;
        renderBatchList();
        updateDownloadButton();
    }

    async function parseSingleFile(file) {
        return (
            (await window.CtrIcon.tryParse3dsIcon(file)) ||
            (await window.NdsIcon.parseNdsIcon(file))
        );
    }

    async function handleFiles(fileList) {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;

        errorMsg.textContent = "";
        const loaded = [];
        const errors = [];

        for (const file of files) {
            try {
                const parsed = await parseSingleFile(file);
                loaded.push({
                    fileName: file.name.replace(/\.[^.]+$/, "") || "icon",
                    parsed,
                    customSize: null,
                });
            } catch (err) {
                const reason = err instanceof Error ? err.message : "Failed to read file.";
                errors.push(`${file.name}: ${reason}`);
            }
        }

        if (loaded.length === 0) {
            clearLoadedState(errors.join(" | ") || "No valid icon files found.");
            return;
        }

        items = loaded;
        selectedIndex = 0;

        updateGlobalSizeOptions();
        if (individualSizesToggle.checked) {
            const globalScale = getGlobalScale();
            for (const item of items) {
                item.customSize = item.parsed.width * globalScale;
            }
        }

        previewPlaceholder.hidden = true;
        previewCanvas.hidden = false;

        if (errors.length > 0) {
            errorMsg.textContent = `Skipped ${errors.length} file(s): ${errors.join(" | ")}`;
        }

        renderBatchList();
        updateMetaLabel();
        updateDownloadButton();
        startPreviewLoop();
    }

    function sanitizeFilename(name) {
        return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "icon";
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function exportItem(item) {
        const size = getEffectiveSize(item);
        const baseName = sanitizeFilename(item.fileName);

        if (item.parsed.isAnimated) {
            const blob = window.GifEncoder.encodeAnimatedGif(item.parsed.frames, size);
            return { name: `${baseName}_${size}x${size}.gif`, blob };
        }

        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = size;
        exportCanvas.height = size;
        const exportCtx = exportCanvas.getContext("2d");

        frameCanvas.width = item.parsed.width;
        frameCanvas.height = item.parsed.height;
        frameCtx.putImageData(item.parsed.frames[0].imageData, 0, 0);
        exportCtx.imageSmoothingEnabled = false;
        exportCtx.drawImage(frameCanvas, 0, 0, size, size);

        const blob = await new Promise((resolve) => exportCanvas.toBlob(resolve, "image/png"));
        return { name: `${baseName}_${size}x${size}.png`, blob };
    }

    function deduplicateFilename(filename, usedNames) {
        if (!usedNames.has(filename)) {
            usedNames.add(filename);
            return filename;
        }
        const dotIdx = filename.lastIndexOf(".");
        const stem = dotIdx === -1 ? filename : filename.slice(0, dotIdx);
        const ext = dotIdx === -1 ? "" : filename.slice(dotIdx);
        let counter = 2;
        while (usedNames.has(`${stem} (${counter})${ext}`)) {
            counter++;
        }
        const unique = `${stem} (${counter})${ext}`;
        usedNames.add(unique);
        return unique;
    }

    fileInput.addEventListener("change", () => {
        if (fileInput.files && fileInput.files.length > 0) {
            handleFiles(fileInput.files);
        }
    });

    uploadBox.addEventListener("dragover", (event) => {
        event.preventDefault();
        uploadBox.classList.add("dragover");
    });

    uploadBox.addEventListener("dragleave", () => {
        uploadBox.classList.remove("dragover");
    });

    uploadBox.addEventListener("drop", (event) => {
        event.preventDefault();
        uploadBox.classList.remove("dragover");
        if (event.dataTransfer && event.dataTransfer.files.length > 0) {
            handleFiles(event.dataTransfer.files);
        }
    });

    sizeSelect.addEventListener("change", () => {
        const item = items[selectedIndex];
        if (!item) return;
        renderFrame(item, item.parsed.frames[animIndex] || item.parsed.frames[0]);
    });

    individualSizesToggle.addEventListener("change", () => {
        if (individualSizesToggle.checked) {
            const globalScale = getGlobalScale();
            for (const item of items) {
                if (!item.customSize) {
                    item.customSize = item.parsed.width * globalScale;
                }
            }
        }
        renderBatchList();
        const item = items[selectedIndex];
        if (item) {
            renderFrame(item, item.parsed.frames[animIndex] || item.parsed.frames[0]);
        }
    });

    downloadBtn.addEventListener("click", async () => {
        if (items.length === 0) return;

        if (items.length === 1) {
            const exported = await exportItem(items[0]);
            if (exported.blob) {
                triggerDownload(exported.blob, exported.name);
            }
            return;
        }

        downloadBtn.disabled = true;
        downloadBtn.textContent = "Building ZIP...";

        try {
            const usedNames = new Set();
            const zipEntries = [];

            for (const item of items) {
                const exported = await exportItem(item);
                if (!exported.blob) continue;
                const data = new Uint8Array(await exported.blob.arrayBuffer());
                zipEntries.push({
                    name: deduplicateFilename(exported.name, usedNames),
                    data,
                });
            }

            const zipBlob = window.ZipBuilder.createZip(zipEntries);
            triggerDownload(zipBlob, "icons.zip");
        } finally {
            updateDownloadButton();
        }
    });

    // Close dialog when clicking outside its content box.
    aboutModal.addEventListener("click", (event) => {
        if (event.target === aboutModal) {
            aboutModal.close();
        }
    });
})();
