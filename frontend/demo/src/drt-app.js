let cppDistributionTracer = null;
let cppPreviewDistributionTracer = null;
let drtWorkerPool = null;
let drtWorkerReady = false;
let drtCameraController = null;
let drtDiag = null;
let drtPractice = null;
let drtLastRayDebug = null;
let drtDidDragObject = false;
let drtDidExportJson = false;

const drtCanvas = document.getElementById('test-canvas');
const drtCtx = drtCanvas.getContext('2d');
const drtFullImgData = drtCtx.createImageData(DRT_WIDTH, DRT_HEIGHT);

const drtPreviewCanvas = document.createElement('canvas');
const drtPreviewCtx = drtPreviewCanvas.getContext('2d');
let drtPreviewImgData = null;

let drtCurrentPreviewScale = DRT_DEFAULT_PREVIEW_SCALE;
let drtActivePreviewScale = 0;
let drtActivePreviewWidth = 0;
let drtActivePreviewHeight = 0;

const drtFovInput = document.getElementById('param-fov');
const drtFovLabel = document.getElementById('val-fov');
const drtApertureInput = document.getElementById('param-aperture');
const drtApertureLabel = document.getElementById('val-aperture');
const drtFocusInput = document.getElementById('param-focus');
const drtFocusLabel = document.getElementById('val-focus');
const drtBgColorInput = document.getElementById('param-bg-color');
const drtBgColorLabel = document.getElementById('val-bg-color');
const drtSppInput = document.getElementById('param-spp');
const drtSppLabel = document.getElementById('val-spp');
const drtSppProgressBar = document.getElementById('spp-progress-bar');
const drtScenePresetSelect = document.getElementById('scene-preset-select');
const drtObjFileInput = document.getElementById('input-obj-file');
const drtStatusDiv = document.getElementById('wasm-status');
const drtTimerDiv = document.getElementById('render-time');

let drtRenderRafId = null;
let drtSettleTimerId = null;
let drtProgressiveRafId = null;
let drtPendingInteractive = false;
let drtHasPendingFull = false;
let drtActiveJobId = 0;
let drtActiveJobVectors = null;
let drtAddedMeshCounter = 0;

function freeDrtActiveJobVectors() {
    if (!drtActiveJobVectors) return;
    drtActiveJobVectors.spheresVector.delete();
    drtActiveJobVectors.meshesVector.delete();
    drtActiveJobVectors.lightsVector.delete();
    drtActiveJobVectors = null;
}

function syncDrtTracersWithTextures() {
    if (!window.TextureManager) return;
    if (cppDistributionTracer) window.TextureManager.syncTracer(cppDistributionTracer);
    if (cppPreviewDistributionTracer) window.TextureManager.syncTracer(cppPreviewDistributionTracer);
    if (drtDiag) drtDiag.syncTextures();
}

function syncDrtTracersEnvParamsOnly() {
    if (!window.TextureManager) return;
    if (cppDistributionTracer) window.TextureManager.syncTracerEnvironmentParamsOnly(cppDistributionTracer);
    if (cppPreviewDistributionTracer) window.TextureManager.syncTracerEnvironmentParamsOnly(cppPreviewDistributionTracer);
}

function clampDrtScale(scale) {
    return Math.min(DRT_MAX_PREVIEW_SCALE, Math.max(DRT_MIN_PREVIEW_SCALE, scale));
}

function quantizeDrtScale(scale) {
    const clamped = clampDrtScale(scale);
    const snapped = Math.round(clamped / DRT_PREVIEW_SCALE_STEP) * DRT_PREVIEW_SCALE_STEP;
    return Number(clampDrtScale(snapped).toFixed(2));
}

function ensureDrtPreviewResources(targetScale) {
    const quantized = quantizeDrtScale(targetScale);
    const nextWidth = Math.max(1, Math.round(DRT_WIDTH * quantized));
    const nextHeight = Math.max(1, Math.round(DRT_HEIGHT * quantized));

    if (
        cppPreviewDistributionTracer &&
        nextWidth === drtActivePreviewWidth &&
        nextHeight === drtActivePreviewHeight
    ) {
        return {
            tracer: cppPreviewDistributionTracer,
            width: drtActivePreviewWidth,
            height: drtActivePreviewHeight,
            scale: drtActivePreviewScale
        };
    }

    if (cppPreviewDistributionTracer) {
        cppPreviewDistributionTracer.delete();
        cppPreviewDistributionTracer = null;
    }

    cppPreviewDistributionTracer = new Module.DistributionRayTracer(nextWidth, nextHeight);
    drtPreviewCanvas.width = nextWidth;
    drtPreviewCanvas.height = nextHeight;
    drtPreviewImgData = drtPreviewCtx.createImageData(nextWidth, nextHeight);

    drtActivePreviewScale = quantized;
    drtActivePreviewWidth = nextWidth;
    drtActivePreviewHeight = nextHeight;

    syncDrtTracersWithTextures();

    return {
        tracer: cppPreviewDistributionTracer,
        width: nextWidth,
        height: nextHeight,
        scale: quantized
    };
}

