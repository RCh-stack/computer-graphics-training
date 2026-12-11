let cppAoTracer = null;
let cppPreviewAoTracer = null;
let aoWorkerPool = null;
let aoWorkerReady = false;
let aoCameraController = null;
let aoDiag = null;
let aoPractice = null;
let aoLastRayDebug = null;
let aoDidDragObject = false;
let aoDidExportJson = false;

const canvas = document.getElementById('test-canvas');
const ctx = canvas.getContext('2d');
const fullImgData = ctx.createImageData(WIDTH, HEIGHT);

const previewCanvas = document.createElement('canvas');
const previewCtx = previewCanvas.getContext('2d');
let previewImgData = null;

let currentPreviewScale = DEFAULT_PREVIEW_SCALE;
let activePreviewScale = 0;
let activePreviewWidth = 0;
let activePreviewHeight = 0;

const fovInput = document.getElementById('param-fov');
const fovLabel = document.getElementById('val-fov');
const bgColorInput = document.getElementById('param-bg-color');
const bgColorLabel = document.getElementById('val-bg-color');
const sppInput = document.getElementById('param-spp');
const sppLabel = document.getElementById('val-spp');
const sppProgressBar = document.getElementById('spp-progress-bar');

const aoDistInput = document.getElementById('param-ao-dist');
const aoDistLabel = document.getElementById('val-ao-dist');
const aoRaysInput = document.getElementById('param-ao-rays');
const aoRaysLabel = document.getElementById('val-ao-rays');
const aoSamplingSelect = document.getElementById('param-ao-sampling');
const aoOutputSelect = document.getElementById('param-ao-output');
const aoFalloffInput = document.getElementById('param-ao-falloff');
const aoFalloffLabel = document.getElementById('val-ao-falloff');
const aoIgnoreGlassInput = document.getElementById('param-ao-ignore-glass');

const scenePresetSelect = document.getElementById('scene-preset-select');
const objFileInput = document.getElementById('input-obj-file');
const statusDiv = document.getElementById('wasm-status');
const timerDiv = document.getElementById('render-time');

let renderRafId = null;
let settleTimerId = null;
let progressiveRafId = null;
let pendingInteractive = false;
let hasPendingFull = false;
let activeJobId = 0;
let activeJobVectors = null;
let addedMeshCounter = 0;

function freeActiveJobVectors() {
    if (!activeJobVectors) return;
    activeJobVectors.spheresVector.delete();
    activeJobVectors.meshesVector.delete();
    activeJobVectors.lightsVector.delete();
    activeJobVectors = null;
}

function syncAllTracersWithTextures() {
    if (!window.TextureManager) return;
    if (cppAoTracer) window.TextureManager.syncTracer(cppAoTracer);
    if (cppPreviewAoTracer) window.TextureManager.syncTracer(cppPreviewAoTracer);
    if (aoDiag) aoDiag.syncTextures();
}

function syncAllTracersEnvParamsOnly() {
    if (!window.TextureManager) return;
    if (cppAoTracer) window.TextureManager.syncTracerEnvironmentParamsOnly(cppAoTracer);
    if (cppPreviewAoTracer) window.TextureManager.syncTracerEnvironmentParamsOnly(cppPreviewAoTracer);
}

function applyAoParamsToTracer(tracer, overrideRays = null) {
    if (!tracer) return;
    const rays = overrideRays !== null ? overrideRays : aoState.aoRaysPerHit;
    const useAnyHit = aoState.falloffPower <= 1e-4 ? aoState.useAnyHit : false;
    tracer.setAOParams(
        aoState.maxDistance,
        rays,
        aoState.samplingMode,
        aoState.outputMode,
        useAnyHit,
        aoState.falloffPower,
        aoState.ignoreGlass
    );
}

function syncAoControlsFromState() {
    if (aoDistInput) aoDistInput.value = aoState.maxDistance.toFixed(1);
    if (aoDistLabel) aoDistLabel.innerText = aoState.maxDistance.toFixed(1);
    if (aoRaysInput) aoRaysInput.value = aoState.aoRaysPerHit;
    if (aoRaysLabel) aoRaysLabel.innerText = aoState.aoRaysPerHit;
    if (aoSamplingSelect) aoSamplingSelect.value = String(aoState.samplingMode);
    if (aoOutputSelect) aoOutputSelect.value = String(aoState.outputMode);
    if (aoFalloffInput) aoFalloffInput.value = aoState.falloffPower.toFixed(1);
    if (aoFalloffLabel) aoFalloffLabel.innerText = aoState.falloffPower <= 0.01 ? '0.0 (Any-Hit)' : aoState.falloffPower.toFixed(1);
    if (aoIgnoreGlassInput) aoIgnoreGlassInput.checked = aoState.ignoreGlass;
}

