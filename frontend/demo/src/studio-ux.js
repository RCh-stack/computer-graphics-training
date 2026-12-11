window.StudioUX = (() => {
    const PRACTICE_STORAGE_KEY = 'vl_practice_completed_v1';

    // -------------------------------------------------------------------------
    // 1. Deep Links Parser (Theory -> Lab)
    // -------------------------------------------------------------------------
    function parseDeepLinkParams(searchStr = null) {
        const raw = searchStr !== null ? searchStr : (typeof window !== 'undefined' ? window.location.search : '');
        const sp = new URLSearchParams(raw);
        const getNum = (k) => {
            if (!sp.has(k)) return null;
            const v = parseFloat(sp.get(k));
            return Number.isFinite(v) ? v : null;
        };
        const getInt = (k) => {
            if (!sp.has(k)) return null;
            const v = parseInt(sp.get(k), 10);
            return Number.isFinite(v) ? v : null;
        };
        const getBool = (k) => {
            if (!sp.has(k)) return null;
            const v = String(sp.get(k)).toLowerCase();
            return v === '1' || v === 'true' || v === 'yes';
        };

        const params = {
            hasAny: sp.toString().length > 0,
            from: sp.get('from') || null,
            lesson: sp.get('lesson') || null,
            preset: sp.get('preset') || null,
            step: getInt('step'),
            fov: getNum('fov'),
            spp: getInt('spp'),
            aperture: getNum('aperture'),
            focus: getNum('focus'),
            aoDist: getNum('aoDist'),
            aoRays: getInt('aoRays'),
            aoOutput: getInt('aoOutput'),
            aoFalloff: getNum('aoFalloff'),
            aov: getInt('aov'),
            denoise: getBool('denoise'),
            qmc: getBool('qmc'),
            mis: getBool('mis'),
            challenge: sp.get('challenge') || null
        };
        return params;
    }

    function mountTheoryBackLink(params) {
        if (!params || params.from !== 'theory') return;
        const headerLeft = document.querySelector('header > div:first-child');
        if (!headerLeft || document.getElementById('btn-back-to-theory')) return;
        const href = params.lesson
            ? `../theory/index.html#${encodeURIComponent(params.lesson)}`
            : '../theory/index.html';
        const link = document.createElement('a');
        link.id = 'btn-back-to-theory';
        link.href = href;
        link.className = 'ui-btn ui-btn-soft py-1 px-2.5 text-xs';
        link.innerHTML = '<i class="fa-solid fa-book-open"></i><span class="hidden md:inline">К уроку теории</span>';
        headerLeft.appendChild(link);
    }

    // -------------------------------------------------------------------------
    // 2. Scene JSON Import / Export (Compatible across all 4 studios + BenchLab)
    // -------------------------------------------------------------------------
    function serializeSceneToJson({ studio, name, fov, bgColor, camera, lens, ao, objects }) {
        const cleanObjects = (objects || []).map((obj) => {
            const copy = { ...obj };
            delete copy._bvhNodeCount;
            if (copy.albedo) copy.albedo = { ...copy.albedo };
            if (copy.geometry && copy.geometry.flatVerts && copy.geometry.flatIndices) {
                copy.geometry = {
                    flatVerts: Array.from(copy.geometry.flatVerts),
                    flatIndices: Array.from(copy.geometry.flatIndices),
                    vertexCount: copy.geometry.vertexCount,
                    triangleCount: copy.geometry.triangleCount
                };
            }
            return copy;
        });

        return {
            format: 'virtuallab-scene',
            version: 1,
            exportedAt: new Date().toISOString(),
            studio: studio || 'unknown',
            name: name || `Пользовательская сцена (${studio || 'Lab'})`,
            fov: Number(fov) || 1.2,
            bgColor: bgColor || '#141b29',
            camera: camera ? {
                position: { ...camera.position },
                target: { ...camera.target },
                up: { ...camera.up }
            } : null,
            lens: lens ? {
                aperture: Number(lens.aperture) || 0.2,
                focalDistance: Number(lens.focalDistance) || 11.5
            } : null,
            ao: ao ? { ...ao } : null,
            objects: cleanObjects
        };
    }

    function exportSceneJsonFile(payload, filenamePrefix = 'scene') {
        const doc = serializeSceneToJson(payload);
        const json = JSON.stringify(doc, null, 2);
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const filename = `${filenamePrefix}_${ts}.json`;
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        window.Toast?.success('Сцена экспортирована в JSON', `${filename} (${doc.objects.length} объектов)`);
        return doc;
    }

    function parseSceneJsonText(rawText) {
        let parsed;
        try {
            parsed = JSON.parse(String(rawText || ''));
        } catch (err) {
            throw new Error('Некорректный JSON-файл сцены');
        }
        if (!parsed || !Array.isArray(parsed.objects) || parsed.objects.length === 0) {
            throw new Error('В JSON-файле отсутствует непустой массив objects');
        }

        const normalizedObjects = parsed.objects
            .filter((o) => o && (o.type === 'sphere' || o.type === 'mesh' || o.type === 'light'))
            .map((o, idx) => ({
                ...o,
                id: o.id || `imp_${o.type}_${Date.now()}_${idx}`,
                name: o.name || `${o.type === 'sphere' ? 'Сфера' : o.type === 'mesh' ? '3D-модель' : 'Источник'} ${idx + 1}`,
                x: Number(o.x) || 0,
                y: Number(o.y) || 0,
                z: Number(o.z) || (o.type === 'light' ? 5 : -10),
                albedo: o.albedo ? {
                    x: Number(o.albedo.x) || 0,
                    y: Number(o.albedo.y) || 0,
                    z: Number(o.albedo.z) || 0,
                    w: Number(o.albedo.w) || 0
                } : undefined
            }));

        if (normalizedObjects.length === 0) {
            throw new Error('Не найдено ни одного поддерживаемого объекта (sphere / mesh / light)');
        }

        return {
            format: parsed.format || 'virtuallab-scene',
            name: String(parsed.name || 'Импортированная сцена').slice(0, 80),
            studio: parsed.studio || 'custom',
            fov: Number.isFinite(Number(parsed.fov)) ? Math.max(0.5, Math.min(2.5, Number(parsed.fov))) : 1.2,
            bgColor: typeof parsed.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.bgColor) ? parsed.bgColor : '#141b29',
            camera: parsed.camera && parsed.camera.position && parsed.camera.target ? parsed.camera : null,
            lens: parsed.lens || null,
            ao: parsed.ao || null,
            objects: normalizedObjects
        };
    }

    function openJsonFileDialog(onParsed) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const sceneDoc = parseSceneJsonText(reader.result);
                    if (!sceneDoc.name || sceneDoc.name === 'Импортированная сцена') {
                        sceneDoc.name = file.name.replace(/\.json$/i, '');
                    }
                    onParsed(sceneDoc, file.name);
                } catch (err) {
                    window.Toast?.error('Ошибка импорта JSON', err.message || 'Неверный формат сцены');
                }
            };
            reader.readAsText(file);
        });
        input.click();
    }

    // -------------------------------------------------------------------------
    // 3. Pixel Ray Debugger UI Panel + Canvas Crosshair
    // -------------------------------------------------------------------------
    let rayPanelEl = null;

    function clamp255(v) {
        return Math.max(0, Math.min(255, Math.round((Number(v) || 0) * 255)));
    }

    function rgbToHex(c) {
        if (!c) return '#000000';
        const r = clamp255(c.r).toString(16).padStart(2, '0');
        const g = clamp255(c.g).toString(16).padStart(2, '0');
        const b = clamp255(c.b).toString(16).padStart(2, '0');
        return `#${r}${g}${b}`;
    }

    function colorEnergy(c) {
        if (!c) return 0;
        return Math.max(0, 0.2126 * (c.r || 0) + 0.7152 * (c.g || 0) + 0.0722 * (c.b || 0));
    }

    function fmtVec(v) {
        if (!v) return '(0, 0, 0)';
        return `(${Number(v.x).toFixed(2)}, ${Number(v.y).toFixed(2)}, ${Number(v.z).toFixed(2)})`;
    }

    function fmtRgb(c) {
        if (!c) return '0.00, 0.00, 0.00';
        return `${Number(c.r).toFixed(2)}, ${Number(c.g).toFixed(2)}, ${Number(c.b).toFixed(2)}`;
    }

    function placeDebugCrosshair(canvas, normX, normY) {
        if (!canvas || !canvas.parentElement) return;
        const wrapper = canvas.parentElement;
        let marker = wrapper.querySelector('.ray-debug-crosshair');
        if (!marker) {
            marker = document.createElement('div');
            marker.className = 'ray-debug-crosshair pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2';
            marker.innerHTML = `
                <div class="w-5 h-5 rounded-full border-2 border-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.9)] flex items-center justify-center">
                    <div class="w-1.5 h-1.5 rounded-full bg-amber-300"></div>
                </div>
            `;
            wrapper.appendChild(marker);
        }
        marker.style.left = `${(normX * 100).toFixed(2)}%`;
        marker.style.top = `${(normY * 100).toFixed(2)}%`;
        marker.classList.remove('hidden');
    }

    function clearDebugCrosshair(canvas) {
        const marker = canvas?.parentElement?.querySelector('.ray-debug-crosshair');
        if (marker) marker.classList.add('hidden');
    }

    function showRayDebugPanel(report, { canvas = null, onSelectObject = null } = {}) {
        if (!report) return;
        if (canvas && report.normX !== undefined && report.normY !== undefined) {
            placeDebugCrosshair(canvas, report.normX, report.normY);
        }

        if (!rayPanelEl) {
            rayPanelEl = document.createElement('div');
            rayPanelEl.id = 'pixel-ray-debugger-panel';
            rayPanelEl.className = 'fixed right-4 top-16 z-40 w-[390px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-5rem)] flex flex-col ui-card shadow-2xl border border-cyan-500/35 overflow-hidden';
            document.body.appendChild(rayPanelEl);
        }

        const hex = rgbToHex(report.finalColor);
        const segments = report.segments || [];
        const rayTypeMeta = {
            primary: { label: 'Первичный луч', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
            reflection: { label: 'Отражение', cls: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
            refraction: { label: 'Преломление', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30' }
        };

        const segmentsHtml = segments.map((seg) => {
            const meta = rayTypeMeta[seg.rayType] || rayTypeMeta.primary;
            const eDiff = colorEnergy(seg.diffuse);
            const eSpec = colorEnergy(seg.specular);
            const eRefl = colorEnergy(seg.reflectContrib);
            const eRefr = colorEnergy(seg.refractContrib);
            const eEm = colorEnergy(seg.emission);
            const eSum = Math.max(1e-5, eDiff + eSpec + eRefl + eRefr + eEm);
            const pct = (v) => Math.round((v / eSum) * 100);

            const shadowsHtml = (seg.shadowRays || []).map((sh) => `
                <div class="flex items-center justify-between text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-color)]">
                    <span class="truncate pr-2">${sh.lightName} (d=${Number(sh.distance).toFixed(1)})</span>
                    <span class="${sh.occluded ? 'text-rose-400' : 'text-emerald-400'} font-bold shrink-0">
                        ${sh.occluded ? '✕ В тени' : `✓ N·L=${Number(sh.nDotL).toFixed(2)}`}
                    </span>
                </div>
            `).join('');

            return `
                <div class="ui-subcard p-2.5 space-y-2 border border-[var(--border-color)]" style="margin-left:${Math.min(seg.depth, 3) * 10}px">
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${meta.cls}">D${seg.depth} · ${meta.label}</span>
                            <span class="text-xs font-bold text-[var(--text-main)] truncate">${seg.objectName}</span>
                        </div>
                        <span class="w-4 h-4 rounded border border-white/25 shrink-0" style="background:${rgbToHex(seg.segmentColor)}" title="Цвет сегмента: ${rgbToHex(seg.segmentColor)}"></span>
                    </div>

                    ${seg.hitType !== 'none' ? `
                        <div class="grid grid-cols-2 gap-1 text-[10px] font-mono text-[var(--text-muted)]">
                            <div>P: <span class="text-[var(--text-main)]">${fmtVec(seg.hitPoint)}</span></div>
                            <div>t: <span class="text-amber-400 font-bold">${Number(seg.distance).toFixed(2)} м</span></div>
                            <div>N: <span class="text-[var(--text-main)]">${fmtVec(seg.normal)}</span></div>
                            <div>BVH: <span class="text-cyan-400 font-bold">${seg.aabbTests} AABB · ${seg.triangleTests} Δ</span></div>
                        </div>

                        <div class="flex flex-wrap gap-1 text-[10px] font-mono">
                            <span class="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-color)]">θ_i = <b>${Number(seg.incidenceDeg).toFixed(1)}°</b></span>
                            <span class="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-color)]">θ_r = <b>${Number(seg.reflectionDeg).toFixed(1)}°</b></span>
                            ${seg.tir
                                ? '<span class="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 font-bold">TIR (Полн. внутр. отр.)</span>'
                                : (seg.refractionDeg >= 0 ? `<span class="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/25">θ_t = <b>${Number(seg.refractionDeg).toFixed(1)}°</b> (n=${Number(seg.ior).toFixed(2)})</span>` : '')
                            }
                            <span class="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-color)]">F(θ) = <b>${Number(seg.fresnelKr).toFixed(2)}</b></span>
                        </div>

                        <div class="space-y-1">
                            <div class="w-full h-2 rounded-full overflow-hidden flex bg-slate-900/70 border border-[var(--border-color)]" title="Вклад компонентов в цвет сегмента">
                                ${eDiff > 0 ? `<div style="width:${pct(eDiff)}%" class="bg-emerald-500" title="Diffuse ${pct(eDiff)}%"></div>` : ''}
                                ${eSpec > 0 ? `<div style="width:${pct(eSpec)}%" class="bg-amber-400" title="Specular ${pct(eSpec)}%"></div>` : ''}
                                ${eRefl > 0 ? `<div style="width:${pct(eRefl)}%" class="bg-violet-500" title="Reflection ${pct(eRefl)}%"></div>` : ''}
                                ${eRefr > 0 ? `<div style="width:${pct(eRefr)}%" class="bg-cyan-400" title="Refraction ${pct(eRefr)}%"></div>` : ''}
                                ${eEm > 0 ? `<div style="width:${pct(eEm)}%" class="bg-rose-500" title="Emission ${pct(eEm)}%"></div>` : ''}
                            </div>
                            <div class="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9.5px] font-mono text-[var(--text-muted)]">
                                <div><span class="text-emerald-400">■</span> Diff: ${fmtRgb(seg.diffuse)}</div>
                                <div><span class="text-amber-400">■</span> Spec: ${fmtRgb(seg.specular)}</div>
                                <div><span class="text-violet-400">■</span> Refl: ${fmtRgb(seg.reflectContrib)}</div>
                                <div><span class="text-cyan-400">■</span> Refr: ${fmtRgb(seg.refractContrib)}</div>
                            </div>
                        </div>

                        ${shadowsHtml ? `<div class="space-y-1">${shadowsHtml}</div>` : ''}
                        ${seg.objectId && onSelectObject ? `
                            <button type="button" data-select-obj="${seg.objectId}" class="btn-dbg-select-obj text-[10px] font-mono text-blue-400 hover:underline cursor-pointer">
                                Выбрать «${seg.objectName}» в инспекторе →
                            </button>
                        ` : ''}
                    ` : `
                        <div class="text-[10px] font-mono text-[var(--text-muted)]">
                            Промах (ушёл в фон) · BVH: ${seg.aabbTests} AABB · ${seg.triangleTests} Δ · Направление: ${fmtVec(seg.dir)}
                        </div>
                    `}
                </div>
            `;
        }).join('');

        rayPanelEl.innerHTML = `
            <div class="px-3.5 py-2.5 ui-divider-b flex items-center justify-between gap-2 bg-[var(--bg-elevated)] shrink-0">
                <div class="flex items-center gap-2">
                    <span class="w-5 h-5 rounded-md border border-white/30 shrink-0" style="background:${hex}"></span>
                    <div>
                        <div class="text-xs font-bold text-[var(--text-main)]">Инспектор луча (${report.pixelX}, ${report.pixelY})</div>
                        <div class="text-[10px] font-mono text-[var(--text-muted)]">${hex.toUpperCase()} · RGB(${fmtRgb(report.finalColor)})</div>
                    </div>
                </div>
                <button type="button" id="btn-close-ray-dbg" class="ui-btn ui-btn-secondary py-1 px-2 text-xs">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>

            <div class="px-3.5 py-2 ui-divider-b grid grid-cols-4 gap-1.5 text-center font-mono text-[10px] bg-[var(--bg-panel)] shrink-0">
                <div class="ui-subcard py-1 px-1">
                    <div class="text-[var(--text-muted)]">Отскоки</div>
                    <div class="font-bold text-sky-400">${segments.length} (D${report.maxDepthReached})</div>
                </div>
                <div class="ui-subcard py-1 px-1">
                    <div class="text-[var(--text-muted)]">BVH AABB</div>
                    <div class="font-bold text-cyan-400">${report.totalAabbTests}</div>
                </div>
                <div class="ui-subcard py-1 px-1">
                    <div class="text-[var(--text-muted)]">Тесты Δ</div>
                    <div class="font-bold text-amber-400">${report.totalTriangleTests}</div>
                </div>
                <div class="ui-subcard py-1 px-1">
                    <div class="text-[var(--text-muted)]">Теневые</div>
                    <div class="font-bold text-emerald-400">${report.totalShadowRays}</div>
                </div>
            </div>

            <div class="p-3 overflow-y-auto space-y-2 flex-1">
                ${segmentsHtml}
            </div>
        `;

        rayPanelEl.classList.remove('hidden');

        rayPanelEl.querySelector('#btn-close-ray-dbg')?.addEventListener('click', () => {
            rayPanelEl.classList.add('hidden');
            clearDebugCrosshair(canvas);
        });

        rayPanelEl.querySelectorAll('.btn-dbg-select-obj').forEach((btn) => {
            btn.addEventListener('click', () => {
                onSelectObject?.(btn.dataset.selectObj);
            });
        });
    }

    // -------------------------------------------------------------------------
    // 4. Interactive Practice Lab (Challenges with Live Metric Verification)
    // -------------------------------------------------------------------------
    const STUDIO_CHALLENGES = {
        rt: [
            {
                id: 'rt_snell_glass',
                title: 'Закон Снеллиуса и преломление',
                goal: 'Переключись на шаг 5 (Refraction) и убедись, что на сцене есть преломляющий объект с IOR ≥ 1.4.',
                hint: 'Нажимай «Вперед →» до шага 5 и выбери пресет материала «Стекло» или загрузи пресет с уткой/призмой.',
                check: (st) => {
                    const hasGlass = (st.objects || []).some((o) => (o.type === 'sphere' || o.type === 'mesh') && Number(o.refractiveIndex) >= 1.4 && (o.albedo?.w || 0) > 0.2);
                    return {
                        passed: st.stepIndex === 5 && hasGlass,
                        status: `Шаг ${st.stepIndex}/5 · Стекло (IOR ≥ 1.4): ${hasGlass ? 'Да' : 'Нет'}`
                    };
                }
            },
            {
                id: 'rt_bvh_heatmap',
                title: 'Тепловая карта BVH',
                goal: 'Открой сцену с 3D-моделью (.obj) и включи слой визуализации AOV «BVH Heatmap».',
                hint: 'В левой панели выбери пресет «3D-модели (.obj)» и в списке AOV выбери «BVH Heatmap».',
                check: (st) => {
                    const hasMesh = (st.objects || []).some((o) => o.type === 'mesh');
                    return {
                        passed: hasMesh && st.aovChannel === 1,
                        status: `3D-модель: ${hasMesh ? 'Да' : 'Нет'} · AOV: ${st.aovChannel === 1 ? 'BVH Heatmap ✓' : 'не BVH Heatmap'}`
                    };
                }
            },
            {
                id: 'rt_ray_debug',
                title: 'Инспектор одиночного луча',
                goal: 'Включи инструмент «Луч» (или Alt+Клик) и проинспектируй пиксель, дающий минимум 1 отскок (отражение или преломление).',
                hint: 'Кликни по зеркальной или стеклянной сфере с зажатым Alt или через кнопку «Луч» на канвасе.',
                check: (st) => {
                    const depth = st.lastRayDebug ? st.lastRayDebug.maxDepthReached : -1;
                    return {
                        passed: depth >= 1,
                        status: depth >= 0 ? `Макс. глубина луча: D${depth}` : 'Инспектор луча ещё не запускался'
                    };
                }
            }
        ],
        pt: [
            {
                id: 'pt_ggx_metal',
                title: 'Физический металл Microfacet GGX',
                goal: 'В режиме Multi-Bounce GI (шаг 3) настрой объект с металличностью ≥ 0.8 и шероховатостью ≤ 0.35.',
                hint: 'Выбери сферу или .obj на канвасе (клик) → пресет «Золото / Металл (GGX)» или сдвинь ползунок «Металличность».',
                check: (st) => {
                    const hasMetal = (st.objects || []).some((o) => (o.type === 'sphere' || o.type === 'mesh') && Number(o.metallic) >= 0.8 && Number(o.roughness) <= 0.35);
                    return {
                        passed: st.stepIndex === 3 && hasMetal,
                        status: `Шаг ${st.stepIndex}/3 · GGX металл: ${hasMetal ? 'Найден ✓' : 'Нет'}`
                    };
                }
            },
            {
                id: 'pt_fast_denoise',
                title: 'Чистая картинка за 16 SPP',
                goal: 'Включи QMC, MIS и Денойзер À-Trous при бюджете SPP ≤ 16 и выполни рендер.',
                hint: 'В левой панели поставь SPP на 8–16 и отметь галочки «Денойзер À-Trous», «QMC» и «MIS».',
                check: (st) => {
                    const ok = st.spp <= 16 && st.denoise && st.qmc && st.mis;
                    return {
                        passed: ok,
                        status: `SPP=${st.spp} · Денойз:${st.denoise ? 'ON' : 'OFF'} · QMC:${st.qmc ? 'ON' : 'OFF'} · MIS:${st.mis ? 'ON' : 'OFF'}`
                    };
                }
            },
            {
                id: 'pt_scene_export',
                title: 'Редактирование и перенос сцены',
                goal: 'Передвинь любой объект прямо на канвасе (режим «Объект» или Ctrl+ЛКМ) и экспортируй сцену в JSON.',
                hint: 'Переключи внизу канваса на «Объект», сдвинь сферу и нажми «Экспорт JSON» в левой панели.',
                check: (st) => ({
                    passed: Boolean(st.didDragObject && st.didExportJson),
                    status: `Перетаскивание: ${st.didDragObject ? '✓' : '—'} · Экспорт JSON: ${st.didExportJson ? '✓' : '—'}`
                })
            }
        ],
        drt: [
            {
                id: 'drt_focus_front',
                title: 'Сфокусируй камеру на ближней сфере',
                goal: 'Наведи фокус объектива на ближнюю сферу (Focal Dist в диапазоне 6.0 .. 8.5 при Aperture ≥ 0.20).',
                hint: 'Нажми «Фокус» на панели канваса и кликни прямо по ближней красной сфере (или настрой ползунки).',
                check: (st) => {
                    const ok = st.stepIndex === 3 && st.aperture >= 0.20 && st.focalDistance >= 6.0 && st.focalDistance <= 8.5;
                    return {
                        passed: ok,
                        status: `Focal=${Number(st.focalDistance).toFixed(1)} (нужно 6.0–8.5) · Aperture=${Number(st.aperture).toFixed(2)}`
                    };
                }
            },
            {
                id: 'drt_bokeh_far',
                title: 'Выразительное боке на заднем плане',
                goal: 'Переведи фокус на дальний план (Focal Dist ≥ 14.0) с открытой диафрагмой (Aperture ≥ 0.30).',
                hint: 'Кликни инструментом «Фокус» по дальней сфере или сдвинь ползунки Focal Dist ≥ 14 и Aperture ≥ 0.30.',
                check: (st) => {
                    const ok = st.stepIndex === 3 && st.aperture >= 0.30 && st.focalDistance >= 14.0;
                    return {
                        passed: ok,
                        status: `Focal=${Number(st.focalDistance).toFixed(1)} (≥ 14) · Aperture=${Number(st.aperture).toFixed(2)} (≥ 0.30)`
                    };
                }
            },
            {
                id: 'drt_ggx_denoise',
                title: 'Шлифованный металл + QMC + Денойзер',
                goal: 'Включи QMC и À-Trous Денойзер на сцене с металлическим объектом (metallic ≥ 0.7).',
                hint: 'Выбери пресет «Матовые металлы и полутени» и включи «Денойзер À-Trous» + «QMC».',
                check: (st) => {
                    const hasMetal = (st.objects || []).some((o) => Number(o.metallic) >= 0.7);
                    return {
                        passed: hasMetal && st.qmc && st.denoise,
                        status: `Металл: ${hasMetal ? '✓' : '—'} · QMC: ${st.qmc ? '✓' : '—'} · Денойз: ${st.denoise ? '✓' : '—'}`
                    };
                }
            }
        ],
        ao: [
            {
                id: 'ao_pure_pass',
                title: 'Чистая карта затенения A(x)',
                goal: 'Переключи вывод на «Pure AO Pass» и подбери радиус R_max в пределах 2.5 .. 6.0.',
                hint: 'В «Параметры RTAO» выбери Режим вывода → «Pure AO Pass (Карта A(x))».',
                check: (st) => ({
                    passed: st.aoOutputMode === 0 && st.aoMaxDistance >= 2.5 && st.aoMaxDistance <= 6.0,
                    status: `Режим=${st.aoOutputMode === 0 ? 'Pure AO ✓' : 'другой'} · R_max=${Number(st.aoMaxDistance).toFixed(1)}`
                })
            },
            {
                id: 'ao_falloff_denoise',
                title: 'Мягкое затухание и денойзинг AO',
                goal: 'Включи «Пропускать стекло», задай затухание Falloff ≥ 1.0 и активируй Денойзер À-Trous.',
                hint: 'Сдвинь «Затухание (Falloff p)» ≥ 1.0 и отметь галочки «Пропускать стекло» и «Денойзер À-Trous».',
                check: (st) => ({
                    passed: st.aoIgnoreGlass && st.aoFalloff >= 1.0 && st.denoise,
                    status: `IgnoreGlass:${st.aoIgnoreGlass ? '✓' : '—'} · Falloff=${Number(st.aoFalloff).toFixed(1)} · Денойз:${st.denoise ? '✓' : '—'}`
                })
            }
        ],
        bench: [
            {
                id: 'bench_fast_quality',
                title: 'Уложись в 80 мс при PSNR ≥ 30 дБ (или SSIM ≥ 0.90)',
                goal: 'Запусти режим «7. Денойзер À-Trous и QMC/MIS» при 8 SPP (640×360) и достигни высокого качества с быстрым рендером.',
                hint: 'Выбери Режим 7, разрешение 640×360, SPP = 8 и нажми «Запустить».',
                check: (st) => {
                    const d = st.perfData;
                    if (!d || d.mode !== 'denoise_qmc') {
                        return { passed: false, status: 'Запусти режим «7. Денойзер À-Trous и QMC/MIS»' };
                    }
                    const ok = d.qmcTotalWithDenoiseMs <= 80 && (d.cmpDenoised.psnr >= 30 || d.cmpDenoised.ssim >= 0.90);
                    return {
                        passed: ok,
                        status: `${d.qmcTotalWithDenoiseMs.toFixed(1)} мс (≤80) · PSNR ${d.cmpDenoised.psnr.toFixed(1)} дБ · SSIM ${d.cmpDenoised.ssim.toFixed(3)}`
                    };
                }
            },
            {
                id: 'bench_bvh_speedup',
                title: 'Докажи ускорение BVH (≥ 2.0×)',
                goal: 'Запусти «8. Пакетный прогон» с матрицей «Матрица BVH (ON vs OFF по .obj)» и получи ускорение ≥ 2×.',
                hint: 'Режим 8 → Набор тестов: «Матрица BVH (ON vs OFF по .obj)» → Запустить.',
                check: (st) => {
                    const d = st.perfData;
                    if (!d || d.mode !== 'batch_suite' || d.matrixType !== 'bvh_matrix') {
                        return { passed: false, status: 'Запусти Режим 8 → Матрица BVH (ON vs OFF)' };
                    }
                    const onRows = d.rows.filter((r) => r.useBvh);
                    const offRows = d.rows.filter((r) => !r.useBvh);
                    let bestSpeedup = 0;
                    for (let i = 0; i < Math.min(onRows.length, offRows.length); i++) {
                        bestSpeedup = Math.max(bestSpeedup, offRows[i].wallTimeMs / Math.max(0.01, onRows[i].wallTimeMs));
                    }
                    return {
                        passed: bestSpeedup >= 2.0,
                        status: `Макс. ускорение BVH: ${bestSpeedup.toFixed(2)}× (нужно ≥ 2.0×)`
                    };
                }
            },
            {
                id: 'bench_scaling',
                title: 'Многопоточный разгон (Sp ≥ 1.5×)',
                goal: 'Запусти режим «5. Масштабируемость потоков» и получи реальное ускорение Sp = T₁/Tₚ ≥ 1.5×.',
                hint: 'Режим 5 → Макс. потоки: 4T → Запустить.',
                check: (st) => {
                    const d = st.perfData;
                    if (!d || d.mode !== 'scaling' || !Array.isArray(d.rows) || d.rows.length < 2) {
                        return { passed: false, status: 'Запусти Режим 5 (Масштабируемость потоков)' };
                    }
                    const bestSp = Math.max(...d.rows.map((r) => r.speedup || 1));
                    return {
                        passed: bestSp >= 1.5,
                        status: `Достигнуто ускорение Sp = ${bestSp.toFixed(2)}× (нужно ≥ 1.5×)`
                    };
                }
            }
        ]
    };

    function loadCompletedSet() {
        try {
            const raw = localStorage.getItem(PRACTICE_STORAGE_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return new Set(Array.isArray(arr) ? arr : []);
        } catch (_) {
            return new Set();
        }
    }

    function saveCompletedSet(set) {
        try {
            localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(Array.from(set)));
        } catch (_) {}
    }

    function createPracticeController({ studioKey, getState, mountButtonId = null }) {
        const tasks = STUDIO_CHALLENGES[studioKey] || [];
        const completed = loadCompletedSet();
        let panelEl = null;
        let badgeBtn = null;

        function countDone() {
            return tasks.filter((t) => completed.has(t.id)).length;
        }

        function updateHeaderBadge() {
            if (!badgeBtn) return;
            const done = countDone();
            const labelSpan = badgeBtn.querySelector('.practice-badge-count');
            if (labelSpan) labelSpan.innerText = `${done}/${tasks.length}`;
        }

        function evaluateAll(notifyNew = true) {
            const st = typeof getState === 'function' ? getState() : {};
            const results = tasks.map((t) => {
                let res = { passed: false, status: '' };
                try {
                    res = t.check(st) || res;
                } catch (_) {}
                if (res.passed && !completed.has(t.id)) {
                    completed.add(t.id);
                    saveCompletedSet(completed);
                    if (notifyNew) {
                        window.Toast?.success('Задание выполнено!', t.title);
                    }
                }
                return { task: t, passedNow: Boolean(res.passed), completed: completed.has(t.id), status: res.status || '' };
            });
            updateHeaderBadge();
            if (panelEl && !panelEl.classList.contains('hidden')) {
                renderPanelBody(results);
            }
            return results;
        }

        function renderPanelBody(results) {
            const listEl = panelEl?.querySelector('#practice-tasks-list');
            const progEl = panelEl?.querySelector('#practice-progress-label');
            if (!listEl) return;
            const done = countDone();
            if (progEl) progEl.innerText = `${done} из ${tasks.length} выполнено`;

            listEl.innerHTML = results.map((r, idx) => `
                <div class="ui-subcard p-3 space-y-1.5 border ${r.completed ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-[var(--border-color)]'}">
                    <div class="flex items-start justify-between gap-2">
                        <div class="text-xs font-bold text-[var(--text-main)]">${idx + 1}. ${r.task.title}</div>
                        <span class="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold shrink-0 ${r.completed ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}">
                            ${r.completed ? '✓ Выполнено' : 'В процессе'}
                        </span>
                    </div>
                    <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">${r.task.goal}</p>
                    <div class="text-[10px] font-mono px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-color)] ${r.passedNow ? 'text-emerald-400' : 'text-[var(--text-muted)]'}">
                        ${r.status}
                    </div>
                    <details class="text-[10px] text-[var(--text-muted)]">
                        <summary class="cursor-pointer text-blue-400 hover:underline select-none">Подсказка</summary>
                        <div class="mt-1 pl-2 border-l-2 border-blue-500/40">${r.task.hint}</div>
                    </details>
                </div>
            `).join('');
        }

        function openPanel() {
            if (!panelEl) {
                panelEl = document.createElement('div');
                panelEl.id = 'studio-practice-panel';
                panelEl.className = 'fixed left-4 bottom-4 z-40 w-[370px] max-w-[calc(100vw-2rem)] max-h-[75vh] flex flex-col ui-card shadow-2xl border border-emerald-500/35 overflow-hidden';
                panelEl.innerHTML = `
                    <div class="px-3.5 py-2.5 ui-divider-b flex items-center justify-between gap-2 bg-[var(--bg-elevated)] shrink-0">
                        <div class="flex items-center gap-2">
                            <span class="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xs">
                                <i class="fa-solid fa-trophy"></i>
                            </span>
                            <div>
                                <div class="text-xs font-bold text-[var(--text-main)]">Практикум · Задания</div>
                                <div id="practice-progress-label" class="text-[10px] font-mono text-emerald-400">0 из ${tasks.length}</div>
                            </div>
                        </div>
                        <div class="flex items-center gap-1">
                            <button type="button" id="btn-practice-check" class="ui-btn ui-btn-primary py-1 px-2 text-[11px]">Проверить</button>
                            <button type="button" id="btn-practice-close" class="ui-btn ui-btn-secondary py-1 px-2 text-xs">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    </div>
                    <div id="practice-tasks-list" class="p-3 overflow-y-auto space-y-2.5 flex-1"></div>
                `;
                document.body.appendChild(panelEl);
                panelEl.querySelector('#btn-practice-check')?.addEventListener('click', () => {
                    const res = evaluateAll(true);
                    const allDone = res.every((r) => r.completed);
                    if (allDone) {
                        window.Toast?.success('Все задания модуля выполнены!');
                    }
                });
                panelEl.querySelector('#btn-practice-close')?.addEventListener('click', () => {
                    panelEl.classList.add('hidden');
                });
            }
            panelEl.classList.remove('hidden');
            evaluateAll(false);
        }

        // Auto-inject Practice button into header if not already mounted
        if (mountButtonId && document.getElementById(mountButtonId)) {
            badgeBtn = document.getElementById(mountButtonId);
        } else {
            const headerRight = document.querySelector('header > div:last-child');
            if (headerRight && tasks.length > 0 && !document.getElementById('btn-practice-lab')) {
                badgeBtn = document.createElement('button');
                badgeBtn.id = 'btn-practice-lab';
                badgeBtn.type = 'button';
                badgeBtn.title = 'Интерактивные практические задания с автопроверкой';
                badgeBtn.className = 'ui-btn ui-btn-secondary py-1.5 px-2.5 text-emerald-400 text-xs';
                badgeBtn.innerHTML = `<i class="fa-solid fa-trophy"></i><span class="hidden xl:inline">Практикум</span><span class="practice-badge-count font-mono font-bold px-1 rounded bg-emerald-500/15">${countDone()}/${tasks.length}</span>`;
                headerRight.insertBefore(badgeBtn, headerRight.firstChild);
            }
        }

        if (badgeBtn) {
            badgeBtn.addEventListener('click', () => {
                if (panelEl && !panelEl.classList.contains('hidden')) {
                    panelEl.classList.add('hidden');
                } else {
                    openPanel();
                }
            });
            updateHeaderBadge();
        }

        return {
            openPanel,
            evaluate: (notifyNew = true) => evaluateAll(notifyNew),
            getTasks: () => tasks
        };
    }

    return {
        parseDeepLinkParams,
        mountTheoryBackLink,
        serializeSceneToJson,
        exportSceneJsonFile,
        parseSceneJsonText,
        openJsonFileDialog,
        showRayDebugPanel,
        placeDebugCrosshair,
        clearDebugCrosshair,
        createPracticeController,
        STUDIO_CHALLENGES
    };
})();
