let benchTracerA = null;
let benchTracerB = null;
let benchTracerC = null;
let benchTracerD = null;
let activeTracerAKey = null;
let activeTracerBKey = null;
let activeTracerCKey = null;
let activeTracerDKey = null;
let activeWidth = 640;
let activeHeight = 360;

let isRunning = false;
let cancelRequested = false;

let lastRunMode = 'quad';
let lastMetricsA = null;
let lastMetricsB = null;
let lastAlgoA = BENCH_ALGORITHMS.rt;
let lastAlgoB = BENCH_ALGORITHMS.ao;
let lastQualityStats = null;
let lastEnvImpact = null;
let lastQuadData = null;
let convergenceSeries = [];

const statusDiv = document.getElementById('wasm-status');
const groupPairAlgos = document.getElementById('group-pair-algos');
const algoASelect = document.getElementById('bench-algo-a');
const algoBSelect = document.getElementById('bench-algo-b');
const btnSwapAlgos = document.getElementById('btn-swap-algos');

const modeSelect = document.getElementById('bench-mode');
const modeHint = document.getElementById('bench-mode-hint');
const sceneSelect = document.getElementById('bench-scene');
const sceneSummary = document.getElementById('scene-summary');
const resSelect = document.getElementById('bench-resolution');

const groupDrtLens = document.getElementById('group-drt-lens');
const apertureSlider = document.getElementById('bench-aperture');
const apertureLabel = document.getElementById('val-bench-aperture');
const focusSlider = document.getElementById('bench-focus');
const focusLabel = document.getElementById('val-bench-focus');

const groupRtaoParams = document.getElementById('group-rtao-params');
const aoOutputSelect = document.getElementById('bench-ao-output');
const aoDistSlider = document.getElementById('bench-ao-dist');
const aoDistLabel = document.getElementById('val-bench-ao-dist');
const aoRaysSlider = document.getElementById('bench-ao-rays');
const aoRaysLabel = document.getElementById('val-bench-ao-rays');
const aoSamplingSelect = document.getElementById('bench-ao-sampling');
const aoFalloffSlider = document.getElementById('bench-ao-falloff');
const aoFalloffLabel = document.getElementById('val-bench-ao-falloff');

const sppSlider = document.getElementById('bench-spp');
const sppLabel = document.getElementById('val-bench-spp');
const timeBudgetSelect = document.getElementById('bench-time-budget');
const gtSppSelect = document.getElementById('bench-gt-spp');

const btnRun = document.getElementById('btn-run-benchmark');
const btnStop = document.getElementById('btn-stop-benchmark');
const btnExportCsv = document.getElementById('btn-export-csv');
const progressText = document.getElementById('bench-progress-text');
const progressBar = document.getElementById('bench-progress-bar');

const canvasGrid = document.getElementById('canvas-grid');
const cardAlgoD = document.getElementById('card-algo-d');
const canvasA = document.getElementById('canvas-algo-a');
const ctxA = canvasA.getContext('2d');
const canvasB = document.getElementById('canvas-algo-b');
const ctxB = canvasB.getContext('2d');
const canvasDiff = document.getElementById('canvas-diff');
const ctxDiff = canvasDiff.getContext('2d');
const canvasD = document.getElementById('canvas-algo-d');
const ctxD = canvasD ? canvasD.getContext('2d') : null;

const chartRaysCanvas = document.getElementById('chart-rays');
const chartConvCanvas = document.getElementById('chart-convergence');
const bvhModeSelect = document.getElementById('bench-bvh-mode');

function getSelectedAlgos() {
    const keyA = algoASelect ? algoASelect.value : 'rt';
    const keyB = algoBSelect ? algoBSelect.value : 'ao';
    return {
        algoA: BENCH_ALGORITHMS[keyA] || BENCH_ALGORITHMS.rt,
        algoB: BENCH_ALGORITHMS[keyB] || BENCH_ALGORITHMS.ao
    };
}

function getDrtLensParams() {
    return {
        aperture: apertureSlider ? parseFloat(apertureSlider.value) : 0.22,
        focalDistance: focusSlider ? parseFloat(focusSlider.value) : 11.5
    };
}

function getRtaoParams() {
    const falloffPower = aoFalloffSlider ? parseFloat(aoFalloffSlider.value) : 0.0;
    return {
        outputMode: aoOutputSelect ? parseInt(aoOutputSelect.value, 10) : 1,
        maxDistance: aoDistSlider ? parseFloat(aoDistSlider.value) : 4.5,
        aoRaysPerHit: aoRaysSlider ? parseInt(aoRaysSlider.value, 10) : 8,
        samplingMode: aoSamplingSelect ? parseInt(aoSamplingSelect.value, 10) : 0,
        falloffPower,
        useAnyHit: falloffPower <= 1e-4,
        ignoreGlass: true
    };
}

function updateModeAndHeadersUI() {
    const mode = modeSelect ? modeSelect.value : 'quad';
    const isQuad = mode === 'quad';
    const isPerf = mode === 'scaling' || mode === 'simd_compare';
    const isDenoiseQmc = mode === 'denoise_qmc';
    const isBatch = mode === 'batch_suite';

    if (groupPairAlgos) {
        groupPairAlgos.classList.toggle('hidden', isQuad || isPerf || isDenoiseQmc || isBatch);
    }

    const groupPerfOptions = document.getElementById('group-perf-options');
    const groupScalingEngine = document.getElementById('group-scaling-engine');
    const groupBatchOptions = document.getElementById('group-batch-options');
    if (groupPerfOptions) groupPerfOptions.classList.toggle('hidden', !isPerf);
    if (groupScalingEngine) groupScalingEngine.classList.toggle('hidden', mode !== 'scaling');
    if (groupBatchOptions) groupBatchOptions.classList.toggle('hidden', !isBatch);

    if (canvasGrid) {
        canvasGrid.className = isQuad
            ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4'
            : 'grid grid-cols-1 lg:grid-cols-3 gap-4';
    }
    if (cardAlgoD) {
        cardAlgoD.classList.toggle('hidden', !isQuad);
    }

    const dotA = document.getElementById('dot-algo-a');
    const titleA = document.getElementById('title-algo-a');
    const badgeA = document.getElementById('badge-algo-a-time');

    const dotB = document.getElementById('dot-algo-b');
    const titleB = document.getElementById('title-algo-b');
    const badgeB = document.getElementById('badge-algo-b-time');

    const dotC = document.getElementById('dot-algo-c');
    const titleC = document.getElementById('title-diff-canvas');
    const badgeC = document.getElementById('badge-diff-energy');

    const dotD = document.getElementById('dot-algo-d');
    const titleD = document.getElementById('title-algo-d');
    const badgeD = document.getElementById('badge-algo-d-time');

    const thead = document.getElementById('metrics-table-head');

    if (isPerf) {
        const perfAlgoKey = document.getElementById('bench-perf-algo')?.value || 'pt';
        if (mode === 'scaling') {
            if (dotA) dotA.className = 'w-2 h-2 rounded-full bg-pink-500 shrink-0';
            if (titleA) titleA.innerText = 'База: 1 поток (1T)';
            if (badgeA) badgeA.className = 'text-[11px] font-mono text-pink-500 font-bold shrink-0';

            if (dotB) dotB.className = 'w-2 h-2 rounded-full bg-cyan-500 shrink-0';
            if (titleB) titleB.innerText = 'Пул Web Workers (Макс. T)';
            if (badgeB) badgeB.className = 'text-[11px] font-mono text-cyan-500 font-bold shrink-0';

            if (dotC) dotC.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0';
            if (titleC) titleC.innerText = 'Карта разности ΔI (1T vs PT)';
            if (badgeC) badgeC.className = 'text-[11px] font-mono text-emerald-500 font-bold shrink-0';
        } else {
            if (dotA) dotA.className = 'w-2 h-2 rounded-full bg-amber-500 shrink-0';
            if (titleA) titleA.innerText = 'Scalar WASM (engine.wasm)';
            if (badgeA) badgeA.className = 'text-[11px] font-mono text-amber-500 font-bold shrink-0';

            if (dotB) dotB.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0';
            if (titleB) titleB.innerText = 'SIMD WASM (-msimd128)';
            if (badgeB) badgeB.className = 'text-[11px] font-mono text-emerald-500 font-bold shrink-0';

            if (dotC) dotC.className = 'w-2 h-2 rounded-full bg-blue-500 shrink-0';
            if (titleC) titleC.innerText = 'Карта разности ΔI (Scalar vs SIMD)';
            if (badgeC) badgeC.className = 'text-[11px] font-mono text-blue-500 font-bold shrink-0';
        }

        if (groupDrtLens) groupDrtLens.classList.toggle('hidden', perfAlgoKey !== 'drt');
        if (groupRtaoParams) groupRtaoParams.classList.toggle('hidden', perfAlgoKey !== 'ao');
        return;
    }

    if (isDenoiseQmc) {
        if (dotA) dotA.className = 'w-2 h-2 rounded-full bg-rose-500 shrink-0';
        if (titleA) titleA.innerText = 'Low SPP: PRNG (Базовый)';
        if (badgeA) badgeA.className = 'text-[11px] font-mono text-rose-500 font-bold shrink-0';

        if (dotB) dotB.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0';
        if (titleB) titleB.innerText = 'Low SPP: QMC + MIS + À-Trous';
        if (badgeB) badgeB.className = 'text-[11px] font-mono text-emerald-500 font-bold shrink-0';

        if (dotC) dotC.className = 'w-2 h-2 rounded-full bg-blue-500 shrink-0';
        if (titleC) titleC.innerText = 'Эталон Ground Truth (PT)';
        if (badgeC) badgeC.className = 'text-[11px] font-mono text-blue-500 font-bold shrink-0';

        if (groupDrtLens) groupDrtLens.classList.add('hidden');
        if (groupRtaoParams) groupRtaoParams.classList.add('hidden');
        return;
    }

    if (isBatch) {
        if (dotA) dotA.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0';
        if (titleA) titleA.innerText = 'Самый быстрый прогон пакета';
        if (badgeA) badgeA.className = 'text-[11px] font-mono text-emerald-500 font-bold shrink-0';

        if (dotB) dotB.className = 'w-2 h-2 rounded-full bg-blue-500 shrink-0';
        if (titleB) titleB.innerText = 'Медианный прогон пакета';
        if (badgeB) badgeB.className = 'text-[11px] font-mono text-blue-500 font-bold shrink-0';

        if (dotC) dotC.className = 'w-2 h-2 rounded-full bg-amber-500 shrink-0';
        if (titleC) titleC.innerText = 'Самый тяжёлый прогон пакета';
        if (badgeC) badgeC.className = 'text-[11px] font-mono text-amber-500 font-bold shrink-0';

        if (groupDrtLens) groupDrtLens.classList.add('hidden');
        if (groupRtaoParams) groupRtaoParams.classList.add('hidden');
        return;
    }

    if (isQuad) {
        const rt = BENCH_ALGORITHMS.rt;
        const drt = BENCH_ALGORITHMS.drt;
        const pt = BENCH_ALGORITHMS.pt;
        const ao = BENCH_ALGORITHMS.ao;

        if (dotA) dotA.className = `w-2 h-2 rounded-full ${rt.dotClass} shrink-0`;
        if (titleA) titleA.innerText = rt.name;
        if (badgeA) badgeA.className = `text-[11px] font-mono ${rt.textClass} font-bold shrink-0`;

        if (dotB) dotB.className = `w-2 h-2 rounded-full ${drt.dotClass} shrink-0`;
        if (titleB) titleB.innerText = drt.name;
        if (badgeB) badgeB.className = `text-[11px] font-mono ${drt.textClass} font-bold shrink-0`;

        if (dotC) dotC.className = `w-2 h-2 rounded-full ${pt.dotClass} shrink-0`;
        if (titleC) titleC.innerText = pt.name;
        if (badgeC) badgeC.className = `text-[11px] font-mono ${pt.textClass} font-bold shrink-0`;

        if (dotD) dotD.className = `w-2 h-2 rounded-full ${ao.dotClass} shrink-0`;
        if (titleD) titleD.innerText = ao.name;
        if (badgeD) badgeD.className = `text-[11px] font-mono ${ao.textClass} font-bold shrink-0`;

        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Метрика</th>
                    <th class="py-2 px-3 text-pink-500">Whitted RT</th>
                    <th class="py-2 px-3 text-violet-500">Distribution RT</th>
                    <th class="py-2 px-3 text-amber-500">Path Tracing</th>
                    <th class="py-2 px-3 text-emerald-500">RTAO</th>
                    <th class="py-2 px-3 text-blue-500">Отношение к RT</th>
                </tr>
            `;
        }

        if (groupDrtLens) groupDrtLens.classList.remove('hidden');
        if (groupRtaoParams) groupRtaoParams.classList.remove('hidden');
    } else {
        const { algoA, algoB } = getSelectedAlgos();

        if (algoASelect) {
            algoASelect.className = `ui-select w-full px-3 py-1.5 text-xs font-semibold ${algoA.textClass} cursor-pointer`;
        }
        if (algoBSelect) {
            algoBSelect.className = `ui-select w-full px-3 py-1.5 text-xs font-semibold ${algoB.textClass} cursor-pointer`;
        }

        if (dotA) dotA.className = `w-2 h-2 rounded-full ${algoA.dotClass} shrink-0`;
        if (titleA) titleA.innerText = algoA.name;
        if (badgeA) badgeA.className = `text-[11px] font-mono ${algoA.textClass} font-bold shrink-0`;

        if (dotB) dotB.className = `w-2 h-2 rounded-full ${algoB.dotClass} shrink-0`;
        if (titleB) titleB.innerText = algoB.name;
        if (badgeB) badgeB.className = `text-[11px] font-mono ${algoB.textClass} font-bold shrink-0`;

        if (dotC) dotC.className = `w-2 h-2 rounded-full bg-blue-500 shrink-0`;
        if (titleC) titleC.innerText = `Карта разности ΔI (|${algoB.shortName} − ${algoA.shortName}|)`;
        if (badgeC) badgeC.className = `text-[11px] font-mono text-blue-500 font-bold shrink-0`;

        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Метрика</th>
                    <th class="py-2 px-3 ${algoA.textClass}">${algoA.shortName}</th>
                    <th class="py-2 px-3 ${algoB.textClass}">${algoB.shortName}</th>
                    <th class="py-2 px-3 text-blue-500">Отношение / Разница</th>
                </tr>
            `;
        }

        if (groupDrtLens) {
            const usesDrt = algoA.key === 'drt' || algoB.key === 'drt';
            groupDrtLens.classList.toggle('hidden', !usesDrt);
        }
        if (groupRtaoParams) {
            const usesAo = algoA.key === 'ao' || algoB.key === 'ao';
            groupRtaoParams.classList.toggle('hidden', !usesAo);
        }
    }
}

