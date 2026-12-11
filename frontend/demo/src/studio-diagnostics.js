window.StudioDiagnostics = (() => {
    const AOV_LABELS = {
        0: 'Beauty',
        1: 'BVH Heatmap',
        2: 'Normal',
        3: 'Depth',
        4: 'Albedo'
    };

    function createController(options = {}) {
        const {
            width,
            height,
            canvas,
            ctx,
            aovSelect = null,
            denoiseCheckbox = null,
            qmcCheckbox = null,
            misCheckbox = null,
            statusBadge = null,
            onAovChange = null,
            onDenoiseChange = null,
            onSamplingChange = null
        } = options;

        let diag = null;
        let wasmModule = null;
        let gbufferDirty = true;
        let lastGbufferMs = 0;
        let lastMaxBvhCost = 0;
        let lastMaxDepth = 0;

        let lastBeautyRgba = null;
        let lastLinearAccum = null;
        let lastSpp = 1;

        const outImgData = ctx ? ctx.createImageData(width, height) : null;

        function getAovChannel() {
            return aovSelect ? (parseInt(aovSelect.value, 10) || 0) : 0;
        }

        function isDenoiseEnabled() {
            return Boolean(denoiseCheckbox && denoiseCheckbox.checked);
        }

        function getSamplingConfig() {
            return {
                useQmc: qmcCheckbox ? Boolean(qmcCheckbox.checked) : true,
                useMis: misCheckbox ? Boolean(misCheckbox.checked) : true
            };
        }

        function initWasm(ModuleRef) {
            wasmModule = ModuleRef;
            if (diag) {
                try { diag.delete(); } catch (_) {}
                diag = null;
            }
            if (wasmModule && typeof wasmModule.SceneDiagnostics === 'function') {
                diag = new wasmModule.SceneDiagnostics(width, height);
                gbufferDirty = true;
                syncTextures();
            }
            return diag;
        }

        function syncTextures() {
            if (!diag || !window.TextureManager) return;
            window.TextureManager.syncTracer(diag);
            gbufferDirty = true;
        }

        function applySamplingToTracer(tracer) {
            if (!tracer) return;
            const cfg = getSamplingConfig();
            if (typeof tracer.setSamplingConfig === 'function') {
                tracer.setSamplingConfig(cfg.useQmc, cfg.useMis);
            } else if (typeof tracer.setQmcEnabled === 'function') {
                tracer.setQmcEnabled(cfg.useQmc);
            }
        }

        function markSceneDirty() {
            gbufferDirty = true;
        }

        function setStatusBadge(text) {
            if (!statusBadge) return;
            if (!text) {
                statusBadge.classList.add('hidden');
                statusBadge.innerText = '';
            } else {
                statusBadge.classList.remove('hidden');
                statusBadge.innerText = text;
            }
        }

        function ensureGBuffer(fov, camera, buildVectorsFn) {
            if (!diag || typeof buildVectorsFn !== 'function') return false;
            if (!gbufferDirty) return true;

            if (camera && typeof diag.setCamera === 'function') {
                diag.setCamera(camera.position, camera.target, camera.up);
            }

            const built = buildVectorsFn();
            try {
                lastGbufferMs = diag.computeGBuffer(
                    fov,
                    built.spheresVector,
                    built.meshesVector,
                    built.lightsVector
                );
                lastMaxBvhCost = diag.getMaxBvhCost();
                lastMaxDepth = diag.getMaxDepth();
                gbufferDirty = false;
                return true;
            } finally {
                built.spheresVector.delete();
                built.meshesVector.delete();
                built.lightsVector.delete();
            }
        }

        function drawPtrToCanvas(ptr) {
            if (!wasmModule || !ctx || !outImgData || !ptr) return false;
            const view = wasmModule.HEAPU8.subarray(ptr, ptr + width * height * 4);
            outImgData.data.set(view);
            ctx.putImageData(outImgData, 0, 0);
            return true;
        }

        function presentAovIfActive(fov, camera, buildVectorsFn) {
            const channel = getAovChannel();
            if (channel === 0 || !diag) return null;

            const ok = ensureGBuffer(fov, camera, buildVectorsFn);
            if (!ok) return null;

            diag.renderAov(channel);
            drawPtrToCanvas(diag.getAovBufferPointer());

            let detail = AOV_LABELS[channel] || 'AOV';
            if (channel === 1) {
                detail = `BVH Heatmap · пик ${Math.round(lastMaxBvhCost)} тестов`;
            } else if (channel === 3) {
                detail = `Depth · макс ${lastMaxDepth.toFixed(1)} м`;
            }
            setStatusBadge(`${detail} · G-Buf ${lastGbufferMs.toFixed(1)} мс`);

            return {
                channel,
                label: AOV_LABELS[channel],
                gbufferMs: lastGbufferMs,
                maxBvhCost: lastMaxBvhCost,
                maxDepth: lastMaxDepth
            };
        }

        function applyDenoiserNow(fov, camera, buildVectorsFn, denoiseOpts = {}) {
            if (!diag || !wasmModule) return null;
            if (!lastLinearAccum && !lastBeautyRgba) return null;

            const ok = ensureGBuffer(fov, camera, buildVectorsFn);
            if (!ok) return null;

            const iterations = denoiseOpts.iterations ?? 3;
            const sigmaColor = denoiseOpts.sigmaColor ?? 0.35;
            const sigmaNormal = denoiseOpts.sigmaNormal ?? 0.25;
            const sigmaDepth = denoiseOpts.sigmaDepth ?? 0.50;

            let denoiseMs = 0;
            if (lastLinearAccum && lastLinearAccum.length >= width * height * 3) {
                denoiseMs = diag.denoiseLinear(
                    lastLinearAccum,
                    Math.max(1, lastSpp),
                    iterations,
                    sigmaColor,
                    sigmaNormal,
                    sigmaDepth
                );
            } else if (lastBeautyRgba && lastBeautyRgba.length >= width * height * 4) {
                denoiseMs = diag.denoiseRgbaFallback(
                    lastBeautyRgba,
                    iterations,
                    sigmaColor,
                    sigmaNormal,
                    sigmaDepth
                );
            } else {
                return null;
            }

            drawPtrToCanvas(diag.getDenoisedBufferPointer());
            setStatusBadge(`À-Trous Денойзер · ${denoiseMs.toFixed(1)} мс (${lastSpp} SPP)`);
            return { denoiseMs, spp: lastSpp };
        }

        function cacheAndPostProcess({
            rgba = null,
            linearAccum = null,
            spp = 1,
            fov,
            camera,
            buildVectorsFn,
            applyDenoise = false
        }) {
            if (rgba && rgba.length >= width * height * 4) {
                if (!lastBeautyRgba || lastBeautyRgba.length !== rgba.length) {
                    lastBeautyRgba = new Uint8ClampedArray(rgba.length);
                }
                lastBeautyRgba.set(rgba);
            }

            if (linearAccum && linearAccum.length >= width * height * 3) {
                if (!lastLinearAccum || lastLinearAccum.length !== linearAccum.length) {
                    lastLinearAccum = new Float32Array(linearAccum.length);
                }
                lastLinearAccum.set(linearAccum);
            } else {
                lastLinearAccum = null;
            }
            lastSpp = Math.max(1, spp || 1);

            if (getAovChannel() > 0) {
                const aovRes = presentAovIfActive(fov, camera, buildVectorsFn);
                return { mode: 'aov', ...aovRes };
            }

            if (isDenoiseEnabled() && applyDenoise) {
                const denRes = applyDenoiserNow(fov, camera, buildVectorsFn);
                if (denRes) return { mode: 'denoised', ...denRes };
            }

            setStatusBadge('');
            return { mode: 'beauty' };
        }

        function refreshDisplayFromCache(fov, camera, buildVectorsFn) {
            if (getAovChannel() > 0) {
                return presentAovIfActive(fov, camera, buildVectorsFn);
            }
            if (isDenoiseEnabled()) {
                const res = applyDenoiserNow(fov, camera, buildVectorsFn);
                if (res) return { mode: 'denoised', ...res };
            }
            if (lastBeautyRgba && ctx && outImgData) {
                outImgData.data.set(lastBeautyRgba);
                ctx.putImageData(outImgData, 0, 0);
                setStatusBadge('');
                return { mode: 'beauty' };
            }
            setStatusBadge('');
            return null;
        }

        function pickObject(normX, normY, fov, camera, sceneObjects, buildVectorsFn) {
            if (!diag || typeof buildVectorsFn !== 'function') return null;

            if (camera && typeof diag.setCamera === 'function') {
                diag.setCamera(camera.position, camera.target, camera.up);
            }

            const built = buildVectorsFn();
            let res = null;
            try {
                res = diag.pickObject(
                    normX,
                    normY,
                    fov,
                    built.spheresVector,
                    built.meshesVector,
                    built.lightsVector
                );
            } finally {
                built.spheresVector.delete();
                built.meshesVector.delete();
                built.lightsVector.delete();
            }

            if (!res || res.hitType === 0 || res.index < 0) return null;

            let matched = null;
            if (res.hitType === 1) {
                const spheres = built.sphereObjects || sceneObjects.filter(o => o.type === 'sphere');
                matched = spheres[res.index] || null;
            } else if (res.hitType === 2) {
                const meshes = built.meshObjects || sceneObjects.filter(o => o.type === 'mesh');
                matched = meshes[res.index] || null;
            } else if (res.hitType === 3) {
                const lights = built.lightObjects || sceneObjects.filter(o => o.type === 'light');
                matched = lights[res.index] || null;
            }

            if (!matched) return null;

            return {
                obj: matched,
                hitType: res.hitType,
                index: res.index,
                distance: res.distance,
                hitPoint: {
                    x: res.hitPoint.x,
                    y: res.hitPoint.y,
                    z: res.hitPoint.z
                }
            };
        }

        function debugPixelRay(normX, normY, fov, bgColor, camera, sceneObjects, buildVectorsFn, maxDepth = 4) {
            if (!diag || typeof diag.debugPixelRay !== 'function' || typeof buildVectorsFn !== 'function') {
                return null;
            }
            if (camera && typeof diag.setCamera === 'function') {
                diag.setCamera(camera.position, camera.target, camera.up);
            }
            const built = buildVectorsFn();
            let rawJson = '';
            try {
                rawJson = diag.debugPixelRay(
                    normX,
                    normY,
                    fov,
                    bgColor || { x: 0.1, y: 0.1, z: 0.15 },
                    built.spheresVector,
                    built.meshesVector,
                    built.lightsVector,
                    maxDepth
                );
            } finally {
                built.spheresVector.delete();
                built.meshesVector.delete();
                built.lightsVector.delete();
            }

            if (!rawJson) return null;
            try {
                const report = JSON.parse(rawJson);
                const sphereObjs = built.sphereObjects || (sceneObjects || []).filter((o) => o.type === 'sphere');
                const meshObjs = built.meshObjects || (sceneObjects || []).filter((o) => o.type === 'mesh');
                const lightObjs = built.lightObjects || (sceneObjects || []).filter((o) => o.type === 'light');

                (report.segments || []).forEach((seg) => {
                    if (seg.hitType === 'sphere' && seg.objectIndex >= 0 && sphereObjs[seg.objectIndex]) {
                        seg.objectName = sphereObjs[seg.objectIndex].name;
                        seg.objectId = sphereObjs[seg.objectIndex].id;
                    } else if (seg.hitType === 'mesh' && seg.objectIndex >= 0 && meshObjs[seg.objectIndex]) {
                        seg.objectName = meshObjs[seg.objectIndex].name;
                        seg.objectId = meshObjs[seg.objectIndex].id;
                    } else {
                        seg.objectName = 'Фон / Небо';
                        seg.objectId = null;
                    }

                    (seg.shadowRays || []).forEach((sh) => {
                        sh.lightName = (sh.lightIndex >= 0 && lightObjs[sh.lightIndex])
                            ? lightObjs[sh.lightIndex].name
                            : `Свет #${sh.lightIndex + 1}`;
                    });
                });

                report.normX = normX;
                report.normY = normY;
                return report;
            } catch (err) {
                console.error('debugPixelRay JSON parse error:', err);
                return null;
            }
        }

        function dispose() {
            if (diag) {
                try { diag.delete(); } catch (_) {}
                diag = null;
            }
        }

        if (aovSelect) {
            aovSelect.addEventListener('change', () => {
                if (typeof onAovChange === 'function') {
                    onAovChange(getAovChannel());
                }
            });
        }

        if (denoiseCheckbox) {
            denoiseCheckbox.addEventListener('change', () => {
                if (typeof onDenoiseChange === 'function') {
                    onDenoiseChange(isDenoiseEnabled());
                }
            });
        }

        if (qmcCheckbox) {
            qmcCheckbox.addEventListener('change', () => {
                if (typeof onSamplingChange === 'function') {
                    onSamplingChange(getSamplingConfig());
                }
            });
        }

        if (misCheckbox) {
            misCheckbox.addEventListener('change', () => {
                if (typeof onSamplingChange === 'function') {
                    onSamplingChange(getSamplingConfig());
                }
            });
        }

        return {
            initWasm,
            syncTextures,
            getAovChannel,
            isDenoiseEnabled,
            getSamplingConfig,
            applySamplingToTracer,
            markSceneDirty,
            presentAovIfActive,
            applyDenoiserNow,
            cacheAndPostProcess,
            refreshDisplayFromCache,
            pickObject,
            debugPixelRay,
            setStatusBadge,
            dispose
        };
    }

    return { createController, AOV_LABELS };
})();
