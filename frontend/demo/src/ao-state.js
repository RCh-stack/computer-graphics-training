let currentStepIndex = 2;
let selectedObjectId = null;
let targetSpp = 16;

const aoState = {
    maxDistance: 4.5,
    aoRaysPerHit: 8,
    samplingMode: 0,
    outputMode: 1,
    useAnyHit: true,
    falloffPower: 0.0,
    ignoreGlass: true
};

function cloneAoSceneObjects(objects) {
    return objects.map(obj => ({
        ...obj,
        albedo: obj.albedo ? { ...obj.albedo } : undefined
    }));
}

let aoSceneObjects = cloneAoSceneObjects(AO_SCENE_PRESETS.cornell_crevices.objects);

const aoWasmMeshCache = new Map();
const aoWasmSphereCache = new Map();

function getAoTextureSlotVersion(textureId) {
    if (textureId === undefined || textureId === null || Number(textureId) < 0) return 0;
    return window.TextureManager?.getTextureSlot(Number(textureId))?.version || 0;
}

function buildAoMaterialSignature(obj) {
    const a = obj.albedo || {};
    const texVer = getAoTextureSlotVersion(obj.textureId);
    return `${a.x}|${a.y}|${a.z}|${a.w}|${obj.color}|${obj.specularExponent}|${obj.refractiveIndex}|${obj.roughness}|${obj.emissionIntensity}|${obj.textureType}|${obj.texScale}|${obj.textureId}|${obj.secondaryColor}|${texVer}`;
}

function clearAoWasmMeshCache() {
    aoWasmMeshCache.forEach(entry => {
        if (entry && entry.mesh) {
            entry.mesh.delete();
        }
    });
    aoWasmMeshCache.clear();
}

function clearAoWasmSphereCache() {
    aoWasmSphereCache.forEach(entry => {
        if (entry && entry.sphere) {
            entry.sphere.delete();
        }
    });
    aoWasmSphereCache.clear();
}

function pruneAoWasmMeshCache() {
    if (aoWasmMeshCache.size === 0) return;
    const activeIds = new Set(aoSceneObjects.filter(o => o.type === 'mesh').map(o => o.id));
    aoWasmMeshCache.forEach((entry, id) => {
        if (!activeIds.has(id)) {
            if (entry && entry.mesh) entry.mesh.delete();
            aoWasmMeshCache.delete(id);
        }
    });
}

function pruneAoWasmSphereCache() {
    if (aoWasmSphereCache.size === 0) return;
    const activeIds = new Set(aoSceneObjects.filter(o => o.type === 'sphere').map(o => o.id));
    aoWasmSphereCache.forEach((entry, id) => {
        if (!activeIds.has(id)) {
            if (entry && entry.sphere) entry.sphere.delete();
            aoWasmSphereCache.delete(id);
        }
    });
}

function getCachedAoWasmSphere(obj) {
    const sig = `${obj.x}|${obj.y}|${obj.z}|${obj.r}|${buildAoMaterialSignature(obj)}`;
    const cached = aoWasmSphereCache.get(obj.id);
    if (cached && cached.sig === sig) {
        return cached.sphere;
    }

    if (cached && cached.sphere) {
        cached.sphere.delete();
    }

    const baseColor = hexToVec3f(obj.color);
    const emPower = Number(obj.emissionIntensity) || 0.0;
    const emission = {
        x: baseColor.x * emPower,
        y: baseColor.y * emPower,
        z: baseColor.z * emPower
    };

    const material = new Module.Material(
        obj.albedo || { x: 1.0, y: 0.0, z: 0.0, w: 0.0 },
        baseColor,
        Number(obj.specularExponent) || 10.0,
        Number(obj.refractiveIndex) || 1.0,
        emission,
        obj.roughness !== undefined ? Number(obj.roughness) : 1.0
    );
    window.TextureManager?.applyMaterialTexture(material, obj, hexToVec3f);

    const sphere = new Module.Sphere(
        { x: obj.x, y: obj.y, z: obj.z },
        obj.r,
        material
    );
    material.delete();

    aoWasmSphereCache.set(obj.id, { sig, sphere });
    return sphere;
}

