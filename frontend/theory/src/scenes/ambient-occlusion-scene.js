(function () {
    'use strict';

    window.TheorySceneRegistry?.register('AMBIENT_OCCLUSION_LOOP', {
        id: 'AMBIENT_OCCLUSION_LOOP',
        topicCode: '06 · AMBIENT OCCLUSION',
        chapterHint: 'Стохастическое затенение',
        title: 'Ray-Traced Ambient Occlusion (RTAO)',
        subtitle: 'Стохастическая оценка доступности полусферы для мягких контактных теней в углах.',
        duration: '5 мин',
        difficulty: 'Средний',
        demoLink: { href: '../demo/ambient-occlusion.html', label: 'Открыть RTAO Demo' },
        codeTitle: 'rtao_hemisphere.cpp',
        codeLines: [
            'float occ = 0.0f;',
            'for (int i = 0; i < N_SAMPLES; ++i) {',
            '  vec3 dir = cosineSampleHemisphere(N, rng);',
            '  Ray aoRay = { P + N * eps, dir };',
            '  Hit h = intersectBVH(aoRay, R_MAX, /*anyHit=*/true);',
            '  if (h.hit) {',
            '    float falloff = 1.0f - pow(h.t / R_MAX, falloffPower);',
            '    occ += falloff;',
            '  }',
            '}',
            'float A = 1.0f - (occ / N_SAMPLES);',
        ],
        legend: [
            { color: '#10b981', label: 'Открытый луч (небо)' },
            { color: '#f43f5e', label: 'Перекрыт в пределах R_max' },
            { color: '#6366f1', label: 'Радиус R_max' },
        ],
        learnChecklist: [
            { label: 'Почему постоянный `ambient` делает углы плоскими', unlockAtStep: 0 },
            { label: 'Семплирование верхней полусферы вокруг нормали $N$', unlockAtStep: 1 },
            { label: 'Косинус-взвешенная выборка (`Cosine-Weighted`) против равномерной', unlockAtStep: 2 },
            { label: 'Режим BVH `Any-Hit` с ограничением радиуса $R_{\\max}$', unlockAtStep: 3 },
            { label: 'Плавное затухание по расстоянию `(t / R_max)^p`', unlockAtStep: 4 },
        ],
        getInitialState(cfg) {
            return { rMax: Number(cfg.rMax) || 115 };
        },
        controls: [
            { key: 'rMax', label: 'Радиус R_max', min: 55, max: 175, step: 5, defaultValue: 115, unit: 'px' },
        ],
        steps: [
            {
                shortLabel: 'Плоские углы',
                category: 'problem',
                title: 'Проблема константного фонового света',
                body: [
                    'В базовом Whitted RT фоновое освещение одинаково во всех точках ($A(x) = 1$), поэтому стык пола и стены выглядит плоским.',
                    'В реальности в узкие углы попадает меньше рассеянного света неба — там возникает контактная тень.',
                ],
                metrics: [
                    { label: 'Фон', value: 'A(x) = 1.0 (конст.)', tone: 'warn' },
                    { label: 'Контактная тень', value: 'Отсутствует', tone: '' },
                ],
                activeLines: [1],
            },
            {
                shortLabel: 'Полусфера',
                category: 'algorithm',
                title: 'Случайные лучи в верхней полусфере',
                body: [
                    'Из точки $P$ в случайных направлениях полусферы вокруг нормали $N$ выпускается серия коротких AO-лучей.',
                    'Красные лучи утыкаются в соседнюю стену, зелёные уходят к «небу». Доля свободных лучей задаёт видимость $A(x) \\in [0, 1]$.',
                ],
                changes: [
                    { kind: 'add', text: 'Веер случайных лучей в пределах полусферы над точкой $P$' },
                ],
                metrics: [
                    { label: 'Оценка A(x)', value: '1 - (occ / N)', tone: 'updated' },
                    { label: 'Выход', value: 'Карта доступности', tone: '' },
                ],
                activeLines: [2, 3, 4, 11],
            },
            {
                shortLabel: 'Cosine Sample',
                category: 'math',
                title: 'Косинус-взвешенная выборка по важности',
                body: [
                    'По закону Ламберта лучи вблизи нормали $N$ вносят больший вклад, чем скользящие вдоль пола.',
                    'Генерируя направления с плотностью $p(\\omega) = \\frac{\\cos\\theta}{\\pi}$, мы автоматически учитываем $\\cos\\theta$ и снижаем шум.',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Cosine-weighted выборка сгущает лучи ближе к зениту полусферы, давая более гладкое AO при том же числе семплов.',
                },
                changes: [
                    { kind: 'mod', text: 'Концентрация лучей ближе к нормали $N$' },
                ],
                metrics: [
                    { label: 'PDF', value: 'cos(θ) / π', tone: 'positive' },
                    { label: 'Дисперсия', value: 'Снижена', tone: 'positive' },
                ],
                activeLines: [3],
            },
            {
                shortLabel: 'BVH Any-Hit',
                category: 'algorithm',
                title: 'Ограничение радиусом $R_{\\max}$ и Any-Hit',
                body: [
                    'AO — локальный эффект: объекты дальше радиуса $R_{\\max}$ не должны затенять угол.',
                    'В режиме `Any-Hit` обход BVH прерывается на **первом же** найденном пересечении ближе $R_{\\max}$ — не нужно искать самое близкое.',
                ],
                changes: [
                    { kind: 'add', text: 'Дуга отсечения радиусом $R_{\\max}$ вокруг точки $P$' },
                ],
                metrics: [
                    { label: 'Режим BVH', value: 'Any-Hit (быстрый)', tone: 'positive' },
                    { label: 'Отсечение', value: 't ≤ R_max', tone: 'updated' },
                ],
                activeLines: [5, 6],
            },
            {
                shortLabel: 'Затухание',
                category: 'math',
                title: 'Плавный falloff по расстоянию',
                body: [
                    'При резкой отсечке на $R_{\\max}$ на границе тени появляется видимая ступенька.',
                    'Вес окклюзии $1 - (t / R_{\\max})^p$ плавно ослабляет вклад дальних препятствий, требуя режима `Closest-Hit`.',
                ],
                changes: [
                    { kind: 'mod', text: 'Степенное затухание `1 - (t / R_max)^p` в зависимости от дистанции' },
                ],
                metrics: [
                    { label: 'Формула', value: '1 - (t / R_max)^p', tone: 'updated' },
                    { label: 'Режим BVH', value: 'Closest-Hit', tone: '' },
                ],
                activeLines: [7, 8],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Итоговый композит Whitted + RTAO',
                body: [
                    'Коэффициент доступности $A(x)$ умножается на фоновый свет и IBL, создавая естественные мягкие тени в стыках геометрии.',
                    'Попробуйте менять радиус $R_{\\max}$ ползунком ниже, чтобы увидеть, сколько лучей дотягивается до стены.',
                ],
                metrics: [
                    { label: 'Результат', value: 'A(x) · Ambient', tone: 'positive' },
                    { label: 'Эффект', value: 'Контактные тени', tone: '' },
                ],
                activeLines: [1, 2, 3, 5, 7, 11],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const floorY = height * 0.78;
            const wallX = width * 0.66;
            const rMax = state.rMax || 115;

            // Draw L-shaped corner geometry (floor + vertical wall)
            ctx.save();
            ctx.fillStyle = pal.surface;
            ctx.strokeStyle = pal.surfaceStroke;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(width * 0.12, floorY);
            ctx.lineTo(wallX, floorY);
            ctx.lineTo(wallX, height * 0.18);
            ctx.lineTo(wallX + 28, height * 0.18);
            ctx.lineTo(wallX + 28, floorY + 24);
            ctx.lineTo(width * 0.12, floorY + 24);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Corner contact shadow gradient
            if (stepIndex >= 1) {
                const grad = ctx.createLinearGradient(wallX - rMax, floorY, wallX, floorY);
                grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
                grad.addColorStop(1, isDark ? 'rgba(0, 0, 0, 0.75)' : 'rgba(15, 23, 42, 0.45)');
                ctx.fillStyle = grad;
                ctx.fillRect(wallX - rMax, floorY - 6, rMax, 6);
            }
            ctx.restore();

            // Animated sampling point sliding slightly near the corner or fixed near corner
            const slide = stepIndex === 0 ? 0 : (Math.sin(loopTime * 0.7) * 0.5 + 0.5) * 70;
            const pt = { x: wallX - 48 - slide * 0.6, y: floorY };

            // Hemisphere arc of radius R_max
            if (stepIndex >= 1) {
                ctx.save();
                ctx.strokeStyle = 'rgba(99, 102, 241, 0.45)';
                ctx.fillStyle = isDark ? 'rgba(99, 102, 241, 0.08)' : 'rgba(99, 102, 241, 0.06)';
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, rMax, Math.PI, 0, false);
                ctx.lineTo(pt.x, pt.y);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }

            // Sample rays
            const sampleAngles = stepIndex >= 2
                ? [-152, -130, -112, -98, -86, -74, -60, -45, -28] // Cosine-weighted denser near zenith (-90)
                : [-165, -145, -125, -105, -90, -75, -55, -35, -15];

            let occludedCount = 0;
            sampleAngles.forEach((deg, idx) => {
                if (stepIndex === 0) return;
                const rad = (deg * Math.PI) / 180;
                const dx = Math.cos(rad);
                const dy = Math.sin(rad);

                // Ray-wall intersection (wall at x = wallX, y in [height*0.18, floorY])
                let hitT = rMax;
                let hitWall = false;
                if (dx > 0.001) {
                    const tWall = (wallX - pt.x) / dx;
                    const yAtWall = pt.y + dy * tWall;
                    if (tWall > 0 && tWall <= rMax && yAtWall >= height * 0.18 && yAtWall <= floorY) {
                        hitT = tWall;
                        hitWall = true;
                        occludedCount++;
                    }
                }

                const endPt = { x: pt.x + dx * hitT, y: pt.y + dy * hitT };
                const rayColor = hitWall ? '#f43f5e' : '#10b981';

                helpers.drawArrow(ctx, pt, endPt, rayColor, {
                    width: 1.7,
                    headSize: 5,
                    alpha: 0.85,
                });

                const ph = (loopTime * 1.1 + idx * 0.11) % 1;
                helpers.drawPacket(ctx, pt, endPt, ph, rayColor, { radius: 2.8, glow: false });

                if (hitWall) {
                    helpers.drawPoint(ctx, endPt, '#f43f5e', { radius: 3.5 });
                }
            });

            // Normal N
            helpers.drawArrow(ctx, pt, { x: pt.x, y: pt.y - 54 }, '#38bdf8', { width: 2.2, label: 'N' });
            helpers.drawPoint(ctx, pt, '#ffffff', { radius: 4.5, ring: true, label: 'P', labelOffset: { x: -16, y: 14 }, textColor: pal.text });

            const vis = stepIndex === 0 ? 1.0 : 1 - occludedCount / sampleAngles.length;
            helpers.drawBadge(
                ctx,
                14,
                14,
                `Видимость A(x) = ${vis.toFixed(2)}  |  R_max = ${rMax}`,
                isDark,
                vis > 0.6 ? '#10b981' : '#f43f5e'
            );
        },
    });
})();