function syncBenchTracersWithTextures() {
    if (!window.TextureManager) return;
    if (benchTracerA) window.TextureManager.syncTracer(benchTracerA);
    if (benchTracerB) window.TextureManager.syncTracer(benchTracerB);
    if (benchTracerC) window.TextureManager.syncTracer(benchTracerC);
    if (benchTracerD) window.TextureManager.syncTracer(benchTracerD);
}

function isBvhEnabled() {
    return !bvhModeSelect || bvhModeSelect.value === 'bvh';
}

function hexToVec3f(hex) {
    const clean = (hex || '#ffffff').replace('#', '');
    return {
        x: parseInt(clean.slice(0, 2), 16) / 255,
        y: parseInt(clean.slice(2, 4), 16) / 255,
        z: parseInt(clean.slice(4, 6), 16) / 255
    };
}

function nextFrame() {
    return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

function setProgress(pct, text) {
    if (progressBar) progressBar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    if (progressText) progressText.innerText = text;
}

function setRunningState(running) {
    isRunning = running;
    btnRun.disabled = running;
    btnRun.classList.toggle('opacity-50', running);
    btnStop.classList.toggle('hidden', !running);
}

function createTracerInstance(algoKey, width, height) {
    if (algoKey === 'drt') return new Module.DistributionRayTracer(width, height);
    if (algoKey === 'pt') return new Module.PathTracer(width, height);
    if (algoKey === 'ao') return new Module.AmbientOcclusionTracer(width, height);
    return new Module.RayTracer(width, height);
}

function ensureTracers(width, height, algoAKey, algoBKey, algoCKey = null, algoDKey = null) {
    const sameSize = activeWidth === width && activeHeight === height;
    const sameAB = benchTracerA && benchTracerB && activeTracerAKey === algoAKey && activeTracerBKey === algoBKey;
    const sameC = algoCKey === null
        ? benchTracerC === null
        : (benchTracerC !== null && activeTracerCKey === algoCKey);
    const sameD = algoDKey === null
        ? benchTracerD === null
        : (benchTracerD !== null && activeTracerDKey === algoDKey);

    if (sameSize && sameAB && sameC && sameD) {
        syncBenchTracersWithTextures();
        return;
    }

    if (benchTracerA) { benchTracerA.delete(); benchTracerA = null; }
    if (benchTracerB) { benchTracerB.delete(); benchTracerB = null; }
    if (benchTracerC) { benchTracerC.delete(); benchTracerC = null; }
    if (benchTracerD) { benchTracerD.delete(); benchTracerD = null; }

    activeWidth = width;
    activeHeight = height;
    activeTracerAKey = algoAKey;
    activeTracerBKey = algoBKey;
    activeTracerCKey = algoCKey;
    activeTracerDKey = algoDKey;

    canvasA.width = width;
    canvasA.height = height;
    canvasB.width = width;
    canvasB.height = height;
    canvasDiff.width = width;
    canvasDiff.height = height;
    if (canvasD) {
        canvasD.width = width;
        canvasD.height = height;
    }

    benchTracerA = createTracerInstance(algoAKey, width, height);
    benchTracerB = createTracerInstance(algoBKey, width, height);
    if (algoCKey) {
        benchTracerC = createTracerInstance(algoCKey, width, height);
    }
    if (algoDKey) {
        benchTracerD = createTracerInstance(algoDKey, width, height);
    }
    syncBenchTracersWithTextures();
}

function buildSceneVectors(sceneKey) {
    const scene = BENCH_SCENES[sceneKey];
    const spheresVector = new Module.VectorSphere();
    const meshesVector = new Module.VectorMesh();
    const lightsVector = new Module.VectorLight();

    scene.objects.forEach(obj => {
        if (obj.type === 'sphere') {
            const baseColor = hexToVec3f(obj.color);
            const em = Number(obj.emissionIntensity) || 0.0;
            const mat = new Module.Material(
                obj.albedo,
                baseColor,
                obj.specularExponent,
                obj.refractiveIndex,
                { x: baseColor.x * em, y: baseColor.y * em, z: baseColor.z * em },
                obj.roughness !== undefined ? obj.roughness : 1.0
            );
            window.TextureManager?.applyMaterialTexture(mat, obj, hexToVec3f);

            const sp = new Module.Sphere({ x: obj.x, y: obj.y, z: obj.z }, obj.r, mat);
            spheresVector.push_back(sp);
            sp.delete();
            mat.delete();
        } else if (obj.type === 'mesh') {
            const meshPayload = { ...obj, useBVH: isBvhEnabled() };
            const wasmMesh = MeshLibrary.buildWasmMesh(meshPayload, hexToVec3f, obj.albedo);
            if (wasmMesh) {
                obj._bvhNodeCount = meshPayload._bvhNodeCount || 0;
                meshesVector.push_back(wasmMesh);
                wasmMesh.delete();
            }
        } else if (obj.type === 'light') {
            const lt = new Module.Light(
                { x: obj.x, y: obj.y, z: obj.z },
                obj.intensity,
                obj.radius || 1.0,
                hexToVec3f(obj.color || '#ffffff')
            );
            lightsVector.push_back(lt);
            lt.delete();
        }
    });

    return { spheresVector, meshesVector, lightsVector, scene };
}

function readTracerRgbaCopy(tracer, width, height) {
    const wasmMemory = Module.HEAPU8?.buffer || Module.buffer;
    if (!wasmMemory) return new Uint8ClampedArray(width * height * 4);
    const ptr = tracer.getBufferPointer();
    const view = new Uint8ClampedArray(wasmMemory, ptr, width * height * 4);
    return new Uint8ClampedArray(view);
}

function putRgbaToCanvas(ctx, rgbaArray, width, height) {
    if (!ctx) return;
    const imgData = ctx.createImageData(width, height);
    imgData.data.set(rgbaArray);
    ctx.putImageData(imgData, 0, 0);
}

function heatmapColor(t) {
    const v = Math.min(1, Math.max(0, t));
    if (v < 0.25) {
        const k = v / 0.25;
        return [Math.round(35 * k), Math.round(10 * k), Math.round(90 * k)];
    } else if (v < 0.5) {
        const k = (v - 0.25) / 0.25;
        return [Math.round(35 + 145 * k), Math.round(10 + 25 * k), Math.round(90 + 30 * k)];
    } else if (v < 0.75) {
        const k = (v - 0.5) / 0.25;
        return [Math.round(180 + 70 * k), Math.round(35 + 115 * k), Math.round(120 - 100 * k)];
    } else {
        const k = (v - 0.75) / 0.25;
        return [255, Math.round(150 + 105 * k), Math.round(20 + 210 * k)];
    }
}

function computeImageComparison(bufA, bufB, width, height, renderHeatmap = true) {
    const pixelCount = width * height;
    let sumSqErr = 0.0;
    let lumSumA = 0.0;
    let lumSumB = 0.0;

    const diffRgba = renderHeatmap ? new Uint8ClampedArray(pixelCount * 4) : null;

    for (let i = 0; i < pixelCount; i++) {
        const idx = i * 4;
        const rA = bufA[idx] / 255.0;
        const gA = bufA[idx + 1] / 255.0;
        const bA = bufA[idx + 2] / 255.0;

        const rB = bufB[idx] / 255.0;
        const gB = bufB[idx + 1] / 255.0;
        const bB = bufB[idx + 2] / 255.0;

        const dr = rA - rB;
        const dg = gA - gB;
        const db = bA - bB;

        const errSq = (dr * dr + dg * dg + db * db) / 3.0;
        sumSqErr += errSq;

        lumSumA += 0.2126 * rA + 0.7152 * gA + 0.0722 * bA;
        lumSumB += 0.2126 * rB + 0.7152 * gB + 0.0722 * bB;

        if (renderHeatmap) {
            const mag = Math.sqrt(errSq) * 2.5;
            const [hr, hg, hb] = heatmapColor(mag);
            diffRgba[idx] = hr;
            diffRgba[idx + 1] = hg;
            diffRgba[idx + 2] = hb;
            diffRgba[idx + 3] = 255;
        }
    }

    const mse = sumSqErr / pixelCount;
    const rmse = Math.sqrt(mse);
    const psnr = mse > 1e-10 ? 10.0 * Math.log10(1.0 / mse) : 99.9;
    const ssim = window.BenchAnalytics ? window.BenchAnalytics.computeSSIM(bufA, bufB, width, height) : 1.0;
    const globalEnergyDiffPct = lumSumA > 1e-6
        ? ((lumSumB - lumSumA) / lumSumA) * 100.0
        : 0.0;

    return { rmse, psnr, ssim, globalEnergyDiffPct, diffRgba };
}

function computeAabbStats(metrics, scene) {
    if (!scene || !metrics) return null;

    let meshCount = 0;
    let totalTriangles = 0;
    scene.objects.forEach(obj => {
        if (obj.type === 'mesh') {
            meshCount++;
            const geom = obj.geometry || MeshLibrary.getGeometry(obj.meshKey);
            totalTriangles += geom ? geom.triangleCount : 0;
        }
    });

    if (meshCount === 0 || totalTriangles === 0 || !metrics.aabbTests) {
        return null;
    }

    const rayQueries = metrics.totalRays;
    const bruteForceTriangles = rayQueries * totalTriangles;
    const savedTriangles = Math.max(0, bruteForceTriangles - metrics.triangleTests);
    const cullPct = bruteForceTriangles > 0 ? (savedTriangles / bruteForceTriangles) * 100.0 : 0.0;
    const actualChecks = metrics.aabbTests + metrics.triangleTests;
    const speedupFactor = actualChecks > 0 ? bruteForceTriangles / actualChecks : 1.0;

    return {
        aabbTests: Math.round(metrics.aabbTests),
        triangleTests: Math.round(metrics.triangleTests),
        cullPct,
        speedupFactor
    };
}

function prepareStochasticTracer(tracer, algoKey, seed = 42) {
    tracer.reset();
    tracer.setSeed(seed);
    if (algoKey === 'drt') {
        const { aperture, focalDistance } = getDrtLensParams();
        tracer.setCameraLens(aperture, focalDistance);
    } else if (algoKey === 'ao') {
        const ao = getRtaoParams();
        tracer.setAOParams(
            ao.maxDistance,
            ao.aoRaysPerHit,
            ao.samplingMode,
            ao.outputMode,
            ao.useAnyHit,
            ao.falloffPower,
            ao.ignoreGlass
        );
    }
}

function executeTracerStep(tracer, algoKey, samples, fov, bg, spheresVector, meshesVector, lightsVector) {
    if (algoKey === 'rt') {
        tracer.renderSceneWithMeshes(fov, bg, 5, spheresVector, meshesVector, lightsVector);
    } else {
        tracer.renderPassWithMeshes(samples, fov, bg, 3, spheresVector, meshesVector, lightsVector);
    }
}

function updateSummaryUI(mA, mB, algoA, algoB, quality, isConvergenceRef = false) {
    updateModeAndHeadersUI();

    const msA = Math.max(0.01, mA.renderTimeMs);
    const msB = Math.max(0.01, mB.renderTimeMs);

    const fpsA = 1000.0 / msA;
    const fpsB = 1000.0 / msB;

    const mRaysA = mA.totalRays / (msA * 1000.0);
    const mRaysB = mB.totalRays / (msB * 1000.0);

    const rayCostA = mA.totalRays > 0 ? mA.intersectionTests / mA.totalRays : 0;
    const rayCostB = mB.totalRays > 0 ? mB.intersectionTests / mB.totalRays : 0;

    const timeRatio = msB / msA;

    document.getElementById('badge-algo-a-time').innerText = algoA.stochastic
        ? `${msA.toFixed(1)} мс (${mA.spp} SPP)`
        : `${msA.toFixed(1)} мс (${fpsA.toFixed(1)} FPS)`;
    document.getElementById('title-algo-a').innerText = algoA.stochastic
        ? `${algoA.name} (${mA.spp} SPP)`
        : algoA.name;

    document.getElementById('badge-algo-b-time').innerText = algoB.stochastic
        ? `${msB.toFixed(1)} мс (${mB.spp} SPP)`
        : `${msB.toFixed(1)} мс (${fpsB.toFixed(1)} FPS)`;
    document.getElementById('title-algo-b').innerText = algoB.stochastic
        ? `${algoB.name} (${mB.spp} SPP)`
        : algoB.name;

    document.getElementById('title-diff-canvas').innerText = `Карта разности ΔI (|${algoB.shortName} − ${algoA.shortName}|)`;
    document.getElementById('badge-diff-energy').innerText = `ΔE: ${quality.globalEnergyDiffPct >= 0 ? '+' : ''}${quality.globalEnergyDiffPct.toFixed(1)}%`;

    document.getElementById('kpi-slowdown-title').innerText = `Отношение времени (${algoB.shortName} / ${algoA.shortName})`;
    document.getElementById('kpi-slowdown').innerText = `${timeRatio.toFixed(2)} ×`;
    document.getElementById('kpi-slowdown-sub').innerText = `${algoA.shortName}: ${msA.toFixed(1)} мс | ${algoB.shortName}: ${msB.toFixed(1)} мс`;

    document.getElementById('kpi-throughput').innerText = `${mRaysA.toFixed(1)} / ${mRaysB.toFixed(1)}`;
    document.getElementById('kpi-throughput-sub').innerText = `${algoA.shortName} vs ${algoB.shortName}`;
    document.getElementById('kpi-ray-cost').innerText = `${rayCostA.toFixed(2)} / ${rayCostB.toFixed(2)}`;

    document.getElementById('kpi-quality-title').innerText = 'Качество / Сходство (PSNR & SSIM)';
    document.getElementById('kpi-quality').innerText = `${quality.psnr.toFixed(2)} дБ · SSIM ${(quality.ssim ?? 1).toFixed(3)}`;
    document.getElementById('kpi-quality-sub').innerText = isConvergenceRef
        ? `RMSE vs GT: ${quality.rmse.toFixed(4)} | SSIM: ${(quality.ssim ?? 1).toFixed(4)}`
        : `RMSE (${algoB.shortName} vs ${algoA.shortName}): ${quality.rmse.toFixed(4)}`;

    const envLookupsA = mA.envLookups || 0;
    const envLookupsB = mB.envLookups || 0;
    const envPctA = mA.totalRays > 0 ? (envLookupsA / mA.totalRays) * 100.0 : 0.0;
    const envPctB = mB.totalRays > 0 ? (envLookupsB / mB.totalRays) * 100.0 : 0.0;

    const tbody = document.getElementById('metrics-table-body');
    const rows = [
        ["Время рендера в Wasm (мс)", `${msA.toFixed(2)} мс`, `${msB.toFixed(2)} мс`, `×${timeRatio.toFixed(2)}`],
        ["Эквивалентный FPS", `${fpsA.toFixed(1)} FPS`, `${fpsB.toFixed(2)} FPS`, `×${(fpsA / Math.max(0.001, fpsB)).toFixed(2)}`],
        ["Сэмплов на пиксель (SPP)", `${mA.spp}`, `${mB.spp}`, `×${(mB.spp / Math.max(1, mA.spp)).toFixed(1)}`],
        ["Первичные лучи (Primary Rays)", mA.primaryRays.toLocaleString(), mB.primaryRays.toLocaleString(), `×${(mB.primaryRays / Math.max(1, mA.primaryRays)).toFixed(1)}`],
        ["Теневые лучи (Shadow / NEE)", mA.shadowRays.toLocaleString(), mB.shadowRays.toLocaleString(), `×${(mB.shadowRays / Math.max(1, mA.shadowRays)).toFixed(2)}`],
        ["Вторичные / AO лучи (Bounces & AO)", mA.secondaryRays.toLocaleString(), mB.secondaryRays.toLocaleString(), `×${(mB.secondaryRays / Math.max(1, mA.secondaryRays)).toFixed(2)}`],
        ["Всего выпущено лучей", mA.totalRays.toLocaleString(), mB.totalRays.toLocaleString(), `×${(mB.totalRays / Math.max(1, mA.totalRays)).toFixed(2)}`],
        ["Выборки карты окружения (IBL)", `${envLookupsA.toLocaleString()} (${envPctA.toFixed(0)}%)`, `${envLookupsB.toLocaleString()} (${envPctB.toFixed(0)}%)`, envLookupsA > 0 ? `×${(envLookupsB / envLookupsA).toFixed(2)}` : "Отключен"],
        ["Проверок пересечения «луч–сфера»", Math.round(mA.intersectionTests).toLocaleString(), Math.round(mB.intersectionTests).toLocaleString(), `×${(mB.intersectionTests / Math.max(1, mA.intersectionTests)).toFixed(2)}`],
        ["Пропускная способность (MRays/s)", `${mRaysA.toFixed(2)}`, `${mRaysB.toFixed(2)}`, `${((mRaysB / Math.max(0.001, mRaysA)) * 100).toFixed(0)}% от ${algoA.shortName}`],
        ["Разница световой энергии ΔE", "Базовый (0%)", `${quality.globalEnergyDiffPct >= 0 ? '+' : ''}${quality.globalEnergyDiffPct.toFixed(2)}%`, `Смещение яркости B к A`],
        ["Перцептивное сходство (SSIM)", "Эталон (1.0000)", `${(quality.ssim ?? 1).toFixed(4)}`, `PSNR: ${quality.psnr.toFixed(2)} дБ | RMSE: ${quality.rmse.toFixed(4)}`]
    ];

    if (lastEnvImpact) {
        rows.push(
            [
                "Накладные расходы IBL (ΔT к Solid)",
                `${lastEnvImpact.deltaMsA >= 0 ? '+' : ''}${lastEnvImpact.deltaMsA.toFixed(2)} мс (${lastEnvImpact.deltaPctA >= 0 ? '+' : ''}${lastEnvImpact.deltaPctA.toFixed(1)}%)`,
                `${lastEnvImpact.deltaMsB >= 0 ? '+' : ''}${lastEnvImpact.deltaMsB.toFixed(2)} мс (${lastEnvImpact.deltaPctB >= 0 ? '+' : ''}${lastEnvImpact.deltaPctB.toFixed(1)}%)`,
                `ΔMRays B: ${lastEnvImpact.throughputPctB >= 0 ? '+' : ''}${lastEnvImpact.throughputPctB.toFixed(1)}%`
            ],
            [
                "Световой вклад панорамы ΔE_IBL",
                "Фон 360°",
                `${lastEnvImpact.energyGainPctB >= 0 ? '+' : ''}${lastEnvImpact.energyGainPctB.toFixed(2)}%`,
                "Прирост освещённости от IBL"
            ]
        );
    }

    const currentScene = BENCH_SCENES[sceneSelect.value];
    const aabbA = computeAabbStats(mA, currentScene);
    const aabbB = computeAabbStats(mB, currentScene);

    if (aabbA && aabbB) {
        const bvhOn = isBvhEnabled();
        rows.push(
            [
                "Тесты ограничивающих боксов (AABB)",
                aabbA.aabbTests.toLocaleString(),
                aabbB.aabbTests.toLocaleString(),
                `×${(aabbB.aabbTests / Math.max(1, aabbA.aabbTests)).toFixed(2)}`
            ],
            [
                "Тесты пересечения «луч–треугольник» (Δ)",
                aabbA.triangleTests.toLocaleString(),
                aabbB.triangleTests.toLocaleString(),
                `×${(aabbB.triangleTests / Math.max(1, aabbA.triangleTests)).toFixed(2)}`
            ],
            [
                bvhOn ? "Отсечено треугольников (BVH)" : "Отсечено треугольников (AABB)",
                `${aabbA.cullPct.toFixed(1)}% (${aabbA.speedupFactor.toFixed(2)}×)`,
                `${aabbB.cullPct.toFixed(1)}% (${aabbB.speedupFactor.toFixed(2)}×)`,
                bvhOn ? "Ускорение BVH против перебора Δ" : "Линейный перебор внутри AABB"
            ]
        );
    }

    tbody.innerHTML = rows.map(r => `
        <tr class="hover:bg-[var(--bg-elevated)] transition">
            <td class="py-2 px-3 font-sans font-medium text-[var(--text-main)]">${r[0]}</td>
            <td class="py-2 px-3 ${algoA.textClass}">${r[1]}</td>
            <td class="py-2 px-3 ${algoB.textClass}">${r[2]}</td>
            <td class="py-2 px-3 text-[var(--text-muted)]">${r[3]}</td>
        </tr>
    `).join('');

    window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
    window.BenchAnalytics?.attachKpiTooltips();
    drawRaysBarChart(mA, mB, algoA, algoB);
}

function updateQuadSummaryUI(quad) {
    updateModeAndHeadersUI();

    const { rt, drt, pt, ao, cmpDrtVsRt, cmpPtVsRt, cmpAoVsRt, envImpact } = quad;

    const msRt = Math.max(0.01, rt.renderTimeMs);
    const msDrt = Math.max(0.01, drt.renderTimeMs);
    const msPt = Math.max(0.01, pt.renderTimeMs);
    const msAo = Math.max(0.01, ao.renderTimeMs);

    const fpsRt = 1000.0 / msRt;
    const fpsDrt = 1000.0 / msDrt;
    const fpsPt = 1000.0 / msPt;
    const fpsAo = 1000.0 / msAo;

    const mRaysRt = rt.totalRays / (msRt * 1000.0);
    const mRaysDrt = drt.totalRays / (msDrt * 1000.0);
    const mRaysPt = pt.totalRays / (msPt * 1000.0);
    const mRaysAo = ao.totalRays / (msAo * 1000.0);

    const costRt = rt.totalRays > 0 ? rt.intersectionTests / rt.totalRays : 0;
    const costDrt = drt.totalRays > 0 ? drt.intersectionTests / drt.totalRays : 0;
    const costPt = pt.totalRays > 0 ? pt.intersectionTests / pt.totalRays : 0;
    const costAo = ao.totalRays > 0 ? ao.intersectionTests / ao.totalRays : 0;

    const slowDrt = msDrt / msRt;
    const slowPt = msPt / msRt;
    const slowAo = msAo / msRt;

    document.getElementById('badge-algo-a-time').innerText = `${msRt.toFixed(1)} мс (${fpsRt.toFixed(1)} FPS)`;
    document.getElementById('title-algo-a').innerText = 'Whitted Ray Tracing (1 SPP)';

    document.getElementById('badge-algo-b-time').innerText = `${msDrt.toFixed(1)} мс (${drt.spp} SPP)`;
    document.getElementById('title-algo-b').innerText = `Distribution RT (${drt.spp} SPP)`;

    document.getElementById('badge-diff-energy').innerText = `${msPt.toFixed(1)} мс (${pt.spp} SPP)`;
    document.getElementById('title-diff-canvas').innerText = `Path Tracing (${pt.spp} SPP)`;

    const badgeD = document.getElementById('badge-algo-d-time');
    const titleD = document.getElementById('title-algo-d');
    if (badgeD) badgeD.innerText = `${msAo.toFixed(1)} мс (${ao.spp} SPP)`;
    if (titleD) titleD.innerText = `RTAO (${ao.spp} SPP × ${getRtaoParams().aoRaysPerHit} лучей)`;

    document.getElementById('kpi-slowdown-title').innerText = 'Замедление (DRT / PT / RTAO к RT)';
    document.getElementById('kpi-slowdown').innerText = `×${slowDrt.toFixed(1)} / ×${slowPt.toFixed(1)} / ×${slowAo.toFixed(1)}`;
    document.getElementById('kpi-slowdown-sub').innerText = `RT: ${msRt.toFixed(1)} | DRT: ${msDrt.toFixed(1)} | PT: ${msPt.toFixed(1)} | AO: ${msAo.toFixed(1)} мс`;

    document.getElementById('kpi-throughput').innerText = `${mRaysRt.toFixed(1)} / ${mRaysDrt.toFixed(1)} / ${mRaysPt.toFixed(1)} / ${mRaysAo.toFixed(1)}`;
    document.getElementById('kpi-throughput-sub').innerText = 'RT / DRT / PT / RTAO (MRays/s)';

    document.getElementById('kpi-ray-cost').innerText = `${costRt.toFixed(1)} / ${costDrt.toFixed(1)} / ${costPt.toFixed(1)} / ${costAo.toFixed(1)}`;

    document.getElementById('kpi-quality-title').innerText = 'Сходство с RT (PSNR дБ / SSIM)';
    document.getElementById('kpi-quality').innerText = `${cmpDrtVsRt.psnr.toFixed(1)} / ${cmpPtVsRt.psnr.toFixed(1)} / ${cmpAoVsRt.psnr.toFixed(1)} дБ`;
    document.getElementById('kpi-quality-sub').innerText = `SSIM: DRT ${(cmpDrtVsRt.ssim ?? 1).toFixed(3)} | PT ${(cmpPtVsRt.ssim ?? 1).toFixed(3)} | AO ${(cmpAoVsRt.ssim ?? 1).toFixed(3)}`;

    const envRt = rt.envLookups || 0;
    const envDrt = drt.envLookups || 0;
    const envPt = pt.envLookups || 0;
    const envAo = ao.envLookups || 0;

    const tbody = document.getElementById('metrics-table-body');
    const rows = [
        [
            "Время рендера в Wasm (мс)",
            `${msRt.toFixed(2)} мс`,
            `${msDrt.toFixed(2)} мс`,
            `${msPt.toFixed(2)} мс`,
            `${msAo.toFixed(2)} мс`,
            `×${slowDrt.toFixed(1)} / ×${slowPt.toFixed(1)} / ×${slowAo.toFixed(1)}`
        ],
        [
            "Эквивалентный FPS",
            `${fpsRt.toFixed(1)} FPS`,
            `${fpsDrt.toFixed(2)} FPS`,
            `${fpsPt.toFixed(2)} FPS`,
            `${fpsAo.toFixed(2)} FPS`,
            `100% / ${((fpsDrt / fpsRt) * 100).toFixed(0)}% / ${((fpsPt / fpsRt) * 100).toFixed(0)}% / ${((fpsAo / fpsRt) * 100).toFixed(0)}%`
        ],
        [
            "Сэмплов на пиксель (SPP)",
            `${rt.spp}`,
            `${drt.spp}`,
            `${pt.spp}`,
            `${ao.spp}`,
            `1 : ${drt.spp} : ${pt.spp} : ${ao.spp}`
        ],
        [
            "Первичные лучи (Primary Rays)",
            rt.primaryRays.toLocaleString(),
            drt.primaryRays.toLocaleString(),
            pt.primaryRays.toLocaleString(),
            ao.primaryRays.toLocaleString(),
            `×${(drt.primaryRays / Math.max(1, rt.primaryRays)).toFixed(0)} / ×${(pt.primaryRays / Math.max(1, rt.primaryRays)).toFixed(0)} / ×${(ao.primaryRays / Math.max(1, rt.primaryRays)).toFixed(0)}`
        ],
        [
            "Теневые лучи (Shadow / NEE)",
            rt.shadowRays.toLocaleString(),
            drt.shadowRays.toLocaleString(),
            pt.shadowRays.toLocaleString(),
            ao.shadowRays.toLocaleString(),
            `×${(drt.shadowRays / Math.max(1, rt.shadowRays)).toFixed(1)} / ×${(pt.shadowRays / Math.max(1, rt.shadowRays)).toFixed(1)} / ×${(ao.shadowRays / Math.max(1, rt.shadowRays)).toFixed(1)}`
        ],
        [
            "Вторичные / AO лучи (Bounces & AO)",
            rt.secondaryRays.toLocaleString(),
            drt.secondaryRays.toLocaleString(),
            pt.secondaryRays.toLocaleString(),
            ao.secondaryRays.toLocaleString(),
            `×${(drt.secondaryRays / Math.max(1, rt.secondaryRays)).toFixed(1)} / ×${(pt.secondaryRays / Math.max(1, rt.secondaryRays)).toFixed(1)} / ×${(ao.secondaryRays / Math.max(1, rt.secondaryRays)).toFixed(1)}`
        ],
        [
            "Всего выпущено лучей",
            rt.totalRays.toLocaleString(),
            drt.totalRays.toLocaleString(),
            pt.totalRays.toLocaleString(),
            ao.totalRays.toLocaleString(),
            `×${(drt.totalRays / Math.max(1, rt.totalRays)).toFixed(1)} / ×${(pt.totalRays / Math.max(1, rt.totalRays)).toFixed(1)} / ×${(ao.totalRays / Math.max(1, rt.totalRays)).toFixed(1)}`
        ],
        [
            "Выборки карты окружения (IBL)",
            envRt.toLocaleString(),
            envDrt.toLocaleString(),
            envPt.toLocaleString(),
            envAo.toLocaleString(),
            envRt > 0 ? `×${(envDrt / envRt).toFixed(1)} / ×${(envPt / envRt).toFixed(1)} / ×${(envAo / envRt).toFixed(1)}` : "Отключен"
        ],
        [
            "Проверок пересечения «луч–сфера»",
            Math.round(rt.intersectionTests).toLocaleString(),
            Math.round(drt.intersectionTests).toLocaleString(),
            Math.round(pt.intersectionTests).toLocaleString(),
            Math.round(ao.intersectionTests).toLocaleString(),
            `×${(drt.intersectionTests / Math.max(1, rt.intersectionTests)).toFixed(1)} / ×${(pt.intersectionTests / Math.max(1, rt.intersectionTests)).toFixed(1)} / ×${(ao.intersectionTests / Math.max(1, rt.intersectionTests)).toFixed(1)}`
        ],
        [
            "Пропускная способность (MRays/s)",
            `${mRaysRt.toFixed(2)}`,
            `${mRaysDrt.toFixed(2)}`,
            `${mRaysPt.toFixed(2)}`,
            `${mRaysAo.toFixed(2)}`,
            `${((mRaysDrt / mRaysRt) * 100).toFixed(0)}% / ${((mRaysPt / mRaysRt) * 100).toFixed(0)}% / ${((mRaysAo / mRaysRt) * 100).toFixed(0)}%`
        ],
        [
            "Разница световой энергии ΔE к RT",
            "Базовый (0%)",
            `${cmpDrtVsRt.globalEnergyDiffPct >= 0 ? '+' : ''}${cmpDrtVsRt.globalEnergyDiffPct.toFixed(2)}%`,
            `${cmpPtVsRt.globalEnergyDiffPct >= 0 ? '+' : ''}${cmpPtVsRt.globalEnergyDiffPct.toFixed(2)}%`,
            `${cmpAoVsRt.globalEnergyDiffPct >= 0 ? '+' : ''}${cmpAoVsRt.globalEnergyDiffPct.toFixed(2)}%`,
            "Полутени / GI / Окклюзия"
        ],
        [
            "Сходство с базовым RT (PSNR / RMSE)",
            "Эталон (∞)",
            `${cmpDrtVsRt.psnr.toFixed(2)} дБ (${cmpDrtVsRt.rmse.toFixed(4)})`,
            `${cmpPtVsRt.psnr.toFixed(2)} дБ (${cmpPtVsRt.rmse.toFixed(4)})`,
            `${cmpAoVsRt.psnr.toFixed(2)} дБ (${cmpAoVsRt.rmse.toFixed(4)})`,
            "ΔI к Whitted RT"
        ]
    ];

    if (envImpact) {
        rows.push([
            "Накладные расходы IBL (ΔT к Solid)",
            `${envImpact.rtDeltaMs >= 0 ? '+' : ''}${envImpact.rtDeltaMs.toFixed(2)} мс (${envImpact.rtDeltaPct >= 0 ? '+' : ''}${envImpact.rtDeltaPct.toFixed(1)}%)`,
            `${envImpact.drtDeltaMs >= 0 ? '+' : ''}${envImpact.drtDeltaMs.toFixed(2)} мс (${envImpact.drtDeltaPct >= 0 ? '+' : ''}${envImpact.drtDeltaPct.toFixed(1)}%)`,
            `${envImpact.ptDeltaMs >= 0 ? '+' : ''}${envImpact.ptDeltaMs.toFixed(2)} мс (${envImpact.ptDeltaPct >= 0 ? '+' : ''}${envImpact.ptDeltaPct.toFixed(1)}%)`,
            `${envImpact.aoDeltaMs >= 0 ? '+' : ''}${envImpact.aoDeltaMs.toFixed(2)} мс (${envImpact.aoDeltaPct >= 0 ? '+' : ''}${envImpact.aoDeltaPct.toFixed(1)}%)`,
            `ΔE_IBL PT: ${envImpact.ptEnergyGainPct >= 0 ? '+' : ''}${envImpact.ptEnergyGainPct.toFixed(2)}%`
        ]);
    }

    const currentScene = BENCH_SCENES[sceneSelect.value];
    const aabbRt = computeAabbStats(rt, currentScene);
    const aabbDrt = computeAabbStats(drt, currentScene);
    const aabbPt = computeAabbStats(pt, currentScene);
    const aabbAo = computeAabbStats(ao, currentScene);

    if (aabbRt && aabbDrt && aabbPt && aabbAo) {
        const bvhOn = isBvhEnabled();
        rows.push(
            [
                "Тесты ограничивающих боксов (AABB)",
                aabbRt.aabbTests.toLocaleString(),
                aabbDrt.aabbTests.toLocaleString(),
                aabbPt.aabbTests.toLocaleString(),
                aabbAo.aabbTests.toLocaleString(),
                `×${(aabbDrt.aabbTests / Math.max(1, aabbRt.aabbTests)).toFixed(1)} / ×${(aabbPt.aabbTests / Math.max(1, aabbRt.aabbTests)).toFixed(1)} / ×${(aabbAo.aabbTests / Math.max(1, aabbRt.aabbTests)).toFixed(1)}`
            ],
            [
                "Тесты пересечения «луч–треугольник» (Δ)",
                aabbRt.triangleTests.toLocaleString(),
                aabbDrt.triangleTests.toLocaleString(),
                aabbPt.triangleTests.toLocaleString(),
                aabbAo.triangleTests.toLocaleString(),
                `×${(aabbDrt.triangleTests / Math.max(1, aabbRt.triangleTests)).toFixed(1)} / ×${(aabbPt.triangleTests / Math.max(1, aabbRt.triangleTests)).toFixed(1)} / ×${(aabbAo.triangleTests / Math.max(1, aabbRt.triangleTests)).toFixed(1)}`
            ],
            [
                bvhOn ? "Отсечено треугольников (BVH)" : "Отсечено треугольников (AABB)",
                `${aabbRt.cullPct.toFixed(1)}% (${aabbRt.speedupFactor.toFixed(2)}×)`,
                `${aabbDrt.cullPct.toFixed(1)}% (${aabbDrt.speedupFactor.toFixed(2)}×)`,
                `${aabbPt.cullPct.toFixed(1)}% (${aabbPt.speedupFactor.toFixed(2)}×)`,
                `${aabbAo.cullPct.toFixed(1)}% (${aabbAo.speedupFactor.toFixed(2)}×)`,
                bvhOn ? "Ускорение BVH" : "Линейный перебор Δ"
            ]
        );
    }

    rows.push([
        "Перцептивное сходство (SSIM к RT)",
        "1.0000 (База)",
        `${(cmpDrtVsRt.ssim ?? 1).toFixed(4)}`,
        `${(cmpPtVsRt.ssim ?? 1).toFixed(4)}`,
        `${(cmpAoVsRt.ssim ?? 1).toFixed(4)}`,
        "Структурное сходство (0..1)"
    ]);

    tbody.innerHTML = rows.map(r => `
        <tr class="hover:bg-[var(--bg-elevated)] transition">
            <td class="py-2 px-3 font-sans font-medium text-[var(--text-main)]">${r[0]}</td>
            <td class="py-2 px-3 text-pink-500">${r[1]}</td>
            <td class="py-2 px-3 text-violet-500">${r[2]}</td>
            <td class="py-2 px-3 text-amber-500">${r[3]}</td>
            <td class="py-2 px-3 text-emerald-500">${r[4]}</td>
            <td class="py-2 px-3 text-[var(--text-muted)]">${r[5]}</td>
        </tr>
    `).join('');

    window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
    window.BenchAnalytics?.attachKpiTooltips();
    drawRaysBarChartQuad(rt, drt, pt, ao);
    drawQuadTimeChart(rt, drt, pt, ao);
}

function getThemeColors() {
    const styles = getComputedStyle(document.body);
    return {
        textMain: styles.getPropertyValue('--text-main').trim() || '#e2e8f0',
        textMuted: styles.getPropertyValue('--text-muted').trim() || '#94a3b8',
        border: styles.getPropertyValue('--border-color').trim() || '#334155'
    };
}

function prepBenchChart(canvas) {
    if (window.BenchAnalytics?.prepareCrispCanvas) {
        return window.BenchAnalytics.prepareCrispCanvas(canvas, 560, 230);
    }
    if (!canvas) return null;
    return { ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height };
}

function drawRaysBarChart(mA, mB, algoA, algoB) {
    const prep = prepBenchChart(chartRaysCanvas);
    if (!prep) return;
    const { ctx, w, h } = prep;
    const theme = getThemeColors();

    const raysTitle = document.getElementById('chart-rays-title');
    const raysSub = document.getElementById('chart-rays-subtitle');
    if (raysTitle) raysTitle.innerText = 'Структура трафика лучей (Primary / Shadow / Secondary & AO)';
    if (raysSub) raysSub.innerText = 'Линейная шкала';

    ctx.clearRect(0, 0, w, h);

    const padLeft = 68;
    const padRight = 20;
    const padTop = 26;
    const padBottom = 34;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const groups = [
        { label: "Primary", valA: mA.primaryRays, valB: mB.primaryRays },
        { label: "Shadow / NEE", valA: mA.shadowRays, valB: mB.shadowRays },
        { label: "Secondary & AO", valA: mA.secondaryRays, valB: mB.secondaryRays },
        { label: "Total Rays", valA: mA.totalRays, valB: mB.totalRays }
    ];

    const maxVal = Math.max(10, ...groups.flatMap(g => [g.valA, g.valB]));

    ctx.strokeStyle = theme.border;
    ctx.fillStyle = theme.textMuted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';

    const gridSteps = 4;
    for (let i = 0; i <= gridSteps; i++) {
        const ratio = i / gridSteps;
        const y = padTop + plotH - ratio * plotH;
        const val = maxVal * ratio;

        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.stroke();

        const label = val >= 1e6 ? `${(val / 1e6).toFixed(1)}M` : `${Math.round(val / 1000)}k`;
        ctx.fillText(label, padLeft - 8, y + 3);
    }

    const groupWidth = plotW / groups.length;
    const barW = Math.min(28, groupWidth * 0.28);

    groups.forEach((g, idx) => {
        const cx = padLeft + groupWidth * (idx + 0.5);

        const hA = (g.valA / maxVal) * plotH;
        const hB = (g.valB / maxVal) * plotH;

        ctx.fillStyle = algoA.hexColor;
        ctx.fillRect(cx - barW - 3, padTop + plotH - hA, barW, hA);

        ctx.fillStyle = algoB.hexColor;
        ctx.fillRect(cx + 3, padTop + plotH - hB, barW, hB);

        ctx.fillStyle = theme.textMain;
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(g.label, cx, h - 10);
    });

    const labelA = algoA.stochastic ? `${algoA.shortName} (${mA.spp} SPP)` : algoA.shortName;
    const labelB = algoB.stochastic ? `${algoB.shortName} (${mB.spp} SPP)` : algoB.shortName;

    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = algoA.hexColor;
    ctx.fillRect(padLeft, 6, 10, 10);
    ctx.fillStyle = theme.textMain;
    ctx.fillText(labelA, padLeft + 15, 15);

    const offsetB = padLeft + Math.max(125, ctx.measureText(labelA).width + 32);
    ctx.fillStyle = algoB.hexColor;
    ctx.fillRect(offsetB, 6, 10, 10);
    ctx.fillStyle = theme.textMain;
    ctx.fillText(labelB, offsetB + 15, 15);
}

function drawRaysBarChartQuad(rt, drt, pt, ao) {
    const prep = prepBenchChart(chartRaysCanvas);
    if (!prep) return;
    const { ctx, w, h } = prep;
    const theme = getThemeColors();

    const raysTitle = document.getElementById('chart-rays-title');
    const raysSub = document.getElementById('chart-rays-subtitle');
    if (raysTitle) raysTitle.innerText = 'Структура трафика лучей (Primary / Shadow / Secondary & AO)';
    if (raysSub) raysSub.innerText = 'Линейная шкала';

    ctx.clearRect(0, 0, w, h);

    const padLeft = 68;
    const padRight = 20;
    const padTop = 26;
    const padBottom = 34;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const groups = [
        { label: "Primary", vals: [rt.primaryRays, drt.primaryRays, pt.primaryRays, ao.primaryRays] },
        { label: "Shadow / NEE", vals: [rt.shadowRays, drt.shadowRays, pt.shadowRays, ao.shadowRays] },
        { label: "Secondary & AO", vals: [rt.secondaryRays, drt.secondaryRays, pt.secondaryRays, ao.secondaryRays] },
        { label: "Total Rays", vals: [rt.totalRays, drt.totalRays, pt.totalRays, ao.totalRays] }
    ];

    const maxVal = Math.max(10, ...groups.flatMap(g => g.vals));

    ctx.strokeStyle = theme.border;
    ctx.fillStyle = theme.textMuted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';

    const gridSteps = 4;
    for (let i = 0; i <= gridSteps; i++) {
        const ratio = i / gridSteps;
        const y = padTop + plotH - ratio * plotH;
        const val = maxVal * ratio;

        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.stroke();

        const label = val >= 1e6 ? `${(val / 1e6).toFixed(1)}M` : `${Math.round(val / 1000)}k`;
        ctx.fillText(label, padLeft - 8, y + 3);
    }

    const colors = [
        BENCH_ALGORITHMS.rt.hexColor,
        BENCH_ALGORITHMS.drt.hexColor,
        BENCH_ALGORITHMS.pt.hexColor,
        BENCH_ALGORITHMS.ao.hexColor
    ];
    const groupWidth = plotW / groups.length;
    const barW = Math.min(16, groupWidth * 0.18);
    const gap = 3;

    groups.forEach((g, idx) => {
        const cx = padLeft + groupWidth * (idx + 0.5);
        const totalW = barW * 4 + gap * 3;
        const startX = cx - totalW / 2;

        g.vals.forEach((val, bIdx) => {
            const barH = (val / maxVal) * plotH;
            ctx.fillStyle = colors[bIdx];
            ctx.fillRect(startX + bIdx * (barW + gap), padTop + plotH - barH, barW, barH);
        });

        ctx.fillStyle = theme.textMain;
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(g.label, cx, h - 10);
    });

    const legendItems = [
        { color: colors[0], text: 'Whitted RT' },
        { color: colors[1], text: `DRT (${drt.spp})` },
        { color: colors[2], text: `PT (${pt.spp})` },
        { color: colors[3], text: `RTAO (${ao.spp})` }
    ];

    let lx = padLeft;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    legendItems.forEach(item => {
        ctx.fillStyle = item.color;
        ctx.fillRect(lx, 6, 10, 10);
        ctx.fillStyle = theme.textMain;
        ctx.fillText(item.text, lx + 14, 15);
        lx += ctx.measureText(item.text).width + 24;
    });
}

function drawQuadTimeChart(rt, drt, pt, ao) {
    const prep = prepBenchChart(chartConvCanvas);
    if (!prep) return;
    const { ctx, w, h } = prep;
    const theme = getThemeColors();

    const titleEl = document.getElementById('chart-conv-title');
    const subEl = document.getElementById('chart-conv-subtitle');
    if (titleEl) titleEl.innerText = 'Сравнение времени рендера (мс) и скорости (MRays/s)';
    if (subEl) subEl.innerText = `RT (1) vs DRT (${drt.spp}) vs PT (${pt.spp}) vs RTAO (${ao.spp})`;

    ctx.clearRect(0, 0, w, h);

    const padLeft = 128;
    const padRight = 104;
    const padTop = 20;
    const padBottom = 20;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const items = [
        {
            label: 'Whitted RT (1 SPP)',
            ms: Math.max(0.01, rt.renderTimeMs),
            mRays: rt.totalRays / (Math.max(0.01, rt.renderTimeMs) * 1000.0),
            color: BENCH_ALGORITHMS.rt.hexColor
        },
        {
            label: `Distribution RT (${drt.spp})`,
            ms: Math.max(0.01, drt.renderTimeMs),
            mRays: drt.totalRays / (Math.max(0.01, drt.renderTimeMs) * 1000.0),
            color: BENCH_ALGORITHMS.drt.hexColor
        },
        {
            label: `Path Tracing (${pt.spp})`,
            ms: Math.max(0.01, pt.renderTimeMs),
            mRays: pt.totalRays / (Math.max(0.01, pt.renderTimeMs) * 1000.0),
            color: BENCH_ALGORITHMS.pt.hexColor
        },
        {
            label: `RTAO (${ao.spp} SPP)`,
            ms: Math.max(0.01, ao.renderTimeMs),
            mRays: ao.totalRays / (Math.max(0.01, ao.renderTimeMs) * 1000.0),
            color: BENCH_ALGORITHMS.ao.hexColor
        }
    ];

    const maxMs = Math.max(1, ...items.map(it => it.ms));
    const rowH = plotH / items.length;
    const barH = Math.min(22, rowH * 0.54);

    ctx.strokeStyle = theme.border;
    ctx.beginPath();
    ctx.moveTo(padLeft, padTop);
    ctx.lineTo(padLeft, padTop + plotH);
    ctx.stroke();

    items.forEach((it, idx) => {
        const cy = padTop + rowH * (idx + 0.5);
        const bw = Math.max(4, (it.ms / maxMs) * plotW);

        ctx.fillStyle = theme.textMain;
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(it.label, padLeft - 10, cy + 4);

        ctx.fillStyle = it.color;
        ctx.fillRect(padLeft, cy - barH / 2, bw, barH);

        ctx.fillStyle = theme.textMain;
        ctx.font = '10px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${it.ms.toFixed(1)} мс (${it.mRays.toFixed(1)} MR/s)`, padLeft + bw + 8, cy + 4);
    });
}

function drawConvergenceChart(seriesList) {
    const prep = prepBenchChart(chartConvCanvas);
    if (!prep) return;
    const { ctx, w, h } = prep;
    const theme = getThemeColors();

    const titleEl = document.getElementById('chart-conv-title');
    if (titleEl) titleEl.innerText = 'Сходимость Монте-Карло: PSNR (дБ) от числа сэмплов (SPP)';

    ctx.clearRect(0, 0, w, h);

    if (!seriesList || seriesList.length === 0 || seriesList[0].points.length === 0) {
        ctx.fillStyle = theme.textMuted;
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Запустите режим «4. Анализ сходимости», чтобы построить кривую PSNR(SPP)', w / 2, h / 2);
        return;
    }

    const padLeft = 52;
    const padRight = 24;
    const padTop = 26;
    const padBottom = 34;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const minPsnr = 15;
    const maxPsnr = 50;

    ctx.strokeStyle = theme.border;
    ctx.fillStyle = theme.textMuted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';

    for (let p = 20; p <= 50; p += 10) {
        const y = padTop + plotH - ((p - minPsnr) / (maxPsnr - minPsnr)) * plotH;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.stroke();
        ctx.fillText(`${p} dB`, padLeft - 6, y + 3);
    }

    const yThresh = padTop + plotH - ((35 - minPsnr) / (maxPsnr - minPsnr)) * plotH;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#10b981';
    ctx.beginPath();
    ctx.moveTo(padLeft, yThresh);
    ctx.lineTo(w - padRight, yThresh);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#10b981';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Порог 35 дБ', padLeft + 6, yThresh - 5);

    let legendX = padLeft;
    seriesList.forEach(series => {
        const pts = series.points;
        const count = pts.length;
        if (count === 0) return;

        ctx.strokeStyle = series.algo.hexColor;
        ctx.lineWidth = 2.5;
        ctx.beginPath();

        pts.forEach((pt, idx) => {
            const x = count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;
            const clampedPsnr = Math.min(maxPsnr, Math.max(minPsnr, pt.psnr));
            const y = padTop + plotH - ((clampedPsnr - minPsnr) / (maxPsnr - minPsnr)) * plotH;

            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        pts.forEach((pt, idx) => {
            const x = count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;
            const clampedPsnr = Math.min(maxPsnr, Math.max(minPsnr, pt.psnr));
            const y = padTop + plotH - ((clampedPsnr - minPsnr) / (maxPsnr - minPsnr)) * plotH;

            ctx.fillStyle = series.algo.hexColor;
            ctx.beginPath();
            ctx.arc(x, y, 4, 0, Math.PI * 2);
            ctx.fill();

            if (series === seriesList[0]) {
                ctx.fillStyle = theme.textMain;
                ctx.font = '10px monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${pt.spp}`, x, h - 10);
            }
        });

        ctx.font = '11px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = series.algo.hexColor;
        ctx.fillRect(legendX, 6, 10, 10);
        ctx.fillStyle = theme.textMain;
        ctx.fillText(series.algo.shortName, legendX + 14, 15);
        legendX += ctx.measureText(series.algo.shortName).width + 32;
    });
}

function clampProgress(val) {
    return Math.min(99, Math.max(0, val));
}

async function runEngineWithBudget(tracer, algo, mode, goalSpp, budgetMs, scene, bg, spheresVector, meshesVector, lightsVector, width, height, targetCtx, progressStart, progressSpan, labelPrefix, liveDraw) {
    if (!algo.stochastic) {
        setProgress(progressStart + progressSpan * 0.4, `${labelPrefix}${algo.shortName}...`);
        await nextFrame();
        executeTracerStep(tracer, algo.key, 1, scene.fov, bg, spheresVector, meshesVector, lightsVector);
        const metrics = tracer.getLastMetrics();
        const rgba = readTracerRgbaCopy(tracer, width, height);
        if (liveDraw && targetCtx) putRgbaToCanvas(targetCtx, rgba, width, height);
        setProgress(progressStart + progressSpan, `${labelPrefix}${algo.shortName} завершён`);
        return { metrics, rgba };
    }

    prepareStochasticTracer(tracer, algo.key, 42);

    if (mode === 'standard') {
        const batch = 4;
        while (tracer.getAccumulatedSamples() < goalSpp && !cancelRequested) {
            const rem = goalSpp - tracer.getAccumulatedSamples();
            const stepSpp = Math.min(rem, batch);

            executeTracerStep(tracer, algo.key, stepSpp, scene.fov, bg, spheresVector, meshesVector, lightsVector);
            const cur = tracer.getAccumulatedSamples();
            setProgress(
                progressStart + (cur / goalSpp) * progressSpan,
                `${labelPrefix}${algo.shortName}: ${cur} / ${goalSpp} SPP`
            );

            if (liveDraw && targetCtx) {
                const liveRgba = readTracerRgbaCopy(tracer, width, height);
                putRgbaToCanvas(targetCtx, liveRgba, width, height);
            }
            await nextFrame();
        }
    } else {
        let elapsedBudget = 0;
        do {
            executeTracerStep(tracer, algo.key, 1, scene.fov, bg, spheresVector, meshesVector, lightsVector);
            const m = tracer.getLastMetrics();
            elapsedBudget = m.renderTimeMs;

            if (liveDraw && targetCtx) {
                const liveRgba = readTracerRgbaCopy(tracer, width, height);
                putRgbaToCanvas(targetCtx, liveRgba, width, height);
            }
            setProgress(
                clampProgress(progressStart + Math.min(0.95, elapsedBudget / Math.max(1, budgetMs)) * progressSpan),
                `${labelPrefix}${algo.shortName}: ${elapsedBudget.toFixed(1)} / ${budgetMs.toFixed(1)} мс`
            );
            await nextFrame();
        } while (elapsedBudget < budgetMs && !cancelRequested);
    }

    const metrics = tracer.getLastMetrics();
    const rgba = readTracerRgbaCopy(tracer, width, height);
    return { metrics, rgba };
}

async function runQuadSweep() {
    const res = BENCH_RESOLUTIONS[resSelect.value] || BENCH_RESOLUTIONS["640x360"];
    ensureTracers(res.width, res.height, 'rt', 'drt', 'pt', 'ao');

    const { spheresVector, meshesVector, lightsVector, scene } = buildSceneVectors(sceneSelect.value);
    const bg = hexToVec3f(scene.bgColor);
    const goalSpp = parseInt(sppSlider.value, 10) || 32;

    const envState = window.TextureManager?.getEnvironmentState();
    const envAbCheck = document.getElementById('bench-env-ab');
    const measureEnvAb = Boolean(envState && envState.enabled && envAbCheck && envAbCheck.checked);

    const runQuadSequence = async (startPct, spanPct, prefix, liveDraw) => {
        const sRt = spanPct * 0.10;
        const sDrt = spanPct * 0.30;
        const sPt = spanPct * 0.30;
        const sAo = spanPct - sRt - sDrt - sPt;

        const rRt = await runEngineWithBudget(
            benchTracerA, BENCH_ALGORITHMS.rt, 'standard', 1, 0,
            scene, bg, spheresVector, meshesVector, lightsVector,
            res.width, res.height, ctxA, startPct, sRt, prefix, liveDraw
        );
        if (cancelRequested) return null;

        const rDrt = await runEngineWithBudget(
            benchTracerB, BENCH_ALGORITHMS.drt, 'standard', goalSpp, 0,
            scene, bg, spheresVector, meshesVector, lightsVector,
            res.width, res.height, ctxB, startPct + sRt, sDrt, prefix, liveDraw
        );
        if (cancelRequested) return null;

        const rPt = await runEngineWithBudget(
            benchTracerC, BENCH_ALGORITHMS.pt, 'standard', goalSpp, 0,
            scene, bg, spheresVector, meshesVector, lightsVector,
            res.width, res.height, ctxDiff, startPct + sRt + sDrt, sPt, prefix, liveDraw
        );
        if (cancelRequested) return null;

        const rAo = await runEngineWithBudget(
            benchTracerD, BENCH_ALGORITHMS.ao, 'standard', goalSpp, 0,
            scene, bg, spheresVector, meshesVector, lightsVector,
            res.width, res.height, ctxD, startPct + sRt + sDrt + sPt, sAo, prefix, liveDraw
        );
        if (cancelRequested) return null;

        return { rRt, rDrt, rPt, rAo };
    };

    try {
        let solidQuad = null;

        if (measureEnvAb) {
            setProgress(4, 'Базовый запуск 4-в-1 (сплошной фон)...');
            benchTracerA.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            benchTracerB.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            benchTracerC.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            benchTracerD.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            await nextFrame();

            solidQuad = await runQuadSequence(4, 44, '[Solid] ', false);
            if (cancelRequested || !solidQuad) return;

            benchTracerA.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
            benchTracerB.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
            benchTracerC.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
            benchTracerD.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
        }

        const startPct = measureEnvAb ? 50 : 6;
        const spanPct = measureEnvAb ? 48 : 92;

        const mainQuad = await runQuadSequence(startPct, spanPct, measureEnvAb ? '[IBL] ' : '', true);
        if (cancelRequested || !mainQuad) return;

        putRgbaToCanvas(ctxA, mainQuad.rRt.rgba, res.width, res.height);
        putRgbaToCanvas(ctxB, mainQuad.rDrt.rgba, res.width, res.height);
        putRgbaToCanvas(ctxDiff, mainQuad.rPt.rgba, res.width, res.height);
        putRgbaToCanvas(ctxD, mainQuad.rAo.rgba, res.width, res.height);

        const cmpDrtVsRt = computeImageComparison(mainQuad.rRt.rgba, mainQuad.rDrt.rgba, res.width, res.height, false);
        const cmpPtVsRt = computeImageComparison(mainQuad.rRt.rgba, mainQuad.rPt.rgba, res.width, res.height, false);
        const cmpAoVsRt = computeImageComparison(mainQuad.rRt.rgba, mainQuad.rAo.rgba, res.width, res.height, false);

        let envImpact = null;
        if (solidQuad) {
            const rtDeltaMs = mainQuad.rRt.metrics.renderTimeMs - solidQuad.rRt.metrics.renderTimeMs;
            const rtDeltaPct = (rtDeltaMs / Math.max(0.01, solidQuad.rRt.metrics.renderTimeMs)) * 100.0;
            const drtDeltaMs = mainQuad.rDrt.metrics.renderTimeMs - solidQuad.rDrt.metrics.renderTimeMs;
            const drtDeltaPct = (drtDeltaMs / Math.max(0.01, solidQuad.rDrt.metrics.renderTimeMs)) * 100.0;
            const ptDeltaMs = mainQuad.rPt.metrics.renderTimeMs - solidQuad.rPt.metrics.renderTimeMs;
            const ptDeltaPct = (ptDeltaMs / Math.max(0.01, solidQuad.rPt.metrics.renderTimeMs)) * 100.0;
            const aoDeltaMs = mainQuad.rAo.metrics.renderTimeMs - solidQuad.rAo.metrics.renderTimeMs;
            const aoDeltaPct = (aoDeltaMs / Math.max(0.01, solidQuad.rAo.metrics.renderTimeMs)) * 100.0;

            const envEnergyCmp = computeImageComparison(solidQuad.rPt.rgba, mainQuad.rPt.rgba, res.width, res.height, false);
            envImpact = {
                rtDeltaMs,
                rtDeltaPct,
                drtDeltaMs,
                drtDeltaPct,
                ptDeltaMs,
                ptDeltaPct,
                aoDeltaMs,
                aoDeltaPct,
                ptEnergyGainPct: envEnergyCmp.globalEnergyDiffPct
            };
        }

        lastRunMode = 'quad';
        lastQuadData = {
            rt: mainQuad.rRt.metrics,
            drt: mainQuad.rDrt.metrics,
            pt: mainQuad.rPt.metrics,
            ao: mainQuad.rAo.metrics,
            cmpDrtVsRt,
            cmpPtVsRt,
            cmpAoVsRt,
            envImpact
        };

        updateQuadSummaryUI(lastQuadData);
        updateSceneSummary();
        setProgress(100, 'Сводный запуск 4-в-1 завершён');
    } finally {
        spheresVector.delete();
        meshesVector.delete();
        lightsVector.delete();
    }
}

async function runSinglePassPair(mode, algoA, algoB, scene, bg, spheresVector, meshesVector, lightsVector, width, height, progressOffset = 0, progressSpan = 100, labelPrefix = '', liveDraw = true) {
    const goalSpp = parseInt(sppSlider.value, 10) || 32;
    const budgetChoice = timeBudgetSelect.value;

    const spanA = algoA.stochastic ? progressSpan * 0.48 : progressSpan * 0.14;
    const spanB = progressSpan - spanA;

    const fixedBudgetMs = budgetChoice === 'auto' ? 0 : parseFloat(budgetChoice);
    const runA = await runEngineWithBudget(
        benchTracerA, algoA, mode === 'equal_time' && algoA.stochastic && fixedBudgetMs > 0 ? 'equal_time' : 'standard',
        mode === 'equal_time' && algoA.stochastic && budgetChoice === 'auto' ? Math.min(goalSpp, 16) : goalSpp,
        fixedBudgetMs,
        scene, bg, spheresVector, meshesVector, lightsVector,
        width, height, ctxA, progressOffset, spanA, labelPrefix, liveDraw
    );

    const budgetForB = budgetChoice === 'auto' ? runA.metrics.renderTimeMs : parseFloat(budgetChoice);
    const runB = await runEngineWithBudget(
        benchTracerB, algoB, mode,
        goalSpp,
        budgetForB,
        scene, bg, spheresVector, meshesVector, lightsVector,
        width, height, ctxB, progressOffset + spanA, spanB, labelPrefix, liveDraw
    );

    return {
        metricsA: runA.metrics,
        rgbaA: runA.rgba,
        metricsB: runB.metrics,
        rgbaB: runB.rgba
    };
}

async function runStandardOrEqualTime(mode) {
    const res = BENCH_RESOLUTIONS[resSelect.value] || BENCH_RESOLUTIONS["640x360"];
    const { algoA, algoB } = getSelectedAlgos();
    ensureTracers(res.width, res.height, algoA.key, algoB.key, null, null);

    const { spheresVector, meshesVector, lightsVector, scene } = buildSceneVectors(sceneSelect.value);
    const bg = hexToVec3f(scene.bgColor);
    lastEnvImpact = null;

    const envState = window.TextureManager?.getEnvironmentState();
    const envAbCheck = document.getElementById('bench-env-ab');
    const measureEnvAb = Boolean(envState && envState.enabled && envAbCheck && envAbCheck.checked);

    try {
        let solidRun = null;

        if (measureEnvAb) {
            setProgress(5, 'Базовый запуск (сплошной фон)...');
            benchTracerA.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            benchTracerB.setEnvironmentParams(false, envState.intensity, envState.rotationDeg);
            await nextFrame();

            solidRun = await runSinglePassPair(
                mode, algoA, algoB, scene, bg, spheresVector, meshesVector, lightsVector,
                res.width, res.height, 5, 42, '[Solid] ', false
            );

            benchTracerA.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
            benchTracerB.setEnvironmentParams(true, envState.intensity, envState.rotationDeg);
        }

        const startPct = measureEnvAb ? 50 : 8;
        const spanPct = measureEnvAb ? 48 : 90;

        const mainRun = await runSinglePassPair(
            mode, algoA, algoB, scene, bg, spheresVector, meshesVector, lightsVector,
            res.width, res.height, startPct, spanPct, measureEnvAb ? '[IBL] ' : '', true
        );

        putRgbaToCanvas(ctxA, mainRun.rgbaA, res.width, res.height);
        putRgbaToCanvas(ctxB, mainRun.rgbaB, res.width, res.height);

        const quality = computeImageComparison(mainRun.rgbaA, mainRun.rgbaB, res.width, res.height, true);
        if (quality.diffRgba) {
            putRgbaToCanvas(ctxDiff, quality.diffRgba, res.width, res.height);
        }

        if (solidRun && !cancelRequested) {
            const deltaMsA = mainRun.metricsA.renderTimeMs - solidRun.metricsA.renderTimeMs;
            const deltaPctA = (deltaMsA / Math.max(0.01, solidRun.metricsA.renderTimeMs)) * 100.0;
            const deltaMsB = mainRun.metricsB.renderTimeMs - solidRun.metricsB.renderTimeMs;
            const deltaPctB = (deltaMsB / Math.max(0.01, solidRun.metricsB.renderTimeMs)) * 100.0;

            const mRaysSolidB = solidRun.metricsB.totalRays / (Math.max(0.01, solidRun.metricsB.renderTimeMs) * 1000.0);
            const mRaysIblB = mainRun.metricsB.totalRays / (Math.max(0.01, mainRun.metricsB.renderTimeMs) * 1000.0);
            const throughputPctB = ((mRaysIblB - mRaysSolidB) / Math.max(0.001, mRaysSolidB)) * 100.0;

            const envEnergyCmp = computeImageComparison(solidRun.rgbaB, mainRun.rgbaB, res.width, res.height, false);
            lastEnvImpact = {
                deltaMsA,
                deltaPctA,
                deltaMsB,
                deltaPctB,
                throughputPctB,
                energyGainPctB: envEnergyCmp.globalEnergyDiffPct
            };
        }

        lastRunMode = mode;
        lastMetricsA = mainRun.metricsA;
        lastMetricsB = mainRun.metricsB;
        lastAlgoA = algoA;
        lastAlgoB = algoB;
        lastQualityStats = quality;

        updateSummaryUI(mainRun.metricsA, mainRun.metricsB, algoA, algoB, quality, false);
        updateSceneSummary();
        setProgress(100, 'Завершено');
    } finally {
        spheresVector.delete();
        meshesVector.delete();
        lightsVector.delete();
    }
}

async function computeGroundTruthRgba(tracer, algo, gtSpp, scene, bg, spheresVector, meshesVector, lightsVector, width, height, progressStart, progressSpan) {
    prepareStochasticTracer(tracer, algo.key, 9999);
    while (tracer.getAccumulatedSamples() < gtSpp && !cancelRequested) {
        const rem = gtSpp - tracer.getAccumulatedSamples();
        const step = Math.min(rem, 16);
        executeTracerStep(tracer, algo.key, step, scene.fov, bg, spheresVector, meshesVector, lightsVector);
        const cur = tracer.getAccumulatedSamples();
        setProgress(
            progressStart + (cur / gtSpp) * progressSpan,
            `Эталон GT ${algo.shortName} (${cur}/${gtSpp} SPP)`
        );
        await nextFrame();
    }
    return readTracerRgbaCopy(tracer, width, height);
}

async function runConvergenceSweep() {
    const res = BENCH_RESOLUTIONS[resSelect.value] || BENCH_RESOLUTIONS["640x360"];
    const { algoA, algoB } = getSelectedAlgos();
    ensureTracers(res.width, res.height, algoA.key, algoB.key, null, null);

    const { spheresVector, meshesVector, lightsVector, scene } = buildSceneVectors(sceneSelect.value);
    const bg = hexToVec3f(scene.bgColor);
    const gtSpp = parseInt(gtSppSelect.value, 10) || 512;
    lastEnvImpact = null;

    const sweepA = algoA.stochastic;
    const sweepB = algoB.stochastic || (!algoA.stochastic && !algoB.stochastic);

    try {
        let fixedRgbaA = null;
        let fixedMetricsA = null;
        let fixedRgbaB = null;
        let fixedMetricsB = null;

        if (!sweepA) {
            setProgress(4, `Базовый запуск ${algoA.shortName}...`);
            await nextFrame();
            executeTracerStep(benchTracerA, algoA.key, 1, scene.fov, bg, spheresVector, meshesVector, lightsVector);
            fixedMetricsA = benchTracerA.getLastMetrics();
            fixedRgbaA = readTracerRgbaCopy(benchTracerA, res.width, res.height);
            putRgbaToCanvas(ctxA, fixedRgbaA, res.width, res.height);
        }

        if (!sweepB) {
            setProgress(6, `Базовый запуск ${algoB.shortName}...`);
            await nextFrame();
            executeTracerStep(benchTracerB, algoB.key, 1, scene.fov, bg, spheresVector, meshesVector, lightsVector);
            fixedMetricsB = benchTracerB.getLastMetrics();
            fixedRgbaB = readTracerRgbaCopy(benchTracerB, res.width, res.height);
            putRgbaToCanvas(ctxB, fixedRgbaB, res.width, res.height);
        }

        let gtRgbaA = null;
        let gtRgbaB = null;

        if (sweepA && sweepB) {
            gtRgbaA = await computeGroundTruthRgba(benchTracerA, algoA, gtSpp, scene, bg, spheresVector, meshesVector, lightsVector, res.width, res.height, 6, 24);
            if (cancelRequested) return;
            gtRgbaB = await computeGroundTruthRgba(benchTracerB, algoB, gtSpp, scene, bg, spheresVector, meshesVector, lightsVector, res.width, res.height, 30, 24);
            if (cancelRequested) return;
        } else if (sweepA) {
            gtRgbaA = await computeGroundTruthRgba(benchTracerA, algoA, gtSpp, scene, bg, spheresVector, meshesVector, lightsVector, res.width, res.height, 8, 46);
            if (cancelRequested) return;
        } else if (sweepB) {
            gtRgbaB = await computeGroundTruthRgba(benchTracerB, algoB, gtSpp, scene, bg, spheresVector, meshesVector, lightsVector, res.width, res.height, 8, 46);
            if (cancelRequested) return;
        }

        convergenceSeries = [];
        if (sweepA) {
            prepareStochasticTracer(benchTracerA, algoA.key, 42);
            convergenceSeries.push({ algo: algoA, points: [] });
        }
        if (sweepB) {
            prepareStochasticTracer(benchTracerB, algoB.key, 42);
            convergenceSeries.push({ algo: algoB, points: [] });
        }

        for (let i = 0; i < CONVERGENCE_CHECKPOINTS.length; i++) {
            if (cancelRequested) break;
            const targetCheckpoint = CONVERGENCE_CHECKPOINTS[i];
            const isLast = i === CONVERGENCE_CHECKPOINTS.length - 1;

            let curMetricsA = fixedMetricsA;
            let curRgbaA = fixedRgbaA;
            let curMetricsB = fixedMetricsB;
            let curRgbaB = fixedRgbaB;

            if (sweepA) {
                const deltaSpp = targetCheckpoint - benchTracerA.getAccumulatedSamples();
                if (deltaSpp > 0) {
                    executeTracerStep(benchTracerA, algoA.key, deltaSpp, scene.fov, bg, spheresVector, meshesVector, lightsVector);
                }
                curMetricsA = benchTracerA.getLastMetrics();
                curRgbaA = readTracerRgbaCopy(benchTracerA, res.width, res.height);
                putRgbaToCanvas(ctxA, curRgbaA, res.width, res.height);

                const qGtA = computeImageComparison(gtRgbaA, curRgbaA, res.width, res.height, false);
                const seriesA = convergenceSeries.find(s => s.algo.key === algoA.key);
                seriesA?.points.push({
                    spp: curMetricsA.spp,
                    renderTimeMs: curMetricsA.renderTimeMs,
                    totalRays: curMetricsA.totalRays,
                    intersectionTests: curMetricsA.intersectionTests,
                    mRaysPerSec: curMetricsA.totalRays / (Math.max(0.01, curMetricsA.renderTimeMs) * 1000.0),
                    rmse: qGtA.rmse,
                    psnr: qGtA.psnr
                });
            }

            if (sweepB) {
                const deltaSpp = targetCheckpoint - benchTracerB.getAccumulatedSamples();
                if (deltaSpp > 0) {
                    executeTracerStep(benchTracerB, algoB.key, deltaSpp, scene.fov, bg, spheresVector, meshesVector, lightsVector);
                }
                curMetricsB = benchTracerB.getLastMetrics();
                curRgbaB = readTracerRgbaCopy(benchTracerB, res.width, res.height);
                putRgbaToCanvas(ctxB, curRgbaB, res.width, res.height);

                const qGtB = computeImageComparison(gtRgbaB, curRgbaB, res.width, res.height, false);
                const seriesB = convergenceSeries.find(s => s.algo.key === algoB.key);
                seriesB?.points.push({
                    spp: curMetricsB.spp,
                    renderTimeMs: curMetricsB.renderTimeMs,
                    totalRays: curMetricsB.totalRays,
                    intersectionTests: curMetricsB.intersectionTests,
                    mRaysPerSec: curMetricsB.totalRays / (Math.max(0.01, curMetricsB.renderTimeMs) * 1000.0),
                    rmse: qGtB.rmse,
                    psnr: qGtB.psnr
                });
            }

            const qPair = computeImageComparison(curRgbaA, curRgbaB, res.width, res.height, isLast);
            if (qPair.diffRgba) {
                putRgbaToCanvas(ctxDiff, qPair.diffRgba, res.width, res.height);
            }

            const primarySeries = convergenceSeries[convergenceSeries.length - 1];
            const latestPt = primarySeries.points[primarySeries.points.length - 1];

            lastRunMode = 'convergence';
            lastMetricsA = curMetricsA;
            lastMetricsB = curMetricsB;
            lastAlgoA = algoA;
            lastAlgoB = algoB;
            lastQualityStats = {
                rmse: latestPt.rmse,
                psnr: latestPt.psnr,
                globalEnergyDiffPct: qPair.globalEnergyDiffPct
            };

            updateSummaryUI(curMetricsA, curMetricsB, algoA, algoB, lastQualityStats, true);
            drawConvergenceChart(convergenceSeries);

            const pct = 55 + ((i + 1) / CONVERGENCE_CHECKPOINTS.length) * 45;
            setProgress(pct, `Точка ${targetCheckpoint} SPP (PSNR: ${latestPt.psnr.toFixed(1)} дБ)`);
            await nextFrame();
        }

        const labelNames = convergenceSeries.map(s => s.algo.shortName).join(' & ');
        document.getElementById('chart-conv-subtitle').innerText = `Эталон: ${labelNames} (${gtSpp} SPP) | ${res.width}×${res.height}`;
        updateSceneSummary();
        setProgress(100, 'Анализ сходимости завершён');
    } finally {
        spheresVector.delete();
        meshesVector.delete();
        lightsVector.delete();
    }
}

async function startBenchmark() {
    if (isRunning || !Module) return;
    cancelRequested = false;
    setRunningState(true);

    try {
        const mode = modeSelect.value;
        if (mode === 'quad') {
            await runQuadSweep();
        } else if (mode === 'convergence') {
            await runConvergenceSweep();
        } else if (mode === 'scaling' || mode === 'simd_compare' || mode === 'denoise_qmc' || mode === 'batch_suite') {
            const res = BENCH_RESOLUTIONS[resSelect.value] || BENCH_RESOLUTIONS['640x360'];
            const scene = BENCH_SCENES[sceneSelect.value];
            activeWidth = res.width;
            activeHeight = res.height;
            [canvasA, canvasB, canvasDiff].forEach((c) => {
                if (c) { c.width = res.width; c.height = res.height; }
            });
            lastRunMode = mode;
            const perfHelpers = {
                scene,
                width: res.width,
                height: res.height,
                targetSpp: parseInt(sppSlider.value, 10) || 8,
                gtSpp: parseInt(gtSppSelect?.value, 10) || 128,
                useBvh: isBvhEnabled(),
                drtLens: getDrtLensParams(),
                aoParams: getRtaoParams(),
                ctxA, ctxB, ctxDiff,
                putRgbaToCanvas,
                setProgress,
                hexToVec3f,
                buildSceneVectors,
                isCancelled: () => cancelRequested
            };
            if (mode === 'scaling') {
                await window.BenchPerf?.runThreadScalingSweep(perfHelpers);
            } else if (mode === 'simd_compare') {
                await window.BenchPerf?.runSimdComparisonSweep(perfHelpers);
            } else if (mode === 'denoise_qmc') {
                await window.BenchPerf?.runDenoiseQmcBenchmark(perfHelpers);
            } else {
                await window.BenchPerf?.runBatchSuite(perfHelpers);
            }
            window.BenchAnalytics?.attachKpiTooltips();
        } else {
            await runStandardOrEqualTime(mode);
        }
        benchPractice?.evaluate(true);
    } catch (err) {
        console.error(err);
        window.Toast?.error('Ошибка бенчмарка', 'Не удалось завершить расчёт');
    } finally {
        setRunningState(false);
    }
}

function formatMetricCsvLine(algoName, m, aabb) {
    const ms = Math.max(0.01, m.renderTimeMs);
    return `${algoName};${m.spp};${ms.toFixed(2)};${(1000 / ms).toFixed(2)};${m.primaryRays};${m.shadowRays};${m.secondaryRays};${m.totalRays};${m.envLookups || 0};${Math.round(m.intersectionTests)};${(m.totalRays / (ms * 1000)).toFixed(2)};${aabb ? aabb.aabbTests : 0};${aabb ? aabb.triangleTests : 0};${aabb ? aabb.cullPct.toFixed(1) : 0}`;
}

function exportBenchmarkCsv() {
    const sceneName = BENCH_SCENES[sceneSelect.value]?.name || sceneSelect.value;
    const scene = BENCH_SCENES[sceneSelect.value];
    const accelLabel = isBvhEnabled() ? 'BVH (Binned SAH)' : 'Без BVH (Линейный перебор)';
    const envState = window.TextureManager?.getEnvironmentState();
    const envLabel = envState && envState.mode !== 'color'
        ? `${envState.label} (поворот ${envState.rotationDeg}°, яркость ${envState.intensity.toFixed(1)})`
        : 'Сплошной цвет';
    const { aperture, focalDistance } = getDrtLensParams();
    const ao = getRtaoParams();
    const aoMeta = `R_max=${ao.maxDistance.toFixed(1)};AO_лучей=${ao.aoRaysPerHit};Выборка=${ao.samplingMode === 0 ? 'Cosine' : 'Uniform'};Falloff=${ao.falloffPower.toFixed(1)}`;

    if ((lastRunMode === 'scaling' || lastRunMode === 'simd_compare' || lastRunMode === 'denoise_qmc' || lastRunMode === 'batch_suite') && window.BenchPerf) {
        if (window.BenchPerf.exportLastCsv(sceneName, activeWidth, activeHeight)) return;
    }

    if (lastRunMode === 'quad' && lastQuadData) {
        const { rt, drt, pt, ao: aoMetrics, cmpDrtVsRt, cmpPtVsRt, cmpAoVsRt, envImpact } = lastQuadData;
        const aabbRt = computeAabbStats(rt, scene);
        const aabbDrt = computeAabbStats(drt, scene);
        const aabbPt = computeAabbStats(pt, scene);
        const aabbAo = computeAabbStats(aoMetrics, scene);

        const lines = [
            `Сцена;${sceneName};Разрешение;${activeWidth}x${activeHeight};Ускорение мешей;${accelLabel};Окружение;${envLabel};Диафрагма DRT;${aperture.toFixed(2)};Фокус DRT;${focalDistance.toFixed(1)};RTAO;${aoMeta}`,
            '',
            'Алгоритм;SPP;Время (мс);FPS;Primary лучи;Shadow лучи;Secondary/AO лучи;Всего лучей;IBL выборки;Проверок пересечения;MRays/s;AABB тесты;Треугольные тесты;Отсечено AABB (%)',
            formatMetricCsvLine('Whitted Ray Tracing', rt, aabbRt),
            formatMetricCsvLine('Distribution Ray Tracing', drt, aabbDrt),
            formatMetricCsvLine('Path Tracing', pt, aabbPt),
            formatMetricCsvLine('Ray-Traced Ambient Occlusion', aoMetrics, aabbAo),
            '',
            'Фотометрическое сравнение с базовым Whitted RT',
            'Сравниваемый алгоритм;Разница энергии ΔE (%);RMSE к RT;PSNR к RT (дБ);SSIM к RT',
            `Distribution Ray Tracing;${cmpDrtVsRt.globalEnergyDiffPct.toFixed(2)};${cmpDrtVsRt.rmse.toFixed(5)};${cmpDrtVsRt.psnr.toFixed(2)};${(cmpDrtVsRt.ssim ?? 1).toFixed(4)}`,
            `Path Tracing;${cmpPtVsRt.globalEnergyDiffPct.toFixed(2)};${cmpPtVsRt.rmse.toFixed(5)};${cmpPtVsRt.psnr.toFixed(2)};${(cmpPtVsRt.ssim ?? 1).toFixed(4)}`,
            `Ray-Traced Ambient Occlusion;${cmpAoVsRt.globalEnergyDiffPct.toFixed(2)};${cmpAoVsRt.rmse.toFixed(5)};${cmpAoVsRt.psnr.toFixed(2)};${(cmpAoVsRt.ssim ?? 1).toFixed(4)}`
        ];

        if (envImpact) {
            lines.push(
                '',
                'Влияние карты окружения IBL (ΔT к сплошному фону)',
                'ΔT RT (мс);ΔT RT (%);ΔT DRT (мс);ΔT DRT (%);ΔT PT (мс);ΔT PT (%);ΔT RTAO (мс);ΔT RTAO (%);Световой вклад IBL PT ΔE (%)',
                `${envImpact.rtDeltaMs.toFixed(2)};${envImpact.rtDeltaPct.toFixed(2)};${envImpact.drtDeltaMs.toFixed(2)};${envImpact.drtDeltaPct.toFixed(2)};${envImpact.ptDeltaMs.toFixed(2)};${envImpact.ptDeltaPct.toFixed(2)};${envImpact.aoDeltaMs.toFixed(2)};${envImpact.aoDeltaPct.toFixed(2)};${envImpact.ptEnergyGainPct.toFixed(2)}`
            );
        }

        const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `benchmark_4in1_${sceneSelect.value}_${activeWidth}x${activeHeight}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        window.Toast?.success('CSV-отчёт 4-в-1 выгружен');
        return;
    }

    if (!lastMetricsA || !lastMetricsB) {
        window.Toast?.warning('Нет данных', 'Сначала запустите хотя бы один тест');
        return;
    }

    const aabbA = computeAabbStats(lastMetricsA, scene);
    const aabbB = computeAabbStats(lastMetricsB, scene);
    const usesDrt = lastAlgoA.key === 'drt' || lastAlgoB.key === 'drt';
    const usesAo = lastAlgoA.key === 'ao' || lastAlgoB.key === 'ao';
    const drtHeader = usesDrt ? `;Диафрагма DRT;${aperture.toFixed(2)};Фокус DRT;${focalDistance.toFixed(1)}` : '';
    const aoHeader = usesAo ? `;RTAO;${aoMeta}` : '';

    const lines = [
        `Сцена;${sceneName};Разрешение;${activeWidth}x${activeHeight};Ускорение мешей;${accelLabel};Окружение;${envLabel}${drtHeader}${aoHeader}`,
        '',
        'Алгоритм;SPP;Время (мс);FPS;Primary лучи;Shadow лучи;Secondary/AO лучи;Всего лучей;IBL выборки;Проверок пересечения;MRays/s;AABB тесты;Треугольные тесты;Отсечено AABB (%)',
        formatMetricCsvLine(lastAlgoA.name, lastMetricsA, aabbA),
        formatMetricCsvLine(lastAlgoB.name, lastMetricsB, aabbB)
    ];

    if (lastEnvImpact) {
        lines.push(
            '',
            'Влияние карты окружения IBL (сравнение со сплошным фоном)',
            `Накладные расходы ${lastAlgoA.shortName} (мс);Накладные расходы ${lastAlgoA.shortName} (%);Накладные расходы ${lastAlgoB.shortName} (мс);Накладные расходы ${lastAlgoB.shortName} (%);Изменение MRays/s ${lastAlgoB.shortName} (%);Световой вклад IBL ΔE (%)`,
            `${lastEnvImpact.deltaMsA.toFixed(2)};${lastEnvImpact.deltaPctA.toFixed(2)};${lastEnvImpact.deltaMsB.toFixed(2)};${lastEnvImpact.deltaPctB.toFixed(2)};${lastEnvImpact.throughputPctB.toFixed(2)};${lastEnvImpact.energyGainPctB.toFixed(2)}`
        );
    }

    if (convergenceSeries.length > 0) {
        convergenceSeries.forEach(series => {
            if (series.points.length === 0) return;
            lines.push('', `Кривая сходимости (${series.algo.name} vs Ground Truth)`);
            lines.push('SPP;Время (мс);Всего лучей;Проверок пересечения;MRays/s;RMSE;PSNR (дБ)');
            series.points.forEach(row => {
                lines.push(
                    `${row.spp};${row.renderTimeMs.toFixed(2)};${row.totalRays};${Math.round(row.intersectionTests)};${row.mRaysPerSec.toFixed(2)};${row.rmse.toFixed(5)};${row.psnr.toFixed(2)}`
                );
            });
        });
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `benchmark_${lastAlgoA.key}_vs_${lastAlgoB.key}_${sceneSelect.value}_${activeWidth}x${activeHeight}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    window.Toast?.success('CSV-отчёт выгружен');
}

function updateSceneSummary() {
    const scene = BENCH_SCENES[sceneSelect.value];
    if (!scene) return;
    const spheresCount = scene.objects.filter(o => o.type === 'sphere').length;
    const meshes = scene.objects.filter(o => o.type === 'mesh');
    const trianglesCount = meshes.reduce((acc, m) => {
        const geom = m.geometry || MeshLibrary.getGeometry(m.meshKey);
        return acc + (geom ? geom.triangleCount : 0);
    }, 0);
    const bvhNodesTotal = meshes.reduce((acc, m) => acc + (m._bvhNodeCount || 0), 0);
    const lightsCount = scene.objects.filter(o => o.type === 'light').length;
    const texturedCount = scene.objects.filter(o => (Number(o.textureType) || 0) > 0).length;

    const bvhGroup = document.getElementById('group-bvh-mode');
    if (bvhGroup) {
        bvhGroup.classList.toggle('opacity-50', meshes.length === 0);
    }

    const texTag = texturedCount > 0 ? ` | Текстур: ${texturedCount}` : '';
    const envState = window.TextureManager?.getEnvironmentState();
    const envTag = envState && envState.mode !== 'color' ? ' | IBL 360°' : '';

    if (meshes.length > 0) {
        const accelTag = isBvhEnabled()
            ? (bvhNodesTotal > 0 ? `BVH: ${bvhNodesTotal} узлов` : 'BVH (SAH)')
            : 'Без BVH';
        sceneSummary.innerText = `Сфер: ${spheresCount} | Мешей: ${meshes.length} (${trianglesCount} Δ) | ${accelTag} | Света: ${lightsCount}${texTag}${envTag}`;
    } else {
        sceneSummary.innerText = `Сфер: ${spheresCount} | Источников: ${lightsCount} | FOV: ${scene.fov}${texTag}${envTag}`;
    }
}

function syncSceneParamsControls(sceneKey) {
    const scene = BENCH_SCENES[sceneKey];
    if (!scene) return;
    if (apertureSlider && scene.aperture !== undefined) {
        apertureSlider.value = scene.aperture.toFixed(2);
        if (apertureLabel) apertureLabel.innerText = scene.aperture.toFixed(2);
    }
    if (focusSlider && scene.focalDistance !== undefined) {
        focusSlider.value = scene.focalDistance.toFixed(1);
        if (focusLabel) focusLabel.innerText = scene.focalDistance.toFixed(1);
    }
    if (aoDistSlider && scene.aoMaxDistance !== undefined) {
        aoDistSlider.value = scene.aoMaxDistance.toFixed(1);
        if (aoDistLabel) aoDistLabel.innerText = scene.aoMaxDistance.toFixed(1);
    }
}

function syncEnvironmentSelectWithScene(sceneKey) {
    const bgModeSelect = document.getElementById('bench-bg-mode');
    const bgEnvGroup = document.getElementById('bench-env-group');
    const envPreviewImg = document.getElementById('bench-env-preview-img');
    const envPreviewLabel = document.getElementById('bench-env-preview-label');
    if (!bgModeSelect || !window.TextureManager) return;

    const currentState = window.TextureManager.getEnvironmentState();
    if (currentState.mode === 'custom') return;

    const scene = BENCH_SCENES[sceneKey];
    if (scene && scene.envPreset) {
        window.TextureManager.setPresetEnvironment(scene.envPreset);
        bgModeSelect.value = `preset:${scene.envPreset}`;
        bgEnvGroup?.classList.remove('hidden');
        const st = window.TextureManager.getEnvironmentState();
        if (envPreviewImg && st.previewUrl) envPreviewImg.src = st.previewUrl;
        if (envPreviewLabel) envPreviewLabel.innerText = st.label;
    } else {
        window.TextureManager.setSolidBackground();
        bgModeSelect.value = 'color';
        bgEnvGroup?.classList.add('hidden');
    }
    syncBenchTracersWithTextures();
}

function bindBenchmarkEnvironmentControls() {
    const bgModeSelect = document.getElementById('bench-bg-mode');
    const bgEnvGroup = document.getElementById('bench-env-group');
    const btnUploadEnv = document.getElementById('btn-bench-upload-env');
    const inputEnvFile = document.getElementById('input-bench-env-file');
    const envPreviewImg = document.getElementById('bench-env-preview-img');
    const envPreviewLabel = document.getElementById('bench-env-preview-label');
    const envRotInput = document.getElementById('bench-env-rot');
    const envRotLabel = document.getElementById('val-bench-env-rot');
    const envIntInput = document.getElementById('bench-env-int');
    const envIntLabel = document.getElementById('val-bench-env-int');

    if (!bgModeSelect || !window.TextureManager) return;

    const refreshEnvPreview = () => {
        const st = window.TextureManager.getEnvironmentState();
        if (envPreviewImg && st.previewUrl) envPreviewImg.src = st.previewUrl;
        if (envPreviewLabel) envPreviewLabel.innerText = st.label;
        updateSceneSummary();
    };

    bgModeSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'color') {
            window.TextureManager.setSolidBackground();
            bgEnvGroup?.classList.add('hidden');
            syncBenchTracersWithTextures();
            updateSceneSummary();
        } else if (val.startsWith('preset:')) {
            const presetKey = val.split(':')[1];
            window.TextureManager.setPresetEnvironment(presetKey);
            bgEnvGroup?.classList.remove('hidden');
            refreshEnvPreview();
            syncBenchTracersWithTextures();
        } else if (val === 'custom') {
            bgEnvGroup?.classList.remove('hidden');
            const st = window.TextureManager.getEnvironmentState();
            if (st.mode !== 'custom') {
                inputEnvFile?.click();
            } else {
                window.TextureManager.updateEnvironmentParams({});
                refreshEnvPreview();
                syncBenchTracersWithTextures();
            }
        }
    });

    btnUploadEnv?.addEventListener('click', () => inputEnvFile?.click());

    inputEnvFile?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await window.TextureManager.loadCustomEnvironment(file);
        bgModeSelect.value = 'custom';
        bgEnvGroup?.classList.remove('hidden');
        refreshEnvPreview();
        syncBenchTracersWithTextures();
        e.target.value = '';
    });

    const handleEnvSlider = () => {
        const rot = envRotInput ? parseFloat(envRotInput.value) : 0;
        const intensity = envIntInput ? parseFloat(envIntInput.value) : 1.0;
        if (envRotLabel) envRotLabel.innerText = `${Math.round(rot)}°`;
        if (envIntLabel) envIntLabel.innerText = intensity.toFixed(1);
        window.TextureManager.updateEnvironmentParams({ rotationDeg: rot, intensity });
        if (benchTracerA) window.TextureManager.syncTracerEnvironmentParamsOnly(benchTracerA);
        if (benchTracerB) window.TextureManager.syncTracerEnvironmentParamsOnly(benchTracerB);
        if (benchTracerC) window.TextureManager.syncTracerEnvironmentParamsOnly(benchTracerC);
        if (benchTracerD) window.TextureManager.syncTracerEnvironmentParamsOnly(benchTracerD);
    };

    envRotInput?.addEventListener('input', handleEnvSlider);
    envRotInput?.addEventListener('change', handleEnvSlider);

    envIntInput?.addEventListener('input', handleEnvSlider);
    envIntInput?.addEventListener('change', handleEnvSlider);
}