function updateDrtAdaptivePreviewScale(renderedScale, elapsedMs) {
    const safeMs = Math.max(1, elapsedMs);
    const idealScale = renderedScale * Math.sqrt(DRT_TARGET_PREVIEW_MS / safeMs);

    if (renderedScale === 1.0 || safeMs > DRT_TARGET_PREVIEW_MS * 1.15) {
        drtCurrentPreviewScale = clampDrtScale(idealScale);
    } else if (safeMs < DRT_TARGET_PREVIEW_MS * 0.65) {
        drtCurrentPreviewScale = clampDrtScale(drtCurrentPreviewScale * 0.75 + idealScale * 0.25);
    }
}

function stopDrtProgressiveRender() {
    drtActiveJobId++;
    drtWorkerPool?.cancel();
    if (drtProgressiveRafId !== null) {
        cancelAnimationFrame(drtProgressiveRafId);
        drtProgressiveRafId = null;
    }
    freeDrtActiveJobVectors();
}

function triggerDrtRender(options = {}) {
    if (!cppDistributionTracer) return;

    const interactive = Boolean(options.interactive);
    if (interactive) {
        drtPendingInteractive = true;
        if (drtSettleTimerId !== null) clearTimeout(drtSettleTimerId);
        drtSettleTimerId = setTimeout(() => {
            drtSettleTimerId = null;
            triggerDrtRender({ interactive: false });
        }, 160);
    } else {
        if (drtSettleTimerId !== null) {
            clearTimeout(drtSettleTimerId);
            drtSettleTimerId = null;
        }
        drtHasPendingFull = true;
    }

    if (drtRenderRafId !== null) return;

    drtRenderRafId = requestAnimationFrame(() => {
        drtRenderRafId = null;
        const usePreview = drtPendingInteractive && !drtHasPendingFull;
        drtPendingInteractive = false;
        drtHasPendingFull = false;

        if (usePreview) {
            executeDrtInteractivePreview();
        } else {
            startDrtProgressiveRender();
        }
    });
}

function executeDrtInteractivePreview() {
    if (!cppDistributionTracer) return;
    stopDrtProgressiveRender();

    const fovValue = parseFloat(drtFovInput.value);
    drtFovLabel.innerText = fovValue.toFixed(2);
    if (drtBgColorLabel) drtBgColorLabel.innerText = drtBgColorInput.value;

    const camera = drtCameraController ? drtCameraController.getCamera() : null;
    drtDiag?.markSceneDirty();

    if (drtDiag && drtDiag.getAovChannel() > 0) {
        const aovRes = drtDiag.presentAovIfActive(fovValue, camera, buildDrtWasmSceneVectors);
        if (aovRes) {
            drtTimerDiv.innerText = `AOV (${aovRes.label}): ${aovRes.gbufferMs.toFixed(1)} ms`;
            return;
        }
    }

    const preview = ensureDrtPreviewResources(drtCurrentPreviewScale);
    const backgroundColor = drtHexToVec3f(drtBgColorInput.value);
    const { spheresVector, meshesVector, lightsVector } = buildDrtWasmSceneVectors();
    const previewStep = Math.min(drtCurrentStepIndex, 1);

    const t0 = performance.now();
    drtCameraController?.applyToTracer(preview.tracer);
    drtDiag?.applySamplingToTracer(preview.tracer);
    preview.tracer.reset();
    preview.tracer.setSeed(42);
    preview.tracer.setCameraLens(drtAperture, drtFocalDistance);
    preview.tracer.renderPassWithMeshes(1, fovValue, backgroundColor, previewStep, spheresVector, meshesVector, lightsVector);

    spheresVector.delete();
    meshesVector.delete();
    lightsVector.delete();

    const wasmMemory = Module.HEAPU8?.buffer || Module.buffer;
    if (!wasmMemory) return;

    const bufferPtr = preview.tracer.getBufferPointer();
    const memoryView = new Uint8ClampedArray(wasmMemory, bufferPtr, preview.width * preview.height * 4);

    drtPreviewImgData.data.set(memoryView);
    drtPreviewCtx.putImageData(drtPreviewImgData, 0, 0);
    drtCtx.imageSmoothingEnabled = true;
    drtCtx.drawImage(drtPreviewCanvas, 0, 0, DRT_WIDTH, DRT_HEIGHT);

    const elapsedMs = performance.now() - t0;
    updateDrtAdaptivePreviewScale(preview.scale, elapsedMs);

    drtTimerDiv.innerText = `Превью 1 SPP (${Math.round(preview.scale * 100)}%): ${elapsedMs.toFixed(1)} ms`;
    if (drtSppProgressBar) drtSppProgressBar.style.width = '0%';
}

