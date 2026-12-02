(function () {
    'use strict';

    window.TheorySceneRegistry?.register('DISTRIBUTION_RAY_TRACING', {
        id: 'DISTRIBUTION_RAY_TRACING',
        topicCode: '07 · DISTRIBUTION RT',
        chapterHint: 'Стохастический рендеринг',
        title: 'Распределённая трассировка лучей (Модель Кука)',
        subtitle: 'Замена одиночных детерминированных лучей на случайное распределение для мягких эффектов.',
        duration: '5 мин',
        difficulty: 'Продвинутый',
        demoLink: { href: '../demo/distribution.html', label: 'Открыть DRT Demo' },
        codeTitle: 'cook_drt.cpp',
        codeLines: [
            'vec3 sumColor(0);',
            'for (int s = 0; s < SPP; ++s) {',
            '  vec2 uv = pixel + jitter(rng); // Antialiasing',
            '  Ray r = thinLensRay(uv, aperture, focalDist); // DoF',
            '  Hit h = intersectScene(r);',
            '  vec3 lp = sampleAreaLight(light, rng); // Penumbra',
            '  vec3 R = perturbCone(reflect(r.dir, N), roughness); // Glossy',
            '  sumColor += shade(h, lp) + trace(R);',
            '}',
            'return sumColor / SPP;',
        ],
        legend: [
            { color: '#38bdf8', label: 'Первичные лучи / Линза' },
            { color: '#f59e0b', label: 'Площадной свет (Полутень)' },
            { color: '#a855f7', label: 'Конус Glossy BRDF' },
        ],
        learnChecklist: [
            { label: 'Субпиксельное дрожание (`Jittered AA`) против «лесенок»', unlockAtStep: 0 },
            { label: 'Площадные источники света и формирование полутени (`Penumbra`)', unlockAtStep: 1 },
            { label: 'Шероховатый глянец (`Glossy BRDF`) через конус отражений', unlockAtStep: 2 },
            { label: 'Модель тонкой линзы и глубина резкости (`Depth of Field`)', unlockAtStep: 3 },
        ],
        getInitialState(cfg) {
            return { spread: Number(cfg.spread) || 26 };
        },
        controls: [
            { key: 'spread', label: 'Разброс / Апертура', min: 8, max: 48, step: 2, defaultValue: 26, unit: '' },
        ],
        steps: [
            {
                shortLabel: 'Jittered AA',
                category: 'algorithm',
                title: 'Стохастический антиалиасинг пикселя',
                body: [
                    'Одиночный луч через центр пикселя создаёт ступенчатые края («лесенки» алиасинга).',
                    'Если пускать $N$ лучей со случайным смещением внутри площади пикселя и усреднять результат, границы объектов становятся гладкими.',
                ],
                metrics: [
                    { label: 'Эффект', value: 'Jittered AA', tone: 'updated' },
                    { label: 'Семплирование', value: 'Внутри пикселя', tone: '' },
                ],
                activeLines: [2, 3, 10],
            },
            {
                shortLabel: 'Мягкие тени',
                category: 'algorithm',
                title: 'Полутень от площадного источника света',
                body: [
                    'Точечный источник даёт нереалистичную бритвенно-резкую тень. В реальности лампы имеют физический размер (площадь).',
                    'Каждый теневой луч выбирает случайную точку на диске лампы: где видны все точки — свет, где часть — полутень (`Penumbra`), где ни одной — полная тень (`Umbra`).',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Одна та же концепция случайного сдвига луча решает сразу 4 задачи: AA, мягкие тени, матовые блики и боке.',
                },
                changes: [
                    { kind: 'add', text: 'Источник света стал диском; лучи веером бьют в разные его точки' },
                ],
                metrics: [
                    { label: 'Источник', value: 'Area Light', tone: 'updated' },
                    { label: 'Тень', value: 'Umbra + Penumbra', tone: 'positive' },
                ],
                activeLines: [6, 8],
            },
            {
                shortLabel: 'Glossy BRDF',
                category: 'math',
                title: 'Размытые отражения на шлифованном металле',
                body: [
                    'Идеальное зеркало отражает строго вдоль $R$. Шлифованная поверхность возмущает $R$ внутри конуса с углом, пропорциональным шероховатости (`roughness`).',
                    'Чем шире конус возмущения, тем мягче и размытее отражения окружения.',
                ],
                changes: [
                    { kind: 'mod', text: 'Отражение превращается в пучок лучей в конусе шероховатости' },
                ],
                metrics: [
                    { label: 'Модель', value: 'Rough Specular', tone: 'updated' },
                    { label: 'Разброс', value: 'roughness > 0', tone: '' },
                ],
                activeLines: [7, 8],
            },
            {
                shortLabel: 'Тонкая линза',
                category: 'algorithm',
                title: 'Глубина резкости (Depth of Field)',
                body: [
                    'Камера-обскура имеет бесконечно малую дырочку, поэтому всё всегда в фокусе. Реальный объектив собирает лучи со всей площади апертуры.',
                    'Лучи с разных точек линзы сходятся в одной точке на фокальной плоскости — объекты перед ней и за ней размываются в мягкое боке.',
                ],
                changes: [
                    { kind: 'add', text: 'Схождение лучей с диска апертуры в точку фокуса' },
                ],
                metrics: [
                    { label: 'Модель', value: 'Thin Lens DoF', tone: 'positive' },
                    { label: 'В фокусе', value: 'z = focalDist', tone: 'updated' },
                ],
                activeLines: [4, 5],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Объединение стохастических эффектов',
                body: [
                    'Модель Роберта Кука (1984) показала: добавив случайное распределение к четырём этапам трассировки, можно получить фотореалистичную оптику без усложнения геометрии.',
                    'Платой является дисперсия (шум), которая уменьшается как $1/\\sqrt{\\text{SPP}}$.',
                ],
                metrics: [
                    { label: 'Сходимость', value: 'O(1 / √SPP)', tone: 'warn' },
                    { label: 'Режим', value: 'Cook DRT', tone: 'positive' },
                ],
                activeLines: [1, 2, 3, 4, 6, 7, 10],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const spread = state.spread || 26;
            const ph = (loopTime * 0.85) % 1;

            if (stepIndex === 0) {
                // Jittered AA inside magnified pixel grid
                const gridSize = 3;
                const cell = Math.min(width, height) * 0.22;
                const gx = width * 0.5 - (cell * gridSize) / 2;
                const gy = height * 0.5 - (cell * gridSize) / 2;

                // Diagonal edge passing across center pixel
                ctx.save();
                ctx.fillStyle = isDark ? 'rgba(99, 102, 241, 0.25)' : 'rgba(99, 102, 241, 0.18)';
                ctx.beginPath();
                ctx.moveTo(gx, gy + cell * 2.4);
                ctx.lineTo(gx + cell * 3, gy + cell * 0.3);
                ctx.lineTo(gx + cell * 3, gy + cell * 3);
                ctx.lineTo(gx, gy + cell * 3);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = '#6366f1';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(gx, gy + cell * 2.4);
                ctx.lineTo(gx + cell * 3, gy + cell * 0.3);
                ctx.stroke();

                for (let r = 0; r < gridSize; r++) {
                    for (let c = 0; c < gridSize; c++) {
                        ctx.strokeStyle = r === 1 && c === 1 ? '#38bdf8' : pal.surfaceStroke;
                        ctx.lineWidth = r === 1 && c === 1 ? 2.4 : 1;
                        ctx.strokeRect(gx + c * cell, gy + r * cell, cell, cell);
                    }
                }
                ctx.restore();

                // Animated jittered sample points inside center pixel
                const cx = gx + cell;
                const cy = gy + cell;
                const count = Math.max(4, Math.round(spread / 3));
                for (let i = 0; i < count; i++) {
                    const jx = (Math.sin(i * 12.9898 + Math.floor(loopTime * 1.5)) * 0.5 + 0.5) * cell;
                    const jy = (Math.cos(i * 78.233 + Math.floor(loopTime * 1.5)) * 0.5 + 0.5) * cell;
                    const pt = { x: cx + jx, y: cy + jy };
                    const active = i === Math.floor(ph * count);
                    helpers.drawPoint(ctx, pt, active ? '#f43f5e' : '#38bdf8', { radius: active ? 5 : 3.5, ring: active });
                }
                helpers.drawBadge(ctx, 14, 14, `Субпиксельные семплы: ${count} SPP`, isDark, '#38bdf8');
                return;
            }

            if (stepIndex === 1) {
                // Soft shadows from area light
                const floorY = height * 0.80;
                const blocker = { x1: width * 0.44, x2: width * 0.58, y: height * 0.52 };
                const lightCenter = { x: width * 0.25, y: height * 0.18 };
                const lightW = spread * 1.4;

                // Floor & shadow gradient (Umbra + Penumbra)
                ctx.save();
                ctx.fillStyle = pal.surface;
                ctx.fillRect(width * 0.08, floorY, width * 0.84, 16);

                const umbraGrad = ctx.createLinearGradient(width * 0.45, floorY, width * 0.88, floorY);
                umbraGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
                umbraGrad.addColorStop(0.28, 'rgba(15, 23, 42, 0.55)');
                umbraGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.85)');
                umbraGrad.addColorStop(0.82, 'rgba(15, 23, 42, 0.40)');
                umbraGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
                ctx.fillStyle = umbraGrad;
                ctx.fillRect(width * 0.45, floorY - 4, width * 0.43, 8);
                ctx.restore();

                // Blocker bar
                ctx.save();
                ctx.fillStyle = '#6366f1';
                ctx.beginPath();
                ctx.roundRect(blocker.x1, blocker.y - 8, blocker.x2 - blocker.x1, 16, 4);
                ctx.fill();
                ctx.restore();

                // Area light disk/bar
                ctx.save();
                ctx.strokeStyle = '#f59e0b';
                ctx.lineWidth = 7;
                ctx.lineCap = 'round';
                ctx.shadowColor = '#f59e0b';
                ctx.shadowBlur = 14;
                ctx.beginPath();
                ctx.moveTo(lightCenter.x - lightW, lightCenter.y);
                ctx.lineTo(lightCenter.x + lightW, lightCenter.y);
                ctx.stroke();
                ctx.restore();

                // Sample point in penumbra testing 5 points on area light
                const testPt = { x: width * 0.63, y: floorY };
                for (let i = 0; i < 5; i++) {
                    const frac = i / 4;
                    const lp = {
                        x: lightCenter.x - lightW + frac * lightW * 2,
                        y: lightCenter.y,
                    };
                    const tAtBlocker = (blocker.y - testPt.y) / (lp.y - testPt.y);
                    const xAtBlocker = testPt.x + (lp.x - testPt.x) * tAtBlocker;
                    const blocked = xAtBlocker >= blocker.x1 && xAtBlocker <= blocker.x2;
                    const end = blocked ? { x: xAtBlocker, y: blocker.y } : lp;
                    const col = blocked ? '#f43f5e' : '#10b981';

                    helpers.drawArrow(ctx, testPt, end, col, { width: 1.7, dashed: true, headSize: 5 });
                    helpers.drawPacket(ctx, testPt, end, (ph + i * 0.18) % 1, col, { radius: 3, glow: false });
                }

                helpers.drawPoint(ctx, testPt, '#ffffff', { radius: 4.5, ring: true, label: 'Penumbra', labelOffset: { x: -28, y: 22 }, textColor: pal.text });
                helpers.drawBadge(ctx, 14, 14, `Area Light ширина: ${Math.round(lightW * 2)}px`, isDark, '#f59e0b');
                return;
            }

            if (stepIndex === 2) {
                // Glossy BRDF cone
                const hit = { x: width * 0.5, y: height * 0.72 };
                const len = Math.min(width, height) * 0.42;
                const incStart = { x: width * 0.22, y: height * 0.30 };
                const R = { x: 0.707, y: -0.707 };
                const coneHalf = (spread * 0.9 * Math.PI) / 180;

                // Surface
                ctx.save();
                ctx.fillStyle = pal.surface;
                ctx.strokeStyle = pal.surfaceStroke;
                ctx.lineWidth = 2;
                ctx.fillRect(width * 0.14, hit.y, width * 0.72, 18);
                ctx.strokeRect(width * 0.14, hit.y, width * 0.72, 18);

                // Glossy cone sector
                const baseAngle = Math.atan2(R.y, R.x);
                ctx.beginPath();
                ctx.moveTo(hit.x, hit.y);
                ctx.arc(hit.x, hit.y, len, baseAngle - coneHalf, baseAngle + coneHalf);
                ctx.closePath();
                ctx.fillStyle = isDark ? 'rgba(168, 85, 247, 0.20)' : 'rgba(168, 85, 247, 0.14)';
                ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                helpers.drawArrow(ctx, incStart, hit, '#38bdf8', { width: 2.3, label: 'Луч I' });
                helpers.drawArrow(ctx, hit, { x: hit.x, y: hit.y - 75 }, '#10b981', { width: 2, label: 'N' });
                helpers.drawPacket(ctx, incStart, hit, ph, '#38bdf8', { radius: 4 });

                for (let i = -2; i <= 2; i++) {
                    const a = baseAngle + (i / 2) * coneHalf * 0.85;
                    const end = { x: hit.x + Math.cos(a) * len, y: hit.y + Math.sin(a) * len };
                    helpers.drawArrow(ctx, hit, end, '#a855f7', { width: i === 0 ? 2.2 : 1.4, headSize: 6 });
                    helpers.drawPacket(ctx, hit, end, (ph + (i + 2) * 0.15) % 1, '#a855f7', { radius: 3, glow: false });
                }

                helpers.drawPoint(ctx, hit, '#ffffff', { radius: 4.5, ring: true });
                helpers.drawBadge(ctx, 14, 14, `Конус шероховатости: ±${Math.round(spread * 0.9)}°`, isDark, '#a855f7');
                return;
            }

            // Step 3 & 4: Thin Lens Depth of Field
            const lensX = width * 0.22;
            const lensY = height * 0.50;
            const apH = spread * 1.45;
            const focalPt = { x: width * 0.62, y: height * 0.50 };
            const outOfFocusX = width * 0.85;

            // Focal plane & out-of-focus plane
            ctx.save();
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(focalPt.x, height * 0.14);
            ctx.lineTo(focalPt.x, height * 0.86);
            ctx.stroke();

            ctx.strokeStyle = pal.subtle;
            ctx.beginPath();
            ctx.moveTo(outOfFocusX, height * 0.14);
            ctx.lineTo(outOfFocusX, height * 0.86);
            ctx.stroke();
            ctx.restore();

            // Lens shape
            ctx.save();
            ctx.fillStyle = pal.glassFill;
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.ellipse(lensX, lensY, 10, apH, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Rays from aperture samples converging at focalPt and diverging past it
            [-0.85, -0.42, 0, 0.42, 0.85].forEach((frac, idx) => {
                const start = { x: lensX, y: lensY + frac * apH };
                const dx = focalPt.x - start.x;
                const dy = focalPt.y - start.y;
                const tEnd = (outOfFocusX - start.x) / dx;
                const end = { x: outOfFocusX, y: start.y + dy * tEnd };

                helpers.drawArrow(ctx, start, end, '#38bdf8', { width: 1.6, headSize: 5, alpha: 0.85 });
                helpers.drawPacket(ctx, start, end, (ph + idx * 0.14) % 1, '#38bdf8', { radius: 3.2 });
            });

            helpers.drawPoint(ctx, focalPt, '#10b981', {
                radius: 6,
                ring: true,
                label: 'Фокус',
                labelOffset: { x: -18, y: -16 },
            });
            helpers.drawBadge(ctx, 14, 14, `Апертура линзы: ${Math.round(apH * 2)}px`, isDark, '#38bdf8');
        },
    });
})();