bindBenchmarkEnvironmentControls();

algoASelect?.addEventListener('change', () => {
    if (algoBSelect && algoASelect.value === algoBSelect.value) {
        const fallback = ['rt', 'drt', 'pt', 'ao'].find(k => k !== algoASelect.value);
        if (fallback) algoBSelect.value = fallback;
    }
    updateModeAndHeadersUI();
});

algoBSelect?.addEventListener('change', () => {
    if (algoASelect && algoASelect.value === algoBSelect.value) {
        const fallback = ['rt', 'drt', 'pt', 'ao'].find(k => k !== algoBSelect.value);
        if (fallback) algoASelect.value = fallback;
    }
    updateModeAndHeadersUI();
});

btnSwapAlgos?.addEventListener('click', () => {
    if (!algoASelect || !algoBSelect) return;
    const prevA = algoASelect.value;
    algoASelect.value = algoBSelect.value;
    algoBSelect.value = prevA;
    updateModeAndHeadersUI();
});

apertureSlider?.addEventListener('input', () => {
    if (apertureLabel) apertureLabel.innerText = parseFloat(apertureSlider.value).toFixed(2);
});

focusSlider?.addEventListener('input', () => {
    if (focusLabel) focusLabel.innerText = parseFloat(focusSlider.value).toFixed(1);
});

