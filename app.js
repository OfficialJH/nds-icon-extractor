(function () {
    const fileInput = document.getElementById("romInput");
    const uploadBox = document.getElementById("uploadBox");
    const sizeSelect = document.getElementById("sizeSelect");
    const previewCanvas = document.getElementById("previewCanvas");
    const previewPlaceholder = document.getElementById("previewPlaceholder");
    const iconMeta = document.getElementById("iconMeta");
    const errorMsg = document.getElementById("errorMsg");
    const downloadBtn = document.getElementById("downloadBtn");
    const aboutModal = document.getElementById("aboutModal");

    const previewCtx = previewCanvas.getContext("2d");
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = 32;
    frameCanvas.height = 32;
    const frameCtx = frameCanvas.getContext("2d");

    let currentIcon = null;
    let currentFileName = "icon";
    let currentBaseSize = 32;
    let animFrameId = null;
    let animIndex = 0;
    let nextSwitchTime = 0;

    function stopAnimation() {
        if (animFrameId !== null) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    }

    function updateSizeOptions(baseSize) {
        if (baseSize === currentBaseSize && sizeSelect.options.length > 0) return;

        const prevIndex = Math.max(0, sizeSelect.selectedIndex);
        currentBaseSize = baseSize;

        const scales = baseSize === 48 ? [1, 2, 4, 8, 12] : [1, 2, 4, 8, 16];
        sizeSelect.innerHTML = "";
        for (const scale of scales) {
            const dim = baseSize * scale;
            const opt = document.createElement("option");
            opt.value = String(dim);
            opt.textContent = `${dim}×${dim} (${scale}x)`;
            sizeSelect.appendChild(opt);
        }

        sizeSelect.selectedIndex = Math.min(prevIndex, scales.length - 1);
    }

    function getSelectedSize() {
        return Number(sizeSelect.value) || currentBaseSize * 4;
    }

    function renderFrame(frame) {
        const size = getSelectedSize();
        if (previewCanvas.width !== size || previewCanvas.height !== size) {
            previewCanvas.width = size;
            previewCanvas.height = size;
        }

        frameCtx.putImageData(frame.imageData, 0, 0);
        previewCtx.imageSmoothingEnabled = false;
        previewCtx.clearRect(0, 0, size, size);
        previewCtx.drawImage(frameCanvas, 0, 0, size, size);
    }

    function startPreviewLoop() {
        stopAnimation();
        if (!currentIcon || currentIcon.frames.length === 0) return;

        animIndex = 0;
        renderFrame(currentIcon.frames[0]);

        if (!currentIcon.isAnimated) return;

        nextSwitchTime = performance.now() + (currentIcon.frames[0].durationTicks * 1000) / 60;

        function tick(now) {
            if (!currentIcon || !currentIcon.isAnimated) return;

            if (now >= nextSwitchTime) {
                animIndex = (animIndex + 1) % currentIcon.frames.length;
                const frame = currentIcon.frames[animIndex];
                renderFrame(frame);

                const frameMs = (frame.durationTicks * 1000) / 60;
                // Avoid catch-up bursts if the tab was backgrounded.
                nextSwitchTime = Math.max(now + frameMs * 0.5, nextSwitchTime + frameMs);
            }

            animFrameId = requestAnimationFrame(tick);
        }

        animFrameId = requestAnimationFrame(tick);
    }

    function showError(message) {
        stopAnimation();
        currentIcon = null;
        previewCanvas.hidden = true;
        previewPlaceholder.hidden = false;
        iconMeta.textContent = "";
        errorMsg.textContent = message;
        downloadBtn.disabled = true;
        downloadBtn.textContent = "Download Icon";
    }

    async function handleFile(file) {
        if (!file) return;

        errorMsg.textContent = "";
        currentFileName = file.name.replace(/\.[^.]+$/, "") || "icon";

        try {
            const parsed =
                (await window.CtrIcon.tryParse3dsIcon(file)) ||
                (await window.NdsIcon.parseNdsIcon(file));
            currentIcon = parsed;

            frameCanvas.width = parsed.width;
            frameCanvas.height = parsed.height;
            updateSizeOptions(parsed.width);

            previewPlaceholder.hidden = true;
            previewCanvas.hidden = false;

            const typeLabel = parsed.isAnimated
                ? `Animated DSiWare (${parsed.frames.length} frames)`
                : `${parsed.system || "DS"} (${parsed.width}×${parsed.height})`;
            iconMeta.textContent = `${parsed.title} — ${typeLabel}`;

            downloadBtn.disabled = false;
            downloadBtn.textContent = parsed.isAnimated ? "Download GIF" : "Download PNG";

            startPreviewLoop();
        } catch (err) {
            showError(err instanceof Error ? err.message : "Failed to read file.");
        }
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

    fileInput.addEventListener("change", () => {
        if (fileInput.files && fileInput.files[0]) {
            handleFile(fileInput.files[0]);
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
        const droppedFile = event.dataTransfer && event.dataTransfer.files[0];
        if (droppedFile) {
            handleFile(droppedFile);
        }
    });

    sizeSelect.addEventListener("change", () => {
        if (!currentIcon) return;
        renderFrame(currentIcon.frames[animIndex] || currentIcon.frames[0]);
    });

    downloadBtn.addEventListener("click", () => {
        if (!currentIcon) return;

        const size = getSelectedSize();
        const baseName = sanitizeFilename(currentFileName);

        if (currentIcon.isAnimated) {
            const gifBlob = window.GifEncoder.encodeAnimatedGif(currentIcon.frames, size);
            triggerDownload(gifBlob, `${baseName}_${size}x${size}.gif`);
            return;
        }

        // Export crisp nearest-neighbor PNG for static icons.
        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = size;
        exportCanvas.height = size;
        const exportCtx = exportCanvas.getContext("2d");
        frameCtx.putImageData(currentIcon.frames[0].imageData, 0, 0);
        exportCtx.imageSmoothingEnabled = false;
        exportCtx.drawImage(frameCanvas, 0, 0, size, size);

        exportCanvas.toBlob((pngBlob) => {
            if (pngBlob) {
                triggerDownload(pngBlob, `${baseName}_${size}x${size}.png`);
            }
        }, "image/png");
    });

    // Close dialog when clicking outside its content box.
    aboutModal.addEventListener("click", (event) => {
        if (event.target === aboutModal) {
            aboutModal.close();
        }
    });
})();