function clampScale(scale) {
    return Math.min(MAX_PREVIEW_SCALE, Math.max(MIN_PREVIEW_SCALE, scale));
}

function quantizeScale(scale) {
    const clamped = clampScale(scale);
    const snapped = Math.round(clamped / PREVIEW_SCALE_STEP) * PREVIEW_SCALE_STEP;
    return Number(clampScale(snapped).toFixed(2));
}

function ensurePreviewResources(targetScale) {
    const quantized = quantizeScale(targetScale);
    const nextWidth = Math.max(1, Math.round(WIDTH * quantized));
    const nextHeight = Math.max(1, Math.round(HEIGHT * quantized));

    if (
        cppPreviewAoTracer &&
        nextWidth === activePreviewWidth &&
        nextHeight === activePreviewHeight
    ) {
        return {
            tracer: cppPreviewAoTracer,
            width: activePreviewWidth,
            height: activePreviewHeight,
            scale: activePreviewScale
        };
    }

    if (cppPreviewAoTracer) {
        cppPreviewAoTracer.delete();
        cppPreviewAoTracer = null;
    }

    cppPreviewAoTracer = new Module.AmbientOcclusionTracer(nextWidth, nextHeight);
    previewCanvas.width = nextWidth;
    previewCanvas.height = nextHeight;
    previewImgData = previewCtx.createImageData(nextWidth, nextHeight);

    activePreviewScale = quantized;
    activePreviewWidth = nextWidth;
    activePreviewHeight = nextHeight;

    syncAllTracersWithTextures();

    return {
        tracer: cppPreviewAoTracer,
        width: nextWidth,
        height: nextHeight,
        scale: quantized
    };
}

function updateAdaptivePreviewScale(renderedScale, elapsedMs) {
    const safeMs = Math.max(1, elapsedMs);
    const idealScale = renderedScale * Math.sqrt(TARGET_PREVIEW_MS / safeMs);

    if (renderedScale === 1.0 || safeMs > TARGET_PREVIEW_MS * 1.15) {
        currentPreviewScale = clampScale(idealScale);
    } else if (safeMs < TARGET_PREVIEW_MS * 0.65) {
        currentPreviewScale = clampScale(currentPreviewScale * 0.75 + idealScale * 0.25);
    }
}

function stopProgressiveRender() {
    activeJobId++;
    aoWorkerPool?.cancel();
    if (progressiveRafId !== null) {
        cancelAnimationFrame(progressiveRafId);
        progressiveRafId = null;
    }
    freeActiveJobVectors();
}

function triggerRender(options = {}) {
    if (!cppAoTracer) return;

    const interactive = Boolean(options.interactive);
    if (interactive) {
        pendingInteractive = true;
        if (settleTimerId !== null) clearTimeout(settleTimerId);
        settleTimerId = setTimeout(() => {
            settleTimerId = null;
            triggerRender({ interactive: false });
        }, 160);
    } else {
        if (settleTimerId !== null) {
            clearTimeout(settleTimerId);
            settleTimerId = null;
        }
        hasPendingFull = true;
    }

    if (renderRafId !== null) return;

    renderRafId = requestAnimationFrame(() => {
        renderRafId = null;
        const usePreview = pendingInteractive && !hasPendingFull;
        pendingInteractive = false;
        hasPendingFull = false;

        if (usePreview) {
            executeInteractivePreview();
        } else {
            startProgressiveRender();
        }
    });
}

