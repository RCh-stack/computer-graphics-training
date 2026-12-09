'use strict';

let EngineModule = null;
let engineMode = 'scalar';
let activeTracer = null;
let activeTracerKey = '';

let cachedSpheresVec = null;
let cachedMeshesVec = null;
let cachedLightsVec = null;
const meshCache = new Map();
const sphereCache = new Map();
let cachedEnvVersion = 0;
const cachedTexVersions = new Map();

function hexToVec3f(hex) {
    const clean = (hex || '#ffffff').replace('#', '');
    return {
        x: parseInt(clean.slice(0, 2), 16) / 255,
        y: parseInt(clean.slice(2, 4), 16) / 255,
        z: parseInt(clean.slice(4, 6), 16) / 255
    };
}

function buildMatSig(obj) {
    const a = obj.albedo || {};
    return `${a.x}|${a.y}|${a.z}|${a.w}|${obj.color}|${obj.specularExponent}|${obj.refractiveIndex}|${obj.roughness}|${obj.metallic || 0}|${obj.emissionIntensity}|${obj.textureType}|${obj.texScale}|${obj.textureId}|${obj.secondaryColor}`;
}

function createWasmMaterial(obj) {
    const M = EngineModule;
    const baseColor = hexToVec3f(obj.color);
    const em = Number(obj.emissionIntensity) || 0.0;
    const mat = new M.Material(
        obj.albedo || { x: 0.9, y: 0.1, z: 0.0, w: 0.0 },
        baseColor,
        obj.specularExponent !== undefined ? Number(obj.specularExponent) : 10.0,
        obj.refractiveIndex !== undefined ? Number(obj.refractiveIndex) : 1.0,
        { x: baseColor.x * em, y: baseColor.y * em, z: baseColor.z * em },
        obj.roughness !== undefined ? Number(obj.roughness) : 1.0
    );
    mat.metallic = obj.metallic !== undefined ? Number(obj.metallic) : 0.0;
    mat.texture_type = Number(obj.textureType) || 0;
    mat.tex_scale = obj.texScale !== undefined ? Number(obj.texScale) : 2.0;
    mat.texture_id = obj.textureId !== undefined ? Number(obj.textureId) : -1;
    if (obj.secondaryColor) {
        mat.secondary_color = hexToVec3f(obj.secondaryColor);
    }
    return mat;
}

function disposeVectorsOnly() {
    if (cachedSpheresVec) { cachedSpheresVec.delete(); cachedSpheresVec = null; }
    if (cachedMeshesVec) { cachedMeshesVec.delete(); cachedMeshesVec = null; }
    if (cachedLightsVec) { cachedLightsVec.delete(); cachedLightsVec = null; }
}

function disposeAll() {
    disposeVectorsOnly();
    meshCache.forEach((e) => e?.mesh?.delete());
    meshCache.clear();
    sphereCache.forEach((e) => e?.sphere?.delete());
    sphereCache.clear();
    if (activeTracer) {
        activeTracer.delete();
        activeTracer = null;
        activeTracerKey = '';
    }
    cachedEnvVersion = 0;
    cachedTexVersions.clear();
}

function ensureTracer(algo, width, height) {
    const key = `${algo}_${width}x${height}`;
    if (activeTracer && activeTracerKey === key) return activeTracer;

    if (activeTracer) {
        activeTracer.delete();
        activeTracer = null;
    }
    cachedEnvVersion = 0;
    cachedTexVersions.clear();

    const M = EngineModule;
    if (algo === 'pt') activeTracer = new M.PathTracer(width, height);
    else if (algo === 'drt') activeTracer = new M.DistributionRayTracer(width, height);
    else if (algo === 'ao') activeTracer = new M.AmbientOcclusionTracer(width, height);
    else activeTracer = new M.RayTracer(width, height);

    activeTracerKey = key;
    return activeTracer;
}

function syncTextures(tracer, envMap, textures) {
    if (envMap) {
        if (envMap.enabled && envMap.pixels && envMap.width > 0 && envMap.height > 0) {
            if (cachedEnvVersion !== envMap.version) {
                tracer.setEnvironmentMap(envMap.width, envMap.height, envMap.pixels);
                cachedEnvVersion = envMap.version;
            }
            tracer.setEnvironmentParams(true, envMap.intensity ?? 1.0, envMap.rotationDeg ?? 0);
        } else {
            if (cachedEnvVersion > 0) {
                tracer.setEnvironmentParams(false, envMap.intensity ?? 1.0, envMap.rotationDeg ?? 0);
            } else {
                tracer.clearEnvironmentMap();
            }
        }
    }

    if (Array.isArray(textures)) {
        for (const tex of textures) {
            if (tex && tex.pixels && cachedTexVersions.get(tex.slotId) !== tex.version) {
                tracer.uploadTexture(tex.slotId, tex.width, tex.height, tex.pixels);
                cachedTexVersions.set(tex.slotId, tex.version);
            }
        }
    }
}