aoDistSlider?.addEventListener('input', () => {
    if (aoDistLabel) aoDistLabel.innerText = parseFloat(aoDistSlider.value).toFixed(1);
});

aoRaysSlider?.addEventListener('input', () => {
    if (aoRaysLabel) aoRaysLabel.innerText = aoRaysSlider.value;
});

aoFalloffSlider?.addEventListener('input', () => {
    const v = parseFloat(aoFalloffSlider.value);
    if (aoFalloffLabel) {
        aoFalloffLabel.innerText = v <= 0.01 ? '0.0 (Any-Hit)' : v.toFixed(1);
    }
});

modeSelect.addEventListener('change', () => {
    const mode = modeSelect.value;
    modeHint.innerText = BENCH_MODE_HINTS[mode] || '';
    document.getElementById('group-standard-spp').classList.toggle(
        'hidden',
        mode !== 'standard' && mode !== 'quad' && mode !== 'scaling' && mode !== 'simd_compare' && mode !== 'denoise_qmc' && mode !== 'batch_suite'
    );
    document.getElementById('group-equal-time').classList.toggle('hidden', mode !== 'equal_time');
    document.getElementById('group-convergence').classList.toggle('hidden', mode !== 'convergence' && mode !== 'denoise_qmc');
    updateModeAndHeadersUI();
});