function startDrtProgressiveRender() {
    if (!cppDistributionTracer) return;
    stopDrtProgressiveRender();

    const jobId = drtActiveJobId;
    const fovValue = parseFloat(drtFovInput.value);
    drtFovLabel.innerText = fovValue.toFixed(2);
    if (drtBgColorLabel) drtBgColorLabel.innerText = drtBgColorInput.value;

    const desiredSpp = parseInt(drtSppInput.value, 10) || drtTargetSpp;
    drtTargetSpp = desiredSpp;
    drtSppLabel.innerText = desiredSpp;

    const effectiveGoalSpp = desiredSpp;
    const backgroundColor = drtHexToVec3f(drtBgColorInput.value);
    const camera = drtCameraController ? drtCameraController.getCamera() : null;
    drtDiag?.markSceneDirty();

    if (drtDiag && drtDiag.getAovChannel() > 0) {
        const aovRes = drtDiag.presentAovIfActive(fovValue, camera, buildDrtWasmSceneVectors);
        if (aovRes) {
            if (drtSppProgressBar) drtSppProgressBar.style.width = '100%';
            drtTimerDiv.innerText = `AOV (${aovRes.label}): ${aovRes.gbufferMs.toFixed(1)} ms`;
            return;
        }
    }

    const samplingConfig = drtDiag ? drtDiag.getSamplingConfig() : { useQmc: true };

    if (drtWorkerReady && drtWorkerPool && window.RenderWorkerPool) {
        const sceneData = window.RenderWorkerPool.serializeSceneObjects(drtSceneObjects);
        const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(drtSceneObjects);

        drtWorkerPool.renderTiledFrame({
            algo: 'drt',
            width: DRT_WIDTH,
            height: DRT_HEIGHT,
            tileSize: 64,
            targetSpp: effectiveGoalSpp,
            sceneData,
            envMap,
            textures,
            camera,
            fov: fovValue,
            bgColor: backgroundColor,
            stepIndex: drtCurrentStepIndex,
            samplingConfig,
            seed: 42,
            drtLens: { aperture: drtAperture, focalDistance: drtFocalDistance },
            onTile: ({ x0, y0, x1, y1, rgbaOut }) => {
                if (jobId !== drtActiveJobId) return;
                window.RenderWorkerPool.blitTileToContext(drtCtx, drtFullImgData, rgbaOut, DRT_WIDTH, x0, y0, x1, y1);
            },
            onPassComplete: ({ completedSpp, targetSpp: goal, metrics, wallTimeMs, linearAccum }) => {
                if (jobId !== drtActiveJobId) return;
                window.lastDrtMetrics = metrics;
                const isFinal = completedSpp >= goal;
                const post = drtDiag?.cacheAndPostProcess({
                    rgba: drtFullImgData.data,
                    linearAccum,
                    spp: completedSpp,
                    fov: fovValue,
                    camera,
                    buildVectorsFn: buildDrtWasmSceneVectors,
                    applyDenoise: isFinal
                });
                const pct = Math.min(100, Math.round((completedSpp / goal) * 100));
                if (drtSppProgressBar) drtSppProgressBar.style.width = `${pct}%`;
                const cfg = drtWorkerPool.getConfig();
                const denTag = post && post.mode === 'denoised' ? ` + Денойз ${post.denoiseMs.toFixed(0)}ms` : '';
                drtTimerDiv.innerText = `SPP: ${completedSpp} / ${goal} (${cfg.workerCount}T${cfg.simdEnabled ? ' SIMD' : ''}) | ${wallTimeMs.toFixed(1)} ms${denTag} | Лучей: ${metrics.totalRays.toLocaleString()}`;
                if (isFinal) drtPractice?.evaluate(true);
            }
        }).catch((err) => {
            console.warn('DRT WorkerPool fallback to main thread:', err);
            drtWorkerReady = false;
            if (jobId === drtActiveJobId) startDrtProgressiveRender();
        });
        return;
    }

    drtCameraController?.applyToTracer(cppDistributionTracer);
    drtDiag?.applySamplingToTracer(cppDistributionTracer);
    cppDistributionTracer.reset();
    cppDistributionTracer.setSeed(42);
    cppDistributionTracer.setCameraLens(drtAperture, drtFocalDistance);

    drtActiveJobVectors = buildDrtWasmSceneVectors();
    let batchSize = 1;

    function runNextBatch() {
        if (jobId !== drtActiveJobId || !cppDistributionTracer || !drtActiveJobVectors) return;

        const currentSpp = cppDistributionTracer.getAccumulatedSamples();
        const remaining = effectiveGoalSpp - currentSpp;

        if (remaining <= 0) {
            drtProgressiveRafId = null;
            freeDrtActiveJobVectors();
            return;
        }

        const samplesThisPass = Math.min(remaining, batchSize);
        const { spheresVector, meshesVector, lightsVector } = drtActiveJobVectors;

        const passStart = performance.now();
        cppDistributionTracer.renderPassWithMeshes(
            samplesThisPass,
            fovValue,
            backgroundColor,
            drtCurrentStepIndex,
            spheresVector,
            meshesVector,
            lightsVector
        );

        const passMs = performance.now() - passStart;
        const updatedSpp = cppDistributionTracer.getAccumulatedSamples();
        const metrics = cppDistributionTracer.getLastMetrics();
        window.lastDrtMetrics = metrics;

        const wasmMemory = Module.HEAPU8?.buffer || Module.buffer;
        if (!wasmMemory) return;

        const bufferPtr = cppDistributionTracer.getBufferPointer();
        const memoryView = new Uint8ClampedArray(wasmMemory, bufferPtr, DRT_WIDTH * DRT_HEIGHT * 4);

        drtFullImgData.data.set(memoryView);
        drtCtx.putImageData(drtFullImgData, 0, 0);

        const pct = Math.min(100, Math.round((updatedSpp / effectiveGoalSpp) * 100));
        if (drtSppProgressBar) drtSppProgressBar.style.width = `${pct}%`;

        drtTimerDiv.innerText = `SPP: ${updatedSpp} / ${effectiveGoalSpp} | Время: ${metrics.renderTimeMs.toFixed(1)} ms | Лучей: ${metrics.totalRays.toLocaleString()}`;

        if (passMs < 14 && batchSize < 4) {
            batchSize++;
        } else if (passMs > 40 && batchSize > 1) {
            batchSize--;
        }

        if (updatedSpp < effectiveGoalSpp) {
            drtProgressiveRafId = requestAnimationFrame(runNextBatch);
        } else {
            drtProgressiveRafId = null;
            freeDrtActiveJobVectors();
            drtDiag?.cacheAndPostProcess({
                rgba: drtFullImgData.data,
                spp: updatedSpp,
                fov: fovValue,
                camera,
                buildVectorsFn: buildDrtWasmSceneVectors,
                applyDenoise: true
            });
            drtPractice?.evaluate(true);
        }
    }

    runNextBatch();
}

