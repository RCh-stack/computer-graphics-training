window.RenderWorkerPool = (() => {
    const SIMD_TEST_BYTES = new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3,
        2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
    ]);

    let cachedSimdSupport = null;

    function supportsWasmSimd() {
        if (cachedSimdSupport !== null) return cachedSimdSupport;
        try {
            cachedSimdSupport = typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_TEST_BYTES);
        } catch {
            cachedSimdSupport = false;
        }
        return cachedSimdSupport;
    }

    function getMaxWorkerCount() {
        return Math.min(Math.max(1, navigator.hardwareConcurrency || 4), 8);
    }

    function linearToSrgbByte(linearVal) {
        let clamped = linearVal > 0 ? linearVal : 0;
        if (clamped > 1.0) {
            clamped = 1.0 - Math.exp(-clamped);
        }
        const srgb = Math.pow(clamped < 1.0 ? clamped : 1.0, 1.0 / 2.2);
        return Math.floor(255.0 * srgb + 0.5);
    }

    function createEmptyMetrics(spp = 0) {
        return {
            renderTimeMs: 0,
            primaryRays: 0,
            shadowRays: 0,
            secondaryRays: 0,
            totalRays: 0,
            intersectionTests: 0,
            aabbTests: 0,
            triangleTests: 0,
            envLookups: 0,
            spp
        };
    }

    function mergeMetrics(dst, src) {
        if (!src) return;
        dst.renderTimeMs += src.renderTimeMs || 0;
        dst.primaryRays += src.primaryRays || 0;
        dst.shadowRays += src.shadowRays || 0;
        dst.secondaryRays += src.secondaryRays || 0;
        dst.totalRays = dst.primaryRays + dst.shadowRays + dst.secondaryRays;
        dst.intersectionTests += src.intersectionTests || 0;
        dst.aabbTests += src.aabbTests || 0;
        dst.triangleTests += src.triangleTests || 0;
        dst.envLookups += src.envLookups || 0;
    }

    function buildTiles(width, height, tileSize = 64) {
        const tiles = [];
        let id = 0;
        for (let y0 = 0; y0 < height; y0 += tileSize) {
            const y1 = Math.min(height, y0 + tileSize);
            for (let x0 = 0; x0 < width; x0 += tileSize) {
                const x1 = Math.min(width, x0 + tileSize);
                tiles.push({ tileId: id++, x0, y0, x1, y1 });
            }
        }
        return tiles;
    }

    function serializeSceneObjects(objects, options = {}) {
        const { adaptAlbedoFn = null, useBVHOverride = null } = options;
        const spheres = [];
        const meshes = [];
        const lights = [];

        let idx = 0;
        for (const obj of (objects || [])) {
            idx++;
            const id = obj.id || `${obj.type}_${idx}`;
            if (obj.type === 'sphere') {
                const albedo = adaptAlbedoFn ? adaptAlbedoFn(obj.albedo) : (obj.albedo || { x: 0.9, y: 0.1, z: 0, w: 0 });
                spheres.push({
                    id,
                    x: obj.x, y: obj.y, z: obj.z, r: obj.r,
                    color: obj.color || '#ffffff',
                    secondaryColor: obj.secondaryColor || '#1e293b',
                    textureType: Number(obj.textureType) || 0,
                    texScale: obj.texScale !== undefined ? Number(obj.texScale) : 2.0,
                    textureId: obj.textureId !== undefined ? Number(obj.textureId) : -1,
                    albedo: { x: albedo.x, y: albedo.y, z: albedo.z, w: albedo.w },
                    specularExponent: obj.specularExponent !== undefined ? obj.specularExponent : 10.0,
                    refractiveIndex: obj.refractiveIndex !== undefined ? obj.refractiveIndex : 1.0,
                    roughness: obj.roughness !== undefined ? obj.roughness : 1.0,
                    metallic: obj.metallic !== undefined ? Number(obj.metallic) : 0.0,
                    emissionIntensity: obj.emissionIntensity !== undefined ? obj.emissionIntensity : 0.0
                });
            } else if (obj.type === 'mesh') {
                const lib = typeof MeshLibrary !== 'undefined' ? MeshLibrary : window.MeshLibrary;
                const geom = obj.geometry || (lib && typeof lib.getGeometry === 'function' ? lib.getGeometry(obj.meshKey || 'duck') : null);
                const verts = geom?.flatVerts || geom?.vertices;
                const indices = geom?.flatIndices || geom?.indices;
                if (!verts || !indices || verts.length === 0 || indices.length === 0) continue;
                const albedo = adaptAlbedoFn ? adaptAlbedoFn(obj.albedo) : (obj.albedo || { x: 0.9, y: 0.1, z: 0, w: 0 });
                meshes.push({
                    id,
                    meshKey: obj.meshKey || 'custom',
                    geomSig: `${id}_${obj.meshKey || 'custom'}_${verts.length}_${indices.length}_${verts[0]}_${verts[1]}_${verts[2]}`,
                    verts,
                    indices,
                    x: obj.x || 0, y: obj.y || 0, z: obj.z || 0,
                    rotX: obj.rotX || 0, rotY: obj.rotY || 0, rotZ: obj.rotZ || 0,
                    scale: obj.scale !== undefined ? obj.scale : 1.0,
                    smoothShading: Boolean(obj.smoothShading),
                    useBVH: useBVHOverride !== null ? useBVHOverride : (obj.useBVH !== false),
                    color: obj.color || '#ffffff',
                    secondaryColor: obj.secondaryColor || '#1e293b',
                    textureType: Number(obj.textureType) || 0,
                    texScale: obj.texScale !== undefined ? Number(obj.texScale) : 2.0,
                    textureId: obj.textureId !== undefined ? Number(obj.textureId) : -1,
                    albedo: { x: albedo.x, y: albedo.y, z: albedo.z, w: albedo.w },
                    specularExponent: obj.specularExponent !== undefined ? obj.specularExponent : 10.0,
                    refractiveIndex: obj.refractiveIndex !== undefined ? obj.refractiveIndex : 1.0,
                    roughness: obj.roughness !== undefined ? obj.roughness : 1.0,
                    metallic: obj.metallic !== undefined ? Number(obj.metallic) : 0.0,
                    emissionIntensity: obj.emissionIntensity !== undefined ? obj.emissionIntensity : 0.0
                });
            } else if (obj.type === 'light') {
                lights.push({
                    x: obj.x, y: obj.y, z: obj.z,
                    intensity: obj.intensity !== undefined ? obj.intensity : 1.5,
                    radius: obj.radius !== undefined ? obj.radius : 1.0,
                    color: obj.color || '#ffffff'
                });
            }
        }

        return { spheres, meshes, lights };
    }

    function snapshotTextureManager(objects = []) {
        if (!window.TextureManager) return { envMap: null, textures: [] };
        const st = window.TextureManager.getEnvironmentState();
        const envMap = {
            enabled: Boolean(st.enabled),
            intensity: st.intensity,
            rotationDeg: st.rotationDeg,
            width: st.width,
            height: st.height,
            version: st.version,
            pixels: st.enabled && st.pixels ? st.pixels : null
        };

        const seenSlots = new Set();
        const textures = [];
        for (const obj of objects) {
            if (obj && Number(obj.textureType) === 4 && obj.textureId >= 0 && !seenSlots.has(obj.textureId)) {
                seenSlots.add(obj.textureId);
                const slot = window.TextureManager.getTextureSlot(obj.textureId);
                if (slot && slot.pixels) {
                    textures.push({
                        slotId: slot.slotId,
                        width: slot.width,
                        height: slot.height,
                        version: slot.version,
                        pixels: slot.pixels
                    });
                }
            }
        }
        return { envMap, textures };
    }

    function createPool(initialOpts = {}) {
        let workers = [];
        let activeMode = initialOpts.engineMode || (supportsWasmSimd() ? 'simd' : 'scalar');
        let activeCount = Math.max(1, initialOpts.workerCount || getMaxWorkerCount());
        let simdConfirmed = false;
        let isReady = false;
        let currentJobId = 0;
        let syncCounter = 0;
        let initPromise = null;

        function spawnOne(mode) {
            return new Promise((resolve, reject) => {
                const w = new Worker('src/render-worker.js');
                const onFirstMsg = (ev) => {
                    const d = ev.data;
                    if (d && d.type === 'ready') {
                        w.removeEventListener('message', onFirstMsg);
                        w.removeEventListener('error', onErr);
                        resolve({ worker: w, simdEnabled: Boolean(d.simdEnabled), busy: false, pending: null });
                    } else if (d && d.type === 'error') {
                        w.removeEventListener('message', onFirstMsg);
                        w.removeEventListener('error', onErr);
                        w.terminate();
                        reject(new Error(d.message || 'Worker init error'));
                    }
                };
                const onErr = (err) => {
                    w.removeEventListener('message', onFirstMsg);
                    w.terminate();
                    reject(err);
                };
                w.addEventListener('message', onFirstMsg);
                w.addEventListener('error', onErr);
                w.postMessage({ type: 'init', engineMode: mode });
            });
        }

        async function ensureReady(opts = {}) {
            const requestedMode = opts.engineMode || activeMode;
            const requestedCount = Math.max(1, Math.min(8, opts.workerCount || activeCount));

            if (isReady && requestedMode === activeMode && requestedCount === workers.length) {
                return { workerCount: workers.length, engineMode: activeMode, simdEnabled: simdConfirmed };
            }

            if (initPromise) {
                await initPromise;
                if (isReady && requestedMode === activeMode && requestedCount === workers.length) {
                    return { workerCount: workers.length, engineMode: activeMode, simdEnabled: simdConfirmed };
                }
            }

            terminate();
            activeMode = requestedMode;
            activeCount = requestedCount;

            initPromise = (async () => {
                const spawned = await Promise.all(
                    Array.from({ length: activeCount }, () => spawnOne(activeMode))
                );
                workers = spawned;
                simdConfirmed = workers.length > 0 && workers.every((x) => x.simdEnabled);
                isReady = true;
            })();

            try {
                await initPromise;
            } finally {
                initPromise = null;
            }

            return { workerCount: workers.length, engineMode: activeMode, simdEnabled: simdConfirmed };
        }

        function cancel() {
            currentJobId++;
        }

        function terminate() {
            currentJobId++;
            workers.forEach((slot) => {
                try { slot.worker.terminate(); } catch (_) {}
            });
            workers = [];
            isReady = false;
        }

        async function syncAllWorkers(payload, activeWorkers) {
            const syncId = ++syncCounter;
            await Promise.all(activeWorkers.map((slot) => new Promise((resolve, reject) => {
                const onMsg = (ev) => {
                    const d = ev.data;
                    if (!d) return;
                    if (d.type === 'sceneSynced' && d.syncId === syncId) {
                        slot.worker.removeEventListener('message', onMsg);
                        resolve();
                    } else if (d.type === 'error' && d.syncId === syncId) {
                        slot.worker.removeEventListener('message', onMsg);
                        reject(new Error(d.message));
                    }
                };
                slot.worker.addEventListener('message', onMsg);
                slot.worker.postMessage({ type: 'syncScene', syncId, ...payload });
            })));
        }

        function runTilesPass({ jobId, activeWorkers, tiles, passParams, onTileResult }) {
            return new Promise((resolve, reject) => {
                if (jobId !== currentJobId) {
                    resolve({ cancelled: true, metrics: createEmptyMetrics() });
                    return;
                }

                let nextTileIdx = 0;
                let completedTiles = 0;
                let settled = false;
                const totalTiles = tiles.length;
                const passMetrics = createEmptyMetrics(passParams.samplesPerPass || 1);
                const cleanups = [];

                const finish = (cancelled, err = null) => {
                    if (settled) return;
                    settled = true;
                    cleanups.forEach((fn) => fn());
                    if (err) reject(err);
                    else resolve({ cancelled, metrics: passMetrics });
                };

                const dispatchNext = (slot) => {
                    if (settled) return;
                    if (jobId !== currentJobId) {
                        finish(true);
                        return;
                    }
                    if (nextTileIdx >= totalTiles) return;

                    const tile = tiles[nextTileIdx++];
                    slot.worker.postMessage({
                        type: 'renderTile',
                        jobId,
                        tileId: tile.tileId,
                        x0: tile.x0,
                        y0: tile.y0,
                        x1: tile.x1,
                        y1: tile.y1,
                        ...passParams
                    });
                };

                activeWorkers.forEach((slot) => {
                    const onMsg = (ev) => {
                        const d = ev.data;
                        if (!d || d.jobId !== jobId) return;
                        if (d.type === 'error') {
                            finish(false, new Error(d.message || 'Tile render error'));
                            return;
                        }
                        if (d.type === 'tileDone') {
                            if (jobId !== currentJobId) {
                                finish(true);
                                return;
                            }
                            mergeMetrics(passMetrics, d.metrics);
                            if (typeof onTileResult === 'function') {
                                onTileResult(d);
                            }
                            completedTiles++;
                            if (completedTiles >= totalTiles) {
                                finish(false);
                            } else {
                                dispatchNext(slot);
                            }
                        }
                    };
                    slot.worker.addEventListener('message', onMsg);
                    cleanups.push(() => slot.worker.removeEventListener('message', onMsg));
                    dispatchNext(slot);
                });
            });
        }

        async function renderTiledFrame(opts) {
            const {
                algo,
                width,
                height,
                tileSize = 64,
                targetSpp = 1,
                batchSchedule = null,
                sceneData,
                envMap = null,
                textures = [],
                camera = null,
                fov = 1.2,
                bgColor = { x: 0.1, y: 0.1, z: 0.15 },
                stepIndex = 0,
                seed = 42,
                drtLens = null,
                aoParams = null,
                samplingConfig = null,
                workerCount = null,
                engineMode = null,
                onTile = null,
                onPassComplete = null
            } = opts;

            await ensureReady({
                workerCount: workerCount || activeCount,
                engineMode: engineMode || activeMode
            });

            const jobId = ++currentJobId;
            const usedWorkers = workers.slice(0, Math.min(workers.length, workerCount || workers.length));

            await syncAllWorkers({
                algo,
                width,
                height,
                sceneData,
                camera,
                drtLens,
                aoParams,
                samplingConfig,
                envMap,
                textures
            }, usedWorkers);

            if (jobId !== currentJobId) {
                return { cancelled: true };
            }

            const tiles = buildTiles(width, height, tileSize);
            const rgbaOut = new Uint8ClampedArray(width * height * 4);
            const linearAccum = algo === 'rt' ? null : new Float32Array(width * height * 3);
            const totalMetrics = createEmptyMetrics(0);

            const wallStart = performance.now();

            if (algo === 'rt') {
                const res = await runTilesPass({
                    jobId,
                    activeWorkers: usedWorkers,
                    tiles,
                    passParams: {
                        algo, width, height, fov, bgColor, stepIndex, seed, samplesPerPass: 1
                    },
                    onTileResult: (tileRes) => {
                        const { x0, y0, x1, y1, buffer } = tileRes;
                        const tileBytes = new Uint8Array(buffer);
                        const tw = x1 - x0;
                        for (let row = 0; row < (y1 - y0); row++) {
                            const srcOff = row * tw * 4;
                            const dstOff = ((y0 + row) * width + x0) * 4;
                            rgbaOut.set(tileBytes.subarray(srcOff, srcOff + tw * 4), dstOff);
                        }
                        if (typeof onTile === 'function') {
                            onTile({ x0, y0, x1, y1, rgbaOut, completedSpp: 1, targetSpp: 1 });
                        }
                    }
                });

                if (res.cancelled || jobId !== currentJobId) return { cancelled: true };

                mergeMetrics(totalMetrics, res.metrics);
                totalMetrics.spp = 1;
                const wallTimeMs = performance.now() - wallStart;
                totalMetrics.renderTimeMs = wallTimeMs;

                if (typeof onPassComplete === 'function') {
                    onPassComplete({ rgbaOut, completedSpp: 1, targetSpp: 1, metrics: totalMetrics, wallTimeMs });
                }

                return {
                    cancelled: false,
                    rgba: rgbaOut,
                    metrics: totalMetrics,
                    wallTimeMs,
                    workerCount: usedWorkers.length,
                    simdEnabled: simdConfirmed
                };
            }

            // Stochastic progressive tiled passes (PT / DRT / RTAO)
            let accumulatedSpp = 0;
            let adaptiveBatch = 1;
            let scheduleIdx = 0;

            while (accumulatedSpp < targetSpp) {
                if (jobId !== currentJobId) return { cancelled: true };

                const remaining = targetSpp - accumulatedSpp;
                const passSpp = Array.isArray(batchSchedule)
                    ? Math.min(remaining, batchSchedule[Math.min(scheduleIdx++, batchSchedule.length - 1)])
                    : Math.min(remaining, adaptiveBatch);

                const nextTotalSpp = accumulatedSpp + passSpp;
                const invTotal = 1.0 / nextTotalSpp;
                const passStart = performance.now();

                const res = await runTilesPass({
                    jobId,
                    activeWorkers: usedWorkers,
                    tiles,
                    passParams: {
                        algo, width, height, fov, bgColor, stepIndex, seed,
                        startSample: accumulatedSpp,
                        samplesPerPass: passSpp
                    },
                    onTileResult: (tileRes) => {
                        const { x0, y0, x1, y1, buffer } = tileRes;
                        const tileFloats = new Float32Array(buffer);
                        const tw = x1 - x0;
                        const th = y1 - y0;

                        for (let row = 0; row < th; row++) {
                            const frameRowOff = (y0 + row) * width + x0;
                            const tileRowOff = row * tw;
                            for (let col = 0; col < tw; col++) {
                                const fIdx = (frameRowOff + col) * 3;
                                const tIdx = (tileRowOff + col) * 3;
                                const r = linearAccum[fIdx] + tileFloats[tIdx];
                                const g = linearAccum[fIdx + 1] + tileFloats[tIdx + 1];
                                const b = linearAccum[fIdx + 2] + tileFloats[tIdx + 2];
                                linearAccum[fIdx] = r;
                                linearAccum[fIdx + 1] = g;
                                linearAccum[fIdx + 2] = b;

                                const pxIdx = (frameRowOff + col) * 4;
                                rgbaOut[pxIdx] = linearToSrgbByte(r * invTotal);
                                rgbaOut[pxIdx + 1] = linearToSrgbByte(g * invTotal);
                                rgbaOut[pxIdx + 2] = linearToSrgbByte(b * invTotal);
                                rgbaOut[pxIdx + 3] = 255;
                            }
                        }

                        if (typeof onTile === 'function') {
                            onTile({ x0, y0, x1, y1, rgbaOut, completedSpp: nextTotalSpp, targetSpp });
                        }
                    }
                });

                if (res.cancelled || jobId !== currentJobId) return { cancelled: true };

                const passWallMs = performance.now() - passStart;
                accumulatedSpp = nextTotalSpp;
                mergeMetrics(totalMetrics, res.metrics);
                totalMetrics.spp = accumulatedSpp;
                const wallTimeMs = performance.now() - wallStart;
                totalMetrics.renderTimeMs = wallTimeMs;

                if (typeof onPassComplete === 'function') {
                    onPassComplete({
                        rgbaOut,
                        linearAccum,
                        completedSpp: accumulatedSpp,
                        targetSpp,
                        metrics: { ...totalMetrics },
                        wallTimeMs
                    });
                }

                if (!Array.isArray(batchSchedule)) {
                    if (passWallMs < 35 && adaptiveBatch < 4) adaptiveBatch++;
                    else if (passWallMs > 120 && adaptiveBatch > 1) adaptiveBatch--;
                }
            }

            const wallTimeMs = performance.now() - wallStart;
            totalMetrics.renderTimeMs = wallTimeMs;

            return {
                cancelled: false,
                rgba: rgbaOut,
                linearAccum,
                metrics: totalMetrics,
                wallTimeMs,
                workerCount: usedWorkers.length,
                simdEnabled: simdConfirmed
            };
        }

        return {
            ensureReady,
            renderTiledFrame,
            cancel,
            terminate,
            getConfig: () => ({ workerCount: activeCount, engineMode: activeMode, simdEnabled: simdConfirmed })
        };
    }

    function blitTileToContext(ctx, imgData, rgbaOut, width, x0, y0, x1, y1) {
        const dst = imgData.data;
        const rowBytes = (x1 - x0) * 4;
        for (let row = y0; row < y1; row++) {
            const off = (row * width + x0) * 4;
            dst.set(rgbaOut.subarray(off, off + rowBytes), off);
        }
        ctx.putImageData(imgData, 0, 0, x0, y0, x1 - x0, y1 - y0);
    }

    return {
        supportsWasmSimd,
        getMaxWorkerCount,
        serializeSceneObjects,
        snapshotTextureManager,
        blitTileToContext,
        createPool
    };
})();