document.getElementById('bench-perf-algo')?.addEventListener('change', () => {
    updateModeAndHeadersUI();
});

sceneSelect.addEventListener('change', () => {
    syncSceneParamsControls(sceneSelect.value);
    syncEnvironmentSelectWithScene(sceneSelect.value);
    updateSceneSummary();
});

bvhModeSelect?.addEventListener('change', () => {
    bvhModeSelect.classList.toggle('text-emerald-500', isBvhEnabled());
    bvhModeSelect.classList.toggle('text-amber-500', !isBvhEnabled());
    updateSceneSummary();
});

sppSlider.addEventListener('input', () => {
    sppLabel.innerText = sppSlider.value;
});

btnRun.addEventListener('click', startBenchmark);
btnStop.addEventListener('click', () => {
    cancelRequested = true;
    window.BenchPerf?.cancelActivePool();
    setProgress(0, 'Остановка...');
});
btnExportCsv.addEventListener('click', exportBenchmarkCsv);

function redrawAllActiveBenchCharts() {
    if (lastRunMode === 'scaling' || lastRunMode === 'simd_compare' || lastRunMode === 'denoise_qmc' || lastRunMode === 'batch_suite') {
        window.BenchPerf?.redrawLastCharts();
    } else if (lastRunMode === 'quad' && lastQuadData) {
        drawRaysBarChartQuad(lastQuadData.rt, lastQuadData.drt, lastQuadData.pt, lastQuadData.ao);
        drawQuadTimeChart(lastQuadData.rt, lastQuadData.drt, lastQuadData.pt, lastQuadData.ao);
    } else {
        if (lastMetricsA && lastMetricsB) {
            drawRaysBarChart(lastMetricsA, lastMetricsB, lastAlgoA, lastAlgoB);
        }
        drawConvergenceChart(convergenceSeries);
    }
}

