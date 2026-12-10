window.BenchAnalytics = (() => {
    // -------------------------------------------------------------------------
    // 1. HiDPI Crisp Canvas Helper
    // -------------------------------------------------------------------------
    function prepareCrispCanvas(canvas, fallbackW = 560, fallbackH = 230) {
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
        const cssW = Math.max(180, Math.round((rect && rect.width) || canvas.clientWidth || fallbackW));
        const cssH = Math.max(140, Math.round((rect && rect.height) || canvas.clientHeight || fallbackH));
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2.5);

        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, w: cssW, h: cssH, dpr };
    }

    // -------------------------------------------------------------------------
    // 2. Perceptual SSIM (Structural Similarity Index, Rec.709 Luma, 8x8 window)
    // -------------------------------------------------------------------------
    function computeSSIM(rgbaA, rgbaB, width, height) {
        if (!rgbaA || !rgbaB || width < 8 || height < 8) return 1.0;
        const n = width * height;
        const lumA = new Float32Array(n);
        const lumB = new Float32Array(n);

        for (let i = 0; i < n; i++) {
            const idx = i * 4;
            lumA[i] = 0.2126 * rgbaA[idx] + 0.7152 * rgbaA[idx + 1] + 0.0722 * rgbaA[idx + 2];
            lumB[i] = 0.2126 * rgbaB[idx] + 0.7152 * rgbaB[idx + 1] + 0.0722 * rgbaB[idx + 2];
        }

        const C1 = 6.5025;   // (0.01 * 255)^2
        const C2 = 58.5225;  // (0.03 * 255)^2
        const win = 8;
        const step = 4;
        const winN = win * win;

        let ssimSum = 0.0;
        let winCount = 0;

        for (let y = 0; y <= height - win; y += step) {
            for (let x = 0; x <= width - win; x += step) {
                let sumA = 0.0;
                let sumB = 0.0;
                let sumA2 = 0.0;
                let sumB2 = 0.0;
                let sumAB = 0.0;

                for (let dy = 0; dy < win; dy++) {
                    let rowOff = (y + dy) * width + x;
                    for (let dx = 0; dx < win; dx++) {
                        const a = lumA[rowOff + dx];
                        const b = lumB[rowOff + dx];
                        sumA += a;
                        sumB += b;
                        sumA2 += a * a;
                        sumB2 += b * b;
                        sumAB += a * b;
                    }
                }

                const muA = sumA / winN;
                const muB = sumB / winN;
                const varA = Math.max(0.0, sumA2 / winN - muA * muA);
                const varB = Math.max(0.0, sumB2 / winN - muB * muB);
                const covAB = sumAB / winN - muA * muB;

                const num = (2 * muA * muB + C1) * (2 * covAB + C2);
                const den = (muA * muA + muB * muB + C1) * (varA + varB + C2);
                if (den > 1e-12) {
                    ssimSum += num / den;
                    winCount++;
                }
            }
        }

        if (winCount === 0) return 1.0;
        return Math.max(-1.0, Math.min(1.0, ssimSum / winCount));
    }

    function computePairMetrics(rgbaA, rgbaB, width, height) {
        const pixels = width * height;
        let mseSum = 0;
        let lumSumA = 0;
        let lumSumB = 0;
        for (let i = 0; i < pixels; i++) {
            const idx = i * 4;
            const rA = rgbaA[idx] / 255;
            const gA = rgbaA[idx + 1] / 255;
            const bA = rgbaA[idx + 2] / 255;
            const rB = rgbaB[idx] / 255;
            const gB = rgbaB[idx + 1] / 255;
            const bB = rgbaB[idx + 2] / 255;
            const dr = rA - rB;
            const dg = gA - gB;
            const db = bA - bB;
            mseSum += (dr * dr + dg * dg + db * db) / 3;
            lumSumA += 0.2126 * rA + 0.7152 * gA + 0.0722 * bA;
            lumSumB += 0.2126 * rB + 0.7152 * gB + 0.0722 * bB;
        }
        const mse = mseSum / Math.max(1, pixels);
        const rmse = Math.sqrt(mse);
        const psnr = mse <= 1e-10 ? Infinity : 10 * Math.log10(1.0 / mse);
        const ssim = computeSSIM(rgbaA, rgbaB, width, height);
        const energyDiffPct = lumSumA > 1e-6 ? ((lumSumB - lumSumA) / lumSumA) * 100 : 0;
        return { rmse, psnr, ssim, energyDiffPct };
    }

    // -------------------------------------------------------------------------
    // 3. Metrics Glossary & Adaptive Contextual Help System
    // -------------------------------------------------------------------------
    const METRIC_GLOSSARY = [
        {
            id: 'render_time',
            category: 'perf',
            title: 'Время рендера в Wasm (мс)',
            formula: 'T = t_end − t_start (std::chrono / performance.now)',
            howCollected: 'Замеряется непосредственно внутри C++ WASM (или wall-clock по пулу Web Workers) на один полный кадр при заданных разрешении и SPP.',
            purpose: 'Главная характеристика скорости рендера. Меньше — лучше (< 16.7 мс = 60 FPS, < 33.3 мс = 30 FPS).',
            matchers: ['время рендера', 'время tp', 'время (мс)', 'замедление', 'отношение времени']
        },
        {
            id: 'fps',
            category: 'perf',
            title: 'Эквивалентный FPS',
            formula: 'FPS = 1000 / T_ms',
            howCollected: 'Вычисляется из измеренного времени одного кадра T_ms.',
            purpose: 'Показывает, сколько кадров в секунду можно выводить в реальном времени при текущей конфигурации.',
            matchers: ['эквивалентный fps', 'fps']
        },
        {
            id: 'spp',
            category: 'perf',
            title: 'Сэмплы на пиксель (SPP)',
            formula: 'N_samples = SPP (1 для Whitted RT)',
            howCollected: 'Счётчик накопленных Монте-Карло проходов на пиксель (RenderMetrics.spp).',
            purpose: 'Определяет плотность стохастической выборки: чем выше SPP, тем меньше дисперсия шума (ошибка падает как O(1/√N)).',
            matchers: ['сэмплов на пиксель', 'spp']
        },
        {
            id: 'mrays',
            category: 'perf',
            title: 'Пропускная способность (MRays/s)',
            formula: 'MRays/s = TotalRays / (T_ms × 1000)',
            howCollected: 'Отношение общего числа выпущенных лучей к длительности рендера в секундах (в миллионах лучей в секунду).',
            purpose: 'Оценивает сырую эффективность движка, кэшей, BVH и SIMD независимо от выбранного числа сэмплов. Больше — лучше.',
            matchers: ['пропускная способность', 'mrays/s', 'mrays']
        },
        {
            id: 'ray_cost',
            category: 'rays',
            title: 'Средняя стоимость луча',
            formula: 'Cost = IntersectionTests / TotalRays',
            howCollected: 'В C++ инкрементируется счётчик каждой проверки пересечения примитива, затем делится на общее число лучей.',
            purpose: 'Показывает среднее количество геометрических проверок на один луч — напрямую отражает сложность сцены и качество отсечения BVH. Меньше — лучше.',
            matchers: ['средняя стоимость луча', 'проверок пересечения']
        },
        {
            id: 'primary_rays',
            category: 'rays',
            title: 'Первичные лучи (Primary Rays)',
            formula: 'Primary = Width × Height × SPP',
            howCollected: 'Считаются при генерации лучей из камеры (CameraBasis::generatePrimaryRay / generateThinLensRay).',
            purpose: 'Базовый объём работы трассировщика, линейно зависящий от разрешения экрана и SPP.',
            matchers: ['первичные лучи', 'primary']
        },
        {
            id: 'shadow_rays',
            category: 'rays',
            title: 'Теневые лучи (Shadow / NEE)',
            formula: 'Shadow = сумма проверок видимости источников света',
            howCollected: 'Инкрементируются при каждом тесте видимости источника света в Whitted RT, DRT и Next Event Estimation (Path Tracing).',
            purpose: 'Показывает нагрузку от расчёта прямого освещения и мягких полутеней.',
            matchers: ['теневые лучи', 'shadow', 'nee']
        },
        {
            id: 'secondary_rays',
            category: 'rays',
            title: 'Вторичные и AO-лучи (Bounces & AO)',
            formula: 'Secondary = отражения + преломления + GI-отскоки + AO-лучи',
            howCollected: 'Считаются рекурсивно при зеркальных отражениях, преломлениях Френеля, непрямых GI-отскоках и полусферных лучах RTAO.',
            purpose: 'Показывает «глубину» светового переноса: чем богаче отражения и глобальное освещение, тем выше доля вторичных лучей.',
            matchers: ['вторичные', 'bounces', 'ao лучи']
        },
        {
            id: 'total_rays',
            category: 'rays',
            title: 'Всего выпущено лучей',
            formula: 'TotalRays = Primary + Shadow + Secondary',
            howCollected: 'Суммируется в структуре RenderMetrics ядра C++ по завершении кадра или тайла.',
            purpose: 'Полный трафик лучей за прогон; используется для расчёта MRays/s и сравнения алгоритмической сложности.',
            matchers: ['всего выпущено лучей', 'всего лучей']
        },
        {
            id: 'aabb_tests',
            category: 'rays',
            title: 'Тесты ограничивающих боксов (AABB / BVH)',
            formula: 'aabbTests — число проверок пересечения луч–AABB',
            howCollected: 'Считаются в Mesh::intersect() при обходе узлов BVH-дерева (Binned SAH) — в SIMD-сборке выполняются 128-битными инструкциями.',
            purpose: 'Отражает затраты на навигацию по иерархии BVH вместо перебора всех треугольников.',
            matchers: ['aabb', 'ограничивающих боксов']
        },
        {
            id: 'triangle_tests',
            category: 'rays',
            title: 'Тесты пересечения «луч–треугольник» (Δ)',
            formula: 'triangleTests — число вызовов алгоритма Möller–Trumbore',
            howCollected: 'Инкрементируется в Mesh::intersectTriangle() для каждого проверенного треугольника .obj-меша.',
            purpose: 'Показывает фактическую геометрическую нагрузку на полигональные модели. При включённом BVH падает в десятки раз.',
            matchers: ['луч–треугольник', 'треугольных тестов', 'отсечено треугольников']
        },
        {
            id: 'ibl_lookups',
            category: 'rays',
            title: 'Выборки карты окружения (IBL) и ΔT / ΔE_IBL',
            formula: 'envLookups — число обращений к 360°-панораме',
            howCollected: 'Считаются при промахе луча мимо геометрии сцены и чтении сферической карты окружения.',
            purpose: 'Позволяет оценить накладные расходы (ΔT) и дополнительный световой вклад (ΔE_IBL) освещения по карте окружения.',
            matchers: ['выборки карты окружения', 'накладные расходы ibl', 'световой вклад']
        },
        {
            id: 'psnr',
            category: 'quality',
            title: 'PSNR (Peak Signal-to-Noise Ratio, дБ)',
            formula: 'PSNR = 10 · log10(1 / MSE)',
            howCollected: 'Сравниваются два RGB-буфера (например, текущий рендер и эталон Ground Truth) попиксельно в JS.',
            purpose: 'Классическая логарифмическая метрика сходства изображений. Больше — лучше: 30–35 дБ — хорошее качество, > 38 дБ — почти неотличимо от эталона.',
            matchers: ['psnr', 'сходство с rt', 'прирост качества']
        },
        {
            id: 'rmse',
            category: 'quality',
            title: 'RMSE (Root Mean Square Error)',
            formula: 'RMSE = √( (1 / 3N) Σ (I_B − I_A)² )',
            howCollected: 'Корень из среднеквадратичной ошибки по нормированным RGB-каналам [0, 1] всех пикселей.',
            purpose: 'Оценивает уровень Монте-Карло шума или расхождения между алгоритмами в линейной шкале. Меньше — лучше (0 = идентичные кадры).',
            matchers: ['rmse']
        },
        {
            id: 'ssim',
            category: 'quality',
            title: 'SSIM (Structural Similarity Index)',
            formula: 'SSIM = [(2μ_x μ_y + C₁)(2σ_xy + C₂)] / [(μ_x² + μ_y² + C₁)(σ_x² + σ_y² + C₂)]',
            howCollected: 'Вычисляется по скользящим окнам 8×8 яркости Rec.709 (Wang et al.): сравнивает локальную яркость, контраст и структуру.',
            purpose: 'Перцептивная метрика (0..1), гораздо точнее RMSE/PSNR отражает человеческое восприятие шума, мягких теней и деталей боке. Ближе к 1.0 — лучше.',
            matchers: ['ssim', 'перцептивное сходство']
        },
        {
            id: 'energy_diff',
            category: 'quality',
            title: 'Разница световой энергии ΔE (%)',
            formula: 'ΔE = (Σ L_B − Σ L_A) / Σ L_A × 100%',
            howCollected: 'Сравнивает суммарную яркость (Rec.709 Luma) всего кадра B относительно базового кадра A.',
            purpose: 'Показывает прирост яркости от глобального освещения (GI), IBL-панорамы или затемнение контактных теней (RTAO).',
            matchers: ['разница световой энергии', 'δe', 'энергии']
        },
        {
            id: 'scaling',
            category: 'parallel',
            title: 'Ускорение S_p и Эффективность E_p (Web Workers)',
            formula: 'S_p = T₁ / T_p,   E_p = (S_p / P) × 100%',
            howCollected: 'Серия прогонов тайлового рендера с разным числом потоков P = 1..N через RenderWorkerPool.',
            purpose: 'Оценивает реальное масштабирование по ядрам CPU и накладные расходы синхронизации тайлов (закон Амдала).',
            matchers: ['ускорение sp', 'эффективность ep', 'масштабируемость', 'потоки (p)']
        },
        {
            id: 'simd',
            category: 'parallel',
            title: 'Векторизация WASM SIMD (-msimd128)',
            formula: 'Speedup_SIMD = T_scalar / T_simd',
            howCollected: 'Прямое сравнение двух скомпилированных бинарников: engine.wasm (Scalar) и engine-simd.wasm (128-bit SIMD v128).',
            purpose: 'Демонстрирует аппаратное ускорение проверок AABB/векторов за счёт обработки 4 float за одну инструкцию.',
            matchers: ['simd', 'ускорение simd', 'scalar']
        },
        {
            id: 'denoiser',
            category: 'parallel',
            title: 'Денойзер À-Trous Wavelet + QMC/MIS',
            formula: 'w(p,q) = exp(−ΔC/σ_c − ΔN/σ_n − ΔZ/σ_z)',
            howCollected: 'G-Buffer (нормали, глубина, альбедо) + 3 итерации фильтра À-Trous 5×5 в SceneDiagnostics.denoiseLinear().',
            purpose: 'Показывает, на сколько дБ PSNR и во сколько раз по времени комбинация QMC+MIS+Денойзер приближает 8 SPP к эталону 128+ SPP.',
            matchers: ['à-trous', 'денойзер', 'qmc', 'конфигурация path tracing']
        }
    ];

    const CATEGORY_LABELS = {
        all: 'Все метрики',
        perf: 'Производительность',
        rays: 'Лучи и BVH',
        quality: 'Качество (PSNR / SSIM)',
        parallel: 'Потоки, SIMD и Денойзер'
    };

    function findGlossaryEntry(labelText) {
        const low = String(labelText || '').toLowerCase();
        for (const item of METRIC_GLOSSARY) {
            if (item.matchers.some((m) => low.includes(m))) {
                return item;
            }
        }
        return null;
    }

    let popoverEl = null;
    let popoverHideTimer = null;

    function ensurePopover() {
        if (popoverEl) return popoverEl;
        popoverEl = document.createElement('div');
        popoverEl.id = 'bench-metric-popover';
        popoverEl.className = 'fixed z-50 hidden max-w-xs w-72 p-3 rounded-xl shadow-2xl border border-[var(--border-color)] bg-[var(--bg-panel)] text-[var(--text-main)] text-xs space-y-1.5 pointer-events-auto transition-opacity duration-150';
        popoverEl.addEventListener('mouseenter', () => {
            if (popoverHideTimer) { clearTimeout(popoverHideTimer); popoverHideTimer = null; }
        });
        popoverEl.addEventListener('mouseleave', () => hidePopover(120));
        document.body.appendChild(popoverEl);
        return popoverEl;
    }

    function showPopover(anchorEl, entry) {
        if (!anchorEl || !entry) return;
        if (popoverHideTimer) { clearTimeout(popoverHideTimer); popoverHideTimer = null; }
        const pop = ensurePopover();
        pop.innerHTML = `
            <div class="flex items-start justify-between gap-2">
                <div class="font-bold text-[12px] text-[var(--text-main)] leading-snug">${entry.title}</div>
                <span class="px-1.5 py-0.5 rounded text-[9px] font-mono bg-blue-500/15 text-blue-400 shrink-0">${CATEGORY_LABELS[entry.category] || ''}</span>
            </div>
            <div class="px-2 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-color)] font-mono text-[10px] text-amber-400 break-words">${entry.formula}</div>
            <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">${entry.purpose}</p>
            <div class="pt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)] border-t border-[var(--border-color)]">
                <span class="truncate pr-2">Сбор: ${entry.howCollected.slice(0, 62)}${entry.howCollected.length > 62 ? '…' : ''}</span>
                <button type="button" class="btn-pop-open-help text-blue-400 hover:underline font-semibold shrink-0 cursor-pointer">Справка →</button>
            </div>
        `;
        pop.querySelector('.btn-pop-open-help')?.addEventListener('click', () => {
            hidePopover(0);
            openHelpModal(entry.id);
        });

        pop.classList.remove('hidden');
        const rect = anchorEl.getBoundingClientRect();
        const popRect = pop.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let left = rect.left + rect.width / 2 - popRect.width / 2;
        left = Math.max(12, Math.min(vw - popRect.width - 12, left));

        let top = rect.bottom + 8;
        if (top + popRect.height > vh - 12) {
            top = Math.max(12, rect.top - popRect.height - 8);
        }

        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
    }

    function hidePopover(delayMs = 140) {
        if (!popoverEl) return;
        if (popoverHideTimer) clearTimeout(popoverHideTimer);
        if (delayMs <= 0) {
            popoverEl.classList.add('hidden');
            return;
        }
        popoverHideTimer = setTimeout(() => {
            popoverEl?.classList.add('hidden');
            popoverHideTimer = null;
        }, delayMs);
    }

    function createHelpTriggerButton(entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'metric-help-dot inline-flex items-center justify-center w-4 h-4 ml-1.5 rounded-full text-[9px] font-bold font-mono bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:bg-blue-500/20 hover:text-blue-400 border border-[var(--border-color)] transition cursor-help align-middle shrink-0';
        btn.innerText = '?';
        btn.setAttribute('aria-label', `Справка: ${entry.title}`);
        btn.addEventListener('mouseenter', () => showPopover(btn, entry));
        btn.addEventListener('mouseleave', () => hidePopover(160));
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            showPopover(btn, entry);
        });
        return btn;
    }

    function enhanceTableWithTooltips(tbodyEl) {
        if (!tbodyEl) return;
        const rows = tbodyEl.querySelectorAll('tr');
        rows.forEach((tr) => {
            const firstTd = tr.querySelector('td');
            if (!firstTd || firstTd.querySelector('.metric-help-dot')) return;
            const entry = findGlossaryEntry(firstTd.innerText);
            if (entry) {
                firstTd.appendChild(createHelpTriggerButton(entry));
            }
        });
    }

    function attachKpiTooltips() {
        const mappings = [
            { elId: 'kpi-slowdown-title', entryId: 'render_time' },
            { elId: 'kpi-throughput-title', entryId: 'mrays' },
            { elId: 'kpi-ray-cost-title', entryId: 'ray_cost' },
            { elId: 'kpi-quality-title', entryId: 'ssim' }
        ];
        mappings.forEach(({ elId, entryId }) => {
            const el = document.getElementById(elId);
            if (!el || el.querySelector('.metric-help-dot')) return;
            const entry = METRIC_GLOSSARY.find((m) => m.id === entryId);
            if (entry) el.appendChild(createHelpTriggerButton(entry));
        });
    }

    let helpModalEl = null;

    function openHelpModal(highlightId = null) {
        if (!helpModalEl) {
            helpModalEl = document.createElement('div');
            helpModalEl.id = 'bench-help-modal';
            helpModalEl.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm';
            helpModalEl.innerHTML = `
                <div class="ui-card w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden shadow-2xl border border-[var(--border-color)]">
                    <div class="px-5 py-3.5 ui-divider-b flex items-center justify-between gap-3 shrink-0">
                        <div class="flex items-center gap-2.5">
                            <span class="w-7 h-7 rounded-lg bg-blue-500/15 text-blue-400 flex items-center justify-center text-sm">
                                <i class="fa-solid fa-book-open"></i>
                            </span>
                            <div>
                                <h2 class="text-sm font-bold text-[var(--text-main)]">Справочник метрик BenchLab</h2>
                                <p class="text-[11px] text-[var(--text-muted)]">Как собираются показатели в C++ / WASM, формулы и интерпретация</p>
                            </div>
                        </div>
                        <button type="button" id="btn-close-help-modal" class="ui-btn ui-btn-secondary py-1 px-2.5 text-xs">
                            <i class="fa-solid fa-xmark"></i> Закрыть
                        </button>
                    </div>
                    <div class="px-5 py-3 ui-divider-b flex flex-wrap items-center gap-2 shrink-0 bg-[var(--bg-elevated)]/40">
                        <input id="help-search-input" type="text" placeholder="Поиск метрики (например: SSIM, BVH, MRays, SIMD)..."
                            class="ui-select flex-1 min-w-[200px] px-3 py-1.5 text-xs text-[var(--text-main)]" />
                        <div id="help-category-tabs" class="flex flex-wrap gap-1.5">
                            ${Object.entries(CATEGORY_LABELS).map(([k, lbl]) => `
                                <button type="button" data-help-cat="${k}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[var(--border-color)] cursor-pointer transition ${k === 'all' ? 'bg-blue-500 text-white border-blue-500' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-main)]'}">${lbl}</button>
                            `).join('')}
                        </div>
                    </div>
                    <div id="help-cards-list" class="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3"></div>
                </div>
            `;
            document.body.appendChild(helpModalEl);

            let activeCat = 'all';
            const searchInput = helpModalEl.querySelector('#help-search-input');
            const listEl = helpModalEl.querySelector('#help-cards-list');

            const renderList = (focusId = null) => {
                const q = (searchInput.value || '').trim().toLowerCase();
                const filtered = METRIC_GLOSSARY.filter((m) => {
                    if (activeCat !== 'all' && m.category !== activeCat) return false;
                    if (!q) return true;
                    return (
                        m.title.toLowerCase().includes(q) ||
                        m.formula.toLowerCase().includes(q) ||
                        m.purpose.toLowerCase().includes(q) ||
                        m.howCollected.toLowerCase().includes(q)
                    );
                });

                listEl.innerHTML = filtered.length === 0
                    ? `<div class="col-span-full py-10 text-center text-xs text-[var(--text-muted)]">Ничего не найдено по запросу «${q}»</div>`
                    : filtered.map((m) => `
                        <div data-metric-card="${m.id}" class="ui-subcard p-3.5 space-y-2 border ${focusId === m.id ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-[var(--border-color)]'}">
                            <div class="flex items-start justify-between gap-2">
                                <div class="font-bold text-xs text-[var(--text-main)]">${m.title}</div>
                                <span class="px-1.5 py-0.5 rounded text-[9px] font-mono bg-blue-500/10 text-blue-400 shrink-0">${CATEGORY_LABELS[m.category]}</span>
                            </div>
                            <div class="px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-color)] font-mono text-[10px] text-amber-400 break-words">${m.formula}</div>
                            <div class="text-[11px] text-[var(--text-main)] leading-relaxed">${m.purpose}</div>
                            <div class="text-[10px] text-[var(--text-muted)] leading-relaxed"><span class="font-semibold text-[var(--text-main)]">Сбор:</span> ${m.howCollected}</div>
                        </div>
                    `).join('');

                if (focusId) {
                    const card = listEl.querySelector(`[data-metric-card="${focusId}"]`);
                    card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            };

            helpModalEl._renderList = renderList;

            helpModalEl.querySelectorAll('[data-help-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeCat = btn.dataset.helpCat;
                    helpModalEl.querySelectorAll('[data-help-cat]').forEach((b) => {
                        const on = b.dataset.helpCat === activeCat;
                        b.className = on
                            ? 'px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-blue-500 text-white border-blue-500 cursor-pointer transition'
                            : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer transition';
                    });
                    renderList();
                });
            });

            searchInput.addEventListener('input', () => renderList());
            helpModalEl.querySelector('#btn-close-help-modal').addEventListener('click', () => {
                helpModalEl.classList.add('hidden');
            });
            helpModalEl.addEventListener('click', (e) => {
                if (e.target === helpModalEl) helpModalEl.classList.add('hidden');
            });
        }

        helpModalEl.classList.remove('hidden');
        helpModalEl._renderList(highlightId);
    }

    // -------------------------------------------------------------------------
    // 4. Interactive Split-View (Curtain) + 4x Loupe Inspector
    // -------------------------------------------------------------------------
    let splitModalEl = null;

    function getVisibleRenderCanvases() {
        const defs = [
            { id: 'canvas-algo-a', titleId: 'title-algo-a', badgeId: 'badge-algo-a-time', cardId: null },
            { id: 'canvas-algo-b', titleId: 'title-algo-b', badgeId: 'badge-algo-b-time', cardId: null },
            { id: 'canvas-diff', titleId: 'title-diff-canvas', badgeId: 'badge-diff-energy', cardId: null },
            { id: 'canvas-algo-d', titleId: 'title-algo-d', badgeId: 'badge-algo-d-time', cardId: 'card-algo-d' }
        ];

        const slots = [];
        defs.forEach((d) => {
            const card = d.cardId ? document.getElementById(d.cardId) : null;
            if (card && card.classList.contains('hidden')) return;
            const canvas = document.getElementById(d.id);
            if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;
            const title = document.getElementById(d.titleId)?.innerText?.trim() || d.id;
            const badge = document.getElementById(d.badgeId)?.innerText?.trim() || '';
            slots.push({ id: d.id, canvas, title, badge });
        });
        return slots;
    }

    function openSplitView(initialLeftId = null, initialRightId = null) {
        const slots = getVisibleRenderCanvases();
        if (slots.length < 2) {
            window.Toast?.warning('Недостаточно кадров', 'Сначала запустите тест, чтобы сравнить минимум 2 кадра');
            return;
        }

        if (!splitModalEl) {
            splitModalEl = document.createElement('div');
            splitModalEl.id = 'bench-splitview-modal';
            splitModalEl.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-3 md:p-5 bg-black/75 backdrop-blur-sm';
            splitModalEl.innerHTML = `
                <div class="ui-card w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-[var(--border-color)]">
                    <div class="px-4 py-3 ui-divider-b flex flex-wrap items-center justify-between gap-2 shrink-0">
                        <div class="flex items-center gap-2">
                            <span class="w-7 h-7 rounded-lg bg-violet-500/15 text-violet-400 flex items-center justify-center text-xs">
                                <i class="fa-solid fa-table-columns"></i>
                            </span>
                            <div>
                                <h2 class="text-sm font-bold text-[var(--text-main)]">Интерактивная шторка (Split-View) и Лупа</h2>
                                <div id="split-pair-metrics" class="text-[11px] font-mono text-[var(--text-muted)]">PSNR: -- | SSIM: -- | RMSE: --</div>
                            </div>
                        </div>

                        <div class="flex flex-wrap items-center gap-2">
                            <div class="flex items-center gap-1.5 text-xs">
                                <span class="text-[var(--text-muted)] font-mono">Слева:</span>
                                <select id="split-left-select" class="ui-select px-2 py-1 text-xs font-semibold text-pink-400 cursor-pointer"></select>
                            </div>
                            <div class="flex items-center gap-1.5 text-xs">
                                <span class="text-[var(--text-muted)] font-mono">Справа:</span>
                                <select id="split-right-select" class="ui-select px-2 py-1 text-xs font-semibold text-emerald-400 cursor-pointer"></select>
                            </div>
                            <select id="split-loupe-zoom" class="ui-select px-2 py-1 text-xs font-mono text-amber-400 cursor-pointer" title="Увеличение лупы при наведении">
                                <option value="0">Лупа: Выкл</option>
                                <option value="2">Лупа: 2×</option>
                                <option value="4" selected>Лупа: 4×</option>
                                <option value="8">Лупа: 8×</option>
                            </select>
                            <button type="button" id="btn-download-split-png" class="ui-btn ui-btn-secondary py-1 px-2.5 text-xs text-cyan-400">
                                <i class="fa-solid fa-download"></i> PNG
                            </button>
                            <button type="button" id="btn-close-split" class="ui-btn ui-btn-secondary py-1 px-2.5 text-xs">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    </div>

                    <div class="flex-1 bg-black relative overflow-hidden flex items-center justify-center p-3 min-h-[340px]">
                        <div id="split-stage" class="relative max-w-full max-h-full select-none cursor-ew-resize">
                            <canvas id="split-canvas" class="max-w-full max-h-[72vh] object-contain block rounded-lg border border-white/10"></canvas>
                        </div>
                    </div>

                    <div class="px-4 py-2 ui-divider-t flex flex-wrap items-center justify-between text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                        <span>Перетаскивайте шторку мышью (или стрелками ←/→) · Наведите курсор для 4× лупы «До | После»</span>
                        <span id="split-pos-label" class="text-blue-400 font-bold">Шторка: 50%</span>
                    </div>
                </div>
            `;
            document.body.appendChild(splitModalEl);

            const splitCanvas = splitModalEl.querySelector('#split-canvas');
            const splitCtx = splitCanvas.getContext('2d');
            const leftSel = splitModalEl.querySelector('#split-left-select');
            const rightSel = splitModalEl.querySelector('#split-right-select');
            const zoomSel = splitModalEl.querySelector('#split-loupe-zoom');
            const metricsEl = splitModalEl.querySelector('#split-pair-metrics');
            const posLabel = splitModalEl.querySelector('#split-pos-label');

            let currentSlots = [];
            let splitRatio = 0.5;
            let draggingDivider = false;
            let hoverNorm = null;

            const getSlotById = (id) => currentSlots.find((s) => s.id === id) || currentSlots[0];

            const recomputePairStats = () => {
                const sL = getSlotById(leftSel.value);
                const sR = getSlotById(rightSel.value);
                if (!sL || !sR || sL.canvas.width !== sR.canvas.width || sL.canvas.height !== sR.canvas.height) {
                    metricsEl.innerText = 'Выберите два кадра одного разрешения';
                    return;
                }
                const w = sL.canvas.width;
                const h = sL.canvas.height;
                const imgL = sL.canvas.getContext('2d').getImageData(0, 0, w, h).data;
                const imgR = sR.canvas.getContext('2d').getImageData(0, 0, w, h).data;
                const stats = computePairMetrics(imgL, imgR, w, h);
                const psnrStr = Number.isFinite(stats.psnr) ? `${stats.psnr.toFixed(2)} дБ` : '∞ дБ';
                metricsEl.innerText = `SSIM: ${stats.ssim.toFixed(4)} | PSNR: ${psnrStr} | RMSE: ${stats.rmse.toFixed(4)} | ΔE: ${stats.energyDiffPct >= 0 ? '+' : ''}${stats.energyDiffPct.toFixed(2)}%`;
            };

            const drawSplitFrame = () => {
                const sL = getSlotById(leftSel.value);
                const sR = getSlotById(rightSel.value);
                if (!sL || !sR) return;

                const w = sL.canvas.width;
                const h = sL.canvas.height;
                if (splitCanvas.width !== w || splitCanvas.height !== h) {
                    splitCanvas.width = w;
                    splitCanvas.height = h;
                }

                const splitX = Math.round(w * splitRatio);
                splitCtx.clearRect(0, 0, w, h);

                // Left side
                splitCtx.save();
                splitCtx.beginPath();
                splitCtx.rect(0, 0, splitX, h);
                splitCtx.clip();
                splitCtx.drawImage(sL.canvas, 0, 0, w, h);
                splitCtx.restore();

                // Right side
                splitCtx.save();
                splitCtx.beginPath();
                splitCtx.rect(splitX, 0, w - splitX, h);
                splitCtx.clip();
                splitCtx.drawImage(sR.canvas, 0, 0, w, h);
                splitCtx.restore();

                // Divider line & handle
                splitCtx.save();
                splitCtx.strokeStyle = '#ffffff';
                splitCtx.lineWidth = 2;
                splitCtx.shadowColor = 'rgba(0,0,0,0.85)';
                splitCtx.shadowBlur = 4;
                splitCtx.beginPath();
                splitCtx.moveTo(splitX, 0);
                splitCtx.lineTo(splitX, h);
                splitCtx.stroke();

                splitCtx.fillStyle = '#0f172a';
                splitCtx.beginPath();
                splitCtx.arc(splitX, h / 2, 14, 0, Math.PI * 2);
                splitCtx.fill();
                splitCtx.stroke();
                splitCtx.fillStyle = '#ffffff';
                splitCtx.font = 'bold 12px monospace';
                splitCtx.textAlign = 'center';
                splitCtx.textBaseline = 'middle';
                splitCtx.fillText('⇄', splitX, h / 2);
                splitCtx.restore();

                // Labels top-left / top-right
                const drawTag = (text, x, alignLeft) => {
                    splitCtx.save();
                    splitCtx.font = 'bold 11px monospace';
                    const tw = splitCtx.measureText(text).width + 14;
                    const bx = alignLeft ? x : x - tw;
                    splitCtx.fillStyle = 'rgba(15, 23, 42, 0.78)';
                    splitCtx.fillRect(bx, 10, tw, 22);
                    splitCtx.strokeStyle = 'rgba(255,255,255,0.22)';
                    splitCtx.strokeRect(bx, 10, tw, 22);
                    splitCtx.fillStyle = '#f8fafc';
                    splitCtx.textAlign = 'left';
                    splitCtx.textBaseline = 'middle';
                    splitCtx.fillText(text, bx + 7, 21);
                    splitCtx.restore();
                };
                drawTag(`◀ ${sL.title}`, 10, true);
                drawTag(`${sR.title} ▶`, w - 10, false);

                // 4x Loupe (Side-by-side split inside magnifier!)
                const zoom = parseInt(zoomSel.value, 10) || 0;
                if (zoom > 0 && hoverNorm) {
                    const cx = Math.round(hoverNorm.x * w);
                    const cy = Math.round(hoverNorm.y * h);
                    const loupeW = Math.min(240, Math.round(w * 0.34));
                    const loupeH = Math.min(160, Math.round(h * 0.42));
                    const srcW = Math.max(8, Math.round(loupeW / zoom));
                    const srcH = Math.max(8, Math.round(loupeH / zoom));

                    let lx = cx + 20;
                    let ly = cy - loupeH / 2;
                    if (lx + loupeW > w - 10) lx = cx - loupeW - 20;
                    lx = Math.max(10, Math.min(w - loupeW - 10, lx));
                    ly = Math.max(40, Math.min(h - loupeH - 10, ly));

                    const sx = Math.max(0, Math.min(w - srcW, Math.round(cx - srcW / 2)));
                    const sy = Math.max(0, Math.min(h - srcH, Math.round(cy - srcH / 2)));
                    const halfLoupe = Math.round(loupeW / 2);

                    // Target crosshair on main image
                    splitCtx.save();
                    splitCtx.strokeStyle = '#fbbf24';
                    splitCtx.lineWidth = 1.5;
                    splitCtx.strokeRect(sx, sy, srcW, srcH);

                    // Loupe frame
                    splitCtx.fillStyle = '#020617';
                    splitCtx.fillRect(lx - 2, ly - 2, loupeW + 4, loupeH + 4);
                    splitCtx.imageSmoothingEnabled = false;

                    // Left half of loupe = Left image
                    splitCtx.save();
                    splitCtx.beginPath();
                    splitCtx.rect(lx, ly, halfLoupe, loupeH);
                    splitCtx.clip();
                    splitCtx.drawImage(sL.canvas, sx, sy, srcW, srcH, lx, ly, loupeW, loupeH);
                    splitCtx.restore();

                    // Right half of loupe = Right image
                    splitCtx.save();
                    splitCtx.beginPath();
                    splitCtx.rect(lx + halfLoupe, ly, loupeW - halfLoupe, loupeH);
                    splitCtx.clip();
                    splitCtx.drawImage(sR.canvas, sx, sy, srcW, srcH, lx, ly, loupeW, loupeH);
                    splitCtx.restore();

                    // Loupe center divider + border + zoom badge
                    splitCtx.strokeStyle = '#fbbf24';
                    splitCtx.lineWidth = 2;
                    splitCtx.strokeRect(lx, ly, loupeW, loupeH);
                    splitCtx.strokeStyle = 'rgba(255,255,255,0.85)';
                    splitCtx.lineWidth = 1;
                    splitCtx.beginPath();
                    splitCtx.moveTo(lx + halfLoupe, ly);
                    splitCtx.lineTo(lx + halfLoupe, ly + loupeH);
                    splitCtx.stroke();

                    splitCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
                    splitCtx.fillRect(lx, ly + loupeH - 18, loupeW, 18);
                    splitCtx.fillStyle = '#fde68a';
                    splitCtx.font = 'bold 10px monospace';
                    splitCtx.textAlign = 'center';
                    splitCtx.textBaseline = 'middle';
                    splitCtx.fillText(`Лупа ${zoom}× · Лев | Прав (${cx},${cy})`, lx + loupeW / 2, ly + loupeH - 9);
                    splitCtx.restore();
                }

                posLabel.innerText = `Шторка: ${Math.round(splitRatio * 100)}%`;
            };

            const getNorm = (e) => {
                const r = splitCanvas.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) return null;
                return {
                    x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
                    y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
                };
            };

            splitCanvas.addEventListener('pointerdown', (e) => {
                const n = getNorm(e);
                if (!n) return;
                draggingDivider = true;
                splitRatio = n.x;
                hoverNorm = n;
                try { splitCanvas.setPointerCapture(e.pointerId); } catch (_) {}
                drawSplitFrame();
            });
            splitCanvas.addEventListener('pointermove', (e) => {
                const n = getNorm(e);
                if (!n) return;
                hoverNorm = n;
                if (draggingDivider) {
                    splitRatio = n.x;
                }
                drawSplitFrame();
            });
            splitCanvas.addEventListener('pointerup', (e) => {
                draggingDivider = false;
                try { splitCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
            });
            splitCanvas.addEventListener('pointerleave', () => {
                if (!draggingDivider) {
                    hoverNorm = null;
                    drawSplitFrame();
                }
            });

            leftSel.addEventListener('change', () => { recomputePairStats(); drawSplitFrame(); });
            rightSel.addEventListener('change', () => { recomputePairStats(); drawSplitFrame(); });
            zoomSel.addEventListener('change', () => drawSplitFrame());

            splitModalEl.querySelector('#btn-download-split-png').addEventListener('click', () => {
                hoverNorm = null;
                drawSplitFrame();
                downloadCanvasPng(splitCanvas, `benchlab_split_${Date.now()}.png`, false);
            });

            splitModalEl.querySelector('#btn-close-split').addEventListener('click', () => {
                splitModalEl.classList.add('hidden');
            });
            splitModalEl.addEventListener('click', (e) => {
                if (e.target === splitModalEl) splitModalEl.classList.add('hidden');
            });

            window.addEventListener('keydown', (e) => {
                if (splitModalEl.classList.contains('hidden')) return;
                if (e.key === 'Escape') {
                    splitModalEl.classList.add('hidden');
                } else if (e.key === 'ArrowLeft') {
                    splitRatio = Math.max(0.02, splitRatio - 0.03);
                    drawSplitFrame();
                } else if (e.key === 'ArrowRight') {
                    splitRatio = Math.min(0.98, splitRatio + 0.03);
                    drawSplitFrame();
                }
            });

            splitModalEl._openWithSlots = (newSlots, leftId, rightId) => {
                currentSlots = newSlots;
                const optsHtml = currentSlots.map((s) => `<option value="${s.id}">${s.title}</option>`).join('');
                leftSel.innerHTML = optsHtml;
                rightSel.innerHTML = optsHtml;
                leftSel.value = (leftId && currentSlots.some((s) => s.id === leftId)) ? leftId : currentSlots[0].id;
                rightSel.value = (rightId && currentSlots.some((s) => s.id === rightId))
                    ? rightId
                    : (currentSlots[1]?.id || currentSlots[0].id);
                splitRatio = 0.5;
                hoverNorm = null;
                recomputePairStats();
                drawSplitFrame();
            };
        }

        splitModalEl.classList.remove('hidden');
        splitModalEl._openWithSlots(slots, initialLeftId, initialRightId);
    }

    // -------------------------------------------------------------------------
    // 5. Export Utilities (PNG, PNG Collage, Markdown, LaTeX)
    // -------------------------------------------------------------------------
    function downloadCanvasPng(canvas, filename = 'benchlab.png', fillThemeBg = true) {
        if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
            window.Toast?.warning('Нечего сохранять', 'Канвас пуст');
            return false;
        }
        let sourceCanvas = canvas;
        if (fillThemeBg) {
            const tmp = document.createElement('canvas');
            tmp.width = canvas.width;
            tmp.height = canvas.height;
            const tctx = tmp.getContext('2d');
            const isDark = document.body.classList.contains('dark-theme') ||
                document.documentElement.classList.contains('dark-theme');
            tctx.fillStyle = isDark ? '#111114' : '#ffffff';
            tctx.fillRect(0, 0, tmp.width, tmp.height);
            tctx.drawImage(canvas, 0, 0);
            sourceCanvas = tmp;
        }

        const url = sourceCanvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        window.Toast?.success('PNG сохранён', filename);
        return true;
    }

    function downloadAllCanvasesCollage(filename = 'benchlab_collage.png') {
        const slots = getVisibleRenderCanvases();
        if (slots.length === 0) {
            window.Toast?.warning('Нет кадров', 'Сначала выполните рендер');
            return false;
        }
        const cols = slots.length === 4 ? 2 : slots.length;
        const rows = Math.ceil(slots.length / cols);
        const cellW = slots[0].canvas.width;
        const cellH = slots[0].canvas.height;
        const pad = 16;
        const headerH = 30;

        const out = document.createElement('canvas');
        out.width = cols * cellW + (cols + 1) * pad;
        out.height = rows * (cellH + headerH) + (rows + 1) * pad;
        const ctx = out.getContext('2d');

        const isDark = document.body.classList.contains('dark-theme') ||
            document.documentElement.classList.contains('dark-theme');
        ctx.fillStyle = isDark ? '#0b0c10' : '#f1f5f9';
        ctx.fillRect(0, 0, out.width, out.height);

        slots.forEach((slot, idx) => {
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            const x = pad + c * (cellW + pad);
            const y = pad + r * (cellH + headerH + pad);

            ctx.fillStyle = isDark ? '#18181b' : '#ffffff';
            ctx.fillRect(x, y, cellW, headerH);
            ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
            ctx.font = 'bold 13px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(slot.title, x + 10, y + 19);

            if (slot.badge) {
                ctx.fillStyle = isDark ? '#38bdf8' : '#2563eb';
                ctx.font = 'bold 12px monospace';
                ctx.textAlign = 'right';
                ctx.fillText(slot.badge, x + cellW - 10, y + 19);
            }

            ctx.drawImage(slot.canvas, x, y + headerH, cellW, cellH);
        });

        return downloadCanvasPng(out, filename, false);
    }

    function extractCurrentTableData() {
        const thead = document.getElementById('metrics-table-head');
        const tbody = document.getElementById('metrics-table-body');
        if (!thead || !tbody) return null;

        const cleanCellText = (cell) => {
            const clone = cell.cloneNode(true);
            clone.querySelectorAll('.metric-help-dot').forEach((n) => n.remove());
            return clone.innerText.replace(/\s+/g, ' ').trim();
        };

        const headers = Array.from(thead.querySelectorAll('th')).map(cleanCellText);
        const rows = Array.from(tbody.querySelectorAll('tr'))
            .map((tr) => Array.from(tr.querySelectorAll('td')).map(cleanCellText))
            .filter((r) => r.length > 1);

        if (headers.length === 0 || rows.length === 0) return null;
        return { headers, rows };
    }

    function formatTableMarkdown(tableData) {
        if (!tableData) return '';
        const esc = (s) => String(s).replace(/\|/g, '\\|');
        const headerLine = `| ${tableData.headers.map(esc).join(' | ')} |`;
        const sepLine = `| ${tableData.headers.map((_, i) => (i === 0 ? ':---' : '---:')).join(' | ')} |`;
        const bodyLines = tableData.rows.map((r) => `| ${r.map(esc).join(' | ')} |`);
        return [headerLine, sepLine, ...bodyLines].join('\n');
    }

    function escapeLatex(str) {
        return String(str)
            .replace(/\\/g, '\\textbackslash{}')
            .replace(/([&%$#_{}])/g, '\\$1')
            .replace(/~/g, '\\textasciitilde{}')
            .replace(/\^/g, '\\textasciicircum{}')
            .replace(/×/g, '$\\times$')
            .replace(/Δ/g, '$\\Delta$')
            .replace(/∞/g, '$\\infty$')
            .replace(/−/g, '-');
    }

    function formatTableLatex(tableData, caption = 'Результаты бенчмарка BenchLab') {
        if (!tableData) return '';
        const colSpec = tableData.headers.map((_, i) => (i === 0 ? 'l' : 'r')).join('');
        const headRow = tableData.headers.map((h) => `\\textbf{${escapeLatex(h)}}`).join(' & ') + ' \\\\';
        const bodyRows = tableData.rows.map((r) => '        ' + r.map(escapeLatex).join(' & ') + ' \\\\');
        return [
            '\\begin{table}[htbp]',
            '    \\centering',
            `    \\caption{${escapeLatex(caption)}}`,
            `    \\begin{tabular}{${colSpec}}`,
            '        \\toprule',
            `        ${headRow}`,
            '        \\midrule',
            ...bodyRows,
            '        \\bottomrule',
            '    \\end{tabular}',
            '\\end{table}'
        ].join('\n');
    }

    async function copyTextToClipboard(text, successTitle, successDetail) {
        if (!text) {
            window.Toast?.warning('Нет данных', 'Сначала запустите тест для заполнения таблицы');
            return false;
        }
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            window.Toast?.success(successTitle, successDetail);
            return true;
        } catch (err) {
            console.warn('Clipboard copy failed:', err);
            window.Toast?.error('Ошибка буфера обмена', 'Разрешите доступ к буферу обмена в браузере');
            return false;
        }
    }

    async function copyTableAsMarkdown() {
        const data = extractCurrentTableData();
        const md = formatTableMarkdown(data);
        return copyTextToClipboard(md, 'Таблица скопирована (Markdown)', `${data ? data.rows.length : 0} строк готовы к вставке`);
    }

    async function copyTableAsLatex(caption) {
        const data = extractCurrentTableData();
        const tex = formatTableLatex(data, caption);
        return copyTextToClipboard(tex, 'Таблица скопирована (LaTeX)', 'Формат booktabs готов для статьи / ВКР');
    }

    return {
        prepareCrispCanvas,
        computeSSIM,
        computePairMetrics,
        METRIC_GLOSSARY,
        findGlossaryEntry,
        enhanceTableWithTooltips,
        attachKpiTooltips,
        openHelpModal,
        openSplitView,
        downloadCanvasPng,
        downloadAllCanvasesCollage,
        formatTableMarkdown,
        formatTableLatex,
        copyTableAsMarkdown,
        copyTableAsLatex
    };
})();