drtScenePresetSelect?.addEventListener('change', (e) => {
    const presetKey = e.target.value;
    const preset = DRT_SCENE_PRESETS[presetKey];
    if (!preset) return;

    clearDrtWasmMeshCache();
    clearDrtWasmSphereCache();
    drtSceneObjects = cloneDrtSceneObjects(preset.objects);
    drtSelectedObjectId = null;
    drtCameraController?.setDefaultFov(preset.fov, true);
    drtCameraController?.reset(false);

    drtFovInput.value = preset.fov.toFixed(2);
    if (drtFovLabel) drtFovLabel.innerText = preset.fov.toFixed(2);
    drtBgColorInput.value = preset.bgColor;

    drtAperture = preset.aperture !== undefined ? preset.aperture : 0.18;
    drtFocalDistance = preset.focalDistance !== undefined ? preset.focalDistance : 11.0;

    if (drtApertureInput) drtApertureInput.value = drtAperture.toFixed(2);
    if (drtApertureLabel) drtApertureLabel.innerText = drtAperture.toFixed(2);
    if (drtFocusInput) drtFocusInput.value = drtFocalDistance.toFixed(1);
    if (drtFocusLabel) drtFocusLabel.innerText = drtFocalDistance.toFixed(1);

    renderDrtOutliner();
    renderDrtInspector();
    triggerDrtRender();
});

document.getElementById('btn-export-scene-json')?.addEventListener('click', () => {
    if (!window.StudioUX) return;
    const presetName = drtScenePresetSelect?.options?.[drtScenePresetSelect.selectedIndex]?.text || 'Distribution RT';
    window.StudioUX.exportSceneJsonFile({
        studio: 'drt',
        name: `DRT: ${presetName}`,
        fov: parseFloat(drtFovInput.value),
        bgColor: drtBgColorInput.value,
        camera: drtCameraController?.getCamera() || null,
        lens: { aperture: drtAperture, focalDistance: drtFocalDistance },
        objects: drtSceneObjects
    }, 'drt_scene');
    drtDidExportJson = true;
    drtPractice?.evaluate(true);
});

document.getElementById('btn-import-scene-json')?.addEventListener('click', () => {
    window.StudioUX?.openJsonFileDialog((doc) => {
        clearDrtWasmMeshCache();
        clearDrtWasmSphereCache();
        drtSceneObjects = cloneDrtSceneObjects(doc.objects);
        drtSelectedObjectId = null;
        drtFovInput.value = doc.fov.toFixed(2);
        if (drtFovLabel) drtFovLabel.innerText = doc.fov.toFixed(2);
        drtBgColorInput.value = doc.bgColor;
        if (doc.lens) {
            drtAperture = Number(doc.lens.aperture) || drtAperture;
            drtFocalDistance = Number(doc.lens.focalDistance) || drtFocalDistance;
            if (drtApertureInput) drtApertureInput.value = drtAperture.toFixed(2);
            if (drtApertureLabel) drtApertureLabel.innerText = drtAperture.toFixed(2);
            if (drtFocusInput) drtFocusInput.value = drtFocalDistance.toFixed(1);
            if (drtFocusLabel) drtFocusLabel.innerText = drtFocalDistance.toFixed(1);
        }
        drtCameraController?.setDefaultFov(doc.fov, true);
        if (doc.camera) {
            drtCameraController?.setDefault(doc.camera.position, doc.camera.target, true);
        } else {
            drtCameraController?.reset(false);
        }
        renderDrtOutliner();
        renderDrtInspector();
        triggerDrtRender();
        window.Toast?.success('Сцена загружена из JSON', `${doc.name} (${doc.objects.length} объектов)`);
    });
});