function syncSceneObjects(sceneData) {
    const M = EngineModule;
    disposeVectorsOnly();

    cachedSpheresVec = new M.VectorSphere();
    cachedMeshesVec = new M.VectorMesh();
    cachedLightsVec = new M.VectorLight();

    const activeSphereIds = new Set();
    for (const sp of (sceneData.spheres || [])) {
        const id = sp.id;
        activeSphereIds.add(id);
        const sig = `${sp.x}|${sp.y}|${sp.z}|${sp.r}|${buildMatSig(sp)}`;
        let entry = sphereCache.get(id);
        if (!entry || entry.sig !== sig) {
            if (entry?.sphere) entry.sphere.delete();
            const mat = createWasmMaterial(sp);
            const sphere = new M.Sphere({ x: sp.x, y: sp.y, z: sp.z }, sp.r, mat);
            mat.delete();
            entry = { sig, sphere };
            sphereCache.set(id, entry);
        }
        cachedSpheresVec.push_back(entry.sphere);
    }
    sphereCache.forEach((entry, id) => {
        if (!activeSphereIds.has(id)) {
            entry?.sphere?.delete();
            sphereCache.delete(id);
        }
    });

    const activeMeshIds = new Set();
    for (const m of (sceneData.meshes || [])) {
        const id = m.id;
        activeMeshIds.add(id);
        const geomSig = m.geomSig || `${m.meshKey}_${m.verts?.length || 0}_${m.indices?.length || 0}`;
        const matSig = buildMatSig(m);
        const useBVH = m.useBVH !== false;
        const smooth = Boolean(m.smoothShading);

        let entry = meshCache.get(id);
        if (!entry || entry.geomSig !== geomSig || entry.useBVH !== useBVH || entry.smooth !== smooth) {
            if (entry?.mesh) entry.mesh.delete();
            const mat = createWasmMaterial(m);
            const mesh = new M.Mesh(mat);
            mat.delete();
            mesh.useBVH = useBVH;
            mesh.smoothShading = smooth;

            const vVec = new M.VectorFloat();
            const iVec = new M.VectorInt();
            const verts = m.verts || [];
            const indices = m.indices || [];
            for (let k = 0; k < verts.length; k++) vVec.push_back(verts[k]);
            for (let k = 0; k < indices.length; k++) iVec.push_back(indices[k]);
            mesh.setGeometry(vVec, iVec);
            vVec.delete();
            iVec.delete();

            const d2r = Math.PI / 180;
            mesh.setTransform(
                { x: m.x || 0, y: m.y || 0, z: m.z || 0 },
                { x: (m.rotX || 0) * d2r, y: (m.rotY || 0) * d2r, z: (m.rotZ || 0) * d2r },
                m.scale !== undefined ? m.scale : 1.0
            );

            entry = {
                geomSig,
                useBVH,
                smooth,
                matSig,
                x: m.x || 0, y: m.y || 0, z: m.z || 0,
                rx: m.rotX || 0, ry: m.rotY || 0, rz: m.rotZ || 0,
                scale: m.scale !== undefined ? m.scale : 1.0,
                mesh
            };
            meshCache.set(id, entry);
        } else {
            const tx = m.x || 0, ty = m.y || 0, tz = m.z || 0;
            const rx = m.rotX || 0, ry = m.rotY || 0, rz = m.rotZ || 0;
            const sc = m.scale !== undefined ? m.scale : 1.0;
            if (entry.x !== tx || entry.y !== ty || entry.z !== tz ||
                entry.rx !== rx || entry.ry !== ry || entry.rz !== rz || entry.scale !== sc) {
                const d2r = Math.PI / 180;
                entry.mesh.setTransform(
                    { x: tx, y: ty, z: tz },
                    { x: rx * d2r, y: ry * d2r, z: rz * d2r },
                    sc
                );
                entry.x = tx; entry.y = ty; entry.z = tz;
                entry.rx = rx; entry.ry = ry; entry.rz = rz;
                entry.scale = sc;
            }
            if (entry.matSig !== matSig) {
                const mat = createWasmMaterial(m);
                entry.mesh.material = mat;
                mat.delete();
                entry.matSig = matSig;
            }
        }
        cachedMeshesVec.push_back(entry.mesh);
    }
    meshCache.forEach((entry, id) => {
        if (!activeMeshIds.has(id)) {
            entry?.mesh?.delete();
            meshCache.delete(id);
        }
    });

    for (const lt of (sceneData.lights || [])) {
        const lightColor = hexToVec3f(lt.color || '#ffffff');
        const light = new M.Light(
            { x: lt.x, y: lt.y, z: lt.z },
            lt.intensity,
            lt.radius !== undefined ? lt.radius : 1.0,
            lightColor
        );
        cachedLightsVec.push_back(light);
        light.delete();
    }
}

