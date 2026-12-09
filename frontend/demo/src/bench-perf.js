window.BenchPerf = (() => {
    let activePool = null;
    let lastPerfData = null;

    function getThemeChartColors() {
        const isDark = document.body.classList.contains('dark-theme') ||
            document.documentElement.classList.contains('dark-theme');
        return isDark
            ? {
                bg: '#111114',
                grid: 'rgba(148, 163, 184, 0.14)',
                axis: 'rgba(148, 163, 184, 0.35)',
                text: '#e2e8f0',
                muted: '#94a3b8'
            }
            : {
                bg: '#ffffff',
                grid: 'rgba(15, 23, 42, 0.08)',
                axis: 'rgba(15, 23, 42, 0.28)',
                text: '#0f172a',
                muted: '#64748b'
            };
    }

    function getStepIndexForAlgo(algoKey) {
        if (algoKey === 'rt') return 5;
        if (algoKey === 'drt') return 3;
        if (algoKey === 'pt') return 3;
        if (algoKey === 'ao') return 4;
        return 0;
    }

    function buildThreadSteps(maxThreads) {
        const cap = Math.max(1, Math.min(8, maxThreads || 4));
        const steps = [1];
        for (const p of [2, 3, 4, 6, 8]) {
            if (p <= cap) steps.push(p);
        }
        if (steps[steps.length - 1] !== cap) steps.push(cap);
        return steps;
    }

    function computeImageDiff(rgbaA, rgbaB, width, height) {
        const pixels = width * height;
        const diffRgba = new Uint8ClampedArray(pixels * 4);
        let mseSum = 0;
        let sumA = 0;
        let sumB = 0;

        for (let i = 0; i < pixels; i++) {
            const idx = i * 4;
            const dr = (rgbaB[idx] - rgbaA[idx]) / 255;
            const dg = (rgbaB[idx + 1] - rgbaA[idx + 1]) / 255;
            const db = (rgbaB[idx + 2] - rgbaA[idx + 2]) / 255;
            mseSum += (dr * dr + dg * dg + db * db) / 3;

            const lumA = (0.2126 * rgbaA[idx] + 0.7152 * rgbaA[idx + 1] + 0.0722 * rgbaA[idx + 2]) / 255;
            const lumB = (0.2126 * rgbaB[idx] + 0.7152 * rgbaB[idx + 1] + 0.0722 * rgbaB[idx + 2]) / 255;
            sumA += lumA;
            sumB += lumB;

            const err = Math.min(1, Math.abs(dr) + Math.abs(dg) + Math.abs(db));
            const boosted = Math.min(1, err * 6.0);
            diffRgba[idx] = Math.round(boosted * 255);
            diffRgba[idx + 1] = Math.round(boosted * 90);
            diffRgba[idx + 2] = Math.round((1 - boosted) * 35);
            diffRgba[idx + 3] = 255;
        }

        const mse = mseSum / Math.max(1, pixels);
        const rmse = Math.sqrt(mse);
        const psnr = mse <= 1e-10 ? Infinity : 10 * Math.log10(1.0 / mse);
        const energyDiffPct = sumA > 1e-6 ? ((sumB - sumA) / sumA) * 100 : 0;
        return { diffRgba, rmse, psnr, energyDiffPct };
    }

    function cancelActivePool() {
        if (activePool) {
            activePool.cancel();
        }
    }

    function drawScalingCharts(rows) {
        const cLeft = document.getElementById('chart-rays');
        const cRight = document.getElementById('chart-convergence');
        const colors = getThemeChartColors();

        if (cLeft && rows.length > 0) {
            const ctx = cLeft.getContext('2d');
            const w = cLeft.width;
            const h = cLeft.height;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const pad = { l: 56, r: 20, t: 22, b: 36 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const maxMs = Math.max(...rows.map((r) => r.wallTimeMs), 1) * 1.15;

            ctx.strokeStyle = colors.grid;
            ctx.lineWidth = 1;
            for (let g = 0; g <= 4; g++) {
                const y = pad.t + (plotH * g) / 4;
                ctx.beginPath();
                ctx.moveTo(pad.l, y);
                ctx.lineTo(w - pad.r, y);
                ctx.stroke();

                const val = maxMs * (1 - g / 4);
                ctx.fillStyle = colors.muted;
                ctx.font = '10px ui-monospace, monospace';
                ctx.textAlign = 'right';
                ctx.fillText(`${val.toFixed(0)} ms`, pad.l - 6, y + 3);
            }

            const barGap = 14;
            const barW = Math.max(20, (plotW - barGap * (rows.length + 1)) / rows.length);
            rows.forEach((row, idx) => {
                const x = pad.l + barGap + idx * (barW + barGap);
                const bh = (row.wallTimeMs / maxMs) * plotH;
                const y = pad.t + plotH - bh;

                ctx.fillStyle = idx === 0 ? '#ec4899' : '#06b6d4';
                ctx.beginPath();
                ctx.roundRect(x, y, barW, bh, [6, 6, 0, 0]);
                ctx.fill();

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 10px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${row.wallTimeMs.toFixed(1)}`, x + barW / 2, Math.max(pad.t + 10, y - 5));
                ctx.fillStyle = colors.muted;
                ctx.fillText(`${row.threads}T`, x + barW / 2, h - 14);
            });
        }

        if (cRight && rows.length > 0) {
            const ctx = cRight.getContext('2d');
            const w = cRight.width;
            const h = cRight.height;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const pad = { l: 48, r: 24, t: 24, b: 36 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const maxP = Math.max(...rows.map((r) => r.threads), 2);
            const maxY = Math.max(maxP, ...rows.map((r) => r.speedup)) * 1.1;

            ctx.strokeStyle = colors.grid;
            for (let g = 0; g <= 4; g++) {
                const y = pad.t + (plotH * g) / 4;
                ctx.beginPath();
                ctx.moveTo(pad.l, y);
                ctx.lineTo(w - pad.r, y);
                ctx.stroke();

                const val = maxY * (1 - g / 4);
                ctx.fillStyle = colors.muted;
                ctx.font = '10px ui-monospace, monospace';
                ctx.textAlign = 'right';
                ctx.fillText(`${val.toFixed(1)}×`, pad.l - 6, y + 3);
            }

            const toX = (p) => pad.l + ((p - 1) / Math.max(1, maxP - 1)) * plotW;
            const toY = (s) => pad.t + plotH - (s / maxY) * plotH;

            // Ideal linear speedup line Sp = P
            ctx.save();
            ctx.strokeStyle = colors.muted;
            ctx.setLineDash([5, 5]);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(toX(1), toY(1));
            ctx.lineTo(toX(maxP), toY(maxP));
            ctx.stroke();
            ctx.restore();

            // Measured speedup curve Sp = T1 / Tp
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            rows.forEach((row, idx) => {
                const x = toX(row.threads);
                const y = toY(row.speedup);
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();

            rows.forEach((row) => {
                const x = toX(row.threads);
                const y = toY(row.speedup);
                ctx.fillStyle = '#10b981';
                ctx.beginPath();
                ctx.arc(x, y, 4.5, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 10px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${row.speedup.toFixed(2)}×`, x, y - 9);
                ctx.fillStyle = colors.muted;
                ctx.fillText(`${row.threads}T`, x, h - 14);
            });

            ctx.fillStyle = colors.muted;
            ctx.font = '10px ui-monospace, monospace';
            ctx.textAlign = 'left';
            ctx.fillText('— — Идеал (Sp = P)', pad.l + 8, pad.t + 12);
            ctx.fillStyle = '#10b981';
            ctx.fillText('━━ Замер (Sp = T1/Tp)', pad.l + 130, pad.t + 12);
        }
    }

    function drawSimdCharts(scalarRes, simdRes) {
        const cLeft = document.getElementById('chart-rays');
        const cRight = document.getElementById('chart-convergence');
        const colors = getThemeChartColors();

        const drawPairBar = (canvas, values, unit, palette) => {
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const pad = { l: 64, r: 28, t: 24, b: 38 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const maxVal = Math.max(...values.map((v) => v.val), 0.1) * 1.2;

            ctx.strokeStyle = colors.grid;
            for (let g = 0; g <= 4; g++) {
                const y = pad.t + (plotH * g) / 4;
                ctx.beginPath();
                ctx.moveTo(pad.l, y);
                ctx.lineTo(w - pad.r, y);
                ctx.stroke();

                ctx.fillStyle = colors.muted;
                ctx.font = '10px ui-monospace, monospace';
                ctx.textAlign = 'right';
                ctx.fillText(`${(maxVal * (1 - g / 4)).toFixed(1)}`, pad.l - 8, y + 3);
            }

            const barW = Math.min(110, plotW * 0.28);
            const centers = [pad.l + plotW * 0.30, pad.l + plotW * 0.70];
            values.forEach((item, idx) => {
                const bh = (item.val / maxVal) * plotH;
                const x = centers[idx] - barW / 2;
                const y = pad.t + plotH - bh;
                ctx.fillStyle = palette[idx];
                ctx.beginPath();
                ctx.roundRect(x, y, barW, bh, [8, 8, 0, 0]);
                ctx.fill();

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 11px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${item.val.toFixed(2)} ${unit}`, centers[idx], Math.max(pad.t + 12, y - 6));
                ctx.fillStyle = colors.muted;
                ctx.fillText(item.label, centers[idx], h - 14);
            });
        };

        drawPairBar(
            cLeft,
            [
                { label: 'Scalar WASM', val: scalarRes.wallTimeMs },
                { label: 'SIMD (-msimd128)', val: simdRes.wallTimeMs }
            ],
            'мс',
            ['#f59e0b', '#10b981']
        );

        drawPairBar(
            cRight,
            [
                { label: 'Scalar WASM', val: scalarRes.mRaysPerSec },
                { label: 'SIMD (-msimd128)', val: simdRes.mRaysPerSec }
            ],
            'MRays/s',
            ['#f59e0b', '#06b6d4']
        );
    }

    async function runThreadScalingSweep(helpers) {
        const {
            scene, width, height, targetSpp, useBvh, drtLens, aoParams,
            ctxA, ctxB, ctxDiff, putRgbaToCanvas, setProgress, isCancelled
        } = helpers;

        if (!window.RenderWorkerPool || typeof Worker === 'undefined') {
            throw new Error('Web Workers недоступны в этом браузере');
        }

        const algoKey = document.getElementById('bench-perf-algo')?.value || 'pt';
        const tileSize = parseInt(document.getElementById('bench-tile-size')?.value, 10) || 32;
        const maxThreadsReq = parseInt(document.getElementById('bench-max-threads')?.value, 10) || 4;
        const enginePref = document.getElementById('bench-scaling-engine')?.value || 'simd';
        const engineMode = (enginePref === 'simd' && window.RenderWorkerPool.supportsWasmSimd()) ? 'simd' : 'scalar';

        const effectiveSpp = algoKey === 'rt' ? 1 : targetSpp;
        const stepIndex = getStepIndexForAlgo(algoKey);
        const threadCounts = buildThreadSteps(Math.min(maxThreadsReq, window.RenderWorkerPool.getMaxWorkerCount()));

        const sceneData = window.RenderWorkerPool.serializeSceneObjects(scene.objects, { useBVHOverride: useBvh });
        const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(scene.objects);
        const bgColor = helpers.hexToVec3f(scene.bgColor);

        if (activePool) activePool.terminate();
        activePool = window.RenderWorkerPool.createPool({
            workerCount: threadCounts[threadCounts.length - 1],
            engineMode
        });

        setProgress(5, `Инициализация ${threadCounts[threadCounts.length - 1]} Web Workers (${engineMode.toUpperCase()})...`);
        await activePool.ensureReady({ workerCount: threadCounts[threadCounts.length - 1], engineMode });

        const rows = [];
        let baselineRgba = null;
        let fastestRgba = null;
        let t1Ms = 0;

        for (let idx = 0; idx < threadCounts.length; idx++) {
            if (isCancelled()) return null;
            const p = threadCounts[idx];
            setProgress(
                10 + (idx / threadCounts.length) * 85,
                `Замер ${p}T (${tileSize}×${tileSize}, ${effectiveSpp} SPP)...`
            );

            const res = await activePool.renderTiledFrame({
                algo: algoKey,
                width,
                height,
                tileSize,
                targetSpp: effectiveSpp,
                batchSchedule: algoKey === 'rt' ? null : [effectiveSpp],
                sceneData,
                envMap,
                textures,
                fov: scene.fov,
                bgColor,
                stepIndex,
                seed: 42,
                drtLens,
                aoParams,
                workerCount: p,
                engineMode
            });

            if (res.cancelled || isCancelled()) return null;

            if (idx === 0) {
                t1Ms = Math.max(0.01, res.wallTimeMs);
                baselineRgba = res.rgba;
                putRgbaToCanvas(ctxA, baselineRgba, width, height);
                const badgeA = document.getElementById('badge-algo-a-time');
                if (badgeA) badgeA.innerText = `1T: ${res.wallTimeMs.toFixed(1)} мс`;
            }

            const speedup = t1Ms / Math.max(0.01, res.wallTimeMs);
            const efficiencyPct = (speedup / p) * 100;
            const mRaysPerSec = (res.metrics.totalRays || 0) / (Math.max(0.01, res.wallTimeMs) * 1000);

            rows.push({
                threads: p,
                wallTimeMs: res.wallTimeMs,
                speedup,
                efficiencyPct,
                mRaysPerSec,
                totalRays: res.metrics.totalRays,
                aabbTests: res.metrics.aabbTests,
                triangleTests: res.metrics.triangleTests
            });

            fastestRgba = res.rgba;
            if (idx === threadCounts.length - 1) {
                putRgbaToCanvas(ctxB, fastestRgba, width, height);
                const badgeB = document.getElementById('badge-algo-b-time');
                if (badgeB) badgeB.innerText = `${p}T: ${res.wallTimeMs.toFixed(1)} мс`;
            }
        }

        const cmp = computeImageDiff(baselineRgba, fastestRgba, width, height);
        putRgbaToCanvas(ctxDiff, cmp.diffRgba, width, height);
        const badgeC = document.getElementById('badge-diff-energy');
        if (badgeC) badgeC.innerText = Number.isFinite(cmp.psnr) ? `PSNR ${cmp.psnr.toFixed(1)} дБ` : 'Идентично (∞ дБ)';

        const best = rows[rows.length - 1];
        const first = rows[0];

        // KPI cards
        document.getElementById('kpi-slowdown-title').innerText = `Ускорение Sp = T1 / T${best.threads}`;
        document.getElementById('kpi-slowdown').innerText = `${best.speedup.toFixed(2)}×`;
        document.getElementById('kpi-slowdown-sub').innerText = `1T: ${first.wallTimeMs.toFixed(1)} мс → ${best.threads}T: ${best.wallTimeMs.toFixed(1)} мс`;

        document.getElementById('kpi-throughput').innerText = `${first.mRaysPerSec.toFixed(2)} → ${best.mRaysPerSec.toFixed(2)}`;
        document.getElementById('kpi-throughput-sub').innerText = `MRays/s (1T → ${best.threads}T, ${engineMode.toUpperCase()})`;

        document.getElementById('kpi-ray-cost').innerText = `${best.efficiencyPct.toFixed(1)}%`;
        document.getElementById('kpi-ray-cost-sub').innerText = `Параллельная эффективность Ep = Sp / ${best.threads}`;

        document.getElementById('kpi-quality-title').innerText = 'Детерминизм 1T vs PT';
        document.getElementById('kpi-quality').innerText = Number.isFinite(cmp.psnr) ? `${cmp.psnr.toFixed(1)} дБ` : '∞ дБ';
        document.getElementById('kpi-quality-sub').innerText = `RMSE: ${cmp.rmse.toFixed(5)} | Тайл ${tileSize}×${tileSize}`;

        // Table
        const thead = document.getElementById('metrics-table-head');
        const tbody = document.getElementById('metrics-table-body');
        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Потоки (P)</th>
                    <th class="py-2 px-3 text-cyan-500">Время T_p (мс)</th>
                    <th class="py-2 px-3 text-emerald-500">Ускорение S_p = T1/Tp</th>
                    <th class="py-2 px-3 text-amber-500">Эффективность E_p (%)</th>
                    <th class="py-2 px-3 text-blue-500">MRays/s</th>
                    <th class="py-2 px-3">Всего лучей</th>
                </tr>
            `;
        }
        if (tbody) {
            tbody.innerHTML = rows.map((r) => `
                <tr>
                    <td class="py-2 px-3 font-bold">${r.threads}T (${tileSize}×${tileSize})</td>
                    <td class="py-2 px-3 text-cyan-500 font-bold">${r.wallTimeMs.toFixed(2)}</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${r.speedup.toFixed(2)}×</td>
                    <td class="py-2 px-3 text-amber-500">${r.efficiencyPct.toFixed(1)}%</td>
                    <td class="py-2 px-3 text-blue-500 font-bold">${r.mRaysPerSec.toFixed(2)}</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">${Math.round(r.totalRays).toLocaleString()}</td>
                </tr>
            `).join('');
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        if (convTitle) convTitle.innerText = 'Кривая ускорения Sp = T1 / Tp (Web Workers)';
        if (convSub) convSub.innerText = `${BENCH_ALGORITHMS[algoKey]?.shortName || algoKey} · ${effectiveSpp} SPP · ${engineMode.toUpperCase()}`;

        drawScalingCharts(rows);
        setProgress(100, `Масштабируемость завершена (Sp = ${best.speedup.toFixed(2)}×)`);

        lastPerfData = { mode: 'scaling', algoKey, engineMode, tileSize, effectiveSpp, rows, cmp };
        return lastPerfData;
    }

    async function runSimdComparisonSweep(helpers) {
        const {
            scene, width, height, targetSpp, useBvh, drtLens, aoParams,
            ctxA, ctxB, ctxDiff, putRgbaToCanvas, setProgress, isCancelled
        } = helpers;

        if (!window.RenderWorkerPool || typeof Worker === 'undefined') {
            throw new Error('Web Workers недоступны в этом браузере');
        }
        if (!window.RenderWorkerPool.supportsWasmSimd()) {
            window.Toast?.warning('WASM SIMD не поддерживается', 'Текущий браузер не поддерживает WebAssembly 128-bit SIMD');
            return null;
        }

        const algoKey = document.getElementById('bench-perf-algo')?.value || 'rt';
        const tileSize = parseInt(document.getElementById('bench-tile-size')?.value, 10) || 64;
        const threads = parseInt(document.getElementById('bench-max-threads')?.value, 10) || 1;
        const effectiveThreads = Math.min(threads, window.RenderWorkerPool.getMaxWorkerCount());
        const effectiveSpp = algoKey === 'rt' ? 1 : targetSpp;
        const stepIndex = getStepIndexForAlgo(algoKey);

        const sceneData = window.RenderWorkerPool.serializeSceneObjects(scene.objects, { useBVHOverride: useBvh });
        const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(scene.objects);
        const bgColor = helpers.hexToVec3f(scene.bgColor);

        const runVariant = async (mode, progressPct, label) => {
            if (activePool) activePool.terminate();
            activePool = window.RenderWorkerPool.createPool({ workerCount: effectiveThreads, engineMode: mode });
            setProgress(progressPct, `${label}: инициализация ${effectiveThreads}T...`);
            await activePool.ensureReady({ workerCount: effectiveThreads, engineMode: mode });

            // Warmup pass on first frame for fair JIT/TurboFan measurement
            await activePool.renderTiledFrame({
                algo: algoKey, width: Math.min(160, width), height: Math.min(90, height),
                tileSize: 64, targetSpp: 1, batchSchedule: [1],
                sceneData, envMap, textures, fov: scene.fov, bgColor, stepIndex, seed: 42,
                drtLens, aoParams, workerCount: effectiveThreads, engineMode: mode
            });

            if (isCancelled()) return null;
            setProgress(progressPct + 20, `${label}: рендер ${width}×${height} (${effectiveSpp} SPP)...`);

            const res = await activePool.renderTiledFrame({
                algo: algoKey, width, height, tileSize,
                targetSpp: effectiveSpp,
                batchSchedule: algoKey === 'rt' ? null : [effectiveSpp],
                sceneData, envMap, textures, fov: scene.fov, bgColor, stepIndex, seed: 42,
                drtLens, aoParams, workerCount: effectiveThreads, engineMode: mode
            });

            if (res.cancelled || isCancelled()) return null;
            return {
                mode,
                simdEnabled: res.simdEnabled,
                wallTimeMs: res.wallTimeMs,
                metrics: res.metrics,
                mRaysPerSec: (res.metrics.totalRays || 0) / (Math.max(0.01, res.wallTimeMs) * 1000),
                rgba: res.rgba
            };
        };

        const scalarRes = await runVariant('scalar', 10, 'Scalar WASM');
        if (!scalarRes || isCancelled()) return null;
        putRgbaToCanvas(ctxA, scalarRes.rgba, width, height);
        const badgeA = document.getElementById('badge-algo-a-time');
        if (badgeA) badgeA.innerText = `${scalarRes.wallTimeMs.toFixed(1)} мс`;

        const simdRes = await runVariant('simd', 55, 'SIMD WASM (-msimd128)');
        if (!simdRes || isCancelled()) return null;
        putRgbaToCanvas(ctxB, simdRes.rgba, width, height);
        const badgeB = document.getElementById('badge-algo-b-time');
        if (badgeB) badgeB.innerText = `${simdRes.wallTimeMs.toFixed(1)} мс`;

        const cmp = computeImageDiff(scalarRes.rgba, simdRes.rgba, width, height);
        putRgbaToCanvas(ctxDiff, cmp.diffRgba, width, height);
        const badgeC = document.getElementById('badge-diff-energy');
        if (badgeC) badgeC.innerText = Number.isFinite(cmp.psnr) ? `PSNR ${cmp.psnr.toFixed(1)} дБ` : 'Идентично (∞ дБ)';

        const speedup = scalarRes.wallTimeMs / Math.max(0.01, simdRes.wallTimeMs);
        const gainPct = (speedup - 1) * 100;

        document.getElementById('kpi-slowdown-title').innerText = 'Ускорение SIMD (-msimd128)';
        document.getElementById('kpi-slowdown').innerText = `${speedup.toFixed(2)}× (${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}%)`;
        document.getElementById('kpi-slowdown-sub').innerText = `Scalar: ${scalarRes.wallTimeMs.toFixed(1)} мс vs SIMD: ${simdRes.wallTimeMs.toFixed(1)} мс`;

        document.getElementById('kpi-throughput').innerText = `${scalarRes.mRaysPerSec.toFixed(2)} → ${simdRes.mRaysPerSec.toFixed(2)}`;
        document.getElementById('kpi-throughput-sub').innerText = `MRays/s (Scalar → SIMD, ${effectiveThreads}T)`;

        const aabbPerSecSimd = ((simdRes.metrics.aabbTests || 0) / (Math.max(0.01, simdRes.wallTimeMs) * 1000)).toFixed(2);
        document.getElementById('kpi-ray-cost').innerText = `${aabbPerSecSimd} M/s`;
        document.getElementById('kpi-ray-cost-sub').innerText = `AABB-тестов/с (BVH SIMD 128-bit)`;

        document.getElementById('kpi-quality-title').innerText = 'Точность Scalar vs SIMD';
        document.getElementById('kpi-quality').innerText = Number.isFinite(cmp.psnr) ? `${cmp.psnr.toFixed(1)} дБ` : '∞ дБ';
        document.getElementById('kpi-quality-sub').innerText = `RMSE: ${cmp.rmse.toFixed(5)} | ΔE: ${cmp.energyDiffPct.toFixed(2)}%`;

        const thead = document.getElementById('metrics-table-head');
        const tbody = document.getElementById('metrics-table-body');
        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Метрика</th>
                    <th class="py-2 px-3 text-amber-500">Scalar WASM</th>
                    <th class="py-2 px-3 text-emerald-500">SIMD (-msimd128)</th>
                    <th class="py-2 px-3 text-blue-500">Ускорение / Разница</th>
                </tr>
            `;
        }
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">Время рендера (${effectiveThreads}T, ${effectiveSpp} SPP)</td>
                    <td class="py-2 px-3 text-amber-500 font-bold">${scalarRes.wallTimeMs.toFixed(2)} мс</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${simdRes.wallTimeMs.toFixed(2)} мс</td>
                    <td class="py-2 px-3 text-blue-500 font-bold">${speedup.toFixed(2)}× (${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}%)</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">Пропускная способность (MRays/s)</td>
                    <td class="py-2 px-3">${scalarRes.mRaysPerSec.toFixed(2)}</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${simdRes.mRaysPerSec.toFixed(2)}</td>
                    <td class="py-2 px-3 text-blue-500">${(simdRes.mRaysPerSec / Math.max(1e-6, scalarRes.mRaysPerSec)).toFixed(2)}×</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">Всего лучей</td>
                    <td class="py-2 px-3">${Math.round(scalarRes.metrics.totalRays).toLocaleString()}</td>
                    <td class="py-2 px-3">${Math.round(simdRes.metrics.totalRays).toLocaleString()}</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">1.00×</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">AABB-тестов (BVH)</td>
                    <td class="py-2 px-3">${Math.round(scalarRes.metrics.aabbTests).toLocaleString()}</td>
                    <td class="py-2 px-3">${Math.round(simdRes.metrics.aabbTests).toLocaleString()}</td>
                    <td class="py-2 px-3 text-emerald-500">${simdRes.simdEnabled ? '128-bit v128 активен' : '—'}</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">Треугольных тестов (Δ)</td>
                    <td class="py-2 px-3">${Math.round(scalarRes.metrics.triangleTests).toLocaleString()}</td>
                    <td class="py-2 px-3">${Math.round(simdRes.metrics.triangleTests).toLocaleString()}</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">—</td>
                </tr>
            `;
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        if (convTitle) convTitle.innerText = 'Пропускная способность: Scalar vs SIMD (MRays/s)';
        if (convSub) convSub.innerText = `${BENCH_ALGORITHMS[algoKey]?.shortName || algoKey} · ${effectiveThreads}T · ${effectiveSpp} SPP`;

        drawSimdCharts(scalarRes, simdRes);
        setProgress(100, `Сравнение Scalar vs SIMD завершено (${speedup.toFixed(2)}×)`);

        lastPerfData = { mode: 'simd_compare', algoKey, effectiveThreads, tileSize, effectiveSpp, scalarRes, simdRes, speedup, cmp };
        return lastPerfData;
    }

    function redrawLastCharts() {
        if (!lastPerfData) return;
        if (lastPerfData.mode === 'scaling') drawScalingCharts(lastPerfData.rows);
        else if (lastPerfData.mode === 'simd_compare') drawSimdCharts(lastPerfData.scalarRes, lastPerfData.simdRes);
    }

    function exportLastCsv(sceneName, width, height) {
        if (!lastPerfData) return false;
        let lines = [];
        let filename = 'benchmark_perf.csv';

        if (lastPerfData.mode === 'scaling') {
            lines = [
                `Режим;Масштабируемость Web Workers;Сцена;${sceneName};Разрешение;${width}x${height};Алгоритм;${lastPerfData.algoKey};Сборка;${lastPerfData.engineMode};Тайл;${lastPerfData.tileSize}x${lastPerfData.tileSize};SPP;${lastPerfData.effectiveSpp}`,
                '',
                'Потоки (P);Время Tp (мс);Ускорение Sp=T1/Tp;Эффективность Ep (%);MRays/s;Всего лучей',
                ...lastPerfData.rows.map((r) => `${r.threads};${r.wallTimeMs.toFixed(2)};${r.speedup.toFixed(3)};${r.efficiencyPct.toFixed(1)};${r.mRaysPerSec.toFixed(2)};${Math.round(r.totalRays)}`)
            ];
            filename = `benchmark_scaling_${lastPerfData.algoKey}_${width}x${height}.csv`;
        } else if (lastPerfData.mode === 'simd_compare') {
            const { scalarRes, simdRes, speedup, cmp } = lastPerfData;
            lines = [
                `Режим;Scalar vs SIMD (-msimd128);Сцена;${sceneName};Разрешение;${width}x${height};Алгоритм;${lastPerfData.algoKey};Потоки;${lastPerfData.effectiveThreads};SPP;${lastPerfData.effectiveSpp}`,
                '',
                'Сборка;Время (мс);MRays/s;Всего лучей;AABB тесты;Треугольные тесты',
                `Scalar;${scalarRes.wallTimeMs.toFixed(2)};${scalarRes.mRaysPerSec.toFixed(2)};${Math.round(scalarRes.metrics.totalRays)};${Math.round(scalarRes.metrics.aabbTests)};${Math.round(scalarRes.metrics.triangleTests)}`,
                `SIMD (-msimd128);${simdRes.wallTimeMs.toFixed(2)};${simdRes.mRaysPerSec.toFixed(2)};${Math.round(simdRes.metrics.totalRays)};${Math.round(simdRes.metrics.aabbTests)};${Math.round(simdRes.metrics.triangleTests)}`,
                '',
                `Ускорение SIMD;${speedup.toFixed(3)}x;PSNR (дБ);${Number.isFinite(cmp.psnr) ? cmp.psnr.toFixed(2) : 'INF'};RMSE;${cmp.rmse.toFixed(6)}`
            ];
            filename = `benchmark_simd_${lastPerfData.algoKey}_${width}x${height}.csv`;
        } else {
            return false;
        }

        const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        window.Toast?.success('CSV-отчёт выгружен');
        return true;
    }

    return {
        runThreadScalingSweep,
        runSimdComparisonSweep,
        cancelActivePool,
        redrawLastCharts,
        exportLastCsv
    };
})();
