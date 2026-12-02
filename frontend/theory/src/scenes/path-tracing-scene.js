(function () {
    'use strict';

    window.TheorySceneRegistry?.register('PATH_TRACING_MC', {
        id: 'PATH_TRACING_MC',
        topicCode: '08 · PATH TRACING GI',
        chapterHint: 'Глобальное освещение',
        title: 'Трассировка пути (Path Tracing) и Монте-Карло',
        subtitle: 'Решение уравнения рендеринга случайными блужданиями: цветовой рефлекс и мягкий непрямой свет.',
        duration: '6 мин',
        difficulty: 'Продвинутый',
        demoLink: { href: '../demo/pathtracing.html', label: 'Открыть PathLab' },
        codeTitle: 'path_tracer.cpp',
        codeLines: [
            'vec3 tracePath(Ray r, int maxBounces) {',
            '  vec3 L = vec3(0), throughput = vec3(1);',
            '  for (int b = 0; b < maxBounces; ++b) {',
            '    Hit h = intersectScene(r);',
            '    if (!h.hit) { L += throughput * sky(r.dir); break; }',
            '    L += throughput * h.emission;',
            '    L += throughput * sampleDirectLight(h); // NEE',
            '    vec3 nextDir = sampleCosineHemisphere(h.N, rng);',
            '    throughput *= h.albedo;',
            '    if (b > 2 && rng() > maxComp(throughput)) break; // RR',
            '    r = { h.P + h.N * eps, nextDir };',
            '  }',
            '  return L;',
            '}',
        ],
        legend: [
            { color: '#38bdf8', label: 'Первичный путь' },
            { color: '#f59e0b', label: 'Прямой свет (NEE)' },
            { color: '#f43f5e', label: 'Красный рефлекс (GI)' },
            { color: '#10b981', label: 'Накопление в камеру' },
        ],
        learnChecklist: [
            { label: 'Уравнение рендеринга Каджии для непрямого освещения', unlockAtStep: 0 },
            { label: 'Случайное блуждание пути и накопление `throughput`', unlockAtStep: 1 },
            { label: 'Next Event Estimation (NEE) — прямое соединение с лампой', unlockAtStep: 2 },
            { label: 'Взаимный цветовой рефлекс (`Color Bleeding`) между стенами', unlockAtStep: 3 },
            { label: 'Русская рулетка (`Russian Roulette`) без смещения оценки', unlockAtStep: 4 },
        ],
        getInitialState(cfg) {
            return { maxBounces: Number(cfg.maxBounces) || 4 };
        },
        controls: [
            { key: 'maxBounces', label: 'Макс. отскоки', min: 1, max: 6, step: 1, defaultValue: 4, unit: '' },
        ],
        steps: [
            {
                shortLabel: 'Уравнение',
                category: 'math',
                title: 'Уравнение рендеринга Каджии',
                body: [
                    'Яркость точки складывается из собственного свечения и интеграла света, пришедшего со всей полусферы: $L_o = L_e + \\int_\\Omega f_r L_i (N \\cdot \\omega_i)\\,d\\omega_i$.',
                    'Аналитически этот интеграл не берётся — его оценивают методом Монте-Карло по случайным траекториям.',
                ],
                metrics: [
                    { label: 'Уравнение', value: 'Kajiya (1986)', tone: 'updated' },
                    { label: 'Метод', value: 'Monte Carlo GI', tone: '' },
                ],
                activeLines: [1, 2, 6],
            },
            {
                shortLabel: 'Отскоки пути',
                category: 'algorithm',
                title: 'Случайный путь и ослабление `throughput`',
                body: [
                    'В отличие от дерева Уиттеда, путь на каждом столкновении выбирает **одно** случайное направление в полусфере и умножает коэффициент пропускания на цвет поверхности (`throughput *= albedo`).',
                    'Когда луч доходит до источника света, накопленный цвет умножается на энергию лампы.',
                ],
                changes: [
                    { kind: 'add', text: 'Итеративный цикл `b = 0..maxBounces` без экспоненциального ветвления' },
                ],
                metrics: [
                    { label: 'Ветвление', value: '1 луч на отскок', tone: 'positive' },
                    { label: 'Вес пути', value: 'throughput *= albedo', tone: 'updated' },
                ],
                activeLines: [3, 4, 8, 9, 11],
            },
            {
                shortLabel: 'NEE к лампе',
                category: 'algorithm',
                title: 'Next Event Estimation (Прямая выборка света)',
                body: [
                    'Случайный луч редко попадает в маленькую лампу сам по себе, что вызывает сильный шум («светлячки»).',
                    'Поэтому на **каждом** отскоке алгоритм дополнительно посылает теневой луч (NEE) прямо в случайную точку лампы, мгновенно собирая прямой свет.',
                ],
                callout: {
                    type: 'good',
                    label: 'Ускорение сходимости',
                    text: 'Комбинация NEE + непрямые отскоки позволяет получить чистую картинку в десятки раз быстрее «слепого» Path Tracing.',
                },
                changes: [
                    { kind: 'add', text: 'Явные янтарные лучи прямого освещения из каждого узла пути' },
                ],
                metrics: [
                    { label: 'Прямой свет', value: 'NEE на каждом узле', tone: 'positive' },
                    { label: 'Шум', value: 'Резко снижен', tone: 'positive' },
                ],
                activeLines: [7],
            },
            {
                shortLabel: 'Color Bleeding',
                category: 'concept',
                title: 'Взаимный цветовой рефлекс в Корнельской комнате',
                body: [
                    'Если путь сначала ударяется о белую сферу, а затем отскакивает в красную стену и попадает на лампу, белая сфера получает тёплый красный оттенок.',
                    'Именно многократные непрямые отскоки создают мягкое глобальное освещение (`Global Illumination`).',
                ],
                changes: [
                    { kind: 'add', text: 'Перенос пигмента красной стены на белую сферу через 2-й отскок' },
                ],
                metrics: [
                    { label: 'Эффект GI', value: 'Color Bleeding', tone: 'updated' },
                    { label: 'Отскок', value: 'Сфера → Стена → Свет', tone: '' },
                ],
                activeLines: [6, 9],
            },
            {
                shortLabel: 'Русская рулетка',
                category: 'math',
                title: 'Беспристрастная остановка пути (Russian Roulette)',
                body: [
                    'Жёсткое обрезание по глубине занижает яркость. Вместо этого путь прерывается с вероятностью, зависящей от яркости `throughput`, а выжившие пути делятся на вероятность выживания $p$.',
                    'Математическое ожидание остаётся идеально точным (`Unbiased`), а тёмные лучи не тратят время процессора.',
                ],
                changes: [
                    { kind: 'add', text: 'Стохастическое завершение слабых траекторий при `b > 2`' },
                ],
                metrics: [
                    { label: 'Смещение', value: 'Unbiased (0)', tone: 'positive' },
                    { label: 'Экономия', value: 'Отсев тёмных путей', tone: '' },
                ],
                activeLines: [10],
            },
            {
                shortLabel: 'Сходимость SPP',
                category: 'recap',
                title: 'Прогрессивное накопление кадров',
                body: [
                    'Одиночный путь зашумлён, но усреднение сотен независимых путей на пиксель (`SPP`) гарантированно сходится к физически точному фотореалистичному изображению.',
                    'Меняйте число отскоков ползунком ниже: при `1` виден только прямой свет, при `3+` оживает вся комната!',
                ],
                metrics: [
                    { label: 'Интегратор', value: 'Path Tracing GI', tone: 'positive' },
                    { label: 'Отскоки', value: 'Настраиваемые', tone: '' },
                ],
                activeLines: [1, 2, 3, 6, 7, 8, 9, 10, 13],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const maxB = Math.max(1, Math.min(6, Math.round(state.maxBounces || 4)));

            // Cornell box 2D cross-section
            const box = {
                x: width * 0.24,
                y: height * 0.12,
                w: width * 0.62,
                h: height * 0.76,
            };
            const lightBar = {
                x1: box.x + box.w * 0.38,
                x2: box.x + box.w * 0.62,
                y: box.y + 4,
            };
            const sphere = { x: box.x + box.w * 0.56, y: box.y + box.h * 0.68, r: Math.min(width, height) * 0.14 };
            const cam = { x: width * 0.09, y: height * 0.54 };

            // Box interior
            ctx.save();
            ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.75)' : 'rgba(241, 245, 249, 0.9)';
            ctx.fillRect(box.x, box.y, box.w, box.h);

            // Red left wall (color bleeding source!)
            ctx.strokeStyle = '#f43f5e';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(box.x, box.y);
            ctx.lineTo(box.x, box.y + box.h);
            ctx.stroke();

            // Blue right wall
            ctx.strokeStyle = '#3b82f6';
            ctx.beginPath();
            ctx.moveTo(box.x + box.w, box.y);
            ctx.lineTo(box.x + box.w, box.y + box.h);
            ctx.stroke();

            // Neutral ceiling & floor
            ctx.strokeStyle = pal.surfaceStroke;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(box.x, box.y);
            ctx.lineTo(box.x + box.w, box.y);
            ctx.moveTo(box.x, box.y + box.h);
            ctx.lineTo(box.x + box.w, box.y + box.h);
            ctx.stroke();

            // Ceiling area light
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 7;
            ctx.shadowColor = '#f59e0b';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.moveTo(lightBar.x1, lightBar.y);
            ctx.lineTo(lightBar.x2, lightBar.y);
            ctx.stroke();
            ctx.restore();

            // White sphere (with warm red GI tint on left side when maxB >= 2)
            ctx.save();
            const spGrad = ctx.createRadialGradient(
                sphere.x - sphere.r * 0.45,
                sphere.y,
                sphere.r * 0.1,
                sphere.x,
                sphere.y,
                sphere.r
            );
            if (maxB >= 2 && stepIndex >= 3) {
                spGrad.addColorStop(0, isDark ? '#fda4af' : '#fecdd3');
                spGrad.addColorStop(0.65, isDark ? '#cbd5e1' : '#f8fafc');
                spGrad.addColorStop(1, isDark ? '#64748b' : '#cbd5e1');
            } else {
                spGrad.addColorStop(0, isDark ? '#e2e8f0' : '#ffffff');
                spGrad.addColorStop(1, isDark ? '#64748b' : '#cbd5e1');
            }
            ctx.fillStyle = spGrad;
            ctx.strokeStyle = pal.surfaceStroke;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sphere.x, sphere.y, sphere.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Path vertices cycling through 2 alternating stochastic paths
            const pathIndex = Math.floor(loopTime * 0.55) % 2;
            const pathPhase = (loopTime * 0.55) % 1;

            const h1 = { x: sphere.x - sphere.r * 0.85, y: sphere.y - sphere.r * 0.48 };
            const h2 = pathIndex === 0
                ? { x: box.x + 3, y: box.y + box.h * 0.44 }
                : { x: box.x + 3, y: box.y + box.h * 0.28 };
            const h3 = pathIndex === 0
                ? { x: box.x + box.w * 0.45, y: box.y + box.h - 2 }
                : { x: box.x + box.w * 0.52, y: lightBar.y + 4 };
            const h4 = { x: box.x + box.w - 3, y: box.y + box.h * 0.36 };
            const h5 = { x: lightBar.x1 + (lightBar.x2 - lightBar.x1) * 0.6, y: lightBar.y + 4 };
            const h6 = { x: box.x + box.w * 0.25, y: box.y + box.h * 0.85 };

            const allNodes = [cam, h1, h2, h3, h4, h5, h6];
            const visibleCount = stepIndex === 0 ? 2 : Math.min(allNodes.length, maxB + 2);
            const activeNodes = allNodes.slice(0, visibleCount);

            // Draw segments
            const segColors = ['#38bdf8', '#f43f5e', '#f43f5e', '#3b82f6', '#10b981', '#a855f7'];
            const segCount = activeNodes.length - 1;

            for (let i = 0; i < segCount; i++) {
                const a = activeNodes[i];
                const b = activeNodes[i + 1];
                const col = segColors[i % segColors.length];
                helpers.drawArrow(ctx, a, b, col, { width: 2.1, headSize: 6 });

                // NEE shadow ray from bounce vertices (step >= 2)
                if (stepIndex >= 2 && i >= 1) {
                    const neeTarget = { x: (lightBar.x1 + lightBar.x2) * 0.5, y: lightBar.y + 4 };
                    helpers.drawArrow(ctx, a, neeTarget, '#f59e0b', {
                        width: 1.4,
                        dashed: true,
                        headSize: 5,
                        alpha: 0.72,
                    });
                }
            }

            // Animate photon travelling along the whole path
            if (segCount > 0) {
                const scaled = pathPhase * segCount;
                const segIdx = Math.min(segCount - 1, Math.floor(scaled));
                const localT = scaled - segIdx;
                helpers.drawPacket(
                    ctx,
                    activeNodes[segIdx],
                    activeNodes[segIdx + 1],
                    localT,
                    segColors[segIdx % segColors.length],
                    { radius: 4.5 }
                );
            }

            // Bounce points
            activeNodes.slice(1).forEach((pt, idx) => {
                helpers.drawPoint(ctx, pt, segColors[idx % segColors.length], { radius: 4, ring: idx === 0 });
            });

            helpers.drawEyeIcon(ctx, cam, isDark);
            helpers.drawBadge(ctx, 14, 14, `Глубина пути: ${maxB} отскок(ов)`, isDark, '#f43f5e');
        },
    });
})();