async function initEngine(mode) {
    engineMode = mode === 'simd' ? 'simd' : 'scalar';
    if (engineMode === 'simd') {
        importScripts('/core/engine-simd.js');
        EngineModule = await self.createRayEngineSimd({
            locateFile: (p) => '/core/' + p
        });
    } else {
        EngineModule = await new Promise((resolve, reject) => {
            self.Module = {
                locateFile: (p) => '/core/' + p,
                onRuntimeInitialized: () => resolve(self.Module),
                onAbort: (reason) => reject(new Error(String(reason)))
            };
            importScripts('/core/engine.js');
        });
    }
    return Boolean(EngineModule.isSimdEnabled && EngineModule.isSimdEnabled());
}

self.onmessage = async (event) => {
    const msg = event.data;
    if (!msg || !msg.type) return;

    try {
        if (msg.type === 'init') {
            const simdEnabled = await initEngine(msg.engineMode);
            self.postMessage({ type: 'ready', simdEnabled, engineMode });
            return;
        }

        if (msg.type === 'dispose') {
            disposeAll();
            self.postMessage({ type: 'disposed' });
            return;
        }

        if (!EngineModule) {
            throw new Error('Worker WASM module not initialized');
        }

        if (msg.type === 'syncScene') {
            const tracer = ensureTracer(msg.algo, msg.width, msg.height);
            if (msg.camera) {
                tracer.setCamera(msg.camera.position, msg.camera.target, msg.camera.up);
            } else {
                tracer.resetCamera();
            }

            if (msg.algo === 'pt' && msg.samplingConfig && typeof tracer.setSamplingConfig === 'function') {
                tracer.setSamplingConfig(
                    msg.samplingConfig.useQmc !== false,
                    msg.samplingConfig.useMis !== false
                );
            }

            if ((msg.algo === 'drt' || msg.algo === 'ao') && msg.samplingConfig && typeof tracer.setQmcEnabled === 'function') {
                tracer.setQmcEnabled(msg.samplingConfig.useQmc !== false);
            }

            if (msg.algo === 'drt' && msg.drtLens) {
                tracer.setCameraLens(msg.drtLens.aperture, msg.drtLens.focalDistance);
            }

            if (msg.algo === 'ao' && msg.aoParams) {
                const p = msg.aoParams;
                tracer.setAOParams(
                    p.maxDistance,
                    p.aoRaysPerHit,
                    p.samplingMode,
                    p.outputMode,
                    p.useAnyHit,
                    p.falloffPower,
                    p.ignoreGlass
                );
            }

            syncTextures(tracer, msg.envMap, msg.textures);
            if (msg.sceneData) {
                syncSceneObjects(msg.sceneData);
            }

            self.postMessage({ type: 'sceneSynced', syncId: msg.syncId });
            return;
        }

        if (msg.type === 'renderTile') {
            const tracer = ensureTracer(msg.algo, msg.width, msg.height);
            if (msg.seed !== undefined && typeof tracer.setSeed === 'function') {
                tracer.setSeed(msg.seed);
            }

            const { x0, y0, x1, y1 } = msg;
            const tileW = Math.max(0, x1 - x0);
            const tileH = Math.max(0, y1 - y0);
            const bgColor = msg.bgColor || { x: 0.1, y: 0.1, z: 0.15 };

            if (msg.algo === 'rt') {
                tracer.renderTileWithMeshes(
                    x0, y0, x1, y1,
                    msg.fov, bgColor, msg.stepIndex,
                    cachedSpheresVec, cachedMeshesVec, cachedLightsVec
                );
                const ptr = tracer.getTileBufferPointer();
                const byteLen = tileW * tileH * 4;
                const copy = new Uint8Array(byteLen);
                copy.set(new Uint8Array(EngineModule.HEAPU8.buffer, ptr, byteLen));
                const metrics = tracer.getLastTileMetrics();
                self.postMessage({
                    type: 'tileDone',
                    jobId: msg.jobId,
                    tileId: msg.tileId,
                    x0, y0, x1, y1,
                    pixelFormat: 'rgba',
                    buffer: copy.buffer,
                    metrics
                }, [copy.buffer]);
            } else {
                tracer.renderTilePassWithMeshes(
                    x0, y0, x1, y1,
                    msg.startSample || 0,
                    msg.samplesPerPass || 1,
                    msg.fov, bgColor, msg.stepIndex,
                    cachedSpheresVec, cachedMeshesVec, cachedLightsVec
                );
                const ptr = tracer.getTileLinearPointer();
                const floatLen = tileW * tileH * 3;
                const copy = new Float32Array(floatLen);
                copy.set(new Float32Array(EngineModule.HEAPF32.buffer, ptr, floatLen));
                const metrics = tracer.getLastTileMetrics();
                self.postMessage({
                    type: 'tileDone',
                    jobId: msg.jobId,
                    tileId: msg.tileId,
                    x0, y0, x1, y1,
                    pixelFormat: 'linearF32',
                    buffer: copy.buffer,
                    metrics
                }, [copy.buffer]);
            }
        }
    } catch (err) {
        self.postMessage({
            type: 'error',
            jobId: msg.jobId,
            tileId: msg.tileId,
            syncId: msg.syncId,
            message: err && err.message ? err.message : String(err)
        });
    }
};