document.getElementById('btn-add-sphere').addEventListener('click', () => {
    const newId = "drt_sp_" + Date.now();
    const defaultPreset = DRT_MATERIAL_PRESETS.satin_metal;
    drtSceneObjects.push({
        id: newId,
        name: `Сфера ${drtSceneObjects.filter(o => o.type === 'sphere').length + 1}`,
        type: "sphere",
        x: 0.0, y: -1.5, z: -11.5, r: 1.6,
        color: "#a855f7",
        presetKey: "satin_metal",
        albedo: { ...defaultPreset.albedo },
        specularExponent: defaultPreset.specularExponent,
        refractiveIndex: defaultPreset.refractiveIndex,
        roughness: defaultPreset.roughness,
        emissionIntensity: defaultPreset.emissionIntensity
    });
    drtSelectedObjectId = newId;
    renderDrtOutliner();
    renderDrtInspector();
    triggerDrtRender();
});

document.getElementById('btn-add-light').addEventListener('click', () => {
    const newId = "drt_lt_" + Date.now();
    drtSceneObjects.push({
        id: newId,
        name: `Свет ${drtSceneObjects.filter(o => o.type === 'light').length + 1}`,
        type: "light",
        x: 3.5, y: 7.5, z: -9.0,
        intensity: 1.8,
        radius: 1.4,
        color: "#ffffff"
    });
    drtSelectedObjectId = newId;
    renderDrtOutliner();
    renderDrtInspector();
    triggerDrtRender();
});

document.getElementById('btn-add-mesh')?.addEventListener('click', () => {
    const keys = Object.keys(MeshLibrary.BUILTIN_GEOMETRIES);
    const meshKey = keys[drtAddedMeshCounter % keys.length];
    drtAddedMeshCounter++;

    const newId = "drt_mesh_" + Date.now();
    const glassPreset = DRT_MATERIAL_PRESETS.crystal_glass;
    drtSceneObjects.push({
        id: newId,
        name: MeshLibrary.BUILTIN_GEOMETRIES[meshKey].label,
        type: "mesh",
        meshKey,
        x: 0.0, y: -1.2, z: -11.5,
        rotX: 0, rotY: -25, rotZ: 0,
        scale: 1.8,
        smoothShading: meshKey === 'duck',
        color: "#bae6fd",
        presetKey: "crystal_glass",
        albedo: { ...glassPreset.albedo },
        specularExponent: glassPreset.specularExponent,
        refractiveIndex: glassPreset.refractiveIndex,
        roughness: glassPreset.roughness,
        emissionIntensity: glassPreset.emissionIntensity
    });
    drtSelectedObjectId = newId;
    renderDrtOutliner();
    renderDrtInspector();
    triggerDrtRender();
});

document.getElementById('btn-upload-obj')?.addEventListener('click', () => {
    drtObjFileInput?.click();
});

drtObjFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        const parsed = MeshLibrary.parseObjText(String(reader.result || ''), { normalize: true });
        if (parsed.triangleCount === 0) {
            window.Toast?.error('Ошибка .obj', 'Не удалось прочитать вершины или треугольники из файла');
            return;
        }

        const newId = "drt_mesh_obj_" + Date.now();
        const glassPreset = DRT_MATERIAL_PRESETS.crystal_glass;
        drtSceneObjects.push({
            id: newId,
            name: file.name,
            type: "mesh",
            meshKey: "uploaded",
            geometry: parsed,
            x: 0.0, y: -1.2, z: -11.5,
            rotX: 0, rotY: 0, rotZ: 0,
            scale: 1.8,
            smoothShading: true,
            color: "#e0f2fe",
            presetKey: "crystal_glass",
            albedo: { ...glassPreset.albedo },
            specularExponent: glassPreset.specularExponent,
            refractiveIndex: glassPreset.refractiveIndex,
            roughness: glassPreset.roughness,
            emissionIntensity: glassPreset.emissionIntensity
        });
        drtSelectedObjectId = newId;
        renderDrtOutliner();
        renderDrtInspector();
        triggerDrtRender();
        window.Toast?.success('Модель загружена', `${file.name}: ${parsed.triangleCount} треугольников`);
    };
    reader.readAsText(file);
    e.target.value = '';
});

drtBtnPrev.addEventListener('click', () => {
    if (drtCurrentStepIndex > 0) {
        drtCurrentStepIndex--;
        updateDrtStepUI();
        triggerDrtRender();
    }
});

drtBtnNext.addEventListener('click', () => {
    if (drtCurrentStepIndex < DRT_STEPS.length - 1) {
        drtCurrentStepIndex++;
        updateDrtStepUI();
        triggerDrtRender();
    }
});

document.getElementById('btn-force-render').addEventListener('click', () => triggerDrtRender());

drtSppInput.addEventListener('input', () => {
    drtSppLabel.innerText = drtSppInput.value;
});
drtSppInput.addEventListener('change', () => triggerDrtRender());

drtFovInput.addEventListener('input', () => triggerDrtRender({ interactive: true }));
drtFovInput.addEventListener('change', () => triggerDrtRender({ interactive: false }));
drtFovInput.addEventListener('pointerup', () => triggerDrtRender({ interactive: false }));