document.getElementById('theme-toggle')?.addEventListener('click', () => {
    setTimeout(redrawAllActiveBenchCharts, 30);
});

// Crisp HiDPI chart re-render on viewport resize
let chartResizeTimer = null;
const scheduleChartRedraw = () => {
    if (chartResizeTimer) clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
        chartResizeTimer = null;
        redrawAllActiveBenchCharts();
    }, 80);
};
window.addEventListener('resize', scheduleChartRedraw);
if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleChartRedraw);
    if (chartRaysCanvas?.parentElement) ro.observe(chartRaysCanvas.parentElement);
    if (chartConvCanvas?.parentElement) ro.observe(chartConvCanvas.parentElement);
}

// Analytics buttons: Help glossary, Split-View + Loupe, PNG / Markdown / LaTeX exports
document.getElementById('btn-metrics-help')?.addEventListener('click', () => {
    window.BenchAnalytics?.openHelpModal();
});
document.getElementById('btn-open-splitview')?.addEventListener('click', () => {
    window.BenchAnalytics?.openSplitView();
});
document.getElementById('btn-export-collage')?.addEventListener('click', () => {
    window.BenchAnalytics?.downloadAllCanvasesCollage(`benchlab_${lastRunMode}_${sceneSelect.value}_${activeWidth}x${activeHeight}.png`);
});
document.getElementById('btn-copy-md')?.addEventListener('click', () => {
    window.BenchAnalytics?.copyTableAsMarkdown();
});
document.getElementById('btn-copy-latex')?.addEventListener('click', () => {
    const scName = BENCH_SCENES[sceneSelect.value]?.name || sceneSelect.value;
    window.BenchAnalytics?.copyTableAsLatex(`BenchLab (${lastRunMode}): ${scName} (${activeWidth}×${activeHeight})`);
});
document.getElementById('btn-save-chart-rays')?.addEventListener('click', () => {
    window.BenchAnalytics?.downloadCanvasPng(chartRaysCanvas, `benchlab_chart_left_${lastRunMode}.png`, true);
});
document.getElementById('btn-save-chart-conv')?.addEventListener('click', () => {
    window.BenchAnalytics?.downloadCanvasPng(chartConvCanvas, `benchlab_chart_right_${lastRunMode}.png`, true);
});