function executeInteractivePreview() {
    if (!cppAoTracer) return;
    stopProgressiveRender();

    const fovValue = parseFloat(fovInput.value);
    fovLabel.innerText = fovValue.toFixed(2);
    if (bgColorLabel) bgColorLabel.innerText = bgColorInput.value;

    const camera = aoCameraController ? aoCameraController.getCamera() : null;
    aoDiag?.markSceneDirty();

    if (aoDiag && aoDiag.getAovChannel() > 0) {
        const aovRes = aoDiag.presentAovIfActive(fovValue, camera, buildWasmSceneVectors);
        if (aovRes) {
            timerDiv.innerText = `AOV (${aovRes.label}): ${aovRes.gbufferMs.toFixed(1)} ms`;
            return;
        }
    }

    const preview = ensurePreviewResources(currentPreviewScale);
    const backgroundColor = hexToVec3f(bgColorInput.value);
    const { spheresVector, meshesVector, lightsVector } = buildWasmSceneVectors();

    const t0 = performance.now();
    aoCameraController?.applyToTracer(preview.tracer);
    aoDiag?.applySamplingToTracer(preview.tracer);
    preview.tracer.reset();
    preview.tracer.setSeed(42);
    applyAoParamsToTracer(preview.tracer, 2);
    preview.tracer.renderPassWithMeshes(1, fovValue, backgroundColor, 3, spheresVector, meshesVector, lightsVector);

    spheresVector.delete();
    meshesVector.delete();
    lightsVector.delete();

    const bufferPtr = preview.tracer.getBufferPointer();
    const wasmMemory = Module.HEAPU8 ? Module.HEAPU8.buffer : Module.buffer;
    const memoryView = new Uint8ClampedArray(wasmMemory, bufferPtr, preview.width * preview.height * 4);

    previewImgData.data.set(memoryView);
    previewCtx.putImageData(previewImgData, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(previewCanvas, 0, 0, WIDTH, HEIGHT);

    const elapsedMs = performance.now() - t0;
    updateAdaptivePreviewScale(preview.scale, elapsedMs);

    timerDiv.innerText = `Превью (${Math.round(preview.scale * 100)}%): ${elapsedMs.toFixed(1)} ms`;
    if (sppProgressBar) sppProgressBar.style.width = '0%';
}

function startProgressiveRender() {
    if (!cppAoTracer) return;
    stopProgressiveRender();

    const jobId = activeJobId;
    const fovValue = parseFloat(fovInput.value);
    fovLabel.innerText = fovValue.toFixed(2);
    if (bgColorLabel) bgColorLabel.innerText = bgColorInput.value;

    const desiredSpp = parseInt(sppInput.value, 10) || targetSpp;
    targetSpp = desiredSpp;
    sppLabel.innerText = desiredSpp;

    const effectiveGoalSpp = aoState.outputMode === 2 ? Math.min(desiredSpp, 4) : desiredSpp;
    const backgroundColor = hexToVec3f(bgColorInput.value);
    const camera = aoCameraController ? aoCameraController.getCamera() : null;
    aoDiag?.markSceneDirty();

    if (aoDiag && aoDiag.getAovChannel() > 0) {
        const aovRes = aoDiag.presentAovIfActive(fovValue, camera, buildWasmSceneVectors);
        if (aovRes) {
            if (sppProgressBar) sppProgressBar.style.width = '100%';
            timerDiv.innerText = `AOV (${aovRes.label}): ${aovRes.gbufferMs.toFixed(1)} ms`;
            return;
        }
    }

    const samplingConfig = aoDiag ? aoDiag.getSamplingConfig() : { useQmc: true };

    if (aoWorkerReady && aoWorkerPool && window.RenderWorkerPool) {
        const sceneData = window.RenderWorkerPool.serializeSceneObjects(aoSceneObjects);
        const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(aoSceneObjects);
        const useAnyHit = aoState.falloffPower <= 1e-4 ? aoState.useAnyHit : false;

        aoWorkerPool.renderTiledFrame({
            algo: 'ao',
            width: WIDTH,
            height: HEIGHT,
            tileSize: 64,
            targetSpp: effectiveGoalSpp,
            sceneData,
            envMap,
            textures,
            camera,
            fov: fovValue,
            bgColor: backgroundColor,
            stepIndex: 4,
            samplingConfig,
            seed: 42,
            aoParams: {
                maxDistance: aoState.maxDistance,
                aoRaysPerHit: aoState.aoRaysPerHit,
                samplingMode: aoState.samplingMode,
                outputMode: aoState.outputMode,
                useAnyHit,
                falloffPower: aoState.falloffPower,
                ignoreGlass: aoState.ignoreGlass
            },
            onTile: ({ x0, y0, x1, y1, rgbaOut }) => {
                if (jobId !== activeJobId) return;
                window.RenderWorkerPool.blitTileToContext(ctx, fullImgData, rgbaOut, WIDTH, x0, y0, x1, y1);
            },
            onPassComplete: ({ completedSpp, targetSpp: goal, metrics, wallTimeMs, linearAccum }) => {
                if (jobId !== activeJobId) return;
                window.lastAoMetrics = metrics;
                const isFinal = completedSpp >= goal;
                const post = aoDiag?.cacheAndPostProcess({
                    rgba: fullImgData.data,
                    linearAccum,
                    spp: completedSpp,
                    fov: fovValue,
                    camera,
                    buildVectorsFn: buildWasmSceneVectors,
                    applyDenoise: isFinal
                });
                const pct = Math.min(100, Math.round((completedSpp / goal) * 100));
                if (sppProgressBar) sppProgressBar.style.width = `${pct}%`;
                const cfg = aoWorkerPool.getConfig();
                const denTag = post && post.mode === 'denoised' ? ` + Денойз ${post.denoiseMs.toFixed(0)}ms` : '';
                timerDiv.innerText = `SPP: ${completedSpp} / ${goal} (${cfg.workerCount}T${cfg.simdEnabled ? ' SIMD' : ''}) | ${wallTimeMs.toFixed(1)} ms${denTag} | Лучей: ${metrics.totalRays.toLocaleString()}`;
                if (isFinal) aoPractice?.evaluate(true);
            }
        }).catch((err) => {
            console.warn('AO WorkerPool fallback to main thread:', err);
            aoWorkerReady = false;
            if (jobId === activeJobId) startProgressiveRender();
        });
        return;
    }

    aoCameraController?.applyToTracer(cppAoTracer);
    aoDiag?.applySamplingToTracer(cppAoTracer);
    cppAoTracer.reset();
    cppAoTracer.setSeed(42);
    applyAoParamsToTracer(cppAoTracer);

    activeJobVectors = buildWasmSceneVectors();
    let batchSize = 1;

    function runNextBatch() {
        if (jobId !== activeJobId || !cppAoTracer || !activeJobVectors) return;

        const currentSpp = cppAoTracer.getAccumulatedSamples();
        const remaining = effectiveGoalSpp - currentSpp;

        if (remaining <= 0) {
            progressiveRafId = null;
            freeActiveJobVectors();
            return;
        }

        const samplesThisPass = Math.min(remaining, batchSize);
        const { spheresVector, meshesVector, lightsVector } = activeJobVectors;

        const passStart = performance.now();
        cppAoTracer.renderPassWithMeshes(
            samplesThisPass,
            fovValue,
            backgroundColor,
            4,
            spheresVector,
            meshesVector,
            lightsVector
        );

        const passMs = performance.now() - passStart;
        const updatedSpp = cppAoTracer.getAccumulatedSamples();
        const metrics = cppAoTracer.getLastMetrics();
        window.lastAoMetrics = metrics;

        const bufferPtr = cppAoTracer.getBufferPointer();
        const wasmMemory = Module.HEAPU8 ? Module.HEAPU8.buffer : Module.buffer;
        const memoryView = new Uint8ClampedArray(wasmMemory, bufferPtr, WIDTH * HEIGHT * 4);

        fullImgData.data.set(memoryView);
        ctx.putImageData(fullImgData, 0, 0);

        const pct = Math.min(100, Math.round((updatedSpp / effectiveGoalSpp) * 100));
        if (sppProgressBar) sppProgressBar.style.width = `${pct}%`;

        timerDiv.innerText = `SPP: ${updatedSpp} / ${effectiveGoalSpp} | Время: ${metrics.renderTimeMs.toFixed(1)} ms | Лучей: ${metrics.totalRays.toLocaleString()}`;

        if (passMs < 14 && batchSize < 4) {
            batchSize++;
        } else if (passMs > 40 && batchSize > 1) {
            batchSize--;
        }

        if (updatedSpp < effectiveGoalSpp) {
            progressiveRafId = requestAnimationFrame(runNextBatch);
        } else {
            progressiveRafId = null;
            freeActiveJobVectors();
            aoDiag?.cacheAndPostProcess({
                rgba: fullImgData.data,
                spp: updatedSpp,
                fov: fovValue,
                camera,
                buildVectorsFn: buildWasmSceneVectors,
                applyDenoise: true
            });
            aoPractice?.evaluate(true);
        }
    }

    runNextBatch();
}

scenePresetSelect?.addEventListener('change', (e) => {
    const presetKey = e.target.value;
    const preset = AO_SCENE_PRESETS[presetKey];
    if (!preset) return;

    clearAoWasmMeshCache();
    clearAoWasmSphereCache();
    aoSceneObjects = cloneAoSceneObjects(preset.objects);
    selectedObjectId = null;
    aoCameraController?.setDefaultFov(preset.fov, true);
    aoCameraController?.reset(false);
    fovInput.value = preset.fov.toFixed(2);
    if (fovLabel) fovLabel.innerText = preset.fov.toFixed(2);
    bgColorInput.value = preset.bgColor;

    if (preset.maxDistance !== undefined) {
        aoState.maxDistance = preset.maxDistance;
        syncAoControlsFromState();
    }

    renderOutliner();
    renderInspector();
    triggerRender();
});

document.getElementById('btn-export-scene-json')?.addEventListener('click', () => {
    if (!window.StudioUX) return;
    const presetName = scenePresetSelect?.options?.[scenePresetSelect.selectedIndex]?.text || 'RTAO';
    window.StudioUX.exportSceneJsonFile({
        studio: 'ao',
        name: `RTAO: ${presetName}`,
        fov: parseFloat(fovInput.value),
        bgColor: bgColorInput.value,
        camera: aoCameraController?.getCamera() || null,
        ao: { ...aoState },
        objects: aoSceneObjects
    }, 'ao_scene');
    aoDidExportJson = true;
    aoPractice?.evaluate(true);
});

document.getElementById('btn-import-scene-json')?.addEventListener('click', () => {
    window.StudioUX?.openJsonFileDialog((doc) => {
        clearAoWasmMeshCache();
        clearAoWasmSphereCache();
        aoSceneObjects = cloneAoSceneObjects(doc.objects);
        selectedObjectId = null;
        fovInput.value = doc.fov.toFixed(2);
        if (fovLabel) fovLabel.innerText = doc.fov.toFixed(2);
        bgColorInput.value = doc.bgColor;
        if (doc.ao) {
            Object.assign(aoState, doc.ao);
            syncAoControlsFromState();
        }
        aoCameraController?.setDefaultFov(doc.fov, true);
        if (doc.camera) {
            aoCameraController?.setDefault(doc.camera.position, doc.camera.target, true);
        } else {
            aoCameraController?.reset(false);
        }
        renderOutliner();
        renderInspector();
        triggerRender();
        window.Toast?.success('Сцена загружена из JSON', `${doc.name} (${doc.objects.length} объектов)`);
    });
});

document.getElementById('btn-add-sphere').addEventListener('click', () => {
    const newId = "ao_sp_" + Date.now();
    const defaultPreset = AO_MATERIAL_PRESETS.matte;
    aoSceneObjects.push({
        id: newId,
        name: `Сфера ${aoSceneObjects.filter(o => o.type === 'sphere').length + 1}`,
        type: "sphere",
        x: 0.0, y: -1.9, z: -11.0, r: 1.6,
        color: "#f8fafc",
        presetKey: "matte",
        albedo: { ...defaultPreset.albedo },
        specularExponent: defaultPreset.specularExponent,
        refractiveIndex: defaultPreset.refractiveIndex,
        roughness: defaultPreset.roughness,
        emissionIntensity: defaultPreset.emissionIntensity
    });
    selectedObjectId = newId;
    renderOutliner();
    renderInspector();
    triggerRender();
});

document.getElementById('btn-add-light').addEventListener('click', () => {
    const newId = "ao_lt_" + Date.now();
    aoSceneObjects.push({
        id: newId,
        name: `Свет ${aoSceneObjects.filter(o => o.type === 'light').length + 1}`,
        type: "light",
        x: 3.5, y: 7.0, z: -9.0,
        intensity: 1.8,
        radius: 1.0,
        color: "#ffffff"
    });
    selectedObjectId = newId;
    renderOutliner();
    renderInspector();
    triggerRender();
});

document.getElementById('btn-add-mesh')?.addEventListener('click', () => {
    const keys = Object.keys(MeshLibrary.BUILTIN_GEOMETRIES);
    const meshKey = keys[addedMeshCounter % keys.length];
    addedMeshCounter++;

    const newId = "ao_mesh_" + Date.now();
    const mattePreset = AO_MATERIAL_PRESETS.matte;
    aoSceneObjects.push({
        id: newId,
        name: MeshLibrary.BUILTIN_GEOMETRIES[meshKey].label,
        type: "mesh",
        meshKey,
        x: 0.0, y: -1.3, z: -10.5,
        rotX: 0, rotY: -25, rotZ: 0,
        scale: 1.8,
        smoothShading: meshKey === 'duck',
        color: "#f1f5f9",
        presetKey: "matte",
        albedo: { ...mattePreset.albedo },
        specularExponent: mattePreset.specularExponent,
        refractiveIndex: mattePreset.refractiveIndex,
        roughness: mattePreset.roughness,
        emissionIntensity: mattePreset.emissionIntensity
    });
    selectedObjectId = newId;
    renderOutliner();
    renderInspector();
    triggerRender();
});

document.getElementById('btn-upload-obj')?.addEventListener('click', () => {
    objFileInput?.click();
});

objFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        const parsed = MeshLibrary.parseObjText(String(reader.result || ''), { normalize: true });
        if (parsed.triangleCount === 0) {
            window.Toast?.error('Ошибка .obj', 'Не удалось прочитать вершины или треугольники из файла');
            return;
        }

        const newId = "ao_mesh_obj_" + Date.now();
        const mattePreset = AO_MATERIAL_PRESETS.matte;
        aoSceneObjects.push({
            id: newId,
            name: file.name,
            type: "mesh",
            meshKey: "uploaded",
            geometry: parsed,
            x: 0.0, y: -1.3, z: -10.5,
            rotX: 0, rotY: 0, rotZ: 0,
            scale: 1.8,
            smoothShading: true,
            color: "#f8fafc",
            presetKey: "matte",
            albedo: { ...mattePreset.albedo },
            specularExponent: mattePreset.specularExponent,
            refractiveIndex: mattePreset.refractiveIndex,
            roughness: mattePreset.roughness,
            emissionIntensity: mattePreset.emissionIntensity
        });
        selectedObjectId = newId;
        renderOutliner();
        renderInspector();
        triggerRender();
        window.Toast?.success('Модель загружена', `${file.name}: ${parsed.triangleCount} треугольников`);
    };
    reader.readAsText(file);
    e.target.value = '';
});

