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
        const ssim = window.BenchAnalytics ? window.BenchAnalytics.computeSSIM(rgbaA, rgbaB, width, height) : 1.0;
        const energyDiffPct = sumA > 1e-6 ? ((sumB - sumA) / sumA) * 100 : 0;
        return { diffRgba, rmse, psnr, ssim, energyDiffPct };
    }

    function prepChart(canvas) {
        if (window.BenchAnalytics?.prepareCrispCanvas) {
            return window.BenchAnalytics.prepareCrispCanvas(canvas, 560, 230);
        }
        if (!canvas) return null;
        return { ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height };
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
            const p = prepChart(cLeft);
            if (!p) return;
            const { ctx, w, h } = p;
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
            const p = prepChart(cRight);
            if (!p) return;
            const { ctx, w, h } = p;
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
            const p = prepChart(canvas);
            if (!p) return;
            const { ctx, w, h } = p;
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
            window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        const raysTitle = document.getElementById('chart-rays-title');
        const raysSub = document.getElementById('chart-rays-subtitle');
        if (raysTitle) raysTitle.innerText = 'Время рендера по числу потоков T_p (мс)';
        if (raysSub) raysSub.innerText = `Web Workers · ${tileSize}×${tileSize}`;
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

        document.getElementById('kpi-quality-title').innerText = 'Точность Scalar vs SIMD (PSNR & SSIM)';
        document.getElementById('kpi-quality').innerText = Number.isFinite(cmp.psnr) ? `${cmp.psnr.toFixed(1)} дБ` : '∞ дБ';
        document.getElementById('kpi-quality-sub').innerText = `SSIM: ${cmp.ssim.toFixed(4)} | RMSE: ${cmp.rmse.toFixed(5)}`;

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
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold">Перцептивное сходство (SSIM)</td>
                    <td class="py-2 px-3">База (1.0000)</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${cmp.ssim.toFixed(4)}</td>
                    <td class="py-2 px-3 text-blue-500">PSNR: ${Number.isFinite(cmp.psnr) ? `${cmp.psnr.toFixed(1)} дБ` : '∞ дБ'}</td>
                </tr>
            `;
            window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        const raysTitle = document.getElementById('chart-rays-title');
        const raysSub = document.getElementById('chart-rays-subtitle');
        if (raysTitle) raysTitle.innerText = 'Время рендера: Scalar vs SIMD (мс)';
        if (raysSub) raysSub.innerText = `${effectiveThreads}T · ${effectiveSpp} SPP`;
        if (convTitle) convTitle.innerText = 'Пропускная способность: Scalar vs SIMD (MRays/s)';
        if (convSub) convSub.innerText = `${BENCH_ALGORITHMS[algoKey]?.shortName || algoKey} · ${effectiveThreads}T · ${effectiveSpp} SPP`;

        drawSimdCharts(scalarRes, simdRes);
        setProgress(100, `Сравнение Scalar vs SIMD завершено (${speedup.toFixed(2)}×)`);

        lastPerfData = { mode: 'simd_compare', algoKey, effectiveThreads, tileSize, effectiveSpp, scalarRes, simdRes, speedup, cmp };
        return lastPerfData;
    }

    function drawDenoiseQmcCharts(data) {
        const cLeft = document.getElementById('chart-rays');
        const cRight = document.getElementById('chart-convergence');
        const colors = getThemeChartColors();

        if (cLeft) {
            const p = prepChart(cLeft);
            if (p) {
            const { ctx, w, h } = p;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const items = [
                { label: `${data.lowSpp} SPP PRNG`, value: data.cmpPrng.psnr, color: '#f43f5e' },
                { label: `${data.lowSpp} SPP QMC+MIS`, value: data.cmpQmc.psnr, color: '#f59e0b' },
                { label: `${data.lowSpp} SPP + À-Trous`, value: data.cmpDenoised.psnr, color: '#10b981' }
            ];

            const pad = { l: 56, r: 24, t: 24, b: 36 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const maxVal = Math.max(...items.map((x) => Number.isFinite(x.value) ? x.value : 0), 35) * 1.15;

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
                ctx.fillText(`${(maxVal * (1 - g / 4)).toFixed(0)} dB`, pad.l - 6, y + 3);
            }

            const barGap = 24;
            const barW = Math.max(36, (plotW - barGap * (items.length + 1)) / items.length);
            items.forEach((item, idx) => {
                const safeVal = Number.isFinite(item.value) ? item.value : maxVal;
                const x = pad.l + barGap + idx * (barW + barGap);
                const bh = Math.max(4, (safeVal / maxVal) * plotH);
                const y = pad.t + plotH - bh;

                ctx.fillStyle = item.color;
                ctx.fillRect(x, y, barW, bh);

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 11px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${safeVal.toFixed(2)} dB`, x + barW / 2, y - 6);

                ctx.fillStyle = colors.muted;
                ctx.font = '10px ui-monospace, monospace';
                ctx.fillText(item.label, x + barW / 2, h - 12);
            });
            }
        }

        if (cRight) {
            const p = prepChart(cRight);
            if (p) {
            const { ctx, w, h } = p;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const items = [
                { label: `${data.lowSpp} SPP PRNG`, value: data.prngRes.wallTimeMs, color: '#f43f5e' },
                { label: `${data.lowSpp} SPP + À-Trous`, value: data.qmcTotalWithDenoiseMs, color: '#10b981' },
                { label: `GT (${data.gtSpp} SPP)`, value: data.gtRes.wallTimeMs, color: '#3b82f6' }
            ];

            const pad = { l: 58, r: 24, t: 24, b: 36 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const maxMs = Math.max(...items.map((x) => x.value), 1) * 1.15;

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
                ctx.fillText(`${(maxMs * (1 - g / 4)).toFixed(0)} ms`, pad.l - 6, y + 3);
            }

            const barGap = 24;
            const barW = Math.max(36, (plotW - barGap * (items.length + 1)) / items.length);
            items.forEach((item, idx) => {
                const x = pad.l + barGap + idx * (barW + barGap);
                const bh = Math.max(4, (item.value / maxMs) * plotH);
                const y = pad.t + plotH - bh;

                ctx.fillStyle = item.color;
                ctx.fillRect(x, y, barW, bh);

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 11px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(`${item.value.toFixed(0)} ms`, x + barW / 2, y - 6);

                ctx.fillStyle = colors.muted;
                ctx.font = '10px ui-monospace, monospace';
                ctx.fillText(item.label, x + barW / 2, h - 12);
            });
            }
        }
    }

    async function runDenoiseQmcBenchmark(helpers) {
        const {
            scene, width, height, targetSpp, gtSpp, useBvh,
            ctxA, ctxB, ctxDiff, putRgbaToCanvas, setProgress, hexToVec3f,
            buildSceneVectors, isCancelled
        } = helpers;

        if (!window.RenderWorkerPool || typeof Module?.SceneDiagnostics !== 'function') {
            window.Toast?.error('Модуль недоступен', 'Требуется SceneDiagnostics и RenderWorkerPool');
            return null;
        }

        const lowSpp = Math.max(2, Math.min(32, targetSpp || 8));
        const refSpp = Math.max(lowSpp * 4, gtSpp || 128);
        const maxThreads = window.RenderWorkerPool.getMaxWorkerCount();
        const engineMode = window.RenderWorkerPool.supportsWasmSimd() ? 'simd' : 'scalar';

        const sceneData = window.RenderWorkerPool.serializeSceneObjects(scene.objects, { useBvh });
        const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(scene.objects);
        const bgColor = hexToVec3f(scene.bgColor);

        const pool = window.RenderWorkerPool.createPool({
            workerCount: maxThreads,
            engineMode
        });
        activePool = pool;

        const runPtPass = async (sppCount, samplingConfig, label, pctBase, pctSpan) => {
            setProgress(pctBase, `${label} (${sppCount} SPP, ${maxThreads}T)...`);
            const res = await pool.renderTiledFrame({
                algo: 'pt',
                width,
                height,
                tileSize: 64,
                targetSpp: sppCount,
                sceneData,
                envMap,
                textures,
                fov: scene.fov,
                bgColor,
                stepIndex: 3,
                samplingConfig,
                seed: 42,
                onPassComplete: ({ completedSpp, targetSpp: goal }) => {
                    const p = pctBase + Math.round((completedSpp / Math.max(1, goal)) * pctSpan);
                    setProgress(p, `${label}: ${completedSpp}/${goal} SPP`);
                }
            });
            return res;
        };

        let prngRes = null;
        let qmcRes = null;
        let gtRes = null;

        try {
            await pool.ensureReady();
            prngRes = await runPtPass(lowSpp, { useQmc: false, useMis: false }, 'PRNG (без QMC/MIS)', 5, 18);
            if (!prngRes || isCancelled()) return null;
            putRgbaToCanvas(ctxA, prngRes.rgba, width, height);
            const badgeA = document.getElementById('badge-algo-a-time');
            if (badgeA) badgeA.innerText = `${prngRes.wallTimeMs.toFixed(1)} мс (${lowSpp} SPP)`;

            qmcRes = await runPtPass(lowSpp, { useQmc: true, useMis: true }, 'QMC + MIS', 25, 18);
            if (!qmcRes || isCancelled()) return null;

            gtRes = await runPtPass(refSpp, { useQmc: true, useMis: true }, `Ground Truth`, 48, 42);
            if (!gtRes || isCancelled()) return null;
            putRgbaToCanvas(ctxDiff, gtRes.rgba, width, height);
            const badgeC = document.getElementById('badge-diff-energy');
            if (badgeC) badgeC.innerText = `${gtRes.wallTimeMs.toFixed(1)} мс (${refSpp} SPP)`;
        } finally {
            pool.terminate();
            if (activePool === pool) activePool = null;
        }

        setProgress(92, 'Расчёт G-Buffer и фильтрация À-Trous Wavelet...');
        const diag = new Module.SceneDiagnostics(width, height);
        if (window.TextureManager) window.TextureManager.syncTracer(diag);

        const { spheresVector, meshesVector, lightsVector } = buildSceneVectors(scene);
        let gbufferMs = 0;
        let denoiseMs = 0;
        let denoisedRgba = null;
        try {
            gbufferMs = diag.computeGBuffer(scene.fov, spheresVector, meshesVector, lightsVector);
            denoiseMs = diag.denoiseLinear(qmcRes.linearAccum, lowSpp, 3, 0.35, 0.25, 0.50);
            const ptr = diag.getDenoisedBufferPointer();
            denoisedRgba = new Uint8ClampedArray(Module.HEAPU8.subarray(ptr, ptr + width * height * 4));
        } finally {
            spheresVector.delete();
            meshesVector.delete();
            lightsVector.delete();
            diag.delete();
        }

        putRgbaToCanvas(ctxB, denoisedRgba, width, height);
        const qmcTotalWithDenoiseMs = qmcRes.wallTimeMs + gbufferMs + denoiseMs;
        const badgeB = document.getElementById('badge-algo-b-time');
        if (badgeB) badgeB.innerText = `${qmcTotalWithDenoiseMs.toFixed(1)} мс (+${(gbufferMs + denoiseMs).toFixed(1)} мс фильтр)`;

        const cmpPrng = computeImageDiff(gtRes.rgba, prngRes.rgba, width, height);
        const cmpQmc = computeImageDiff(gtRes.rgba, qmcRes.rgba, width, height);
        const cmpDenoised = computeImageDiff(gtRes.rgba, denoisedRgba, width, height);

        const qmcGainDb = cmpQmc.psnr - cmpPrng.psnr;
        const totalGainDb = cmpDenoised.psnr - cmpPrng.psnr;
        const speedupVsGt = gtRes.wallTimeMs / Math.max(0.01, qmcTotalWithDenoiseMs);

        document.getElementById('kpi-slowdown-title').innerText = 'Прирост качества (PSNR)';
        document.getElementById('kpi-slowdown').innerText = `${totalGainDb >= 0 ? '+' : ''}${totalGainDb.toFixed(2)} дБ`;
        document.getElementById('kpi-slowdown-sub').innerText = `PRNG ${cmpPrng.psnr.toFixed(1)} → QMC+MIS ${cmpQmc.psnr.toFixed(1)} → À-Trous ${cmpDenoised.psnr.toFixed(1)} дБ`;

        document.getElementById('kpi-throughput').innerText = `${speedupVsGt.toFixed(1)}× быстрее`;
        document.getElementById('kpi-throughput-sub').innerText = `${lowSpp} SPP + À-Trous (${qmcTotalWithDenoiseMs.toFixed(0)} мс) vs GT ${refSpp} SPP (${gtRes.wallTimeMs.toFixed(0)} мс)`;

        document.getElementById('kpi-ray-cost').innerText = `${(gbufferMs + denoiseMs).toFixed(1)} мс`;
        document.getElementById('kpi-ray-cost-sub').innerText = `G-Buffer (${gbufferMs.toFixed(1)} мс) + À-Trous 3 итер. (${denoiseMs.toFixed(1)} мс)`;

        document.getElementById('kpi-quality-title').innerText = 'SSIM & RMSE vs Ground Truth';
        document.getElementById('kpi-quality').innerText = `SSIM ${cmpDenoised.ssim.toFixed(4)}`;
        document.getElementById('kpi-quality-sub').innerText = `PRNG ${cmpPrng.ssim.toFixed(3)} → À-Trous ${cmpDenoised.ssim.toFixed(3)} | RMSE ${cmpDenoised.rmse.toFixed(4)}`;

        const thead = document.getElementById('metrics-table-head');
        const tbody = document.getElementById('metrics-table-body');
        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Конфигурация Path Tracing</th>
                    <th class="py-2 px-3 text-amber-500">SPP</th>
                    <th class="py-2 px-3 text-blue-500">Время (мс)</th>
                    <th class="py-2 px-3 text-emerald-500">PSNR к GT (дБ)</th>
                    <th class="py-2 px-3 text-pink-500">SSIM к GT</th>
                    <th class="py-2 px-3 text-violet-500">RMSE к GT</th>
                    <th class="py-2 px-3 text-cyan-500">Выигрыш</th>
                </tr>
            `;
        }
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold text-rose-500">Базовый PRNG (без QMC / MIS)</td>
                    <td class="py-2 px-3">${lowSpp}</td>
                    <td class="py-2 px-3">${prngRes.wallTimeMs.toFixed(2)}</td>
                    <td class="py-2 px-3">${cmpPrng.psnr.toFixed(2)} дБ</td>
                    <td class="py-2 px-3">${cmpPrng.ssim.toFixed(4)}</td>
                    <td class="py-2 px-3">${cmpPrng.rmse.toFixed(5)}</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">База</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold text-amber-500">QMC (Halton) + MIS (NEE+BSDF)</td>
                    <td class="py-2 px-3">${lowSpp}</td>
                    <td class="py-2 px-3">${qmcRes.wallTimeMs.toFixed(2)}</td>
                    <td class="py-2 px-3 font-bold">${cmpQmc.psnr.toFixed(2)} дБ</td>
                    <td class="py-2 px-3 font-bold">${cmpQmc.ssim.toFixed(4)}</td>
                    <td class="py-2 px-3">${cmpQmc.rmse.toFixed(5)}</td>
                    <td class="py-2 px-3 text-amber-500 font-bold">${qmcGainDb >= 0 ? '+' : ''}${qmcGainDb.toFixed(2)} дБ</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold text-emerald-500">QMC + MIS + À-Trous Денойзер</td>
                    <td class="py-2 px-3">${lowSpp}</td>
                    <td class="py-2 px-3 font-bold">${qmcTotalWithDenoiseMs.toFixed(2)}</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${cmpDenoised.psnr.toFixed(2)} дБ</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${cmpDenoised.ssim.toFixed(4)}</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${cmpDenoised.rmse.toFixed(5)}</td>
                    <td class="py-2 px-3 text-emerald-500 font-bold">${totalGainDb >= 0 ? '+' : ''}${totalGainDb.toFixed(2)} дБ · ${speedupVsGt.toFixed(1)}× к GT</td>
                </tr>
                <tr>
                    <td class="py-2 px-3 font-sans font-semibold text-blue-500">Эталон Ground Truth (QMC + MIS)</td>
                    <td class="py-2 px-3">${refSpp}</td>
                    <td class="py-2 px-3">${gtRes.wallTimeMs.toFixed(2)}</td>
                    <td class="py-2 px-3 text-blue-500">∞ (Эталон)</td>
                    <td class="py-2 px-3 text-blue-500">1.0000</td>
                    <td class="py-2 px-3">0.00000</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">1.0×</td>
                </tr>
            `;
            window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        const raysTitle = document.getElementById('chart-rays-title');
        const raysSub = document.getElementById('chart-rays-subtitle');
        if (raysTitle) raysTitle.innerText = 'Качество к Ground Truth: PSNR (дБ)';
        if (raysSub) raysSub.innerText = `PRNG → QMC+MIS → À-Trous (${lowSpp} SPP)`;
        if (convTitle) convTitle.innerText = 'Время рендера: Low SPP + Денойзер vs Ground Truth';
        if (convSub) convSub.innerText = `${lowSpp} SPP vs ${refSpp} SPP (${maxThreads}T ${engineMode.toUpperCase()})`;

        lastPerfData = {
            mode: 'denoise_qmc',
            lowSpp,
            gtSpp: refSpp,
            maxThreads,
            engineMode,
            prngRes,
            qmcRes,
            gtRes,
            gbufferMs,
            denoiseMs,
            qmcTotalWithDenoiseMs,
            cmpPrng,
            cmpQmc,
            cmpDenoised,
            totalGainDb,
            speedupVsGt
        };

        drawDenoiseQmcCharts(lastPerfData);
        setProgress(100, `Сравнение завершено: +${totalGainDb.toFixed(2)} дБ при ${speedupVsGt.toFixed(1)}× ускорении`);
        return lastPerfData;
    }

    function drawBatchCharts(batchData) {
        const cLeft = document.getElementById('chart-rays');
        const cRight = document.getElementById('chart-convergence');
        const colors = getThemeChartColors();
        const rows = batchData?.rows || [];
        if (rows.length === 0) return;

        const drawBars = (canvas, valueFn, unit, paletteFn) => {
            const p = prepChart(canvas);
            if (!p) return;
            const { ctx, w, h } = p;
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colors.bg;
            ctx.fillRect(0, 0, w, h);

            const pad = { l: 58, r: 16, t: 22, b: 44 };
            const plotW = w - pad.l - pad.r;
            const plotH = h - pad.t - pad.b;
            const vals = rows.map(valueFn);
            const maxVal = Math.max(...vals, 0.1) * 1.18;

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
                ctx.fillText(`${(maxVal * (1 - g / 4)).toFixed(maxVal >= 10 ? 0 : 1)} ${unit}`, pad.l - 6, y + 3);
            }

            const gap = Math.max(6, Math.min(14, Math.floor(plotW / (rows.length * 4))));
            const barW = Math.max(12, (plotW - gap * (rows.length + 1)) / rows.length);
            rows.forEach((row, idx) => {
                const v = vals[idx];
                const x = pad.l + gap + idx * (barW + gap);
                const bh = Math.max(3, (v / maxVal) * plotH);
                const y = pad.t + plotH - bh;
                ctx.fillStyle = paletteFn(row, idx);
                ctx.beginPath();
                ctx.roundRect(x, y, barW, bh, [5, 5, 0, 0]);
                ctx.fill();

                ctx.fillStyle = colors.text;
                ctx.font = 'bold 9.5px ui-monospace, monospace';
                ctx.textAlign = 'center';
                ctx.fillText(v >= 100 ? v.toFixed(0) : v.toFixed(1), x + barW / 2, Math.max(pad.t + 10, y - 4));

                ctx.save();
                ctx.translate(x + barW / 2, h - 8);
                ctx.fillStyle = colors.muted;
                ctx.font = '9px ui-monospace, monospace';
                const shortLbl = row.shortLabel.length > 10 ? `${row.shortLabel.slice(0, 9)}…` : row.shortLabel;
                ctx.fillText(shortLbl, 0, 0);
                ctx.restore();
            });
        };

        drawBars(cLeft, (r) => r.wallTimeMs, 'ms', (r) => r.color || '#3b82f6');
        drawBars(cRight, (r) => r.mRaysPerSec, 'MR/s', () => '#10b981');
    }

    async function runBatchSuite(helpers) {
        const {
            scene, width, height, targetSpp, drtLens, aoParams,
            ctxA, ctxB, ctxDiff, putRgbaToCanvas, setProgress, hexToVec3f, isCancelled
        } = helpers;

        if (!window.RenderWorkerPool) {
            window.Toast?.error('Недоступно', 'Для пакетного прогона требуется RenderWorkerPool');
            return null;
        }

        const matrixType = document.getElementById('bench-batch-matrix')?.value || 'scenes_core';
        const batchAlgo = document.getElementById('bench-batch-algo')?.value || 'pt';
        const maxThreads = window.RenderWorkerPool.getMaxWorkerCount();
        const engineMode = window.RenderWorkerPool.supportsWasmSimd() ? 'simd' : 'scalar';
        const baseSpp = Math.max(1, Math.min(64, targetSpp || 16));

        const tasks = [];
        if (matrixType === 'scenes_core' || matrixType === 'scenes_all') {
            const keys = matrixType === 'scenes_all'
                ? Object.keys(BENCH_SCENES)
                : ['dof_glossy_bokeh', 'gi_soft_shadows', 'specular_glass', 'obj_duck_prism', 'obj_cornell', 'ao_crevices'];
            const algos = batchAlgo === 'all' ? ['rt', 'drt', 'pt', 'ao'] : [batchAlgo];
            for (const sk of keys) {
                const sc = BENCH_SCENES[sk];
                if (!sc) continue;
                for (const ak of algos) {
                    tasks.push({
                        sceneKey: sk,
                        sceneObj: sc,
                        algoKey: ak,
                        spp: ak === 'rt' ? 1 : baseSpp,
                        useBvh: true,
                        label: `${sc.name.split('(')[0].trim()} · ${BENCH_ALGORITHMS[ak]?.shortName || ak}`,
                        shortLabel: batchAlgo === 'all' ? `${sk.slice(0, 4)}/${ak}` : sk.slice(0, 9),
                        color: BENCH_ALGORITHMS[ak]?.hexColor || '#3b82f6'
                    });
                }
            }
        } else if (matrixType === 'bvh_matrix') {
            const meshScenes = ['obj_duck_prism', 'obj_cornell', 'obj_highpoly_torus'];
            const ak = batchAlgo === 'all' ? 'rt' : batchAlgo;
            for (const sk of meshScenes) {
                const sc = BENCH_SCENES[sk];
                if (!sc) continue;
                tasks.push({
                    sceneKey: sk, sceneObj: sc, algoKey: ak,
                    spp: ak === 'rt' ? 1 : Math.min(8, baseSpp),
                    useBvh: true,
                    label: `${sc.name.split(':')[1]?.trim() || sk} (BVH ON)`,
                    shortLabel: `${sk.slice(4, 8)} ON`,
                    color: '#10b981'
                });
                tasks.push({
                    sceneKey: sk, sceneObj: sc, algoKey: ak,
                    spp: ak === 'rt' ? 1 : Math.min(8, baseSpp),
                    useBvh: false,
                    label: `${sc.name.split(':')[1]?.trim() || sk} (BVH OFF)`,
                    shortLabel: `${sk.slice(4, 8)} OFF`,
                    color: '#f43f5e'
                });
            }
        } else {
            // spp_matrix on current scene
            const ak = batchAlgo === 'all' || batchAlgo === 'rt' ? 'pt' : batchAlgo;
            const sppGrid = [4, 8, 16, 32, 64];
            for (const sppVal of sppGrid) {
                tasks.push({
                    sceneKey: 'current',
                    sceneObj: scene,
                    algoKey: ak,
                    spp: sppVal,
                    useBvh: true,
                    label: `${BENCH_ALGORITHMS[ak]?.shortName || ak} · ${sppVal} SPP`,
                    shortLabel: `${sppVal} SPP`,
                    color: BENCH_ALGORITHMS[ak]?.hexColor || '#f59e0b'
                });
            }
        }

        const pool = window.RenderWorkerPool.createPool({
            workerCount: maxThreads,
            engineMode
        });
        activePool = pool;

        const rows = [];
        const capturedFrames = [];

        try {
            await pool.ensureReady();
            for (let i = 0; i < tasks.length; i++) {
                if (isCancelled()) return null;
                const t = tasks[i];
                const pct = Math.round((i / Math.max(1, tasks.length)) * 95);
                setProgress(pct, `Пакет [${i + 1}/${tasks.length}]: ${t.label}...`);

                const sceneData = window.RenderWorkerPool.serializeSceneObjects(t.sceneObj.objects, { useBvh: t.useBvh });
                const { envMap, textures } = window.RenderWorkerPool.snapshotTextureManager(t.sceneObj.objects);
                const bgColor = hexToVec3f(t.sceneObj.bgColor);

                const res = await pool.renderTiledFrame({
                    algo: t.algoKey,
                    width,
                    height,
                    tileSize: 64,
                    targetSpp: t.spp,
                    sceneData,
                    envMap,
                    textures,
                    fov: t.sceneObj.fov,
                    bgColor,
                    stepIndex: getStepIndexForAlgo(t.algoKey),
                    drtLens: {
                        aperture: t.sceneObj.aperture !== undefined ? t.sceneObj.aperture : drtLens.aperture,
                        focalDistance: t.sceneObj.focalDistance !== undefined ? t.sceneObj.focalDistance : drtLens.focalDistance
                    },
                    aoParams: {
                        ...aoParams,
                        maxDistance: t.sceneObj.aoMaxDistance !== undefined ? t.sceneObj.aoMaxDistance : aoParams.maxDistance
                    },
                    samplingConfig: { useQmc: true, useMis: true },
                    seed: 42
                });
                if (!res || isCancelled()) return null;

                const ms = Math.max(0.01, res.wallTimeMs);
                const row = {
                    index: i + 1,
                    label: t.label,
                    shortLabel: t.shortLabel,
                    algoKey: t.algoKey,
                    algoShort: BENCH_ALGORITHMS[t.algoKey]?.shortName || t.algoKey,
                    useBvh: t.useBvh,
                    spp: t.spp,
                    wallTimeMs: ms,
                    fps: 1000 / ms,
                    totalRays: res.metrics.totalRays,
                    mRaysPerSec: res.metrics.totalRays / (ms * 1000),
                    aabbTests: res.metrics.aabbTests || 0,
                    triangleTests: res.metrics.triangleTests || 0,
                    color: t.color
                };
                rows.push(row);
                capturedFrames.push({ row, rgba: new Uint8ClampedArray(res.rgba) });
            }
        } finally {
            pool.terminate();
            if (activePool === pool) activePool = null;
        }

        if (rows.length === 0) return null;

        // Show 3 representative frames (fastest, median, slowest)
        const sortedByTime = [...capturedFrames].sort((a, b) => a.row.wallTimeMs - b.row.wallTimeMs);
        const pickFirst = sortedByTime[0];
        const pickMid = sortedByTime[Math.floor(sortedByTime.length / 2)];
        const pickLast = sortedByTime[sortedByTime.length - 1];

        const setPreviewCard = (ctxTarget, titleId, badgeId, item) => {
            if (!item) return;
            putRgbaToCanvas(ctxTarget, item.rgba, width, height);
            const tEl = document.getElementById(titleId);
            const bEl = document.getElementById(badgeId);
            if (tEl) tEl.innerText = item.row.label;
            if (bEl) bEl.innerText = `${item.row.wallTimeMs.toFixed(1)} мс (${item.row.mRaysPerSec.toFixed(1)} MR/s)`;
        };
        setPreviewCard(ctxA, 'title-algo-a', 'badge-algo-a-time', pickFirst);
        setPreviewCard(ctxB, 'title-algo-b', 'badge-algo-b-time', pickMid);
        setPreviewCard(ctxDiff, 'title-diff-canvas', 'badge-diff-energy', pickLast);

        const totalMs = rows.reduce((s, r) => s + r.wallTimeMs, 0);
        const avgMRays = rows.reduce((s, r) => s + r.mRaysPerSec, 0) / rows.length;
        const totalRaysSum = rows.reduce((s, r) => s + r.totalRays, 0);
        const fastest = pickFirst.row;
        const slowest = pickLast.row;

        document.getElementById('kpi-slowdown-title').innerText = `Пакетный прогон (${rows.length} тестов)`;
        document.getElementById('kpi-slowdown').innerText = `${totalMs.toFixed(0)} мс`;
        document.getElementById('kpi-slowdown-sub').innerText = `Мин: ${fastest.wallTimeMs.toFixed(1)} мс | Макс: ${slowest.wallTimeMs.toFixed(1)} мс (${maxThreads}T ${engineMode.toUpperCase()})`;

        document.getElementById('kpi-throughput').innerText = `${avgMRays.toFixed(2)} MR/s`;
        document.getElementById('kpi-throughput-sub').innerText = `Средняя по ${rows.length} прогонам (${(totalRaysSum / 1e6).toFixed(1)}M лучей)`;

        document.getElementById('kpi-ray-cost').innerText = `${(slowest.wallTimeMs / Math.max(0.01, fastest.wallTimeMs)).toFixed(1)}×`;
        document.getElementById('kpi-ray-cost-sub').innerText = `Разброс времени (макс / мин)`;

        document.getElementById('kpi-quality-title').innerText = 'Режим матрицы Batch Suite';
        document.getElementById('kpi-quality').innerText = `${rows.length} / ${rows.length}`;
        document.getElementById('kpi-quality-sub').innerText = `Успешно · Готово к экспорту CSV / MD / LaTeX`;

        const thead = document.getElementById('metrics-table-head');
        const tbody = document.getElementById('metrics-table-body');
        if (thead) {
            thead.innerHTML = `
                <tr class="ui-divider-b text-[var(--text-muted)] uppercase text-[10px] font-bold">
                    <th class="py-2 px-3">Тест / Конфигурация</th>
                    <th class="py-2 px-3 text-amber-500">SPP</th>
                    <th class="py-2 px-3 text-blue-500">Время (мс)</th>
                    <th class="py-2 px-3 text-emerald-500">MRays/s</th>
                    <th class="py-2 px-3 text-pink-500">Всего лучей</th>
                    <th class="py-2 px-3 text-cyan-500">AABB / Δ тесты</th>
                </tr>
            `;
        }
        if (tbody) {
            tbody.innerHTML = rows.map((r) => `
                <tr class="hover:bg-[var(--bg-elevated)] transition">
                    <td class="py-2 px-3 font-sans font-semibold text-[var(--text-main)]">${r.index}. ${r.label}</td>
                    <td class="py-2 px-3">${r.spp}</td>
                    <td class="py-2 px-3 font-bold text-blue-400">${r.wallTimeMs.toFixed(2)}</td>
                    <td class="py-2 px-3 font-bold text-emerald-500">${r.mRaysPerSec.toFixed(2)}</td>
                    <td class="py-2 px-3">${Math.round(r.totalRays).toLocaleString()}</td>
                    <td class="py-2 px-3 text-[var(--text-muted)]">${Math.round(r.aabbTests).toLocaleString()} / ${Math.round(r.triangleTests).toLocaleString()}</td>
                </tr>
            `).join('');
            window.BenchAnalytics?.enhanceTableWithTooltips(tbody);
        }

        const convTitle = document.getElementById('chart-conv-title');
        const convSub = document.getElementById('chart-conv-subtitle');
        const raysTitle = document.getElementById('chart-rays-title');
        const raysSub = document.getElementById('chart-rays-subtitle');
        if (raysTitle) raysTitle.innerText = 'Время рендера по прогонам пакета (мс)';
        if (raysSub) raysSub.innerText = `Batch Suite (${rows.length} тестов)`;
        if (convTitle) convTitle.innerText = 'Пропускная способность по прогонам (MRays/s)';
        if (convSub) convSub.innerText = `Batch Suite: ${rows.length} тестов · ${maxThreads}T ${engineMode.toUpperCase()}`;

        lastPerfData = { mode: 'batch_suite', matrixType, batchAlgo, maxThreads, engineMode, rows };
        drawBatchCharts(lastPerfData);
        setProgress(100, `Пакетный прогон завершён (${rows.length} тестов за ${totalMs.toFixed(0)} мс)`);
        return lastPerfData;
    }

    function redrawLastCharts() {
        if (!lastPerfData) return;
        if (lastPerfData.mode === 'scaling') drawScalingCharts(lastPerfData.rows);
        else if (lastPerfData.mode === 'simd_compare') drawSimdCharts(lastPerfData.scalarRes, lastPerfData.simdRes);
        else if (lastPerfData.mode === 'denoise_qmc') drawDenoiseQmcCharts(lastPerfData);
        else if (lastPerfData.mode === 'batch_suite') drawBatchCharts(lastPerfData);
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
        } else if (lastPerfData.mode === 'denoise_qmc') {
            const d = lastPerfData;
            lines = [
                `Режим;Денойзер À-Trous и QMC/MIS;Сцена;${sceneName};Разрешение;${width}x${height};Потоки;${d.maxThreads};Сборка;${d.engineMode}`,
                '',
                'Конфигурация;SPP;Время (мс);PSNR к GT (дБ);SSIM к GT;RMSE к GT',
                `PRNG (без QMC/MIS);${d.lowSpp};${d.prngRes.wallTimeMs.toFixed(2)};${d.cmpPrng.psnr.toFixed(2)};${d.cmpPrng.ssim.toFixed(4)};${d.cmpPrng.rmse.toFixed(5)}`,
                `QMC + MIS;${d.lowSpp};${d.qmcRes.wallTimeMs.toFixed(2)};${d.cmpQmc.psnr.toFixed(2)};${d.cmpQmc.ssim.toFixed(4)};${d.cmpQmc.rmse.toFixed(5)}`,
                `QMC + MIS + À-Trous;${d.lowSpp};${d.qmcTotalWithDenoiseMs.toFixed(2)};${d.cmpDenoised.psnr.toFixed(2)};${d.cmpDenoised.ssim.toFixed(4)};${d.cmpDenoised.rmse.toFixed(5)}`,
                `Ground Truth;${d.gtSpp};${d.gtRes.wallTimeMs.toFixed(2)};INF;1.0000;0.00000`,
                '',
                `G-Buffer (мс);${d.gbufferMs.toFixed(2)};À-Trous (мс);${d.denoiseMs.toFixed(2)};Прирост PSNR (дБ);${d.totalGainDb.toFixed(2)};Ускорение к GT;${d.speedupVsGt.toFixed(2)}x`
            ];
            filename = `benchmark_denoise_qmc_${width}x${height}.csv`;
        } else if (lastPerfData.mode === 'batch_suite') {
            const d = lastPerfData;
            lines = [
                `Режим;Пакетный прогон (Batch Suite);Матрица;${d.matrixType};Алгоритм;${d.batchAlgo};Разрешение;${width}x${height};Потоки;${d.maxThreads};Сборка;${d.engineMode}`,
                '',
                '№;Тест;Алгоритм;BVH;SPP;Время (мс);FPS;MRays/s;Всего лучей;AABB тесты;Треугольные тесты',
                ...d.rows.map((r) => `${r.index};${r.label};${r.algoShort};${r.useBvh ? 'ON' : 'OFF'};${r.spp};${r.wallTimeMs.toFixed(2)};${r.fps.toFixed(2)};${r.mRaysPerSec.toFixed(2)};${Math.round(r.totalRays)};${Math.round(r.aabbTests)};${Math.round(r.triangleTests)}`)
            ];
            filename = `benchmark_batch_${d.matrixType}_${width}x${height}.csv`;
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
        runDenoiseQmcBenchmark,
        runBatchSuite,
        cancelActivePool,
        redrawLastCharts,
        exportLastCsv,
        getLastPerfData: () => lastPerfData
    };
})();
