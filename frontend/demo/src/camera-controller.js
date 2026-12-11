window.DemoCameraController = (() => {
    function sub(a, b) {
        return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
    }

    function add(a, b) {
        return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
    }

    function scale(v, s) {
        return { x: v.x * s, y: v.y * s, z: v.z * s };
    }

    function dot(a, b) {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }

    function cross(a, b) {
        return {
            x: a.y * b.z - a.z * b.y,
            y: a.z * b.x - a.x * b.z,
            z: a.x * b.y - a.y * b.x
        };
    }

    function normalize(v) {
        const len = Math.hypot(v.x, v.y, v.z);
        if (len < 1e-8) return { x: 0, y: 0, z: -1 };
        return { x: v.x / len, y: v.y / len, z: v.z / len };
    }

    function round2(v) {
        return Math.round(v * 100) / 100;
    }

    function wrapAngle180(deg) {
        let a = ((deg + 180) % 360 + 360) % 360 - 180;
        if (a === -180 && deg > 0) a = 180;
        return Math.round(a);
    }

    function computeSpherical(pos, target) {
        const offset = sub(pos, target);
        const radius = Math.max(0.5, Math.hypot(offset.x, offset.y, offset.z));
        const yaw = Math.atan2(offset.x, offset.z);
        const pitch = Math.asin(Math.max(-0.995, Math.min(0.995, offset.y / radius)));
        return { yaw, pitch, radius };
    }

    function intersectRayPlane(rayOrig, rayDir, planeOrigin, planeNormal) {
        const denom = dot(rayDir, planeNormal);
        if (Math.abs(denom) < 1e-6) return null;
        const t = dot(sub(planeOrigin, rayOrig), planeNormal) / denom;
        if (!Number.isFinite(t) || t < 0.05) return null;
        return add(rayOrig, scale(rayDir, t));
    }

    function syncInspectorPositionSliders(obj) {
        if (!obj) return;
        const axes = [
            { key: 'x', inputId: 'insp-x', labelId: 'insp-val-x' },
            { key: 'y', inputId: 'insp-y', labelId: 'insp-val-y' },
            { key: 'z', inputId: 'insp-z', labelId: 'insp-val-z' }
        ];
        for (const axis of axes) {
            const val = Number(obj[axis.key]);
            if (!Number.isFinite(val)) continue;
            const input = document.getElementById(axis.inputId);
            const label = document.getElementById(axis.labelId);
            if (input) {
                const curMin = parseFloat(input.min);
                const curMax = parseFloat(input.max);
                if (Number.isFinite(curMin) && val < curMin) {
                    input.min = String(Math.floor(val - 2));
                }
                if (Number.isFinite(curMax) && val > curMax) {
                    input.max = String(Math.ceil(val + 2));
                }
                input.value = val.toFixed(2);
            }
            if (label) {
                label.innerText = val.toFixed(1);
            }
        }
    }

    function syncInspectorRotationSliders(obj) {
        if (!obj) return;
        const axes = [
            { key: 'rotX', inputId: 'insp-rotx', labelId: 'insp-val-rotx' },
            { key: 'rotY', inputId: 'insp-roty', labelId: 'insp-val-roty' },
            { key: 'rotZ', inputId: 'insp-rotz', labelId: 'insp-val-rotz' }
        ];
        for (const axis of axes) {
            const val = Number(obj[axis.key]);
            if (!Number.isFinite(val)) continue;
            const input = document.getElementById(axis.inputId);
            const label = document.getElementById(axis.labelId);
            if (input) {
                const curMin = parseFloat(input.min);
                const curMax = parseFloat(input.max);
                if (Number.isFinite(curMin) && val < curMin) input.min = '-180';
                if (Number.isFinite(curMax) && val > curMax) input.max = '180';
                input.value = String(Math.round(val));
            }
            if (label) {
                label.innerText = `${Math.round(val)}°`;
            }
        }
    }

    function attach(options = {}) {
        const {
            canvas,
            defaultPosition = { x: 0, y: 0, z: 0 },
            defaultTarget = { x: 0, y: 0, z: -12 },
            defaultUp = { x: 0, y: 1, z: 0 },
            fovInput = null,
            fovLabel = null,
            defaultFov = null,
            enableClickFocus = false,
            onCameraChange = null,
            onFovChange = null,
            onClickFocus = null,
            onPickObject = null,
            onDragObject = null,
            onDebugRay = null,
            resetButton = null
        } = options;

        let defPos = { ...defaultPosition };
        let defTarget = { ...defaultTarget };
        const upVec = { ...defaultUp };

        const initFov = defaultFov !== null
            ? Number(defaultFov)
            : (fovInput ? parseFloat(fovInput.value) || 1.05 : 1.05);
        let defFov = initFov;

        if (fovInput) {
            fovInput.step = '0.01';
        }

        let target = { ...defTarget };
        let sph = computeSpherical(defPos, defTarget);

        let toolMode = 'camera'; // 'camera' | 'object' | 'focus'
        let isDragging = false;
        let dragMode = 'orbit'; // 'orbit' | 'pan' | 'object' | 'rotate'
        let lastX = 0;
        let lastY = 0;
        let movedPx = 0;
        let wheelSettleTimer = null;

        let activeDragObj = null;
        let dragStartObjPos = null;
        let dragStartObjRot = null;
        let dragPlaneOrigin = null;
        let dragPlaneNormal = null;
        let dragStartPlanePt = null;
        let dragStartClientX = 0;
        let dragStartClientY = 0;
        let dragDepthScale = 0.05;
        let dragMoved = false;

        let overlayEl = null;

        function getFovLimits() {
            const minFov = fovInput ? (parseFloat(fovInput.min) || 0.45) : 0.45;
            const maxFov = fovInput ? (parseFloat(fovInput.max) || 2.50) : 2.50;
            return { minFov, maxFov };
        }

        function getCurrentFov() {
            if (fovInput) {
                const v = parseFloat(fovInput.value);
                if (Number.isFinite(v) && v > 0.05) return v;
            }
            return defFov;
        }

        function applyFovUI(val) {
            const { minFov, maxFov } = getFovLimits();
            const clamped = Math.max(minFov, Math.min(maxFov, val));
            if (fovInput) fovInput.value = clamped.toFixed(2);
            if (fovLabel) fovLabel.innerText = clamped.toFixed(2);
            return clamped;
        }

        function getPosition() {
            const cosP = Math.cos(sph.pitch);
            return {
                x: target.x + sph.radius * cosP * Math.sin(sph.yaw),
                y: target.y + sph.radius * Math.sin(sph.pitch),
                z: target.z + sph.radius * cosP * Math.cos(sph.yaw)
            };
        }

        function getCameraBasis() {
            const pos = getPosition();
            const forward = normalize(sub(target, pos));
            let right = cross(forward, upVec);
            if (Math.hypot(right.x, right.y, right.z) < 1e-6) {
                const fallback = Math.abs(forward.y) > 0.9 ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 };
                right = cross(forward, fallback);
            }
            right = normalize(right);
            const camUp = normalize(cross(right, forward));
            return { pos, forward, right, camUp };
        }

        function buildScreenRay(normX, normY) {
            const { pos, forward, right, camUp } = getCameraBasis();
            const fov = getCurrentFov();
            const w = canvas ? (canvas.width || canvas.clientWidth || 1) : 1;
            const h = canvas ? (canvas.height || canvas.clientHeight || 1) : 1;
            const aspect = w / Math.max(1, h);
            const tanHalf = Math.tan(fov * 0.5);

            const planeX = (2.0 * normX - 1.0) * tanHalf * aspect;
            const planeY = -(2.0 * normY - 1.0) * tanHalf;
            const dir = normalize(add(add(scale(right, planeX), scale(camUp, planeY)), forward));
            return { orig: pos, dir, forward, right, camUp };
        }

        function getCamera() {
            return {
                position: getPosition(),
                target: { ...target },
                up: { ...upVec }
            };
        }

        function applyToTracer(tracer) {
            if (!tracer || typeof tracer.setCamera !== 'function') return;
            const cam = getCamera();
            tracer.setCamera(cam.position, cam.target, cam.up);
        }

        function emitChange(interactive) {
            if (typeof onCameraChange === 'function') {
                onCameraChange({ ...getCamera(), interactive });
            }
        }

        function updateOverlayState() {
            if (!overlayEl) return;
            const buttons = overlayEl.querySelectorAll('[data-cam-tool]');
            buttons.forEach(btn => {
                const active = btn.dataset.camTool === toolMode;
                btn.className = active
                    ? 'pointer-events-auto px-2 py-1 rounded-md bg-sky-500/85 text-white font-bold text-[10px] font-mono border border-sky-300/60 transition cursor-pointer'
                    : 'pointer-events-auto px-2 py-1 rounded-md bg-black/60 hover:bg-black/80 text-slate-200 text-[10px] font-mono border border-white/15 transition cursor-pointer';
            });

            const hintEl = overlayEl.querySelector('.cam-tool-hint');
            if (hintEl) {
                if (toolMode === 'object') {
                    hintEl.innerHTML = 'ЛКМ: <span class="text-amber-300 font-bold">X/Y</span> (+Shift: Z) · ПКМ: <span class="text-cyan-300 font-bold">Вращение .obj</span> (+Shift: Крен) · Колесо: FOV';
                } else if (toolMode === 'focus') {
                    hintEl.innerHTML = '<span class="text-violet-300 font-bold">Клик: Фокус DoF</span> · ЛКМ: Орбита · Колесо: FOV/Зум';
                } else if (toolMode === 'debug') {
                    hintEl.innerHTML = '<span class="text-cyan-300 font-bold">Клик по пикселю: Инспектор луча (BVH, углы, свет)</span> · Alt+Клик работает в любом режиме';
                } else {
                    hintEl.innerHTML = 'ЛКМ: Орбита · Клик: Выбор · Ctrl+ЛКМ/ПКМ: <span class="text-amber-300 font-bold">Двигать/Вращать</span> · Alt+Клик: <span class="text-cyan-300 font-bold">Луч</span>';
                }
            }

            if (canvas && !isDragging) {
                if (toolMode === 'object') canvas.style.cursor = 'move';
                else if (toolMode === 'focus' || toolMode === 'debug') canvas.style.cursor = 'crosshair';
                else canvas.style.cursor = 'grab';
            }
        }

        function setToolMode(mode) {
            if (mode !== 'camera' && mode !== 'object' && mode !== 'focus' && mode !== 'debug') return;
            toolMode = mode;
            updateOverlayState();
        }

        function reset(triggerCallback = true) {
            target = { ...defTarget };
            sph = computeSpherical(defPos, defTarget);
            const restoredFov = applyFovUI(defFov);
            if (triggerCallback) {
                if (typeof onFovChange === 'function') {
                    onFovChange(restoredFov, false);
                }
                emitChange(false);
            }
        }

        function setDefault(newPos, newTarget, resetNow = true) {
            defPos = { ...newPos };
            defTarget = { ...newTarget };
            if (resetNow) {
                target = { ...defTarget };
                sph = computeSpherical(defPos, defTarget);
            }
        }

        function setDefaultFov(val, applyNow = false) {
            const num = Number(val);
            if (!Number.isFinite(num) || num <= 0.05) return;
            defFov = num;
            if (applyNow) {
                applyFovUI(defFov);
            }
        }

        function panBy(dx, dy) {
            const { right, camUp } = getCameraBasis();
            const panScale = sph.radius * 0.0022;
            const delta = add(scale(right, -dx * panScale), scale(camUp, dy * panScale));
            target = add(target, delta);
        }

        function getNormCoords(e) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return null;
            return {
                normX: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                normY: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
            };
        }

        if (canvas) {
            canvas.style.cursor = 'grab';
            canvas.style.touchAction = 'none';

            canvas.addEventListener('contextmenu', (e) => e.preventDefault());

            canvas.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
                lastX = e.clientX;
                lastY = e.clientY;
                movedPx = 0;
                activeDragObj = null;
                dragMoved = false;

                if (e.button === 0 && typeof onDebugRay === 'function' && (toolMode === 'debug' || e.altKey)) {
                    const norm = getNormCoords(e);
                    if (norm) {
                        onDebugRay({ normX: norm.normX, normY: norm.normY });
                    }
                    return;
                }

                const wantsObjectMove = e.button === 0 && typeof onPickObject === 'function' && (
                    toolMode === 'object' || e.ctrlKey || e.metaKey
                );

                const wantsObjectRotate = e.button === 2 && typeof onPickObject === 'function' && (
                    toolMode === 'object' || e.ctrlKey || e.metaKey
                );

                if (wantsObjectRotate) {
                    const norm = getNormCoords(e);
                    if (norm) {
                        const picked = onPickObject({ normX: norm.normX, normY: norm.normY, forDrag: true, action: 'rotate' });
                        if (picked && picked.obj && picked.obj.type === 'mesh') {
                            const obj = picked.obj;
                            isDragging = true;
                            dragMode = 'rotate';
                            activeDragObj = obj;
                            dragStartObjRot = {
                                x: Number(obj.rotX) || 0,
                                y: Number(obj.rotY) || 0,
                                z: Number(obj.rotZ) || 0
                            };
                            dragStartClientX = e.clientX;
                            dragStartClientY = e.clientY;
                            canvas.style.cursor = 'ew-resize';
                            try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
                            return;
                        }
                    }
                }

                if (wantsObjectMove) {
                    const norm = getNormCoords(e);
                    if (norm) {
                        const picked = onPickObject({ normX: norm.normX, normY: norm.normY, forDrag: true, action: 'move' });
                        if (picked && picked.obj) {
                            const obj = picked.obj;
                            const ray = buildScreenRay(norm.normX, norm.normY);
                            const origin = picked.hitPoint || {
                                x: Number(obj.x) || 0,
                                y: Number(obj.y) || 0,
                                z: Number(obj.z) || 0
                            };
                            const startPlanePt = intersectRayPlane(ray.orig, ray.dir, origin, ray.forward) || origin;

                            isDragging = true;
                            dragMode = 'object';
                            activeDragObj = obj;
                            dragStartObjPos = {
                                x: Number(obj.x) || 0,
                                y: Number(obj.y) || 0,
                                z: Number(obj.z) || 0
                            };
                            dragPlaneOrigin = origin;
                            dragPlaneNormal = ray.forward;
                            dragStartPlanePt = startPlanePt;
                            dragStartClientX = e.clientX;
                            dragStartClientY = e.clientY;
                            dragDepthScale = Math.max(0.015, (Number(picked.distance) || 10.0) * 0.0065);
                            canvas.style.cursor = 'grabbing';
                            try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
                            return;
                        }
                    }
                }

                isDragging = true;
                dragMode = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
                canvas.style.cursor = 'grabbing';
                try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
            });

            canvas.addEventListener('pointermove', (e) => {
                if (!isDragging) return;
                const dx = e.clientX - lastX;
                const dy = e.clientY - lastY;
                lastX = e.clientX;
                lastY = e.clientY;
                movedPx += Math.hypot(dx, dy);

                if (dragMode === 'rotate' && activeDragObj && dragStartObjRot) {
                    const totalDx = e.clientX - dragStartClientX;
                    const totalDy = e.clientY - dragStartClientY;
                    const rotSpeed = 0.65;
                    if (e.shiftKey) {
                        activeDragObj.rotZ = wrapAngle180(dragStartObjRot.z - totalDx * rotSpeed);
                    } else {
                        activeDragObj.rotY = wrapAngle180(dragStartObjRot.y + totalDx * rotSpeed);
                        activeDragObj.rotX = wrapAngle180(dragStartObjRot.x + totalDy * rotSpeed);
                    }
                    dragMoved = true;
                    syncInspectorRotationSliders(activeDragObj);
                    if (typeof onDragObject === 'function') {
                        onDragObject({ obj: activeDragObj, interactive: true, action: 'rotate' });
                    }
                    return;
                }

                if (dragMode === 'object' && activeDragObj) {
                    if (e.shiftKey) {
                        const depthDelta = (dragStartClientY - e.clientY) * dragDepthScale;
                        activeDragObj.x = round2(dragStartObjPos.x + dragPlaneNormal.x * depthDelta);
                        activeDragObj.y = round2(dragStartObjPos.y + dragPlaneNormal.y * depthDelta);
                        activeDragObj.z = round2(dragStartObjPos.z + dragPlaneNormal.z * depthDelta);
                    } else {
                        const norm = getNormCoords(e);
                        if (norm) {
                            const ray = buildScreenRay(norm.normX, norm.normY);
                            const curPt = intersectRayPlane(ray.orig, ray.dir, dragPlaneOrigin, dragPlaneNormal);
                            if (curPt && dragStartPlanePt) {
                                const delta = sub(curPt, dragStartPlanePt);
                                activeDragObj.x = round2(dragStartObjPos.x + delta.x);
                                activeDragObj.y = round2(dragStartObjPos.y + delta.y);
                                activeDragObj.z = round2(dragStartObjPos.z + delta.z);
                            }
                        }
                    }
                    dragMoved = true;
                    syncInspectorPositionSliders(activeDragObj);
                    if (typeof onDragObject === 'function') {
                        onDragObject({ obj: activeDragObj, interactive: true });
                    }
                    return;
                }

                if (dragMode === 'orbit') {
                    sph.yaw -= dx * 0.0065;
                    sph.pitch = Math.max(-1.48, Math.min(1.48, sph.pitch + dy * 0.0065));
                } else {
                    panBy(dx, dy);
                }

                emitChange(true);
            });

            const finishPointer = (e, cancelled = false) => {
                if (!isDragging) return;
                const finishedMode = dragMode;
                const finishedObj = activeDragObj;
                const didDragObj = dragMoved;

                isDragging = false;
                activeDragObj = null;
                dragMoved = false;
                updateOverlayState();
                try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

                if (finishedMode === 'object' || finishedMode === 'rotate') {
                    if (!cancelled && finishedObj && didDragObj) {
                        if (finishedMode === 'rotate') {
                            syncInspectorRotationSliders(finishedObj);
                        } else {
                            syncInspectorPositionSliders(finishedObj);
                        }
                        if (typeof onDragObject === 'function') {
                            onDragObject({ obj: finishedObj, interactive: false, action: finishedMode === 'rotate' ? 'rotate' : 'move' });
                        }
                    }
                    return;
                }

                if (!cancelled && e.button === 0 && !e.shiftKey && movedPx < 5) {
                    const norm = getNormCoords(e);
                    if (norm) {
                        if (toolMode === 'focus' && enableClickFocus && typeof onClickFocus === 'function') {
                            onClickFocus(norm);
                            return;
                        }
                        if (typeof onPickObject === 'function') {
                            const picked = onPickObject({ normX: norm.normX, normY: norm.normY, forDrag: false });
                            if (!picked && enableClickFocus && typeof onClickFocus === 'function') {
                                onClickFocus(norm);
                            }
                            return;
                        }
                        if (enableClickFocus && typeof onClickFocus === 'function') {
                            onClickFocus(norm);
                            return;
                        }
                    }
                }

                if (movedPx >= 1) {
                    emitChange(false);
                }
            };

            canvas.addEventListener('pointerup', (e) => finishPointer(e, false));
            canvas.addEventListener('pointercancel', (e) => finishPointer(e, true));

            canvas.addEventListener('wheel', (e) => {
                e.preventDefault();
                const zoomStep = e.deltaY * 0.0011;

                // Dolly camera smoothly
                if (!e.shiftKey) {
                    const dollyFactor = Math.exp(zoomStep * 0.65);
                    sph.radius = Math.max(1.2, Math.min(70.0, sph.radius * dollyFactor));
                }

                // Dynamically adjust FOV slider unless Alt is held (pure dolly)
                let nextFov = getCurrentFov();
                if (fovInput && !e.altKey) {
                    const fovFactor = Math.exp(zoomStep * (e.shiftKey ? 1.0 : 0.55));
                    nextFov = applyFovUI(nextFov * fovFactor);
                    if (typeof onFovChange === 'function') {
                        onFovChange(nextFov, true);
                    }
                }

                emitChange(true);

                if (wheelSettleTimer) clearTimeout(wheelSettleTimer);
                wheelSettleTimer = setTimeout(() => {
                    wheelSettleTimer = null;
                    if (fovInput && typeof onFovChange === 'function') {
                        onFovChange(getCurrentFov(), false);
                    }
                    emitChange(false);
                }, 160);
            }, { passive: false });

            canvas.addEventListener('dblclick', () => {
                reset(true);
                window.Toast?.info('Камера сброшена', 'Возврат к исходному ракурсу и FOV');
            });

            // Interactive toolbar overlay inside canvas wrapper
            const wrapper = canvas.parentElement;
            if (wrapper && !wrapper.querySelector('.camera-controls-overlay')) {
                overlayEl = document.createElement('div');
                overlayEl.className = 'camera-controls-overlay absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between pointer-events-none gap-1.5';

                const toolButtonsHtml = (typeof onPickObject === 'function' || enableClickFocus || typeof onDebugRay === 'function')
                    ? `
                        <div class="flex items-center gap-1 pointer-events-auto bg-black/55 backdrop-blur-sm p-0.5 rounded-lg border border-white/10">
                            <button type="button" data-cam-tool="camera" title="Управление камерой (клик выбирает объект, Ctrl+перетаскивание двигает)">
                                <i class="fa-solid fa-video mr-1"></i>Камера
                            </button>
                            ${typeof onPickObject === 'function' ? `
                                <button type="button" data-cam-tool="object" title="Выделение, перетаскивание (ЛКМ) и вращение (ПКМ) объектов прямо на сцене">
                                    <i class="fa-solid fa-arrows-up-down-left-right mr-1"></i>Объект
                                </button>
                            ` : ''}
                            ${enableClickFocus ? `
                                <button type="button" data-cam-tool="focus" title="Клик по объекту для автофокусировки объектива (DoF)">
                                    <i class="fa-solid fa-crosshairs mr-1"></i>Фокус
                                </button>
                            ` : ''}
                            ${typeof onDebugRay === 'function' ? `
                                <button type="button" data-cam-tool="debug" title="Инспектор одиночного луча (Pixel Ray Debugger: попадания, BVH, углы, вклад света)">
                                    <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Луч
                                </button>
                            ` : ''}
                        </div>
                    `
                    : '';

                overlayEl.innerHTML = `
                    <div class="flex items-center gap-1.5 flex-wrap">
                        ${toolButtonsHtml}
                        <div class="cam-tool-hint px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-slate-200 hidden sm:block"></div>
                    </div>
                    <button type="button" class="btn-overlay-reset-cam pointer-events-auto px-2.5 py-1 rounded-lg bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/15 text-[10px] font-mono text-slate-100 transition cursor-pointer">
                        <i class="fa-solid fa-rotate-left mr-1"></i>Сброс
                    </button>
                `;
                wrapper.appendChild(overlayEl);

                overlayEl.querySelectorAll('[data-cam-tool]').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        setToolMode(btn.dataset.camTool);
                    });
                });

                overlayEl.querySelector('.btn-overlay-reset-cam')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    reset(true);
                });

                updateOverlayState();
            }
        }

        if (resetButton) {
            resetButton.addEventListener('click', () => reset(true));
        }

        return {
            getCamera,
            applyToTracer,
            reset,
            setDefault,
            setDefaultFov,
            setToolMode,
            getToolMode: () => toolMode,
            syncInspectorPositionSliders,
            syncInspectorRotationSliders
        };
    }

    return { attach, syncInspectorPositionSliders, syncInspectorRotationSliders };
})();
