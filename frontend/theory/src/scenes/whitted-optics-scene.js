(function () {
    'use strict';

    window.TheorySceneRegistry?.register('SHADOWS_AND_REFRACTION', {
        id: 'SHADOWS_AND_REFRACTION',
        topicCode: '05 · WHITTED RAY TREE',
        chapterHint: 'Рекурсивный Ray Tracing',
        title: 'Тени, рекурсивные отражения и преломление Снеллиуса',
        subtitle: 'Как алгоритм Уиттеда строит дерево вторичных лучей для теней, зеркал и стекла.',
        duration: '6 мин',
        difficulty: 'Средний',
        demoLink: { href: '../demo/raytracing.html', label: 'Открыть RayLab' },
        codeTitle: 'whitted_trace.cpp',
        codeLines: [
            'vec3 traceRay(Ray r, int depth) {',
            '  if (depth > MAX_DEPTH) return bgColor;',
            '  Hit h = intersectScene(r);',
            '  if (!h.hit) return bgColor;',
            '  bool inShadow = occluded(h.P + N*eps, L);',
            '  vec3 color = inShadow ? ambient : shadeLocal(h);',
            '  if (h.mat.kr > 0) color += kr * traceRay(reflectRay, depth+1);',
            '  if (h.mat.kt > 0) color += kt * traceRay(refractRay, depth+1);',
            '  return color;',
            '}',
        ],
        legend: [
            { color: '#38bdf8', label: 'Первичный луч' },
            { color: '#f59e0b', label: 'Теневой луч (Shadow)' },
            { color: '#a855f7', label: 'Отражение (depth+1)' },
            { color: '#10b981', label: 'Преломление (Snell)' },
        ],
        learnChecklist: [
            { label: 'Тест видимости источника через теневой луч (Shadow Ray)', unlockAtStep: 1 },
            { label: 'Сдвиг начала луча `P + N * eps` против Shadow Acne', unlockAtStep: 1 },
            { label: 'Рекурсивный вызов `traceRay` с ограничением глубины `MAX_DEPTH`', unlockAtStep: 2 },
            { label: 'Преломление на границе сред по закону Снеллиуса $n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2$', unlockAtStep: 3 },
            { label: 'Эффект Френеля и полное внутреннее отражение', unlockAtStep: 4 },
        ],
        getInitialState(cfg) {
            return { ior: Number(cfg.ior) || 1.5 };
        },
        controls: [
            { key: 'ior', label: 'Индекс IOR (n₂)', min: 1.0, max: 2.2, step: 0.05, defaultValue: 1.5, unit: '' },
        ],
        steps: [
            {
                shortLabel: 'Первичный удар',
                category: 'concept',
                title: 'Точка попадания в хрустальную сферу',
                body: [
                    'Первичный луч из камеры пересекает прозрачную диэлектрическую сферу с показателем преломления $n_2$.',
                    'Обычное локальное затенение не способно описать жёсткие тени, зеркала и проходящий сквозь стекло свет — для этого нужны вторичные лучи.',
                ],
                metrics: [
                    { label: 'Глубина', value: 'depth = 0', tone: 'updated' },
                    { label: 'Материал', value: 'Диэлектрик', tone: '' },
                ],
                activeLines: [1, 3, 4],
            },
            {
                shortLabel: 'Теневой луч',
                category: 'algorithm',
                title: 'Жёсткие тени и Shadow Ray',
                body: [
                    'Из точки удара выпускается теневой луч прямо к источнику света. Если на пути стоит преграда (например, матовая сфера), точка остаётся в тени.',
                    'Начало луча сдвигается на микроскопическое $\\varepsilon$ вдоль нормали, чтобы луч не столкнулся с самой собой.',
                ],
                callout: {
                    type: 'warn',
                    label: 'Осторожно',
                    text: 'Без смещения `P + N * eps` ошибки float32 порождают тёмную рябь на поверхности — **Shadow Acne**.',
                },
                changes: [
                    { kind: 'add', text: 'Проверка перекрытия `occluded(P + N*eps, L)`' },
                ],
                metrics: [
                    { label: 'Shadow Ray', value: 'Перекрыт преградой', tone: 'warn' },
                    { label: 'Смещение', value: 'P + N · 1e-3', tone: '' },
                ],
                activeLines: [5, 6],
            },
            {
                shortLabel: 'Отражение',
                category: 'algorithm',
                title: 'Рекурсивный луч отражения (`depth + 1`)',
                body: [
                    'От гладкой поверхности запускается новый луч в направлении $R = I - 2(I \\cdot N)N$ с увеличенным счётчиком глубины.',
                    'Когда `depth > MAX_DEPTH`, рекурсия принудительно останавливается, предотвращая бесконечный цикл между двумя зеркалами.',
                ],
                changes: [
                    { kind: 'add', text: 'Рекурсивная ветка `traceRay(reflectRay, depth + 1)`' },
                ],
                metrics: [
                    { label: 'Вторичный луч', value: 'depth = 1', tone: 'updated' },
                    { label: 'Условие стопа', value: 'depth > MAX_DEPTH', tone: '' },
                ],
                activeLines: [2, 7],
            },
            {
                shortLabel: 'Закон Снеллиуса',
                category: 'math',
                title: 'Преломление света внутри среды',
                body: [
                    'Часть энергии проходит внутрь стекла и изгибается к нормали по закону Снеллиуса: $n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2$.',
                    'При выходе обратно в воздух ($n_1 > n_2$) луч изгибается от нормали. Покрутите ползунок `IOR` ниже!',
                ],
                callout: {
                    type: 'idea',
                    label: 'Физика преломления',
                    text: 'Чем больше индекс $n_2$ (алмаз $2.4$, стекло $1.5$, вода $1.33$), тем сильнее замедляется и изгибается луч.',
                },
                changes: [
                    { kind: 'add', text: 'Преломлённый луч входа и выхода сквозь сферу' },
                ],
                metrics: [
                    { label: 'Закон', value: 'n₁ sinθ₁ = n₂ sinθ₂', tone: 'positive' },
                    { label: 'Выход', value: 'Воздух n = 1.0', tone: '' },
                ],
                activeLines: [8],
            },
            {
                shortLabel: 'Френель',
                category: 'math',
                title: 'Баланс отражения и преломления (Френель)',
                body: [
                    'Реальное стекло отражает и пропускает свет одновременно. При прямом взгляде доминирует преломление, а под скользящим углом стекло работает как зеркало.',
                    'Приближение Шлика: $R(\\theta) = R_0 + (1 - R_0)(1 - \\cos\\theta)^5$.',
                ],
                changes: [
                    { kind: 'mod', text: 'Весовые коэффициенты `kr` и `kt = 1 - kr` по формуле Шлика' },
                ],
                metrics: [
                    { label: 'Френель', value: 'kr + kt = 1', tone: 'positive' },
                    { label: 'Скользящий угол', value: 'kr → 100%', tone: 'updated' },
                ],
                activeLines: [7, 8, 9],
            },
            {
                shortLabel: 'Дерево Уиттеда',
                category: 'recap',
                title: 'Полное дерево лучей (Ray Tree)',
                body: [
                    'Каждый пиксель в модели Уиттеда порождает бинарное дерево рекурсии: в узлах вычисляются теневые лучи, отражения и преломления.',
                    'Модель идеальна для зеркал и кристаллов, но всё ещё не умеет делать мягкие тени и диффузный цветной рефлекс.',
                ],
                metrics: [
                    { label: 'Архитектура', value: 'Whitted Ray Tree', tone: 'positive' },
                    { label: 'Узлы дерева', value: 'Shadow + R + T', tone: '' },
                ],
                activeLines: [1, 2, 5, 6, 7, 8, 9],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const cam = { x: width * 0.10, y: height * 0.62 };
            const glass = { x: width * 0.48, y: height * 0.56, r: Math.min(width, height) * 0.21 };
            const blocker = { x: width * 0.61, y: height * 0.28, r: Math.min(width, height) * 0.08 };
            const light = { x: width * 0.78, y: height * 0.14 };

            // Helper: line-circle intersection
            function hitCircle(o, d, c) {
                const ocx = o.x - c.x;
                const ocy = o.y - c.y;
                const b = 2 * (ocx * d.x + ocy * d.y);
                const k = ocx * ocx + ocy * ocy - c.r * c.r;
                const disc = b * b - 4 * k;
                if (disc < 0) return null;
                const sq = Math.sqrt(disc);
                const t1 = (-b - sq) / 2;
                const t2 = (-b + sq) / 2;
                return { t1, t2 };
            }

            function refractVec(I, N, eta) {
                const cosi = Math.max(-1, Math.min(1, -(I.x * N.x + I.y * N.y)));
                const k = 1 - eta * eta * (1 - cosi * cosi);
                if (k < 0) return null;
                const factor = eta * cosi - Math.sqrt(k);
                return { x: eta * I.x + factor * N.x, y: eta * I.y + factor * N.y };
            }

            // Draw blocker sphere & light
            if (stepIndex >= 1) {
                helpers.drawSunIcon(ctx, light, 10, '#f59e0b', loopTime * 3);
                ctx.save();
                ctx.beginPath();
                ctx.arc(blocker.x, blocker.y, blocker.r, 0, Math.PI * 2);
                ctx.fillStyle = isDark ? '#334155' : '#cbd5e1';
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 1.8;
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = pal.text;
                ctx.font = '600 9px ui-monospace, monospace';
                ctx.fillText('Преграда', blocker.x - 22, blocker.y + 3);
                ctx.restore();
            }

            // Glass sphere
            ctx.save();
            ctx.beginPath();
            ctx.arc(glass.x, glass.y, glass.r, 0, Math.PI * 2);
            ctx.fillStyle = pal.glassFill;
            ctx.strokeStyle = pal.glassStroke;
            ctx.lineWidth = 2.4;
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Primary ray hitting upper-left quadrant of glass sphere
            const targetPt = { x: glass.x - glass.r * 0.72, y: glass.y - glass.r * 0.69 };
            const pdx = targetPt.x - cam.x;
            const pdy = targetPt.y - cam.y;
            const plen = Math.hypot(pdx, pdy);
            const pDir = { x: pdx / plen, y: pdy / plen };
            const primaryHits = hitCircle(cam, pDir, glass);
            const hit1 = primaryHits
                ? { x: cam.x + pDir.x * primaryHits.t1, y: cam.y + pDir.y * primaryHits.t1 }
                : targetPt;

            const N1 = { x: (hit1.x - glass.x) / glass.r, y: (hit1.y - glass.y) / glass.r };

            helpers.drawEyeIcon(ctx, cam, isDark);
            helpers.drawArrow(ctx, cam, hit1, '#38bdf8', { width: 2.3, label: '' });

            const cycle = (loopTime * 0.65) % 1;
            if (cycle < 0.35) {
                helpers.drawPacket(ctx, cam, hit1, cycle / 0.35, '#38bdf8', { radius: 4.5 });
            }

            // Step 1: Shadow ray to light (occluded by blocker)
            if (stepIndex >= 1) {
                const sdx = light.x - hit1.x;
                const sdy = light.y - hit1.y;
                const slen = Math.hypot(sdx, sdy);
                const sDir = { x: sdx / slen, y: sdy / slen };
                const blockHit = hitCircle(hit1, sDir, blocker);
                const shadowEnd = blockHit && blockHit.t1 > 0
                    ? { x: hit1.x + sDir.x * blockHit.t1, y: hit1.y + sDir.y * blockHit.t1 }
                    : light;

                helpers.drawArrow(ctx, hit1, shadowEnd, '#f59e0b', {
                    width: 1.8,
                    dashed: true,
                    headSize: 6,
                });

                if (blockHit && blockHit.t1 > 0) {
                    helpers.drawPoint(ctx, shadowEnd, '#f43f5e', {
                        radius: 5,
                        label: 'Тень!',
                        labelOffset: { x: -44, y: -6 },
                    });
                }

                if (cycle >= 0.35 && cycle < 0.7) {
                    helpers.drawPacket(ctx, hit1, shadowEnd, (cycle - 0.35) / 0.35, '#f59e0b', { radius: 3.5 });
                }
            }

            // Step 2: Reflected ray
            if (stepIndex >= 2) {
                const dotIN = pDir.x * N1.x + pDir.y * N1.y;
                const R = { x: pDir.x - 2 * dotIN * N1.x, y: pDir.y - 2 * dotIN * N1.y };
                const rEnd = { x: hit1.x + R.x * 115, y: hit1.y + R.y * 115 };
                helpers.drawArrow(ctx, hit1, rEnd, '#a855f7', { width: 2.2, label: 'R' });
                if (cycle >= 0.35) {
                    helpers.drawPacket(ctx, hit1, rEnd, (cycle - 0.35) / 0.65, '#a855f7', { radius: 4 });
                }
            }

            // Step 3+: Refracted ray through glass and exiting
            if (stepIndex >= 3) {
                const ior = state.ior || 1.5;
                const T1 = refractVec(pDir, N1, 1.0 / ior);
                if (T1) {
                    const insideStart = { x: hit1.x + T1.x * 2, y: hit1.y + T1.y * 2 };
                    const exitHits = hitCircle(insideStart, T1, glass);
                    if (exitHits && exitHits.t2 > 0) {
                        const hit2 = {
                            x: insideStart.x + T1.x * exitHits.t2,
                            y: insideStart.y + T1.y * exitHits.t2,
                        };
                        helpers.drawArrow(ctx, hit1, hit2, '#10b981', { width: 2.3, headSize: 6 });

                        const N2 = { x: -(hit2.x - glass.x) / glass.r, y: -(hit2.y - glass.y) / glass.r };
                        const T2 = refractVec(T1, N2, ior / 1.0);
                        if (T2) {
                            const outEnd = { x: hit2.x + T2.x * 105, y: hit2.y + T2.y * 105 };
                            helpers.drawArrow(ctx, hit2, outEnd, '#10b981', { width: 2.3, label: 'T_out' });
                            if (cycle >= 0.35 && cycle < 0.68) {
                                helpers.drawPacket(ctx, hit1, hit2, (cycle - 0.35) / 0.33, '#10b981', { radius: 4 });
                            } else if (cycle >= 0.68) {
                                helpers.drawPacket(ctx, hit2, outEnd, (cycle - 0.68) / 0.32, '#10b981', { radius: 4 });
                            }
                        }
                        helpers.drawPoint(ctx, hit2, '#10b981', { radius: 4 });
                    }
                }
            }

            helpers.drawPoint(ctx, hit1, '#38bdf8', { radius: 5, ring: true });
            helpers.drawBadge(ctx, 14, 14, `IOR n₂ = ${(state.ior || 1.5).toFixed(2)}`, isDark, '#10b981');
        },
    });
})();