function applyStepConfiguration(stepIdx) {
    const step = AO_STEPS[stepIdx];
    if (!step) return;
    aoState.outputMode = step.outputMode;
    aoState.useAnyHit = step.useAnyHit;
    aoState.falloffPower = step.falloffPower;
    syncAoControlsFromState();
}

btnPrev.addEventListener('click', () => {
    if (currentStepIndex > 0) {
        currentStepIndex--;
        applyStepConfiguration(currentStepIndex);
        updateStepUI();
        triggerRender();
    }
});

btnNext.addEventListener('click', () => {
    if (currentStepIndex < AO_STEPS.length - 1) {
        currentStepIndex++;
        applyStepConfiguration(currentStepIndex);
        updateStepUI();
        triggerRender();
    }
});

aoDistInput?.addEventListener('input', (e) => {
    aoState.maxDistance = parseFloat(e.target.value);
    if (aoDistLabel) aoDistLabel.innerText = aoState.maxDistance.toFixed(1);
    triggerRender({ interactive: true });
});
aoDistInput?.addEventListener('change', () => triggerRender({ interactive: false }));
aoDistInput?.addEventListener('pointerup', () => triggerRender({ interactive: false }));

aoRaysInput?.addEventListener('input', (e) => {
    aoState.aoRaysPerHit = parseInt(e.target.value, 10) || 8;
    if (aoRaysLabel) aoRaysLabel.innerText = aoState.aoRaysPerHit;
});
aoRaysInput?.addEventListener('change', () => triggerRender());

