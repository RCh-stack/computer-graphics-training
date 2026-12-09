(function () {
    'use strict';

    window.TheorySceneRegistry?.register('RAY_SPHERE_2D', {
        id: 'RAY_SPHERE_2D',
        topicCode: '02 · INTERSECTION',
        chapterHint: 'Геометрия луча',
        title: 'Пересечение луча со сферой',
        subtitle: 'Аналитический поиск точек контакта через квадратное уравнение и дискриминант.',
        duration: '5 мин',
        difficulty: 'Базовый',
        demoLink: { href: '../demo/raytracing.html', label: 'Открыть RayLab' },
        codeTitle: 'intersect_sphere.cpp',
        codeLines: [
            'vec3 oc = ray.origin - sphere.center;',
            'float a = dot(ray.dir, ray.dir); // = 1',
            'float b = 2.0f * dot(oc, ray.dir);',
            'float c = dot(oc, oc) - r * r;',
            'float disc = b * b - 4.0f * a * c;',
            'if (disc < 0.0f) return false; // промах',
            'float t = (-b - sqrt(disc)) / (2.0f * a);',
            'if (t < 0.001f) return false;',
            'vec3 N = normalize(P(t) - sphere.center);',
        ],
        legend: [
            { color: '#38bdf8', label: 'Точка O и центр C' },
            { color: '#a855f7', label: 'Вектор oc = O - C' },
            { color: '#f43f5e', label: 'Луч P(t) = O + tD' },
            { color: '#10b981', label: 'Корень t₁ и нормаль N' },
        ],
        learnChecklist: [
            { label: 'Условие принадлежности точки сфере: $|P - C|^2 = r^2$', unlockAtStep: 0 },
            { label: 'Смещение системы координат через вектор $oc = O - C$', unlockAtStep: 1 },
            { label: 'Сведение подстановки к $at^2 + bt + c = 0$', unlockAtStep: 2 },
            { label: 'Геометрический смысл дискриминанта $\\Delta = b^2 - 4ac$', unlockAtStep: 3 },
            { label: 'Выбор ближайшего корня $t_1$ и расчёт нормали $N$', unlockAtStep: 4 },
        ],
        getInitialState(cfg) {
            return {
                angleDeg: Number(cfg.angle) || -10,
                tMax: Number(cfg.t) || 280,
            };
        },
        controls: [
            { key: 'angleDeg', label: 'Угол луча D', min: -38, max: 38, step: 1, defaultValue: -10, unit: '°' },
            { key: 'tMax', label: 'Дальность t', min: 80, max: 360, step: 5, defaultValue: 280, unit: 'px' },
        ],
        steps: [
            {
                shortLabel: 'Уравнение сферы',
                category: 'concept',
                title: 'Геометрическое условие касания',
                body: [
                    'Точка $P$ лежит на поверхности сферы с центром $C$ и радиусом $r$, если расстояние до центра равно $r$: $\\|P - C\\|^2 = r^2$.',
                    'Наша задача — найти такое $t > 0$, при котором точка луча $P(t) = O + tD$ удовлетворяет этому равенству.',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Использование квадрата расстояния $(P - C)\\cdot(P - C) = r^2$ избавляет от квадратного корня на этапе проверки.',
                },
                metrics: [
                    { label: 'Уравнение', value: '|P - C|² = r²', tone: 'updated' },
                    { label: 'Луч', value: 'P(t) = O + tD', tone: '' },
                ],
                activeLines: [1],
            },
            {
                shortLabel: 'Вектор oc',
                category: 'math',
                title: 'Вектор от центра сферы к началу луча',
                body: [
                    'Введём вспомогательный вектор $oc = O - C$. Тогда разность $P(t) - C$ превращается в $(oc + tD)$.',
                    'Подставляя это в скалярное произведение, получаем $(oc + tD) \\cdot (oc + tD) = r^2$.',
                ],
                changes: [
                    { kind: 'add', text: 'Вектор смещения $oc = O - C$ привязывает луч к центру сферы' },
                ],
                metrics: [
                    { label: 'Вектор oc', value: 'O - C', tone: 'updated' },
                    { label: 'Скаляр', value: '(oc + tD)² = r²', tone: '' },
                ],
                activeLines: [1, 2],
            },
            {
                shortLabel: 'Коэффициенты',
                category: 'math',
                title: 'Квадратное уравнение $at^2 + bt + c = 0$',
                body: [
                    'Раскрыв скобки, получаем стандартное квадратное уравнение относительно $t$: $a = D \\cdot D$, $b = 2(oc \\cdot D)$, $c = (oc \\cdot oc) - r^2$.',
                    'Так как направление $D$ единичное, коэффициент $a$ всегда равен $1$.',
                ],
                changes: [
                    { kind: 'add', text: 'Коэффициенты $a, b, c$ зависят только от $oc, D$ и радиуса $r$' },
                ],
                metrics: [
                    { label: 'a', value: 'dot(D, D) = 1', tone: 'positive' },
                    { label: 'b', value: '2 · dot(oc, D)', tone: 'updated' },
                    { label: 'c', value: '|oc|² - r²', tone: 'updated' },
                ],
                activeLines: [2, 3, 4],
            },
            {
                shortLabel: 'Дискриминант',
                category: 'algorithm',
                title: 'Три случая дискриминанта $\\Delta = b^2 - 4ac$',
                body: [
                    'Знак дискриминанта мгновенно отвечает на вопрос о пересечении: $\\Delta < 0$ — луч проходит мимо; $\\Delta = 0$ — касается; $\\Delta > 0$ — пробивает сферу насквозь.',
                    'В анимации луч плавно качается, показывая переход между промахом и двумя корнями.',
                ],
                callout: {
                    type: 'good',
                    label: 'Быстрое отсечение',
                    text: 'Если $\\Delta < 0$, мы сразу выходим из функции без дорогого извлечения корня `sqrt()`.',
                },
                changes: [
                    { kind: 'add', text: 'Ветвление по знаку $\\Delta$: нет корней / 1 корень / 2 корня' },
                ],
                metrics: [
                    { label: 'Проверка', value: 'Δ = b² - 4ac', tone: 'updated' },
                    { label: 'Δ < 0', value: 'Быстрый выход', tone: 'warn' },
                ],
                activeLines: [5, 6],
            },
            {
                shortLabel: 'Ближайшее t₁',
                category: 'algorithm',
                title: 'Ближайший корень и нормаль поверхности',
                body: [
                    'При $\\Delta > 0$ ближайшая к камере точка входа соответствует знаку «минус»: $t_1 = \\frac{-b - \\sqrt{\\Delta}}{2a}$.',
                    'В точке удара $P(t_1)$ вычисляется единичная нормаль $N = \\frac{P(t_1) - C}{r}$, необходимая для расчёта освещения.',
                ],
                changes: [
                    { kind: 'add', text: 'Ближний корень $t_1$ и вектор нормали $N$' },
                    { kind: 'mod', text: 'Порог $t > 0.001$ защищает от самопересечения (Shadow Acne)' },
                ],
                metrics: [
                    { label: 'Ближний корень', value: 't₁ = (-b - √Δ)/2a', tone: 'positive' },
                    { label: 'Нормаль N', value: '(P - C) / r', tone: 'updated' },
                ],
                activeLines: [7, 8, 9],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Интерактивная проверка пересечения',
                body: [
                    'Аналитическая формула работает за $O(1)$ и даёт абсолютно гладкую сферу без треугольников.',
                    'Двигайте ползунки угла луча $D$ и дальности $t$ ниже, чтобы вручную поймать касательную и оба корня!',
                ],
                metrics: [
                    { label: 'Сложность', value: 'O(1) на сферу', tone: 'positive' },
                    { label: 'Точность', value: 'Аналитическая', tone: 'positive' },
                ],
                activeLines: [1, 3, 4, 5, 6, 7, 9],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const origin = { x: width * 0.14, y: height * 0.56 };
            const sphere = { x: width * 0.65, y: height * 0.48, r: Math.min(width, height) * 0.19 };

            // On step 3 (Discriminant), gently oscillate the angle if user hasn't locked it, or add subtle sweep
            const autoSweepDeg = stepIndex === 3 ? Math.sin(loopTime * 1.25) * 24 : 0;
            const angleRad = ((state.angleDeg + autoSweepDeg) * Math.PI) / 180;
            const dir = { x: Math.cos(angleRad), y: Math.sin(angleRad) };

            const oc = { x: origin.x - sphere.x, y: origin.y - sphere.y };
            const b = 2 * (oc.x * dir.x + oc.y * dir.y);
            const c = oc.x * oc.x + oc.y * oc.y - sphere.r * sphere.r;
            const disc = b * b - 4 * c;

            // Sphere
            ctx.save();
            ctx.beginPath();
            ctx.arc(sphere.x, sphere.y, sphere.r, 0, Math.PI * 2);
            ctx.fillStyle = pal.sphereFill;
            ctx.strokeStyle = disc >= 0 ? '#6366f1' : pal.surfaceStroke;
            ctx.lineWidth = 2.2;
            ctx.fill();
            ctx.stroke();

            // Radius line r
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = pal.subtle;
            ctx.beginPath();
            ctx.moveTo(sphere.x, sphere.y);
            ctx.lineTo(sphere.x, sphere.y + sphere.r);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = pal.muted;
            ctx.font = '600 11px ui-monospace, monospace';
            ctx.fillText('r', sphere.x + 6, sphere.y + sphere.r * 0.55);
            ctx.restore();

            helpers.drawPoint(ctx, sphere, '#6366f1', { radius: 4, label: 'C', labelOffset: { x: 8, y: 4 } });

            // Vector oc (from step 1)
            if (stepIndex >= 1) {
                helpers.drawArrow(ctx, sphere, origin, '#a855f7', {
                    width: 1.8,
                    dashed: true,
                    label: 'oc = O - C',
                    labelOffset: { x: 14, y: 18 },
                });
            }

            // Ray line
            const rayMaxLen = Math.min(width * 0.78, state.tMax || 280);
            const rayEnd = { x: origin.x + dir.x * rayMaxLen, y: origin.y + dir.y * rayMaxLen };
            const rayColor = disc >= 0 ? '#f43f5e' : '#94a3b8';

            helpers.drawArrow(ctx, origin, rayEnd, rayColor, {
                width: 2.2,
                dashed: disc < 0,
                label: 'D',
                labelOffset: { x: 6, y: -6 },
            });

            // Travelling ray packet
            const phase = (loopTime * 0.75) % 1;
            helpers.drawPacket(ctx, origin, rayEnd, phase, rayColor, { radius: 4.5, count: 1 });

            // Roots & normal
            if (disc >= 0) {
                const sqrtD = Math.sqrt(disc);
                const t1 = (-b - sqrtD) / 2;
                const t2 = (-b + sqrtD) / 2;

                if (t1 > 0 && t1 <= rayMaxLen && stepIndex >= 3) {
                    const p1 = { x: origin.x + dir.x * t1, y: origin.y + dir.y * t1 };
                    helpers.drawPoint(ctx, p1, '#10b981', {
                        radius: 5.5,
                        ring: true,
                        label: stepIndex >= 4 ? 't₁' : 'hit₁',
                        labelOffset: { x: -16, y: -10 },
                    });

                    if (stepIndex >= 4) {
                        const nx = (p1.x - sphere.x) / sphere.r;
                        const ny = (p1.y - sphere.y) / sphere.r;
                        const nEnd = { x: p1.x + nx * 52, y: p1.y + ny * 52 };
                        helpers.drawArrow(ctx, p1, nEnd, '#10b981', {
                            width: 2.2,
                            label: 'N',
                            labelOffset: { x: 6, y: -4 },
                        });
                    }
                }

                if (t2 > 0 && t2 <= rayMaxLen && stepIndex >= 3 && Math.abs(t2 - t1) > 4) {
                    const p2 = { x: origin.x + dir.x * t2, y: origin.y + dir.y * t2 };
                    helpers.drawPoint(ctx, p2, '#f59e0b', {
                        radius: 4.5,
                        label: 't₂',
                        labelOffset: { x: 8, y: -8 },
                    });
                }
            }

            helpers.drawPoint(ctx, origin, '#38bdf8', {
                radius: 5,
                ring: true,
                label: 'O',
                labelOffset: { x: -14, y: -8 },
            });

            // Live status badge in canvas
            const discStatus = disc < 0 ? `Δ < 0 (Промах)` : disc < 1 ? `Δ ≈ 0 (Касание)` : `Δ > 0 (2 корня)`;
            const badgeColor = disc >= 0 ? '#10b981' : '#f43f5e';
            helpers.drawBadge(ctx, 14, 14, discStatus, isDark, badgeColor);
        },
    });
})();