// Double-click any rendered canvas to open Split-View with it
[canvasA, canvasB, canvasDiff, canvasD].forEach((c) => {
    if (!c) return;
    c.style.cursor = 'zoom-in';
    c.title = 'Двойной клик: открыть шторку (Split-View) и 4×-лупу';
    c.addEventListener('dblclick', () => {
        window.BenchAnalytics?.openSplitView(c.id);
    });
});
window.BenchAnalytics?.attachKpiTooltips();

let benchPractice = null;
if (window.StudioUX) {
    benchPractice = window.StudioUX.createPracticeController({
        studioKey: 'bench',
        getState: () => ({
            perfData: window.BenchPerf?.getLastPerfData?.() || null,
            lastRunMode,
            lastQuadData,
            lastQualityStats
        })
    });
}

document.getElementById('btn-bench-import-json')?.addEventListener('click', () => {
    window.StudioUX?.openJsonFileDialog((doc) => {
        const customKey = `custom_json_${Date.now()}`;
        BENCH_SCENES[customKey] = {
            name: `${doc.name} (JSON)`,
            fov: doc.fov,
            bgColor: doc.bgColor,
            aperture: doc.lens?.aperture ?? 0.22,
            focalDistance: doc.lens?.focalDistance ?? 11.5,
            aoMaxDistance: doc.ao?.maxDistance ?? 4.5,
            objects: doc.objects
        };
        if (sceneSelect) {
            const opt = document.createElement('option');
            opt.value = customKey;
            opt.textContent = `★ ${doc.name} (JSON)`;
            sceneSelect.appendChild(opt);
            sceneSelect.value = customKey;
        }
        syncSceneParamsControls(customKey);
        syncEnvironmentSelectWithScene(customKey);
        updateSceneSummary();
        window.Toast?.success('Сцена добавлена в BenchLab', `${doc.name} (${doc.objects.length} объектов) — нажмите «Запустить»`);
    });
});

window.Module = {
    onRuntimeInitialized: function() {
        const hasSimd = window.RenderWorkerPool?.supportsWasmSimd();
        const maxT = window.RenderWorkerPool?.getMaxWorkerCount() || 1;
        statusDiv.innerText = hasSimd ? `✓ Wasm + SIMD · ${maxT}T` : `✓ Wasm Готов · ${maxT}T`;
        statusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20";

        try {
            const res = BENCH_RESOLUTIONS[resSelect.value] || BENCH_RESOLUTIONS["640x360"];
            updateModeAndHeadersUI();
            ensureTracers(res.width, res.height, 'rt', 'drt', 'pt', 'ao');
            syncSceneParamsControls(sceneSelect.value);
            syncEnvironmentSelectWithScene(sceneSelect.value);
            updateSceneSummary();
            startBenchmark();
        } catch (error) {
            console.error(error);
            statusDiv.innerText = "Ошибка Wasm Build";
            statusDiv.className = "px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500/10 text-rose-500 border border-rose-500/20";
        }
    }
};