aoSamplingSelect?.addEventListener('change', (e) => {
    aoState.samplingMode = parseInt(e.target.value, 10) || 0;
    triggerRender();
});

aoOutputSelect?.addEventListener('change', (e) => {
    aoState.outputMode = parseInt(e.target.value, 10);
    triggerRender();
});

aoFalloffInput?.addEventListener('input', (e) => {
    aoState.falloffPower = parseFloat(e.target.value);
    aoState.useAnyHit = aoState.falloffPower <= 0.01;
    if (aoFalloffLabel) {
        aoFalloffLabel.innerText = aoState.falloffPower <= 0.01 ? '0.0 (Any-Hit)' : aoState.falloffPower.toFixed(1);
    }
    triggerRender({ interactive: true });
});
aoFalloffInput?.addEventListener('change', () => triggerRender({ interactive: false }));
aoFalloffInput?.addEventListener('pointerup', () => triggerRender({ interactive: false }));

aoIgnoreGlassInput?.addEventListener('change', (e) => {
    aoState.ignoreGlass = e.target.checked;
    triggerRender();
});

document.getElementById('btn-force-render').addEventListener('click', () => triggerRender());

sppInput.addEventListener('input', () => {
    sppLabel.innerText = sppInput.value;
});
sppInput.addEventListener('change', () => triggerRender());

