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

    function computeSpherical(pos, target) {
        const offset = sub(pos, target);
        const radius = Math.max(0.5, Math.hypot(offset.x, offset.y, offset.z));
        const yaw = Math.atan2(offset.x, offset.z);
        const pitch = Math.asin(Math.max(-0.995, Math.min(0.995, offset.y / radius)));
        return { yaw, pitch, radius };
    }

    function attach(options = {}) {
        const {
            canvas,
            defaultPosition = { x: 0, y: 0, z: 0 },
            defaultTarget = { x: 0, y: 0, z: -12 },
            defaultUp = { x: 0, y: 1, z: 0 },
            enableClickFocus = false,
            onCameraChange = null,
            onClickFocus = null,
            resetButton = null
        } = options;

        let defPos = { ...defaultPosition };
        let defTarget = { ...defaultTarget };
        const upVec = { ...defaultUp };

        let target = { ...defTarget };
        let sph = computeSpherical(defPos, defTarget);

        let isDragging = false;
        let dragMode = 'orbit';
        let startX = 0;
        let startY = 0;
        let lastX = 0;
        let lastY = 0;
        let movedPx = 0;
        let wheelSettleTimer = null;

        function getPosition() {
            const cosP = Math.cos(sph.pitch);
            return {
                x: target.x + sph.radius * cosP * Math.sin(sph.yaw),
                y: target.y + sph.radius * Math.sin(sph.pitch),
                z: target.z + sph.radius * cosP * Math.cos(sph.yaw)
            };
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

        function reset(triggerCallback = true) {
            target = { ...defTarget };
            sph = computeSpherical(defPos, defTarget);
            if (triggerCallback) emitChange(false);
        }

        function setDefault(newPos, newTarget, resetNow = true) {
            defPos = { ...newPos };
            defTarget = { ...newTarget };
            if (resetNow) {
                target = { ...defTarget };
                sph = computeSpherical(defPos, defTarget);
            }
        }

        function panBy(dx, dy) {
            const pos = getPosition();
            const forward = normalize(sub(target, pos));
            let right = cross(forward, upVec);
            if (Math.hypot(right.x, right.y, right.z) < 1e-6) {
                right = { x: 1, y: 0, z: 0 };
            } else {
                right = normalize(right);
            }
            const camUp = normalize(cross(right, forward));
            const panScale = sph.radius * 0.0022;
            const delta = add(scale(right, -dx * panScale), scale(camUp, dy * panScale));
            target = add(target, delta);
        }

        if (canvas) {
            canvas.style.cursor = 'grab';
            canvas.style.touchAction = 'none';

            canvas.addEventListener('contextmenu', (e) => e.preventDefault());

            canvas.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
                isDragging = true;
                dragMode = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
                startX = e.clientX;
                startY = e.clientY;
                lastX = e.clientX;
                lastY = e.clientY;
                movedPx = 0;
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
                isDragging = false;
                canvas.style.cursor = 'grab';
                try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

                if (!cancelled && enableClickFocus && typeof onClickFocus === 'function' && e.button === 0 && !e.shiftKey && movedPx < 5) {
                    const rect = canvas.getBoundingClientRect();
                    if (rect.width > 0 && rect.height > 0) {
                        const normX = (e.clientX - rect.left) / rect.width;
                        const normY = (e.clientY - rect.top) / rect.height;
                        onClickFocus({ normX, normY });
                    }
                    return;
                }

                if (movedPx >= 1) {
                    emitChange(false);
                }
            };

            canvas.addEventListener('pointerup', (e) => finishPointer(e, false));
            canvas.addEventListener('pointercancel', (e) => finishPointer(e, true));

            canvas.addEventListener('wheel', (e) => {
                e.preventDefault();
                const zoomFactor = Math.exp(e.deltaY * 0.0012);
                sph.radius = Math.max(1.2, Math.min(70.0, sph.radius * zoomFactor));
                emitChange(true);

                if (wheelSettleTimer) clearTimeout(wheelSettleTimer);
                wheelSettleTimer = setTimeout(() => {
                    wheelSettleTimer = null;
                    emitChange(false);
                }, 160);
            }, { passive: false });

            canvas.addEventListener('dblclick', () => {
                reset(true);
                window.Toast?.info('Камера сброшена', 'Возврат к исходному ракурсу сцены');
            });

            // Subtle interactive hint overlay inside canvas wrapper
            const wrapper = canvas.parentElement;
            if (wrapper && !wrapper.querySelector('.camera-controls-overlay')) {
                const overlay = document.createElement('div');
                overlay.className = 'camera-controls-overlay absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none gap-2';
                overlay.innerHTML = `
                    <div class="px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-slate-200">
                        ЛКМ: Орбита · ПКМ/Shift: Панорама · Колесо: Зум${enableClickFocus ? ' · <span class="text-violet-300 font-bold">Клик: Фокус</span>' : ''}
                    </div>
                    <button type="button" class="btn-overlay-reset-cam pointer-events-auto px-2.5 py-1 rounded-lg bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/15 text-[10px] font-mono text-slate-100 transition cursor-pointer">
                        <i class="fa-solid fa-video mr-1"></i>Сброс камеры
                    </button>
                `;
                wrapper.appendChild(overlay);
                overlay.querySelector('.btn-overlay-reset-cam')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    reset(true);
                });
            }
        }

        if (resetButton) {
            resetButton.addEventListener('click', () => reset(true));
        }

        return {
            getCamera,
            applyToTracer,
            reset,
            setDefault
        };
    }

    return { attach };
})();