drtApertureInput?.addEventListener('input', () => {
    drtAperture = parseFloat(drtApertureInput.value);
    if (drtApertureLabel) drtApertureLabel.innerText = drtAperture.toFixed(2);
    triggerDrtRender({ interactive: true });
});
drtApertureInput?.addEventListener('change', () => triggerDrtRender({ interactive: false }));
drtApertureInput?.addEventListener('pointerup', () => triggerDrtRender({ interactive: false }));

drtFocusInput?.addEventListener('input', () => {
    drtFocalDistance = parseFloat(drtFocusInput.value);
    if (drtFocusLabel) drtFocusLabel.innerText = drtFocalDistance.toFixed(1);
    triggerDrtRender({ interactive: true });
});
drtFocusInput?.addEventListener('change', () => triggerDrtRender({ interactive: false }));
drtFocusInput?.addEventListener('pointerup', () => triggerDrtRender({ interactive: false }));

drtBgColorInput.addEventListener('input', () => triggerDrtRender({ interactive: true }));
drtBgColorInput.addEventListener('change', () => triggerDrtRender({ interactive: false }));
drtBgColorInput.addEventListener('pointerup', () => triggerDrtRender({ interactive: false }));

function bindDrtEnvironmentControls() {
    const bgModeSelect = document.getElementById('param-bg-mode');
    const bgColorGroup = document.getElementById('bg-color-group');
    const bgEnvGroup = document.getElementById('bg-env-group');
    const btnUploadEnv = document.getElementById('btn-upload-env');
    const inputEnvFile = document.getElementById('input-env-file');
    const envPreviewImg = document.getElementById('env-preview-img');
    const envPreviewLabel = document.getElementById('env-preview-label');
    const envRotInput = document.getElementById('param-env-rot');
    const envRotLabel = document.getElementById('val-env-rot');
    const envIntInput = document.getElementById('param-env-int');
    const envIntLabel = document.getElementById('val-env-int');

    if (!bgModeSelect || !window.TextureManager) return;

    const refreshEnvPreview = () => {
        const st = window.TextureManager.getEnvironmentState();
        if (envPreviewImg && st.previewUrl) envPreviewImg.src = st.previewUrl;
        if (envPreviewLabel) envPreviewLabel.innerText = st.label;
    };

    bgModeSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'color') {
            window.TextureManager.setSolidBackground();
            bgColorGroup?.classList.remove('hidden');
            bgEnvGroup?.classList.add('hidden');
            syncDrtTracersWithTextures();
            triggerDrtRender();
        } else if (val.startsWith('preset:')) {
            const presetKey = val.split(':')[1];
            window.TextureManager.setPresetEnvironment(presetKey);
            bgColorGroup?.classList.add('hidden');
            bgEnvGroup?.classList.remove('hidden');
            refreshEnvPreview();
            syncDrtTracersWithTextures();
            triggerDrtRender();
        } else if (val === 'custom') {
            bgColorGroup?.classList.add('hidden');
            bgEnvGroup?.classList.remove('hidden');
            const st = window.TextureManager.getEnvironmentState();
            if (st.mode !== 'custom') {
                inputEnvFile?.click();
            } else {
                window.TextureManager.updateEnvironmentParams({});
                refreshEnvPreview();
                syncDrtTracersWithTextures();
                triggerDrtRender();
            }
        }
    });

    btnUploadEnv?.addEventListener('click', () => inputEnvFile?.click());

    inputEnvFile?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await window.TextureManager.loadCustomEnvironment(file);
        bgModeSelect.value = 'custom';
        bgColorGroup?.classList.add('hidden');
        bgEnvGroup?.classList.remove('hidden');
        refreshEnvPreview();
        syncDrtTracersWithTextures();
        triggerDrtRender();
        e.target.value = '';
    });

    const handleEnvSlider = (interactive) => {
        const rot = envRotInput ? parseFloat(envRotInput.value) : 0;
        const intensity = envIntInput ? parseFloat(envIntInput.value) : 1.0;
        if (envRotLabel) envRotLabel.innerText = `${Math.round(rot)}°`;
        if (envIntLabel) envIntLabel.innerText = intensity.toFixed(1);
        window.TextureManager.updateEnvironmentParams({ rotationDeg: rot, intensity });
        syncDrtTracersEnvParamsOnly();
        triggerDrtRender({ interactive });
    };

    envRotInput?.addEventListener('input', () => handleEnvSlider(true));
    envRotInput?.addEventListener('change', () => handleEnvSlider(false));
    envRotInput?.addEventListener('pointerup', () => handleEnvSlider(false));

    envIntInput?.addEventListener('input', () => handleEnvSlider(true));
    envIntInput?.addEventListener('change', () => handleEnvSlider(false));
    envIntInput?.addEventListener('pointerup', () => handleEnvSlider(false));
}

bindDrtEnvironmentControls();

