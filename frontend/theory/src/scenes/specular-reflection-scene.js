(function () {
    'use strict';

    window.TheorySceneRegistry?.register('SPECULAR_REFLECTION_2D', {
        id: 'SPECULAR_REFLECTION_2D',
        topicCode: '04 · SPECULAR & PHONG',
        chapterHint: 'Локальное освещение',
        title: 'Зеркальные блики и закон отражения',
        subtitle: 'Как формируются блики на глянцевых поверхностях через вектор отражения R и взгляд V.',
        duration: '5 мин',
        difficulty: 'Средний',
        demoLink: { href: '../demo/raytracing.html', label: 'Открыть RayLab' },
        codeTitle: 'phong_specular.cpp',
        codeLines: [
            'vec3 I = normalize(hitPoint - light.pos);',
            'vec3 R = I - 2.0f * dot(I, N) * N;',
            'vec3 V = normalize(camera.pos - hitPoint);',
            'float specCos = std::max(0.0f, dot(R, V));',
            'float specular = std::pow(specCos, shininess);',
            'color += light.color * specular * ks;',
        ],
        legend: [
            { color: '#10b981', label: 'Нормаль N' },
            { color: '#f59e0b', label: 'Свет L' },
            { color: '#f43f5e', label: 'Отражение R' },
            { color: '#38bdf8', label: 'Наблюдатель V' },
        ],
        learnChecklist: [
            { label: 'Закон зеркального отражения: угол падения равен углу отражения', unlockAtStep: 0 },
            { label: 'Векторная формула $R = I - 2(I \\cdot N)N$', unlockAtStep: 1 },
            { label: 'Зависимость блика от направления взгляда $V$', unlockAtStep: 2 },
            { label: 'Влияние степени блеска $n$ (`shininess`) на ширину блика', unlockAtStep: 3 },
        ],
        getInitialState(cfg) {
            return {
                lightAngleDeg: Number(cfg.lightAngle) || -40,
                viewAngleDeg: Number(cfg.viewAngle) || 32,
                shininess: Number(cfg.shininess) || 24,
            };
        },
        controls: [
            { key: 'lightAngleDeg', label: 'Свет L', min: -78, max: -5, step: 1, defaultValue: -40, unit: '°' },
            { key: 'viewAngleDeg', label: 'Взгляд V', min: 5, max: 78, step: 1, defaultValue: 32, unit: '°' },
            { key: 'shininess', label: 'Блеск n', min: 4, max: 128, step: 4, defaultValue: 24, unit: '' },
        ],
        steps: [
            {
                shortLabel: 'Угол отражения',
                category: 'concept',
                title: 'Направленный отскок фотонов',
                body: [
                    'На гладкой поверхности фотоны не рассеиваются хаотично — они отскакивают преимущественно вдоль одного зеркального направления $R$.',
                    'Угол между падающим лучом и нормалью $N$ в точности равен углу между нормалью и отражённым лучом $R$.',
                ],
                metrics: [
                    { label: 'Отражение', value: 'θ_in = θ_out', tone: 'updated' },
                    { label: 'Тип', value: 'Направленное', tone: '' },
                ],
                activeLines: [1],
            },
            {
                shortLabel: 'Вектор R',
                category: 'math',
                title: 'Векторная формула отражения',
                body: [
                    'Если $I$ — вектор падения к поверхности, то его проекция на нормаль равна $(I \\cdot N)N$.',
                    'Вычитая удвоенную проекцию, разворачиваем вертикальную составляющую: $R = I - 2(I \\cdot N)N$.',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Горизонтальная компонента вдоль поверхности остаётся неизменной, меняется только знак проекции на $N$.',
                },
                changes: [
                    { kind: 'add', text: 'Симметричный вектор отражения $R$ относительно нормали $N$' },
                ],
                metrics: [
                    { label: 'Формула R', value: 'I - 2(I·N)N', tone: 'updated' },
                    { label: '|R|', value: '1.00', tone: 'positive' },
                ],
                activeLines: [1, 2],
            },
            {
                shortLabel: 'Взгляд V',
                category: 'algorithm',
                title: 'Совпадение $R$ и наблюдателя $V$',
                body: [
                    'В отличие от диффузного света, блик зависит от того, куда смотрит камера (вектор $V$).',
                    'Чем ближе $V$ к оси отражения $R$, тем больше скалярное произведение $R \\cdot V$ и тем ярче вспыхивает блик.',
                ],
                changes: [
                    { kind: 'add', text: 'Вектор $V$ на камеру и конус зеркальной доли вокруг $R$' },
                ],
                metrics: [
                    { label: 'Соосность', value: 'max(0, R·V)', tone: 'updated' },
                    { label: 'Условие блика', value: 'V ≈ R', tone: 'positive' },
                ],
                activeLines: [3, 4],
            },
            {
                shortLabel: 'Степень n',
                category: 'math',
                title: 'Фокусировка блика степенью блеска $n$',
                body: [
                    'Возведение в степень $(R \\cdot V)^n$ сжимает угловой конус блика: при малом $n$ блик широкий (пластик), при большом $n$ — острый (хром, стекло).',
                    'На диаграмме видно лепесток-диаграмму направленности вокруг $R$.',
                ],
                changes: [
                    { kind: 'add', text: 'Показатель `shininess` ($n$) управляет шириной лепестка' },
                ],
                metrics: [
                    { label: 'Формула Фонга', value: '(R·V)^n', tone: 'updated' },
                    { label: 'Большое n', value: 'Узкий резкий блик', tone: '' },
                ],
                activeLines: [5, 6],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Эксперимент с бликом Фонга',
                body: [
                    'Выровняйте ползунки $L$ и $V$ симметрично относительно нормали (например, $-40^\\circ$ и $+40^\\circ$), чтобы получить $100\\%$ интенсивность блика.',
                    'Поэкспериментируйте со степенью блеска $n$, чтобы увидеть изменение формы лепестка.',
                ],
                metrics: [
                    { label: 'Модель', value: 'Phong Specular', tone: 'positive' },
                    { label: 'Вклад в цвет', value: 'ks · (R·V)^n', tone: '' },
                ],
                activeLines: [1, 2, 3, 4, 5, 6],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const hit = { x: width * 0.5, y: height * 0.72 };
            const surfR = Math.min(width, height) * 0.56;
            const vecLen = Math.min(width, height) * 0.34;

            const N = { x: 0, y: -1 };
            const lRad = (((state.lightAngleDeg || -40) - 90) * Math.PI) / 180;
            const L = { x: Math.cos(lRad), y: Math.sin(lRad) };
            const I = { x: -L.x, y: -L.y };
            const dotIN = I.x * N.x + I.y * N.y;
            const R = { x: I.x - 2 * dotIN * N.x, y: I.y - 2 * dotIN * N.y };

            // On step 2 gently swing V to demonstrate alignment with R
            const autoSwing = stepIndex === 2 ? Math.sin(loopTime * 1.0) * 20 : 0;
            const viewDeg = Math.max(2, Math.min(82, (state.viewAngleDeg || 32) + autoSwing));
            const vRad = ((viewDeg - 90) * Math.PI) / 180;
            const V = { x: Math.cos(vRad), y: Math.sin(vRad) };

            const shininess = state.shininess || 24;
            const dotRV = Math.max(0, R.x * V.x + R.y * V.y);
            const specular = Math.pow(dotRV, shininess);

            // Surface arc
            ctx.save();
            ctx.beginPath();
            ctx.arc(hit.x, hit.y + surfR, surfR, Math.PI * 1.15, Math.PI * 1.85, false);
            ctx.fillStyle = isDark ? '#1e1b4b' : '#e0e7ff';
            ctx.strokeStyle = '#6366f1';
            ctx.lineWidth = 2.5;
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            // Specular lobe around R (step >= 2)
            if (stepIndex >= 2) {
                const rAngle = Math.atan2(R.y, R.x);
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(hit.x, hit.y);
                const samples = 40;
                for (let i = 0; i <= samples; i++) {
                    const offset = -Math.PI / 2 + (i / samples) * Math.PI;
                    const a = rAngle + offset;
                    const c = Math.max(0, Math.cos(offset));
                    const lobeR = 14 + Math.pow(c, Math.max(2, shininess * 0.35)) * (vecLen * 0.95);
                    ctx.lineTo(hit.x + Math.cos(a) * lobeR, hit.y + Math.sin(a) * lobeR);
                }
                ctx.closePath();
                ctx.fillStyle = isDark ? 'rgba(244, 63, 94, 0.20)' : 'rgba(244, 63, 94, 0.16)';
                ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
                ctx.lineWidth = 1.4;
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }

            // Light & Eye icons
            const lFar = { x: hit.x + L.x * (vecLen + 36), y: hit.y + L.y * (vecLen + 36) };
            helpers.drawSunIcon(ctx, lFar, 9, '#f59e0b', loopTime * 3);

            // Vectors
            helpers.drawArrow(ctx, hit, { x: hit.x + N.x * vecLen, y: hit.y + N.y * vecLen }, '#10b981', {
                width: 2.3,
                label: 'N',
            });
            helpers.drawArrow(ctx, hit, { x: hit.x + L.x * vecLen, y: hit.y + L.y * vecLen }, '#f59e0b', {
                width: 2.3,
                label: 'L',
            });

            // Incident photon packet travelling from L to hit, then along R
            const ph = (loopTime * 0.9) % 1;
            if (ph < 0.5) {
                helpers.drawPacket(ctx, lFar, hit, ph * 2, '#f59e0b', { radius: 4 });
            }

            if (stepIndex >= 1) {
                const rEnd = { x: hit.x + R.x * vecLen, y: hit.y + R.y * vecLen };
                helpers.drawArrow(ctx, hit, rEnd, '#f43f5e', { width: 2.5, label: 'R' });
                if (ph >= 0.5) {
                    helpers.drawPacket(ctx, hit, rEnd, (ph - 0.5) * 2, '#f43f5e', { radius: 4.5 });
                }
            }

            if (stepIndex >= 2) {
                const vEnd = { x: hit.x + V.x * vecLen, y: hit.y + V.y * vecLen };
                helpers.drawArrow(ctx, hit, vEnd, '#38bdf8', { width: 2.3, label: 'V' });
                helpers.drawEyeIcon(ctx, { x: hit.x + V.x * (vecLen + 34), y: hit.y + V.y * (vecLen + 34) }, isDark);
            }

            // Specular highlight glow at hit point
            ctx.save();
            ctx.shadowColor = '#ffffff';
            ctx.shadowBlur = 4 + specular * 24;
            ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + specular * 0.65})`;
            ctx.beginPath();
            ctx.arc(hit.x, hit.y, 5 + specular * 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            helpers.drawBadge(
                ctx,
                14,
                14,
                `R·V = ${dotRV.toFixed(2)}  |  Блик: ${Math.round(specular * 100)}%`,
                isDark,
                specular > 0.5 ? '#f43f5e' : '#38bdf8'
            );
        },
    });
})();
