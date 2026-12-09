(function () {
    'use strict';

    window.TheorySceneRegistry?.register('RAY_CASTING_BASICS', {
        id: 'RAY_CASTING_BASICS',
        topicCode: '01 · RAY CASTING',
        chapterHint: 'Основы трассировки',
        title: 'Генерация первичных лучей и модель камеры',
        subtitle: 'Как трёхмерная сцена превращается в двумерное изображение через пучок лучей из камеры.',
        duration: '4 мин',
        difficulty: 'Базовый',
        demoLink: { href: '../demo/raytracing.html', label: 'Открыть RayLab' },
        codeTitle: 'ray_casting.cpp',
        codeLines: [
            'vec3 origin = camera.position;',
            'for (int y = 0; y < H; ++y) {',
            '  for (int x = 0; x < W; ++x) {',
            '    vec3 pixel = imagePlane(x, y, fov);',
            '    vec3 dir = normalize(pixel - origin);',
            '    Ray r = { origin, dir };',
            '    Hit h = intersectScene(r);',
            '    frame[y][x] = h.hit ? shade(h) : bg;',
            '  }',
            '}',
        ],
        legend: [
            { color: '#38bdf8', label: 'Камера O' },
            { color: '#6366f1', label: 'Плоскость экрана' },
            { color: '#f43f5e', label: 'Луч P(t) = O + tD' },
            { color: '#10b981', label: 'Ближайшее попадание' },
        ],
        learnChecklist: [
            { label: 'Отличие обратного Ray Casting от пути реальных фотонов', unlockAtStep: 0 },
            { label: 'Построение матрицы пикселей на виртуальном экране', unlockAtStep: 1 },
            { label: 'Нормализация направления луча $D$ через пиксель', unlockAtStep: 2 },
            { label: 'Параметрическое уравнение луча $P(t) = O + tD$', unlockAtStep: 3 },
            { label: 'Выбор ближайшего пересечения ($t_{\\min}$) и цвета фона', unlockAtStep: 4 },
        ],
        getInitialState(cfg) {
            return { fovDeg: Number(cfg.fovDeg) || 56 };
        },
        controls: [
            { key: 'fovDeg', label: 'Угол FOV', min: 35, max: 85, step: 1, defaultValue: 56, unit: '°' },
        ],
        steps: [
            {
                shortLabel: 'Камера O',
                category: 'concept',
                title: 'Обратная трассировка из глаза наблюдателя',
                body: [
                    'В природе свет летит от лампы к камере, но $99\\%$ фотонов никогда не попадают в объектив.',
                    'Поэтому рендерер пускает лучи **в обратном направлении** — из точки камеры $O$ в сторону сцены.',
                ],
                callout: {
                    type: 'idea',
                    label: 'Ключевая идея',
                    text: 'Один источник света испускает триллионы лучей, но экран содержит конечное число пикселей — отслеживать нужно только их.',
                },
                metrics: [
                    { label: 'Начало луча', value: 'O = camera.pos', tone: 'updated' },
                    { label: 'Направление', value: 'Ожидание', tone: '' },
                    { label: 'Пересечения', value: '—', tone: '' },
                ],
                activeLines: [1],
            },
            {
                shortLabel: 'Экран W×H',
                category: 'algorithm',
                title: 'Виртуальная плоскость изображения',
                body: [
                    'На единичном расстоянии перед камерой располагается сетка пикселей размером $W \\times H$.',
                    'Угол обзора (`FOV`) определяет ширину и высоту этого окна в пространстве камеры.',
                ],
                changes: [
                    { kind: 'add', text: 'Цикл по всем строкам и столбцам сетки экрана $(x, y)$' },
                    { kind: 'mod', text: 'Угол FOV масштабирует охват виртуального окна' },
                ],
                metrics: [
                    { label: 'Начало луча', value: 'O = camera.pos', tone: '' },
                    { label: 'Сетка экрана', value: 'W × H пикселей', tone: 'updated' },
                    { label: 'Режим', value: 'Выбор пикселя', tone: '' },
                ],
                activeLines: [2, 3, 4],
            },
            {
                shortLabel: 'Вектор D',
                category: 'math',
                title: 'Направление луча через центр пикселя',
                body: [
                    'Для каждого пикселя вычисляется его 3D-координата на плоскости, а затем вектор направления $D = \\text{normalize}(P_{\\text{pix}} - O)$.',
                    'Нормализация гарантирует, что $|D| = 1$, и параметр $t$ равен реальному расстоянию.',
                ],
                callout: {
                    type: 'good',
                    label: 'Важно знать',
                    text: 'При $|D| = 1$ сравнение расстояний до объектов сводится к простому сравнению чисел $t_1 < t_2$.',
                },
                changes: [
                    { kind: 'add', text: 'Вектор $D$ направлен из $O$ точно через центр пикселя' },
                ],
                metrics: [
                    { label: 'Формула D', value: 'normalize(P - O)', tone: 'updated' },
                    { label: 'Длина |D|', value: '1.00', tone: 'positive' },
                    { label: 'Статус', value: 'Пучок лучей', tone: '' },
                ],
                activeLines: [5, 6],
            },
            {
                shortLabel: 'Луч P(t)',
                category: 'math',
                title: 'Параметрическое движение вдоль луча',
                body: [
                    'Любая точка на луче задаётся одной формулой: $P(t) = O + t \\cdot D$, где $t \\ge 0$.',
                    'При росте $t$ точка-зонд летит вперёд в поисках ближайшей поверхности.',
                ],
                changes: [
                    { kind: 'add', text: 'Параметр $t \\in [0, +\\infty)$ задаёт расстояние вдоль луча' },
                ],
                metrics: [
                    { label: 'Уравнение', value: 'P(t) = O + t·D', tone: 'updated' },
                    { label: 'Область t', value: 't > 0', tone: '' },
                    { label: 'Режим', value: 'Сканирование', tone: '' },
                ],
                activeLines: [6, 7],
            },
            {
                shortLabel: 'Выбор t_min',
                category: 'algorithm',
                title: 'Поиск ближайшего объекта и цвет фона',
                body: [
                    'Если луч пересекает несколько объектов, побеждает точка с минимальным $t > 0$ — она ближе к камере и перекрывает остальные.',
                    'Если пересечений нет, пиксель окрашивается в базовый цвет фона (`Background`).',
                ],
                callout: {
                    type: 'warn',
                    label: 'Осторожно',
                    text: 'Отрицательные корни ($t < 0$) находятся за спиной камеры и всегда отбрасываются!',
                },
                changes: [
                    { kind: 'add', text: 'Проверка всех объектов и выбор $t_{\\min} > 0$' },
                    { kind: 'mod', text: 'Окрашивание пикселя: объект или фон' },
                ],
                metrics: [
                    { label: 'Критерий', value: 'min(t > 0)', tone: 'positive' },
                    { label: 'Промах', value: 'Цвет фона', tone: '' },
                    { label: 'Результат', value: 'Буфер кадра', tone: 'updated' },
                ],
                activeLines: [7, 8],
            },
            {
                shortLabel: 'Итог',
                category: 'recap',
                title: 'Полный цикл Ray Casting',
                body: [
                    'Камера сканирует каждый пиксель плоскости изображения: запускает луч $P(t)=O+tD$, ищет минимальное $t$ и записывает цвет в буфер кадра.',
                    'Попробуйте изменить угол `FOV` ползунком под сценой, чтобы увидеть, как меняется разброс лучей.',
                ],
                metrics: [
                    { label: 'Алгоритм', value: 'Primary Rays', tone: 'positive' },
                    { label: 'Сложность', value: 'O(W·H·N)', tone: '' },
                    { label: 'Следующий шаг', value: 'Освещение', tone: 'updated' },
                ],
                activeLines: [1, 2, 3, 4, 5, 6, 7, 8],
            },
        ],
        renderFrame({ ctx, width, height, stepIndex, loopTime, state, isDark, helpers }) {
            const pal = helpers.palette(isDark);
            const cam = { x: width * 0.12, y: height * 0.5 };
            const planeX = width * 0.34;
            const halfSpan = Math.tan(((state.fovDeg || 56) * Math.PI) / 360) * (planeX - cam.x);
            const clampedSpan = Math.min(height * 0.42, Math.max(46, halfSpan));

            const spheres = [
                { x: width * 0.66, y: height * 0.42, r: Math.min(width, height) * 0.13, color: '#6366f1', hitColor: '#818cf8' },
                { x: width * 0.82, y: height * 0.62, r: Math.min(width, height) * 0.10, color: '#ec4899', hitColor: '#f472b6' },
            ];

            // Background frustum fill
            if (stepIndex >= 1) {
                ctx.save();
                ctx.fillStyle = isDark ? 'rgba(59, 130, 246, 0.06)' : 'rgba(37, 99, 235, 0.05)';
                ctx.beginPath();
                ctx.moveTo(cam.x, cam.y);
                ctx.lineTo(planeX, cam.y - clampedSpan);
                ctx.lineTo(planeX, cam.y + clampedSpan);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }

            // Draw spheres (from step 0 softly, clearer later)
            spheres.forEach((sp, idx) => {
                ctx.save();
                ctx.globalAlpha = stepIndex === 0 ? 0.45 : 0.95;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
                ctx.fillStyle = isDark ? 'rgba(30, 27, 75, 0.85)' : 'rgba(224, 231, 255, 0.9)';
                ctx.strokeStyle = sp.color;
                ctx.lineWidth = 2;
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = pal.muted;
                ctx.font = '600 10px ui-monospace, monospace';
                ctx.fillText(`S${idx + 1}`, sp.x - 7, sp.y + 3);
                ctx.restore();
            });

            // Image plane
            const pixelCount = 7;
            const pixelYs = [];
            for (let i = 0; i < pixelCount; i++) {
                const frac = i / (pixelCount - 1);
                pixelYs.push(cam.y - clampedSpan + frac * clampedSpan * 2);
            }

            if (stepIndex >= 1) {
                ctx.save();
                ctx.strokeStyle = '#6366f1';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(planeX, cam.y - clampedSpan - 8);
                ctx.lineTo(planeX, cam.y + clampedSpan + 8);
                ctx.stroke();

                ctx.fillStyle = pal.muted;
                ctx.font = '600 10px ui-monospace, monospace';
                ctx.fillText('Image Plane', planeX - 30, cam.y - clampedSpan - 14);
                ctx.restore();
            }

            // Ray-circle intersection helper
            function traceRay(dir) {
                let bestT = width * 0.82;
                let hitSphere = null;
                spheres.forEach((sp) => {
                    const ocX = cam.x - sp.x;
                    const ocY = cam.y - sp.y;
                    const b = 2 * (ocX * dir.x + ocY * dir.y);
                    const c = ocX * ocX + ocY * ocY - sp.r * sp.r;
                    const disc = b * b - 4 * c;
                    if (disc >= 0) {
                        const t = (-b - Math.sqrt(disc)) / 2;
                        if (t > 0 && t < bestT) {
                            bestT = t;
                            hitSphere = sp;
                        }
                    }
                });
                return { t: bestT, hitSphere };
            }

            const activeIdx = Math.floor((loopTime * 1.1) % pixelCount);
            const packetPhase = (loopTime * 1.1) % 1;

            pixelYs.forEach((py, idx) => {
                const dx = planeX - cam.x;
                const dy = py - cam.y;
                const len = Math.hypot(dx, dy);
                const dir = { x: dx / len, y: dy / len };
                const { t, hitSphere } = traceRay(dir);
                const endPt = { x: cam.x + dir.x * t, y: cam.y + dir.y * t };
                const isScanning = idx === activeIdx;

                if (stepIndex >= 2) {
                    const rayEnd = stepIndex === 2 ? { x: planeX + dir.x * 48, y: py + dir.y * 48 } : endPt;
                    ctx.save();
                    ctx.strokeStyle = isScanning
                        ? (hitSphere && stepIndex >= 4 ? '#10b981' : '#f43f5e')
                        : (isDark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.28)');
                    ctx.lineWidth = isScanning ? 2.2 : 1.1;
                    if (!isScanning) ctx.setLineDash([4, 4]);
                    ctx.beginPath();
                    ctx.moveTo(cam.x, cam.y);
                    ctx.lineTo(rayEnd.x, rayEnd.y);
                    ctx.stroke();
                    ctx.restore();

                    if (isScanning && stepIndex >= 3) {
                        helpers.drawPacket(
                            ctx,
                            cam,
                            rayEnd,
                            packetPhase,
                            hitSphere && stepIndex >= 4 ? '#10b981' : '#f43f5e',
                            { radius: 4.5, count: 1 }
                        );
                    }

                    if (stepIndex >= 4 && hitSphere) {
                        helpers.drawPoint(ctx, endPt, isScanning ? '#10b981' : 'rgba(16,185,129,0.55)', {
                            radius: isScanning ? 5 : 3.2,
                            ring: isScanning,
                        });
                    }
                }

                // Draw pixel cell on plane
                if (stepIndex >= 1) {
                    ctx.save();
                    let cellColor = isDark ? '#1e293b' : '#cbd5e1';
                    if (stepIndex >= 4 && (idx <= activeIdx || stepIndex === 5)) {
                        cellColor = hitSphere ? hitSphere.hitColor : '#38bdf8';
                    } else if (isScanning && stepIndex >= 2) {
                        cellColor = '#f43f5e';
                    }
                    ctx.fillStyle = cellColor;
                    ctx.strokeStyle = isScanning ? '#ffffff' : pal.surfaceStroke;
                    ctx.lineWidth = isScanning ? 1.8 : 1;
                    ctx.beginPath();
                    ctx.roundRect(planeX - 5, py - 6, 10, 12, 3);
                    ctx.fill();
                    ctx.stroke();
                    ctx.restore();
                }
            });

            // Camera origin always crisp
            helpers.drawEyeIcon(ctx, cam, isDark);
            helpers.drawBadge(ctx, cam.x - 16, cam.y + 20, 'Камера O', isDark, '#38bdf8');

            if (stepIndex >= 3) {
                helpers.drawBadge(ctx, width - 175, 16, `P(t) = O + t·D`, isDark, '#f43f5e');
            }
        },
    });
})();