function handleDrtClickFocus({ normX, normY }) {
    if (!cppDistributionTracer || typeof cppDistributionTracer.pickFocusDistance !== 'function') return;
    drtCameraController?.applyToTracer(cppDistributionTracer);
    const fovValue = parseFloat(drtFovInput.value);
    const { spheresVector, meshesVector, lightsVector } = buildDrtWasmSceneVectors();
    const pickedDist = cppDistributionTracer.pickFocusDistance(normX, normY, fovValue, spheresVector, meshesVector);
    spheresVector.delete();
    meshesVector.delete();
    lightsVector.delete();

    if (pickedDist > 0) {
        const minF = drtFocusInput ? parseFloat(drtFocusInput.min) || 1.0 : 1.0;
        const maxF = drtFocusInput ? parseFloat(drtFocusInput.max) || 35.0 : 35.0;
        drtFocalDistance = Math.max(minF, Math.min(maxF, pickedDist));
        if (drtFocusInput) drtFocusInput.value = drtFocalDistance.toFixed(1);
        if (drtFocusLabel) drtFocusLabel.innerText = drtFocalDistance.toFixed(1);
        window.Toast?.info('Фокус наведён', `Плоскость фокусировки: ${drtFocalDistance.toFixed(2)}`);
        triggerDrtRender({ interactive: false });
    } else {
        window.Toast?.info('Мимо объектов', 'Кликните по сфере или 3D-модели для наведения фокуса');
    }
}

