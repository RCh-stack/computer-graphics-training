(function () {
    'use strict';

    window.TheorySceneRegistry?.register('LAMBERT_DIFFUSE_2D', {
        id: 'LAMBERT_DIFFUSE_2D',
        topicCode: '03 · DIFFUSE SHADING',
        chapterHint: 'Локальное освещение',
        title: 'Диффузное освещение (Закон Ламберта)',
        subtitle: 'Почему матовая поверхность кажется ярче, когда обращена перпендикулярно к источнику света.',
        duration: '4 мин',
        difficulty: 'Базовый',
        demoLink: { href: '../demo/raytracing.html', label: 'Открыть RayLab' },
        codeTitle: 'lambert_diffuse.cpp',
        codeLines: [
            'vec3 N = normalize(hitPoint - sphereCenter);',
            'vec3 L = normalize(light.pos - hitPoint);',
            'float cosTheta = dot(N, L);',
            'float intensity = std::max(0.0f, cosTheta);',
            'vec3 diffuse = material.albedo * light.color * intensity;',
        ],
        legend: [
            { color: '#10b981', label: 'Нормаль N' },
            { color: '#f59e0b', label: 'Свет L и фотоны' },
            { color: '#818cf8', label: 'Рассеяние по Ламберту' },
        ],
        learnChecklist: [
            { label: 'Изотропное рассеяние света на матовой поверхности', unlockAtStep: 0 },
            { label: 'Построение единичной нормали $N$ и вектора света $L$', unlockAtStep: 1 },
            { label: 'Связь освещённости с $\\cos\\theta = N \\cdot L$', unlockAtStep: 2 },
            { label: 'Отсечение обратной стороны: $\\max(0, N \\cdot L)$', unlockAtStep: 3 },
        ],
        getInitialState(cfg) {
            return { lightAngleDeg: Number(cfg.lightAngle) || 35 };
        },
        controls: [
            { key: 'lightAngleDeg', label: 'Угол света L', min: -85, max: 85, step: 1, defaultValue: 35, unit: '°' },
        ],
        steps: [
            {
                shortLabel: 'Рассеяние',
                category: 'concept',
                title: 'Физика матовой поверхности',
                body: [
                    'Микрорельеф матового материала отражает падающие фотоны равномерно во всех направлениях верхней полусферы.',
                    'Поэтому яркость точки по модели Ламберта **не зависит от положения наблюдателя**.',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Количество энергии, приходящее на единицу площади, зависит только от угла падения света.',
                },
                metrics: [
                    { label: 'Тип BRDF', value: 'Lambertian', tone: 'updated' },
                    { label: 'Зависимость от V', value: 'Нет', tone: 'positive' },
                ],
                activeLines: [5],
            },
            {
                shortLabel: 'Векторы N и L',
                category: 'math',
                title: 'Единичные векторы нормали и света',
                body: [
                    'В точке удара строятся два единичных вектора: нормаль поверхности $N$ (перпендикуляр вверх) и направление на источник света $L$.',
                    'Оба вектора обязательно нормализуются: $|N| = |L| = 1$.',
                ],
                changes: [
                    { kind: 'add', text: 'Нормаль $N$ перпендикулярна поверхности в точке $P$' },
                    { kind: 'add', text: 'Вектор $L$ указывает от точки $P$ к лампе' },
                ],
                metrics: [
                    { label: '|N|, |L|', value: '1.00', tone: 'positive' },
                    { label: 'Направление L', value: 'normalize(light - P)', tone: 'updated' },
                ],
                activeLines: [1, 2],
            },
            {
                shortLabel: 'Закон N·L',
                category: 'math',
                title: 'Косинус угла падения: $N \\cdot L$',
                body: [
                    'Для единичных векторов скалярное произведение равно косинусу угла между ними: $N \\cdot L = \\cos\\theta$.',
                    'При $\\theta = 0^\\circ$ поток света максимален ($100\\%$); по мере наклона тот же пучок фотонов размазывается по большей площади.',
                ],
                changes: [
                    { kind: 'add', text: 'Плотность потока пропорциональна $\\cos\\theta$' },
                ],
                metrics: [
                    { label: 'Формула', value: 'dot(N, L) = cos θ', tone: 'updated' },
                    { label: 'Максимум', value: 'θ = 0° (100%)', tone: 'positive' },
                ],
                activeLines: [3],
            },
            {
                shortLabel: 'Ограничение 0',
                category: 'problem',
                title: 'Защита от отрицательного света',
                body: [
                    'Если источник опускается за горизонт ($|\\theta| > 90^\\circ$), скалярное произведение становится отрицательным.',
                    'Функция $\\max(0, N \\cdot L)$ обнуляет вклад света, чтобы поверхность не вычитала энергию из сцены.',
                ],
                callout: {
                    type: 'warn',
                    label: 'Осторожно',
                    text: 'Без `max(0.0, dot(N, L))` теневая сторона объекта даст отрицательный RGB-цвет!',
                },
                changes: [
                    { kind: 'add', text: 'Отсечение $\\max(0, N \\cdot L)$ для угла $> 90^\\circ$' },
                ],
                metrics: [
                    { label: 'Зажим', value: 'max(0.0, cos θ)', tone: 'warn' },
                    { label: 'Диапазон I', value: '[0.0, 1.0]', tone: 'positive' },
                ],
                activeLines: [4],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Полная модель Ламберта',
                body: [
                    'Итоговый цвет вычисляется в 4 строки: находим $N$ и $L$, берём $\\max(0, N \\cdot L)$ и умножаем на альбедо материала.',
                    'Попробуйте наклонять источник света $L$ ползунком под диаграммой и следите за яркостью поверхности.',
                ],
                metrics: [
                    { label: 'Модель', value: 'albedo · max(0, N·L)', tone: 'positive' },
                    { label: 'Шейдинг', value: 'Прямой диффузный', tone: '' },
                ],
                activeLines: [1, 2, 3, 4, 5],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const hit = { x: width * 0.5, y: height * 0.72 };
            const surfR = Math.min(width, height) * 0.56;

            // Animate light sweep gently on step 2 so cosine effect is immediately visible
            const sweep = stepIndex === 2 ? Math.sin(loopTime * 0.9) * 35 : 0;
            const angleDeg = Math.max(-88, Math.min(88, (state.lightAngleDeg || 35) + sweep));
            const lRad = ((angleDeg - 90) * Math.PI) / 180;
            const N = { x: 0, y: -1 };
            const L = { x: Math.cos(lRad), y: Math.sin(lRad) };
            const dot = N.x * L.x + N.y * L.y;
            const intensity = Math.max(0, dot);

            // Illuminated curved surface
            ctx.save();
            ctx.beginPath();
            ctx.arc(hit.x, hit.y + surfR, surfR, Math.PI * 1.15, Math.PI * 1.85, false);
            const blueBase = Math.round(70 + intensity * 175);
            ctx.fillStyle = isDark
                ? `rgb(${Math.round(blueBase * 0.28)}, ${Math.round(blueBase * 0.42)}, ${blueBase})`
                : `rgb(${Math.round(130 + intensity * 90)}, ${Math.round(160 + intensity * 85)}, 255)`;
            ctx.strokeStyle = '#6366f1';
            ctx.lineWidth = 2.5;
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Lambert diffuse hemisphere lobes (isotropic bounce rays)
            const scatterCount = 7;
            for (let i = 0; i < scatterCount; i++) {
                const a = -Math.PI * 0.88 + (i / (scatterCount - 1)) * (Math.PI * 0.76);
                const len = 36 + intensity * 40;
                const to = { x: hit.x + Math.cos(a) * len, y: hit.y + Math.sin(a) * len };
                ctx.save();
                ctx.globalAlpha = stepIndex === 0 ? 0.8 : 0.25 + intensity * 0.45;
                ctx.strokeStyle = '#818cf8';
                ctx.lineWidth = 1.4;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(hit.x, hit.y);
                ctx.lineTo(to.x, to.y);
                ctx.stroke();
                ctx.restore();

                const outPhase = (loopTime * 0.9 + i * 0.14) % 1;
                helpers.drawPacket(ctx, hit, to, outPhase, '#818cf8', { radius: 2.6, glow: false });
            }

            // Light source position & incoming photon beam
            const lightDist = Math.min(width, height) * 0.45;
            const lightPt = { x: hit.x + L.x * lightDist, y: hit.y + L.y * lightDist };
            helpers.drawSunIcon(ctx, lightPt, 10, '#f59e0b', loopTime * 3);

            // Parallel photon rays to illustrate flux density
            const perp = { x: -L.y, y: L.x };
            [-14, 0, 14].forEach((offset, idx) => {
                const start = { x: lightPt.x + perp.x * offset, y: lightPt.y + perp.y * offset };
                const end = { x: hit.x + perp.x * offset, y: hit.y + perp.y * offset };
                ctx.save();
                ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(start.x, start.y);
                ctx.lineTo(end.x, end.y);
                ctx.stroke();
                ctx.restore();

                const ph = (loopTime * 1.0 + idx * 0.33) % 1;
                helpers.drawPacket(ctx, start, end, ph, '#f59e0b', { radius: 3.4 });
            });

            // Vectors N and L
            if (stepIndex >= 1) {
                const nEnd = { x: hit.x + N.x * 86, y: hit.y + N.y * 86 };
                const lEnd = { x: hit.x + L.x * 92, y: hit.y + L.y * 92 };
                helpers.drawArrow(ctx, hit, nEnd, '#10b981', { width: 2.5, label: 'N' });
                helpers.drawArrow(ctx, hit, lEnd, '#f59e0b', { width: 2.5, label: 'L' });

                if (stepIndex >= 2) {
                    const startA = -Math.PI / 2;
                    const endA = lRad;
                    if (Math.abs(endA - startA) > 0.04) {
                        helpers.drawAngleArc(ctx, hit, startA, endA, 38, pal.text, 'θ');
                    }
                }
            }

            helpers.drawPoint(ctx, hit, '#ffffff', { radius: 4.5, ring: true });

            helpers.drawBadge(
                ctx,
                14,
                14,
                `N·L = ${dot.toFixed(2)}  |  Яркость: ${Math.round(intensity * 100)}%`,
                isDark,
                intensity > 0.4 ? '#10b981' : '#f59e0b'
            );
        },
    });
})();