fovInput.addEventListener('input', () => triggerRender({ interactive: true }));
fovInput.addEventListener('change', () => triggerRender({ interactive: false }));
fovInput.addEventListener('pointerup', () => triggerRender({ interactive: false }));

bgColorInput.addEventListener('input', () => triggerRender({ interactive: true }));
bgColorInput.addEventListener('change', () => triggerRender({ interactive: false }));
bgColorInput.addEventListener('pointerup', () => triggerRender({ interactive: false }));

function bindEnvironmentControls() {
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
            syncAllTracersWithTextures();
            triggerRender();
        } else if (val.startsWith('preset:')) {
            const presetKey = val.split(':')[1];
            window.TextureManager.setPresetEnvironment(presetKey);
            bgColorGroup?.classList.add('hidden');
            bgEnvGroup?.classList.remove('hidden');
            refreshEnvPreview();
            syncAllTracersWithTextures();
            triggerRender();
        } else if (val === 'custom') {
            bgColorGroup?.classList.add('hidden');
            bgEnvGroup?.classList.remove('hidden');
            const st = window.TextureManager.getEnvironmentState();
            if (st.mode !== 'custom') {
                inputEnvFile?.click();
            } else {
                window.TextureManager.updateEnvironmentParams({});
                refreshEnvPreview();
                syncAllTracersWithTextures();
                triggerRender();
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
        syncAllTracersWithTextures();
        triggerRender();
        e.target.value = '';
    });

    const handleEnvSlider = (interactive) => {
        const rot = envRotInput ? parseFloat(envRotInput.value) : 0;
        const intensity = envIntInput ? parseFloat(envIntInput.value) : 1.0;
        if (envRotLabel) envRotLabel.innerText = `${Math.round(rot)}°`;
        if (envIntLabel) envIntLabel.innerText = intensity.toFixed(1);
        window.TextureManager.updateEnvironmentParams({ rotationDeg: rot, intensity });
        syncAllTracersEnvParamsOnly();
        triggerRender({ interactive });
    };

    envRotInput?.addEventListener('input', () => handleEnvSlider(true));
    envRotInput?.addEventListener('change', () => handleEnvSlider(false));
    envRotInput?.addEventListener('pointerup', () => handleEnvSlider(false));

    envIntInput?.addEventListener('input', () => handleEnvSlider(true));
    envIntInput?.addEventListener('change', () => handleEnvSlider(false));
    envIntInput?.addEventListener('pointerup', () => handleEnvSlider(false));
}