window.Module = {
    onRuntimeInitialized: function() {
        drtStatusDiv.innerText = "✓ Wasm Готов";
        drtStatusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20";

        try {
            cppDistributionTracer = new Module.DistributionRayTracer(DRT_WIDTH, DRT_HEIGHT);
            ensureDrtPreviewResources(DRT_DEFAULT_PREVIEW_SCALE);

            if (window.StudioDiagnostics && !drtDiag) {
                drtDiag = window.StudioDiagnostics.createController({
                    width: DRT_WIDTH,
                    height: DRT_HEIGHT,
                    canvas: drtCanvas,
                    ctx: drtCtx,
                    aovSelect: document.getElementById('param-aov-mode'),
                    denoiseCheckbox: document.getElementById('param-denoise-toggle'),
                    qmcCheckbox: document.getElementById('param-qmc-toggle'),
                    statusBadge: document.getElementById('diag-status-badge'),
                    onAovChange: (channel) => {
                        const fovVal = parseFloat(drtFovInput.value);
                        const cam = drtCameraController ? drtCameraController.getCamera() : null;
                        if (channel > 0) {
                            stopDrtProgressiveRender();
                            drtDiag.presentAovIfActive(fovVal, cam, buildDrtWasmSceneVectors);
                        } else {
                            const restored = drtDiag.refreshDisplayFromCache(fovVal, cam, buildDrtWasmSceneVectors);
                            if (!restored) triggerDrtRender();
                        }
                    },
                    onDenoiseChange: () => {
                        const fovVal = parseFloat(drtFovInput.value);
                        const cam = drtCameraController ? drtCameraController.getCamera() : null;
                        const updated = drtDiag.refreshDisplayFromCache(fovVal, cam, buildDrtWasmSceneVectors);
                        if (!updated) triggerDrtRender();
                    },
                    onSamplingChange: () => triggerDrtRender()
                });
                drtDiag.initWasm(Module);
            }

            syncDrtTracersWithTextures();

            if (window.DemoCameraController && !drtCameraController) {
                drtCameraController = window.DemoCameraController.attach({
                    canvas: drtCanvas,
                    defaultPosition: { x: 0, y: 0, z: 0 },
                    defaultTarget: { x: 0, y: 0, z: -12 },
                    fovInput: drtFovInput,
                    fovLabel: drtFovLabel,
                    enableClickFocus: true,
                    onCameraChange: ({ interactive }) => triggerDrtRender({ interactive }),
                    onFovChange: (_fov, interactive) => triggerDrtRender({ interactive }),
                    onClickFocus: handleDrtClickFocus,
                    onPickObject: ({ normX, normY }) => {
                        if (!drtDiag) return null;
                        const fovVal = parseFloat(drtFovInput.value);
                        const cam = drtCameraController.getCamera();
                        const picked = drtDiag.pickObject(normX, normY, fovVal, cam, drtSceneObjects, buildDrtWasmSceneVectors);
                        if (picked && picked.obj) {
                            if (drtSelectedObjectId !== picked.obj.id) {
                                drtSelectedObjectId = picked.obj.id;
                                renderDrtOutliner();
                                renderDrtInspector();
                            }
                            return picked;
                        }
                        return null;
                    },
                    onDragObject: ({ interactive }) => {
                        drtDidDragObject = true;
                        triggerDrtRender({ interactive });
                    },
                    onDebugRay: ({ normX, normY }) => {
                        if (!drtDiag || !window.StudioUX) return;
                        const fovVal = parseFloat(drtFovInput.value);
                        const cam = drtCameraController.getCamera();
                        const bg = drtHexToVec3f(drtBgColorInput.value);
                        const report = drtDiag.debugPixelRay(normX, normY, fovVal, bg, cam, drtSceneObjects, buildDrtWasmSceneVectors, 4);
                        if (report) {
                            drtLastRayDebug = report;
                            window.StudioUX.showRayDebugPanel(report, {
                                canvas: drtCanvas,
                                onSelectObject: (objId) => {
                                    drtSelectedObjectId = objId;
                                    renderDrtOutliner();
                                    renderDrtInspector();
                                }
                            });
                            drtPractice?.evaluate(true);
                        }
                    }
                });
            }

            if (window.StudioUX) {
                const dl = window.StudioUX.parseDeepLinkParams();
                if (dl.hasAny) {
                    if (dl.preset && DRT_SCENE_PRESETS[dl.preset]) {
                        const preset = DRT_SCENE_PRESETS[dl.preset];
                        clearDrtWasmMeshCache();
                        clearDrtWasmSphereCache();
                        drtSceneObjects = cloneDrtSceneObjects(preset.objects);
                        if (drtScenePresetSelect) drtScenePresetSelect.value = dl.preset;
                        drtFovInput.value = preset.fov.toFixed(2);
                        drtBgColorInput.value = preset.bgColor;
                        drtAperture = preset.aperture !== undefined ? preset.aperture : drtAperture;
                        drtFocalDistance = preset.focalDistance !== undefined ? preset.focalDistance : drtFocalDistance;
                        drtCameraController?.setDefaultFov(preset.fov, true);
                    }
                    if (dl.step !== null && dl.step >= 0 && dl.step < DRT_STEPS.length) {
                        drtCurrentStepIndex = dl.step;
                    }
                    if (dl.fov !== null) {
                        drtFovInput.value = Math.max(0.5, Math.min(2.5, dl.fov)).toFixed(2);
                        drtCameraController?.setDefaultFov(parseFloat(drtFovInput.value), true);
                    }
                    if (dl.aperture !== null) {
                        drtAperture = Math.max(0, Math.min(0.8, dl.aperture));
                    }
                    if (dl.focus !== null) {
                        drtFocalDistance = Math.max(2.0, Math.min(25.0, dl.focus));
                    }
                    if (drtApertureInput) drtApertureInput.value = drtAperture.toFixed(2);
                    if (drtApertureLabel) drtApertureLabel.innerText = drtAperture.toFixed(2);
                    if (drtFocusInput) drtFocusInput.value = drtFocalDistance.toFixed(1);
                    if (drtFocusLabel) drtFocusLabel.innerText = drtFocalDistance.toFixed(1);
                    if (dl.spp !== null && drtSppInput) {
                        const clampedSpp = Math.max(4, Math.min(256, dl.spp));
                        drtSppInput.value = String(clampedSpp);
                        drtTargetSpp = clampedSpp;
                        if (drtSppLabel) drtSppLabel.innerText = String(clampedSpp);
                    }
                    if (dl.denoise !== null) {
                        const cb = document.getElementById('param-denoise-toggle');
                        if (cb) cb.checked = dl.denoise;
                    }
                    if (dl.qmc !== null) {
                        const cb = document.getElementById('param-qmc-toggle');
                        if (cb) cb.checked = dl.qmc;
                    }
                    if (dl.aov !== null) {
                        const aovSel = document.getElementById('param-aov-mode');
                        if (aovSel) aovSel.value = String(dl.aov);
                    }
                    window.StudioUX.mountTheoryBackLink(dl);
                    if (dl.from === 'theory') {
                        window.Toast?.info('Открыто из теории', `Применены параметры DRT (шаг ${drtCurrentStepIndex}, aperture=${drtAperture.toFixed(2)})`);
                    }
                }

                drtPractice = window.StudioUX.createPracticeController({
                    studioKey: 'drt',
                    getState: () => {
                        const cfg = drtDiag ? drtDiag.getSamplingConfig() : { useQmc: true };
                        return {
                            stepIndex: drtCurrentStepIndex,
                            objects: drtSceneObjects,
                            aperture: drtAperture,
                            focalDistance: drtFocalDistance,
                            denoise: drtDiag ? drtDiag.isDenoiseEnabled() : false,
                            qmc: cfg.useQmc,
                            lastRayDebug: drtLastRayDebug,
                            didDragObject: drtDidDragObject,
                            didExportJson: drtDidExportJson
                        };
                    }
                });
            }

            if (window.RenderWorkerPool && typeof Worker !== 'undefined') {
                drtWorkerPool = window.RenderWorkerPool.createPool({
                    workerCount: window.RenderWorkerPool.getMaxWorkerCount(),
                    engineMode: window.RenderWorkerPool.supportsWasmSimd() ? 'simd' : 'scalar'
                });
                drtWorkerPool.ensureReady().then((info) => {
                    drtWorkerReady = true;
                    drtStatusDiv.innerText = `✓ Wasm ${info.simdEnabled ? 'SIMD' : 'Scalar'} · ${info.workerCount}T`;
                }).catch((err) => {
                    console.warn('DRT WorkerPool init skipped:', err);
                    drtWorkerReady = false;
                });
            }

            renderDrtOutliner();
            updateDrtStepUI();
            triggerDrtRender();
        } catch (error) {
            console.error(error);
            drtStatusDiv.innerText = "Ошибка Wasm Build";
            drtStatusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500/10 text-rose-500 border border-rose-500/20";
        }
    }
};