function getCachedAoWasmMesh(obj) {
    const geomKey = obj.geometry ? 'custom' : (obj.meshKey || '');
    const geomRef = obj.geometry || null;
    const useBVH = obj.useBVH !== false;
    const smooth = Boolean(obj.smoothShading);
    const matSig = buildAoMaterialSignature(obj);

    const tx = obj.x || 0;
    const ty = obj.y || 0;
    const tz = obj.z || 0;
    const rx = obj.rotX || 0;
    const ry = obj.rotY || 0;
    const rz = obj.rotZ || 0;
    const scale = obj.scale !== undefined ? obj.scale : 1.0;

    let cached = aoWasmMeshCache.get(obj.id);
    if (
        !cached ||
        cached.geomKey !== geomKey ||
        cached.geomRef !== geomRef ||
        cached.useBVH !== useBVH ||
        cached.smooth !== smooth
    ) {
        if (cached && cached.mesh) {
            cached.mesh.delete();
        }
        const mesh = MeshLibrary.buildWasmMesh(obj, hexToVec3f, obj.albedo);
        if (!mesh) return null;

        cached = {
            mesh,
            geomKey,
            geomRef,
            useBVH,
            smooth,
            matSig,
            tx, ty, tz,
            rx, ry, rz,
            scale
        };
        aoWasmMeshCache.set(obj.id, cached);
        return mesh;
    }

    if (
        cached.tx !== tx || cached.ty !== ty || cached.tz !== tz ||
        cached.rx !== rx || cached.ry !== ry || cached.rz !== rz ||
        cached.scale !== scale
    ) {
        const deg2rad = Math.PI / 180.0;
        cached.mesh.setTransform(
            { x: tx, y: ty, z: tz },
            { x: rx * deg2rad, y: ry * deg2rad, z: rz * deg2rad },
            scale
        );
        cached.tx = tx;
        cached.ty = ty;
        cached.tz = tz;
        cached.rx = rx;
        cached.ry = ry;
        cached.rz = rz;
        cached.scale = scale;
    }

    if (cached.matSig !== matSig) {
        const baseColor = hexToVec3f(obj.color);
        const emPower = Number(obj.emissionIntensity) || 0.0;
        const material = new Module.Material(
            obj.albedo || { x: 1.0, y: 0.0, z: 0.0, w: 0.0 },
            baseColor,
            Number(obj.specularExponent) || 10.0,
            Number(obj.refractiveIndex) || 1.0,
            {
                x: baseColor.x * emPower,
                y: baseColor.y * emPower,
                z: baseColor.z * emPower
            },
            obj.roughness !== undefined ? Number(obj.roughness) : 1.0
        );
        window.TextureManager?.applyMaterialTexture(material, obj, hexToVec3f);
        cached.mesh.material = material;
        material.delete();
        cached.matSig = matSig;
    }

    return cached.mesh;
}

function hexToVec3f(hex) {
    const clean = (hex || '#ffffff').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return { x: r, y: g, z: b };
}

function buildWasmSceneVectors() {
    pruneAoWasmMeshCache();
    pruneAoWasmSphereCache();

    const spheresVector = new Module.VectorSphere();
    const meshesVector = new Module.VectorMesh();
    const lightsVector = new Module.VectorLight();
    const sphereObjects = [];
    const meshObjects = [];
    const lightObjects = [];

    aoSceneObjects.forEach(obj => {
        if (obj.type === 'sphere') {
            const wasmSphere = getCachedAoWasmSphere(obj);
            if (wasmSphere) {
                spheresVector.push_back(wasmSphere);
                sphereObjects.push(obj);
            }
        } else if (obj.type === 'mesh') {
            const wasmMesh = getCachedAoWasmMesh(obj);
            if (wasmMesh) {
                meshesVector.push_back(wasmMesh);
                meshObjects.push(obj);
            }
        } else if (obj.type === 'light') {
            const lightColor = hexToVec3f(obj.color || '#ffffff');
            const lightRadius = obj.radius !== undefined ? Number(obj.radius) : 1.0;

            const light = new Module.Light(
                { x: obj.x, y: obj.y, z: obj.z },
                Number(obj.intensity) || 1.0,
                lightRadius,
                lightColor
            );

            lightsVector.push_back(light);
            light.delete();
            lightObjects.push(obj);
        }
    });

    return { spheresVector, meshesVector, lightsVector, sphereObjects, meshObjects, lightObjects };
}