bindEnvironmentControls();

window.Module = {
    onRuntimeInitialized: function() {
        statusDiv.innerText = "✓ Wasm Готов";
        statusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20";

        try {
            cppAoTracer = new Module.AmbientOcclusionTracer(WIDTH, HEIGHT);
            ensurePreviewResources(DEFAULT_PREVIEW_SCALE);

            if (window.StudioDiagnostics && !aoDiag) {
                aoDiag = window.StudioDiagnostics.createController({
                    width: WIDTH,
                    height: HEIGHT,
                    canvas,
                    ctx,
                    aovSelect: document.getElementById('param-aov-mode'),
                    denoiseCheckbox: document.getElementById('param-denoise-toggle'),
                    qmcCheckbox: document.getElementById('param-qmc-toggle'),
                    statusBadge: document.getElementById('diag-status-badge'),
                    onAovChange: (channel) => {
                        const fovVal = parseFloat(fovInput.value);
                        const cam = aoCameraController ? aoCameraController.getCamera() : null;
                        if (channel > 0) {
                            stopProgressiveRender();
                            aoDiag.presentAovIfActive(fovVal, cam, buildWasmSceneVectors);
                        } else {
                            const restored = aoDiag.refreshDisplayFromCache(fovVal, cam, buildWasmSceneVectors);
                            if (!restored) triggerRender();
                        }
                    },
                    onDenoiseChange: () => {
                        const fovVal = parseFloat(fovInput.value);
                        const cam = aoCameraController ? aoCameraController.getCamera() : null;
                        const updated = aoDiag.refreshDisplayFromCache(fovVal, cam, buildWasmSceneVectors);
                        if (!updated) triggerRender();
                    },
                    onSamplingChange: () => triggerRender()
                });
                aoDiag.initWasm(Module);
            }

            syncAllTracersWithTextures();
            syncAoControlsFromState();

            if (window.DemoCameraController && !aoCameraController) {
                aoCameraController = window.DemoCameraController.attach({
                    canvas,
                    defaultPosition: { x: 0, y: 0, z: 0 },
                    defaultTarget: { x: 0, y: 0, z: -12 },
                    fovInput,
                    fovLabel,
                    onCameraChange: ({ interactive }) => triggerRender({ interactive }),
                    onFovChange: (_fov, interactive) => triggerRender({ interactive }),
                    onPickObject: ({ normX, normY }) => {
                        if (!aoDiag) return null;
                        const fovVal = parseFloat(fovInput.value);
                        const cam = aoCameraController.getCamera();
                        const picked = aoDiag.pickObject(normX, normY, fovVal, cam, aoSceneObjects, buildWasmSceneVectors);
                        if (picked && picked.obj) {
                            if (selectedObjectId !== picked.obj.id) {
                                selectedObjectId = picked.obj.id;
                                renderOutliner();
                                renderInspector();
                            }
                            return picked;
                        }
                        return null;
                    },
                    onDragObject: ({ interactive }) => {
                        aoDidDragObject = true;
                        triggerRender({ interactive });
                    },
                    onDebugRay: ({ normX, normY }) => {
                        if (!aoDiag || !window.StudioUX) return;
                        const fovVal = parseFloat(fovInput.value);
                        const cam = aoCameraController.getCamera();
                        const bg = hexToVec3f(bgColorInput.value);
                        const report = aoDiag.debugPixelRay(normX, normY, fovVal, bg, cam, aoSceneObjects, buildWasmSceneVectors, 4);
                        if (report) {
                            aoLastRayDebug = report;
                            window.StudioUX.showRayDebugPanel(report, {
                                canvas,
                                onSelectObject: (objId) => {
                                    selectedObjectId = objId;
                                    renderOutliner();
                                    renderInspector();
                                }
                            });
                            aoPractice?.evaluate(true);
                        }
                    }
                });
            }

            if (window.StudioUX) {
                const dl = window.StudioUX.parseDeepLinkParams();
                if (dl.hasAny) {
                    if (dl.preset && AO_SCENE_PRESETS[dl.preset]) {
                        const preset = AO_SCENE_PRESETS[dl.preset];
                        clearAoWasmMeshCache();
                        clearAoWasmSphereCache();
                        aoSceneObjects = cloneAoSceneObjects(preset.objects);
                        if (scenePresetSelect) scenePresetSelect.value = dl.preset;
                        fovInput.value = preset.fov.toFixed(2);
                        bgColorInput.value = preset.bgColor;
                        if (preset.maxDistance !== undefined) aoState.maxDistance = preset.maxDistance;
                        aoCameraController?.setDefaultFov(preset.fov, true);
                    }
                    if (dl.step !== null && dl.step >= 0 && dl.step < AO_STEPS.length) {
                        currentStepIndex = dl.step;
                    }
                    if (dl.fov !== null) {
                        fovInput.value = Math.max(0.5, Math.min(2.5, dl.fov)).toFixed(2);
                        aoCameraController?.setDefaultFov(parseFloat(fovInput.value), true);
                    }
                    if (dl.aoDist !== null) aoState.maxDistance = Math.max(0.4, Math.min(16.0, dl.aoDist));
                    if (dl.aoRays !== null) aoState.aoRaysPerHit = Math.max(1, Math.min(32, dl.aoRays));
                    if (dl.aoOutput !== null) aoState.outputMode = Math.max(0, Math.min(2, dl.aoOutput));
                    if (dl.aoFalloff !== null) aoState.falloffPower = Math.max(0, Math.min(2.5, dl.aoFalloff));
                    syncAoControlsFromState();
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
                        window.Toast?.info('Открыто из теории', `Применены параметры RTAO (R_max=${aoState.maxDistance.toFixed(1)})`);
                    }
                }

                aoPractice = window.StudioUX.createPracticeController({
                    studioKey: 'ao',
                    getState: () => ({
                        stepIndex: currentStepIndex,
                        objects: aoSceneObjects,
                        aoOutputMode: aoState.outputMode,
                        aoMaxDistance: aoState.maxDistance,
                        aoFalloff: aoState.falloffPower,
                        aoIgnoreGlass: aoState.ignoreGlass,
                        denoise: aoDiag ? aoDiag.isDenoiseEnabled() : false,
                        lastRayDebug: aoLastRayDebug,
                        didDragObject: aoDidDragObject,
                        didExportJson: aoDidExportJson
                    })
                });
            }

            if (window.RenderWorkerPool && typeof Worker !== 'undefined') {
                aoWorkerPool = window.RenderWorkerPool.createPool({
                    workerCount: window.RenderWorkerPool.getMaxWorkerCount(),
                    engineMode: window.RenderWorkerPool.supportsWasmSimd() ? 'simd' : 'scalar'
                });
                aoWorkerPool.ensureReady().then((info) => {
                    aoWorkerReady = true;
                    statusDiv.innerText = `✓ Wasm ${info.simdEnabled ? 'SIMD' : 'Scalar'} · ${info.workerCount}T`;
                }).catch((err) => {
                    console.warn('AO WorkerPool init skipped:', err);
                    aoWorkerReady = false;
                });
            }

            renderOutliner();
            updateStepUI();
            triggerRender();
        } catch (error) {
            console.error(error);
            statusDiv.innerText = "Ошибка Wasm Build";
            statusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500/10 text-rose-500 border border-rose-500/20";
        }
    }
};