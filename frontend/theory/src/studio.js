(function (global) {
    'use strict';

    const CATEGORY_META = {
        concept: { label: 'КОНЦЕПЦИЯ', cls: 'ts-pill-concept' },
        problem: { label: 'ПРОБЛЕМА', cls: 'ts-pill-problem' },
        algorithm: { label: 'АЛГОРИТМ', cls: 'ts-pill-algorithm' },
        math: { label: 'МАТЕМАТИКА', cls: 'ts-pill-math' },
        recap: { label: 'ИТОГ', cls: 'ts-pill-recap' },
    };

    const CALLOUT_META = {
        idea: { defaultLabel: 'Ключевая идея', cls: 'ts-callout-idea', icon: 'fa-lightbulb text-violet-500' },
        good: { defaultLabel: 'Важно знать', cls: 'ts-callout-good', icon: 'fa-circle-check text-emerald-500' },
        warn: { defaultLabel: 'Осторожно', cls: 'ts-callout-warn', icon: 'fa-triangle-exclamation text-amber-500' },
    };

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function renderRichMath(text) {
        const raw = String(text ?? '');
        if (!global.katex) {
            return escapeHtml(raw);
        }

        const tokens = [];
        const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
        let lastIdx = 0;
        let match;

        while ((match = pattern.exec(raw)) !== null) {
            if (match.index > lastIdx) {
                tokens.push(escapeHtml(raw.slice(lastIdx, match.index)));
            }
            const isDisplay = Boolean(match[1]);
            const tex = isDisplay ? match[1] : match[2];
            try {
                tokens.push(
                    global.katex.renderToString(tex, {
                        displayMode: isDisplay,
                        throwOnError: false,
                        strict: false,
                    })
                );
            } catch {
                tokens.push(escapeHtml(match[0]));
            }
            lastIdx = pattern.lastIndex;
        }

        if (lastIdx < raw.length) {
            tokens.push(escapeHtml(raw.slice(lastIdx)));
        }

        return tokens.join('');
    }

    function isDarkThemeActive() {
        return document.body.classList.contains('dark-theme') ||
            document.documentElement.classList.contains('dark-theme');
    }

    // Shared Canvas 2D drawing primitives for all animated CG scenes
    const CanvasHelpers = {
        palette(isDark) {
            return isDark
                ? {
                    text: '#e2e8f0',
                    muted: '#94a3b8',
                    subtle: '#64748b',
                    surface: '#1e293b',
                    surfaceStroke: '#475569',
                    sphereFill: '#1e1b4b',
                    sphereStroke: '#6366f1',
                    glassFill: 'rgba(56, 189, 248, 0.16)',
                    glassStroke: '#38bdf8',
                    gridAxis: 'rgba(148, 163, 184, 0.16)',
                    badgeBg: 'rgba(15, 23, 42, 0.88)',
                    badgeBorder: 'rgba(148, 163, 184, 0.25)',
                }
                : {
                    text: '#0f172a',
                    muted: '#475569',
                    subtle: '#94a3b8',
                    surface: '#e2e8f0',
                    surfaceStroke: '#64748b',
                    sphereFill: '#e0e7ff',
                    sphereStroke: '#4f46e5',
                    glassFill: 'rgba(14, 165, 233, 0.14)',
                    glassStroke: '#0284c7',
                    gridAxis: 'rgba(15, 23, 42, 0.10)',
                    badgeBg: 'rgba(255, 255, 255, 0.92)',
                    badgeBorder: 'rgba(15, 23, 42, 0.14)',
                };
        },

        drawArrow(ctx, from, to, color, opts = {}) {
            const {
                width = 2.2,
                dashed = false,
                headSize = 8,
                alpha = 1,
                label = '',
                labelOffset = { x: 8, y: -6 },
            } = opts;

            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const len = Math.hypot(dx, dy);
            if (len < 1) return;

            const angle = Math.atan2(dy, dx);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = color;
            ctx.fillStyle = color;
            ctx.lineWidth = width;
            ctx.lineCap = 'round';
            if (dashed) ctx.setLineDash([5, 4]);

            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(to.x, to.y);
            ctx.stroke();

            if (headSize > 0) {
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.moveTo(to.x, to.y);
                ctx.lineTo(
                    to.x - headSize * Math.cos(angle - Math.PI / 6),
                    to.y - headSize * Math.sin(angle - Math.PI / 6)
                );
                ctx.lineTo(
                    to.x - headSize * Math.cos(angle + Math.PI / 6),
                    to.y - headSize * Math.sin(angle + Math.PI / 6)
                );
                ctx.closePath();
                ctx.fill();
            }

            if (label) {
                ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.fillText(label, to.x + labelOffset.x, to.y + labelOffset.y);
            }
            ctx.restore();
        },

        drawPacket(ctx, from, to, tNorm, color, opts = {}) {
            const { radius = 4.5, glow = true, count = 1, spacing = 0.35 } = opts;
            for (let i = 0; i < count; i++) {
                const p = (tNorm + i * spacing) % 1;
                const x = from.x + (to.x - from.x) * p;
                const y = from.y + (to.y - from.y) * p;

                ctx.save();
                if (glow) {
                    ctx.shadowColor = color;
                    ctx.shadowBlur = 10;
                }
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = '#ffffff';
                ctx.globalAlpha = 0.75;
                ctx.beginPath();
                ctx.arc(x, y, radius * 0.42, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        },

        drawPoint(ctx, pt, color, opts = {}) {
            const { radius = 5, ring = false, label = '', labelOffset = { x: 8, y: -8 }, textColor = color } = opts;
            ctx.save();
            if (ring) {
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.8;
                ctx.globalAlpha = 0.45;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, radius + 4, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();

            if (label) {
                ctx.fillStyle = textColor;
                ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.fillText(label, pt.x + labelOffset.x, pt.y + labelOffset.y);
            }
            ctx.restore();
        },

        drawBadge(ctx, x, y, text, isDark, accentColor = '#3b82f6') {
            const pal = this.palette(isDark);
            ctx.save();
            ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
            const padX = 8;
            const w = ctx.measureText(text).width + padX * 2;
            const h = 22;
            const rx = 6;

            ctx.fillStyle = pal.badgeBg;
            ctx.strokeStyle = pal.badgeBorder;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, rx);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = accentColor;
            ctx.fillRect(x, y + 4, 3, h - 8);

            ctx.fillStyle = pal.text;
            ctx.fillText(text, x + padX + 2, y + 14.5);
            ctx.restore();
        },

        drawAngleArc(ctx, center, startRad, endRad, radius, color, label = '') {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(center.x, center.y, radius, startRad, endRad, endRad < startRad);
            ctx.stroke();

            if (label) {
                const mid = (startRad + endRad) / 2;
                ctx.setLineDash([]);
                ctx.fillStyle = color;
                ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.fillText(
                    label,
                    center.x + Math.cos(mid) * (radius + 14) - 6,
                    center.y + Math.sin(mid) * (radius + 14) + 4
                );
            }
            ctx.restore();
        },

        drawEyeIcon(ctx, pt, isDark) {
            const pal = this.palette(isDark);
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.fillStyle = pal.badgeBg;
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-14, -12, 28, 24, 7);
            ctx.fill();
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = '#38bdf8';
            ctx.fill();
            ctx.restore();
        },

        drawSunIcon(ctx, pt, radius = 12, color = '#f59e0b', pulse = 0) {
            ctx.save();
            ctx.shadowColor = color;
            ctx.shadowBlur = 14 + Math.sin(pulse) * 4;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.shadowBlur = 0;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4 + pulse * 0.25;
                ctx.beginPath();
                ctx.moveTo(pt.x + Math.cos(a) * (radius + 3), pt.y + Math.sin(a) * (radius + 3));
                ctx.lineTo(pt.x + Math.cos(a) * (radius + 7), pt.y + Math.sin(a) * (radius + 7));
                ctx.stroke();
            }
            ctx.restore();
        },
    };

    const TheorySceneRegistry = {
        scenes: {},

        register(id, sceneDef) {
            this.scenes[id] = sceneDef;
        },

        get(id) {
            return this.scenes[id] || null;
        },

        list() {
            return Object.values(this.scenes);
        },
    };

    function resolveStepDeepLink(scene, stepIdx, paramState, lessonId) {
        const baseHref = scene?.demoLink?.href || null;
        if (!baseHref) return null;

        const id = scene.id || '';
        const q = new URLSearchParams();
        let label = scene.demoLink.label || 'Открыть в песочнице';
        let summary = '';

        if (id === 'RAY_CASTING_BASICS') {
            const fovDeg = Number(paramState?.fov) || 60;
            const fovRad = Math.max(0.55, Math.min(2.2, (fovDeg * Math.PI) / 180));
            q.set('preset', 'classic');
            q.set('step', '0');
            q.set('fov', fovRad.toFixed(2));
            summary = `Whitted RT · шаг 0 · FOV ${fovRad.toFixed(2)} рад`;
        } else if (id === 'RAY_SPHERE_2D') {
            q.set('preset', 'classic');
            q.set('step', '1');
            summary = 'Whitted RT · шаг 1 · пересечение со сферами';
        } else if (id === 'LAMBERT_DIFFUSE_2D') {
            q.set('preset', 'classic');
            q.set('step', '1');
            summary = 'Whitted RT · шаг 1 · диффузия Ламберта';
        } else if (id === 'SPECULAR_REFLECTION_2D') {
            q.set('preset', 'classic');
            q.set('step', '2');
            summary = 'Whitted RT · шаг 2 · блики Фонга';
        } else if (id === 'SHADOWS_AND_REFRACTION') {
            const mappedStep = stepIdx <= 1 ? 3 : stepIdx === 2 ? 4 : 5;
            const preset = mappedStep === 5 ? 'obj_crystal' : 'classic';
            q.set('preset', preset);
            q.set('step', String(mappedStep));
            summary = mappedStep === 5
                ? 'Whitted RT · шаг 5 (Преломление) · .obj призма/утка'
                : `Whitted RT · шаг ${mappedStep} (${mappedStep === 3 ? 'Тени' : 'Отражение'})`;
        } else if (id === 'AMBIENT_OCCLUSION_LOOP') {
            const aoDist = Math.max(1.5, Math.min(10.0, Number(paramState?.radius) ? Number(paramState.radius) / 20 : 4.5));
            const isPure = stepIdx <= 1;
            q.set('preset', 'cornell_crevices');
            q.set('step', String(Math.min(3, stepIdx)));
            q.set('aoOutput', isPure ? '0' : '1');
            q.set('aoDist', aoDist.toFixed(1));
            q.set('denoise', '1');
            summary = `RTAO · ${isPure ? 'Pure AO' : 'Composite'} · R_max=${aoDist.toFixed(1)}`;
        } else if (id === 'DISTRIBUTION_RAY_TRACING') {
            const clampedStep = Math.min(3, Math.max(0, stepIdx));
            const preset = (clampedStep === 1 || clampedStep === 2) ? 'glossy_studio' : 'dof_showcase';
            const ap = clampedStep === 3
                ? Math.max(0.10, Math.min(0.60, (Number(paramState?.spread) || 26) / 100))
                : 0.0;
            q.set('preset', preset);
            q.set('step', String(clampedStep));
            q.set('aperture', ap.toFixed(2));
            if (clampedStep === 3) q.set('focus', '11.5');
            q.set('qmc', '1');
            summary = clampedStep === 3
                ? `DRT · DoF · aperture=${ap.toFixed(2)} · focus=11.5`
                : `DRT · шаг ${clampedStep} · ${preset}`;
        } else if (id === 'PATH_TRACING_MC') {
            const clampedStep = Math.min(3, Math.max(0, stepIdx));
            const preset = clampedStep >= 2 ? 'obj_cornell' : 'gi_showcase';
            const spp = clampedStep === 0 ? 4 : clampedStep === 1 ? 16 : 32;
            q.set('preset', preset);
            q.set('step', String(clampedStep));
            q.set('spp', String(spp));
            q.set('qmc', '1');
            q.set('mis', '1');
            if (clampedStep >= 2) q.set('denoise', '1');
            summary = `Path Tracing · шаг ${clampedStep} · ${spp} SPP · QMC+MIS`;
        }

        q.set('from', 'theory');
        if (lessonId) q.set('lesson', lessonId);

        const sep = baseHref.includes('?') ? '&' : '?';
        return {
            href: `${baseHref}${sep}${q.toString()}`,
            label,
            summary
        };
    }

    let activeStudioInstance = null;

    class TheoryStudioController {
        constructor(options) {
            this.root = options.root;
            this.lesson = options.lesson;
            this.scene = options.scene;
            this.widgetConfig = options.widgetConfig || {};
            this.onCompleteLesson = options.onCompleteLesson || null;
            this.onNextLesson = options.onNextLesson || null;
            this.onOpenArticleModal = options.onOpenArticleModal || null;
            this.hasNextLesson = Boolean(options.hasNextLesson);

            this.steps = Array.isArray(this.scene.steps) ? this.scene.steps : [];
            this.currentStepIdx = Math.min(
                Math.max(0, Number(this.widgetConfig.initialStep) || 0),
                Math.max(0, this.steps.length - 1)
            );
            this.visitedSteps = new Set([this.currentStepIdx]);

            this.isPlaying = true;
            this.speed = 1;
            this.loopTime = 0;
            this.stepElapsed = 0;
            this.lastTimestamp = null;
            this.rafId = null;
            this.autoCompletedTriggered = Boolean(this.lesson.isCompleted);

            this.paramState = Object.assign(
                {},
                typeof this.scene.getInitialState === 'function'
                    ? this.scene.getInitialState(this.widgetConfig)
                    : {}
            );

            this._onKeyDown = this._handleKeyDown.bind(this);
            this._onResize = this._resizeCanvas.bind(this);
        }

        mount() {
            if (!this.root) return;
            this.renderShell();
            this.bindEvents();
            this.updateStepUI();
            this._resizeCanvas();
            this.startLoop();
        }

        destroy() {
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
            window.removeEventListener('keydown', this._onKeyDown);
            window.removeEventListener('resize', this._onResize);
        }

        renderShell() {
            const lesson = this.lesson;
            const scene = this.scene;
            const totalSteps = this.steps.length;

            const hasHtmlNotes = Boolean(
                lesson.html && lesson.html.replace(/<[^>]+>/g, '').trim().length > 20
            );

            const legendHtml = (scene.legend || [])
                .map(
                    (item) => `
                    <div class="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color:${item.color};"></span>
                        <span>${escapeHtml(item.label)}</span>
                    </div>
                `
                )
                .join('');

            const controlsHtml = (scene.controls || [])
                .map((ctrl) => {
                    const val = this.paramState[ctrl.key] ?? ctrl.defaultValue;
                    const suffix = ctrl.unit || '';
                    return `
                        <label class="flex items-center gap-2.5 text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-elevated)] px-2.5 py-1.5 rounded-lg border border-[var(--border-color)]">
                            <span class="shrink-0">${escapeHtml(ctrl.label)}:</span>
                            <input type="range"
                                data-param-key="${escapeHtml(ctrl.key)}"
                                data-param-unit="${escapeHtml(suffix)}"
                                min="${ctrl.min}"
                                max="${ctrl.max}"
                                step="${ctrl.step || 1}"
                                value="${val}"
                                class="ts-param-slider w-24 h-1.5 accent-blue-500 cursor-pointer">
                            <span class="ts-param-val font-bold text-blue-500 w-10 text-right">${val}${escapeHtml(suffix)}</span>
                        </label>
                    `;
                })
                .join('');

            const codeLinesHtml = (scene.codeLines || [])
                .map(
                    (line, idx) => `
                    <div class="ts-code-line" data-line="${idx + 1}">
                        <span class="ts-code-ln">${idx + 1}</span>
                        <code class="whitespace-pre">${escapeHtml(line)}</code>
                    </div>
                `
                )
                .join('');

            this.root.innerHTML = `
                <div class="max-w-[1400px] mx-auto w-full px-4 sm:px-6 py-5 space-y-4">
                    <!-- Lesson Header -->
                    <div class="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-2 border-b border-[var(--border-color)]">
                        <div class="space-y-1">
                            <div class="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-blue-500">
                                <span>${escapeHtml(lesson.chapterTitle || scene.chapterHint || 'Теория')}</span>
                                <span class="text-[var(--text-subtle)]">/</span>
                                <span class="text-[var(--text-muted)]">${escapeHtml(scene.topicCode || 'INTERACTIVE LAB')}</span>
                            </div>
                            <h2 class="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--text-main)]">
                                ${escapeHtml(lesson.title || scene.title)}
                            </h2>
                            <p class="text-xs sm:text-sm text-[var(--text-muted)] max-w-2xl">
                                ${escapeHtml(scene.subtitle || '')}
                            </p>
                        </div>

                        <div class="flex flex-wrap items-center gap-2 shrink-0">
                            ${scene.duration ? `<span class="ts-pill ts-pill-math"><i class="fa-regular fa-clock"></i>${escapeHtml(scene.duration)}</span>` : ''}
                            ${scene.difficulty ? `<span class="ts-pill ts-pill-algorithm">${escapeHtml(scene.difficulty)}</span>` : ''}
                            <span class="ts-pill ts-pill-concept">${totalSteps} шагов</span>
                            ${hasHtmlNotes ? `
                                <button id="ts-open-notes" type="button" class="ui-btn ui-btn-secondary py-1.5 px-2.5 text-[11px]">
                                    <i class="fa-solid fa-file-lines text-blue-500"></i>
                                    <span>Конспект</span>
                                </button>
                            ` : ''}
                            ${scene.demoLink ? `
                                <a id="ts-header-demo-link" href="${escapeHtml(scene.demoLink.href)}" class="ui-btn ui-btn-soft py-1.5 px-2.5 text-[11px]">
                                    <i class="fa-solid fa-cube"></i>
                                    <span>${escapeHtml(scene.demoLink.label || 'Открыть в песочнице')}</span>
                                </a>
                            ` : ''}
                        </div>
                    </div>

                    <!-- Main 2-Pane Interactive Grid (Stage + Right Narrative Rail) -->
                    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                        <!-- Center Visual Stage + Stepper -->
                        <div class="xl:col-span-7 2xl:col-span-8 space-y-4">
                            <div class="ts-stage-card">
                                <!-- Top HUD Strip & Playback Controls -->
                                <div class="p-3 sm:px-4 bg-[var(--bg-panel)] border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2.5">
                                    <div id="ts-hud-metrics" class="flex flex-wrap items-center gap-2"></div>

                                    <div class="flex items-center gap-1.5 shrink-0 ml-auto">
                                        <span id="ts-live-badge" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/25">
                                            <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                                            <span>LOOP</span>
                                        </span>

                                        <button id="ts-btn-replay" type="button" class="ui-btn ui-btn-secondary py-1 px-2.5 text-[11px]" title="Повторить шаг (R)">
                                            <i class="fa-solid fa-rotate-right"></i>
                                            <span class="hidden sm:inline">Повтор</span>
                                        </button>

                                        <button id="ts-btn-toggle-play" type="button" class="ui-btn ui-btn-secondary py-1 px-2.5 text-[11px]" title="Пауза / Старт (Space)">
                                            <i id="ts-play-icon" class="fa-solid fa-pause"></i>
                                            <span id="ts-play-text" class="hidden sm:inline">Пауза</span>
                                        </button>

                                        <select id="ts-speed-select" class="ui-select px-2 py-1 text-[11px] font-mono font-semibold cursor-pointer" title="Скорость анимации">
                                            <option value="0.5">0.5x</option>
                                            <option value="1" selected>1x</option>
                                            <option value="1.5">1.5x</option>
                                        </select>
                                    </div>
                                </div>

                                <!-- Animated Canvas Stage -->
                                <div class="ts-blueprint-bg relative w-full h-[330px] sm:h-[380px] flex items-center justify-center overflow-hidden">
                                    <canvas id="ts-stage-canvas" class="w-full h-full block"></canvas>
                                </div>

                                <!-- Optional Mini Interactive Controls + Legend -->
                                <div class="px-4 py-2.5 bg-[var(--bg-panel)] border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3">
                                    <div class="flex flex-wrap items-center gap-3">
                                        ${legendHtml}
                                    </div>
                                    ${controlsHtml ? `<div id="ts-param-controls" class="flex flex-wrap items-center gap-2">${controlsHtml}</div>` : ''}
                                </div>
                            </div>

                            <!-- Bottom Horizontal Stepper Timeline -->
                            <div class="ui-card p-3.5 sm:p-4 space-y-2">
                                <div class="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    <span>В этом уроке</span>
                                    <span id="ts-stepper-counter">Шаг 1 из ${totalSteps}</span>
                                </div>
                                <div id="ts-stepper-track" class="ts-stepper-track ts-scroll"></div>
                            </div>
                        </div>

                        <!-- Right Analytical & Narrative Rail -->
                        <div class="xl:col-span-5 2xl:col-span-4 space-y-4">
                            <!-- Card 1: Step Narrative -->
                            <div class="ui-card p-4 sm:p-5 space-y-3.5">
                                <div class="flex items-center justify-between gap-2">
                                    <span id="ts-step-counter" class="text-[11px] font-mono font-bold text-[var(--text-muted)]">ШАГ 1 / ${totalSteps}</span>
                                    <span id="ts-step-category" class="ts-pill ts-pill-concept">КОНЦЕПЦИЯ</span>
                                </div>

                                <h3 id="ts-step-title" class="text-base sm:text-lg font-extrabold text-[var(--text-main)] leading-snug"></h3>

                                <div id="ts-step-body" class="text-xs sm:text-[13px] text-[var(--text-muted)] leading-relaxed space-y-2.5"></div>

                                <div id="ts-step-callout" class="hidden"></div>

                                <div id="ts-step-changes" class="hidden pt-2 border-t border-[var(--border-color)] space-y-1.5">
                                    <div class="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">Что изменилось</div>
                                    <ul id="ts-changes-list" class="space-y-1 text-[11px] font-mono"></ul>
                                </div>

                                ${scene.demoLink ? `
                                    <a id="ts-step-deeplink" href="${escapeHtml(scene.demoLink.href)}" class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-blue-500/8 hover:bg-blue-500/15 border border-blue-500/25 transition group">
                                        <div class="min-w-0">
                                            <div class="text-[11px] font-bold text-blue-400 flex items-center gap-1.5">
                                                <i class="fa-solid fa-flask"></i>
                                                <span>Открыть в песочнице</span>
                                            </div>
                                            <div id="ts-step-deeplink-summary" class="text-[10px] font-mono text-[var(--text-muted)] truncate"></div>
                                        </div>
                                        <i class="fa-solid fa-arrow-up-right-from-square text-xs text-blue-400 group-hover:translate-x-0.5 transition shrink-0"></i>
                                    </a>
                                ` : ''}

                                <!-- Step Action Footer -->
                                <div class="pt-3 border-t border-[var(--border-color)] flex items-center justify-between gap-2">
                                    <button id="ts-btn-prev" type="button" class="ui-btn ui-btn-secondary py-2 px-3">
                                        <i class="fa-solid fa-arrow-left text-[11px]"></i>
                                        <span>Назад</span>
                                    </button>

                                    <button id="ts-btn-next" type="button" class="ui-btn ui-btn-primary py-2 px-3.5 flex-1 justify-between">
                                        <span id="ts-next-label" class="truncate">Далее</span>
                                        <i id="ts-next-icon" class="fa-solid fa-arrow-right text-[11px] shrink-0"></i>
                                    </button>
                                </div>

                                <div class="flex items-center justify-between text-[10px] font-mono text-[var(--text-subtle)] pt-0.5">
                                    <span><span class="ts-kbd">←</span> <span class="ts-kbd">→</span> шаги · <span class="ts-kbd">R</span> повтор · <span class="ts-kbd">Space</span> пауза</span>
                                    <button id="ts-btn-manual-complete" type="button" class="hover:text-emerald-500 transition cursor-pointer font-semibold"></button>
                                </div>
                            </div>

                            <!-- Card 2: Synchronized Pseudocode / Shader Spotlight -->
                            ${codeLinesHtml ? `
                                <div class="ts-code-panel shadow-sm">
                                    <div class="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between">
                                        <span class="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                                            <i class="fa-solid fa-code text-blue-400 mr-1.5"></i>${escapeHtml(scene.codeTitle || 'Алгоритм / Шейдер')}
                                        </span>
                                        <span class="text-[10px] font-mono text-slate-500">live spotlight</span>
                                    </div>
                                    <div id="ts-code-lines" class="py-2 max-h-56 overflow-y-auto ts-scroll">
                                        ${codeLinesHtml}
                                    </div>
                                </div>
                            ` : ''}

                            <!-- Card 3: You'll Learn Auto-Checklist -->
                            ${Array.isArray(scene.learnChecklist) && scene.learnChecklist.length > 0 ? `
                                <div class="ui-card p-4 space-y-2.5">
                                    <div class="flex items-center justify-between">
                                        <span class="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">Вы изучите в уроке</span>
                                        <span id="ts-learn-progress" class="text-[10px] font-mono font-bold text-emerald-500">0/${scene.learnChecklist.length}</span>
                                    </div>
                                    <ul id="ts-learn-list" class="space-y-1.5 text-xs"></ul>
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </div>
            `;
        }

        bindEvents() {
            this.root.querySelector('#ts-btn-prev')?.addEventListener('click', () => this.goToStep(this.currentStepIdx - 1));
            this.root.querySelector('#ts-btn-next')?.addEventListener('click', () => this.handleNextClick());
            this.root.querySelector('#ts-btn-replay')?.addEventListener('click', () => this.replayStep());
            this.root.querySelector('#ts-btn-toggle-play')?.addEventListener('click', () => this.togglePlay());

            this.root.querySelector('#ts-speed-select')?.addEventListener('change', (e) => {
                this.speed = parseFloat(e.target.value) || 1;
            });

            this.root.querySelector('#ts-open-notes')?.addEventListener('click', () => {
                this.onOpenArticleModal?.(this.lesson);
            });

            this.root.querySelector('#ts-btn-manual-complete')?.addEventListener('click', () => {
                this.lesson.isCompleted = !this.lesson.isCompleted;
                this.onCompleteLesson?.(this.lesson.id, this.lesson.isCompleted);
                this.updateCompletionLabel();
            });

            this.root.querySelectorAll('.ts-param-slider').forEach((slider) => {
                slider.addEventListener('input', (e) => {
                    const key = e.target.dataset.paramKey;
                    const unit = e.target.dataset.paramUnit || '';
                    const val = parseFloat(e.target.value);
                    this.paramState[key] = val;
                    const labelEl = e.target.parentElement?.querySelector('.ts-param-val');
                    if (labelEl) labelEl.textContent = `${val}${unit}`;
                    this.updateDeepLinkUI();
                    this.renderCanvasFrame();
                });
            });

            window.addEventListener('keydown', this._onKeyDown);
            window.addEventListener('resize', this._onResize);
        }

        _handleKeyDown(e) {
            const tag = (e.target?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            if (document.getElementById('ts-search-modal')?.classList.contains('hidden') === false) return;

            if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (this.currentStepIdx < this.steps.length - 1) {
                    this.goToStep(this.currentStepIdx + 1);
                }
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                if (this.currentStepIdx > 0) {
                    this.goToStep(this.currentStepIdx - 1);
                }
            } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
                e.preventDefault();
                this.replayStep();
            } else if (e.code === 'Space') {
                e.preventDefault();
                this.togglePlay();
            }
        }

        _resizeCanvas() {
            const canvas = this.root.querySelector('#ts-stage-canvas');
            if (!canvas || !canvas.parentElement) return;
            const rect = canvas.parentElement.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(rect.width * dpr);
            canvas.height = Math.round(rect.height * dpr);
            this.canvasLogicalWidth = rect.width;
            this.canvasLogicalHeight = rect.height;
            this.canvasDpr = dpr;
            this.renderCanvasFrame();
        }

        goToStep(index) {
            if (index < 0 || index >= this.steps.length) return;
            this.currentStepIdx = index;
            this.visitedSteps.add(index);
            this.stepElapsed = 0;

            if (index === this.steps.length - 1 && !this.autoCompletedTriggered && !this.lesson.isCompleted) {
                this.autoCompletedTriggered = true;
                this.lesson.isCompleted = true;
                this.onCompleteLesson?.(this.lesson.id, true);
            }

            this.updateStepUI();
            this.renderCanvasFrame();
        }

        handleNextClick() {
            if (this.currentStepIdx < this.steps.length - 1) {
                this.goToStep(this.currentStepIdx + 1);
                return;
            }
            if (this.hasNextLesson && this.onNextLesson) {
                this.onNextLesson();
            } else if (!this.lesson.isCompleted) {
                this.lesson.isCompleted = true;
                this.onCompleteLesson?.(this.lesson.id, true);
                this.updateCompletionLabel();
            }
        }

        replayStep() {
            this.loopTime = 0;
            this.stepElapsed = 0;
            this.isPlaying = true;
            this.updatePlayButtonUI();
            this.renderCanvasFrame();
        }

        togglePlay() {
            this.isPlaying = !this.isPlaying;
            this.updatePlayButtonUI();
        }

        updatePlayButtonUI() {
            const icon = this.root.querySelector('#ts-play-icon');
            const text = this.root.querySelector('#ts-play-text');
            const badge = this.root.querySelector('#ts-live-badge');

            if (icon) icon.className = this.isPlaying ? 'fa-solid fa-pause' : 'fa-solid fa-play';
            if (text) text.textContent = this.isPlaying ? 'Пауза' : 'Пуск';
            if (badge) {
                badge.innerHTML = this.isPlaying
                    ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span><span>LOOP</span>`
                    : `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span><span>ПАУЗА</span>`;
                badge.className = this.isPlaying
                    ? 'inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/25'
                    : 'inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-mono font-bold bg-amber-500/10 text-amber-500 border border-amber-500/25';
            }
        }

        updateCompletionLabel() {
            const btn = this.root.querySelector('#ts-btn-manual-complete');
            if (!btn) return;
            btn.textContent = this.lesson.isCompleted ? '✓ Изучено (снять)' : 'Отметить изученным';
            btn.className = this.lesson.isCompleted
                ? 'text-emerald-500 hover:underline transition cursor-pointer font-semibold'
                : 'hover:text-blue-500 transition cursor-pointer font-semibold';
        }

        updateDeepLinkUI() {
            const link = resolveStepDeepLink(this.scene, this.currentStepIdx, this.paramState, this.lesson?.id);
            if (!link) return;
            const headerLink = this.root.querySelector('#ts-header-demo-link');
            if (headerLink) headerLink.href = link.href;
            const stepLink = this.root.querySelector('#ts-step-deeplink');
            if (stepLink) stepLink.href = link.href;
            const sumEl = this.root.querySelector('#ts-step-deeplink-summary');
            if (sumEl) sumEl.textContent = link.summary || link.label;
        }

        updateStepUI() {
            const step = this.steps[this.currentStepIdx];
            if (!step) return;
            const total = this.steps.length;
            this.updateDeepLinkUI();

            // Stepper Timeline
            const stepperTrack = this.root.querySelector('#ts-stepper-track');
            if (stepperTrack) {
                stepperTrack.innerHTML = this.steps
                    .map((s, idx) => {
                        const isActive = idx === this.currentStepIdx;
                        const isVisited = this.visitedSteps.has(idx) && !isActive;
                        return `
                            <button type="button" class="ts-step-item ${isActive ? 'is-active' : ''} ${isVisited ? 'is-visited' : ''}" data-step-idx="${idx}">
                                <span class="ts-step-circle">${isVisited ? '✓' : idx + 1}</span>
                                <span class="ts-step-label" title="${escapeHtml(s.title)}">${escapeHtml(s.shortLabel || `Шаг ${idx + 1}`)}</span>
                            </button>
                        `;
                    })
                    .join('');

                stepperTrack.querySelectorAll('.ts-step-item').forEach((btn) => {
                    btn.addEventListener('click', () => this.goToStep(parseInt(btn.dataset.stepIdx, 10)));
                });

                const activeBtn = stepperTrack.querySelector('.ts-step-item.is-active');
                activeBtn?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
            }

            const stepperCounter = this.root.querySelector('#ts-stepper-counter');
            if (stepperCounter) stepperCounter.textContent = `Шаг ${this.currentStepIdx + 1} из ${total}`;

            // HUD Metrics
            const hudEl = this.root.querySelector('#ts-hud-metrics');
            if (hudEl) {
                const metrics = step.metrics || [];
                hudEl.innerHTML = metrics
                    .map((m) => {
                        const toneCls = m.tone === 'positive'
                            ? 'is-positive'
                            : m.tone === 'warn'
                              ? 'is-warn'
                              : m.tone === 'updated'
                                ? 'is-updated'
                                : '';
                        return `
                            <div class="ts-hud-chip ${toneCls}">
                                <div class="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)]">${escapeHtml(m.label)}</div>
                                <div class="text-[11px] font-mono font-bold text-[var(--text-main)]">${escapeHtml(m.value)}</div>
                            </div>
                        `;
                    })
                    .join('');
            }

            // Narrative Card
            const counterEl = this.root.querySelector('#ts-step-counter');
            if (counterEl) counterEl.textContent = `ШАГ ${this.currentStepIdx + 1} / ${total}`;

            const catMeta = CATEGORY_META[step.category] || CATEGORY_META.concept;
            const catEl = this.root.querySelector('#ts-step-category');
            if (catEl) {
                catEl.className = `ts-pill ${catMeta.cls}`;
                catEl.textContent = step.categoryLabel || catMeta.label;
            }

            const titleEl = this.root.querySelector('#ts-step-title');
            if (titleEl) titleEl.textContent = step.title || '';

            const bodyEl = this.root.querySelector('#ts-step-body');
            if (bodyEl) {
                const paras = Array.isArray(step.body) ? step.body : [step.body || ''];
                bodyEl.innerHTML = paras
                    .filter(Boolean)
                    .map((p) => `<p>${renderRichMath(p)}</p>`)
                    .join('');
            }

            // Callout
            const calloutEl = this.root.querySelector('#ts-step-callout');
            if (calloutEl) {
                if (step.callout && step.callout.text) {
                    const meta = CALLOUT_META[step.callout.type] || CALLOUT_META.idea;
                    calloutEl.className = `ts-callout ${meta.cls} space-y-1`;
                    calloutEl.innerHTML = `
                        <div class="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-main)]">
                            <i class="fa-solid ${meta.icon}"></i>
                            <span>${escapeHtml(step.callout.label || meta.defaultLabel)}</span>
                        </div>
                        <div class="text-[var(--text-main)]">${renderRichMath(step.callout.text)}</div>
                    `;
                } else {
                    calloutEl.className = 'hidden';
                    calloutEl.innerHTML = '';
                }
            }

            // What Changed diff
            const changesWrap = this.root.querySelector('#ts-step-changes');
            const changesList = this.root.querySelector('#ts-changes-list');
            if (changesWrap && changesList) {
                if (Array.isArray(step.changes) && step.changes.length > 0) {
                    changesWrap.classList.remove('hidden');
                    changesList.innerHTML = step.changes
                        .map((c) => {
                            const isMod = c.kind === 'mod';
                            const sym = isMod ? '~' : '+';
                            const col = isMod ? 'text-amber-500' : 'text-emerald-500';
                            return `<li class="flex items-start gap-2"><span class="${col} font-bold shrink-0">${sym}</span><span class="text-[var(--text-muted)]">${renderRichMath(c.text)}</span></li>`;
                        })
                        .join('');
                } else {
                    changesWrap.classList.add('hidden');
                    changesList.innerHTML = '';
                }
            }

            // Prev/Next buttons
            const prevBtn = this.root.querySelector('#ts-btn-prev');
            const nextBtn = this.root.querySelector('#ts-btn-next');
            const nextLabel = this.root.querySelector('#ts-next-label');
            const nextIcon = this.root.querySelector('#ts-next-icon');

            if (prevBtn) prevBtn.disabled = this.currentStepIdx === 0;

            if (nextBtn && nextLabel) {
                if (this.currentStepIdx < total - 1) {
                    const nextStep = this.steps[this.currentStepIdx + 1];
                    nextLabel.textContent = `Далее: ${nextStep.shortLabel || `Шаг ${this.currentStepIdx + 2}`}`;
                    if (nextIcon) nextIcon.className = 'fa-solid fa-arrow-right text-[11px] shrink-0';
                } else if (this.hasNextLesson) {
                    nextLabel.textContent = 'Следующий урок';
                    if (nextIcon) nextIcon.className = 'fa-solid fa-forward-step text-[11px] shrink-0';
                } else {
                    nextLabel.textContent = this.lesson.isCompleted ? 'Урок пройден' : 'Завершить урок';
                    if (nextIcon) nextIcon.className = 'fa-solid fa-check text-[11px] shrink-0';
                }
            }

            // Pseudocode Spotlight
            const codeContainer = this.root.querySelector('#ts-code-lines');
            if (codeContainer) {
                const activeSet = new Set(step.activeLines || []);
                let firstActiveEl = null;
                codeContainer.querySelectorAll('.ts-code-line').forEach((lineEl) => {
                    const ln = parseInt(lineEl.dataset.line, 10);
                    const isActive = activeSet.has(ln);
                    lineEl.classList.toggle('is-active', isActive);
                    if (isActive && !firstActiveEl) firstActiveEl = lineEl;
                });
                if (firstActiveEl) {
                    firstActiveEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }

            // You'll Learn Auto-Checklist
            const learnList = this.root.querySelector('#ts-learn-list');
            const learnProgress = this.root.querySelector('#ts-learn-progress');
            if (learnList && Array.isArray(this.scene.learnChecklist)) {
                let checkedCount = 0;
                learnList.innerHTML = this.scene.learnChecklist
                    .map((item) => {
                        const unlocked = this.visitedSteps.has(item.unlockAtStep) ||
                            this.currentStepIdx >= (item.unlockAtStep ?? 0);
                        if (unlocked) checkedCount++;
                        return `
                            <li class="flex items-start gap-2.5 ${unlocked ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'} transition">
                                <span class="w-4 h-4 rounded-md border flex items-center justify-center text-[10px] shrink-0 mt-0.5 ${
                                    unlocked
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500 font-bold'
                                        : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                                }">${unlocked ? '✓' : ''}</span>
                                <span class="leading-snug">${renderRichMath(item.label)}</span>
                            </li>
                        `;
                    })
                    .join('');
                if (learnProgress) {
                    learnProgress.textContent = `${checkedCount}/${this.scene.learnChecklist.length}`;
                }
            }

            this.updateCompletionLabel();
        }

        startLoop() {
            const tick = (ts) => {
                if (this.lastTimestamp === null) {
                    this.lastTimestamp = ts;
                }
                const dt = Math.min(0.05, (ts - this.lastTimestamp) / 1000);
                this.lastTimestamp = ts;

                if (this.isPlaying) {
                    this.loopTime += dt * this.speed;
                    this.stepElapsed += dt * this.speed;
                }

                this.renderCanvasFrame();
                this.rafId = requestAnimationFrame(tick);
            };
            this.rafId = requestAnimationFrame(tick);
        }

        renderCanvasFrame() {
            const canvas = this.root.querySelector('#ts-stage-canvas');
            if (!canvas || !this.canvasLogicalWidth || !this.canvasLogicalHeight) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;

            ctx.save();
            ctx.setTransform(this.canvasDpr, 0, 0, this.canvasDpr, 0, 0);
            ctx.clearRect(0, 0, this.canvasLogicalWidth, this.canvasLogicalHeight);

            if (typeof this.scene.renderFrame === 'function') {
                this.scene.renderFrame({
                    ctx,
                    width: this.canvasLogicalWidth,
                    height: this.canvasLogicalHeight,
                    stepIndex: this.currentStepIdx,
                    step: this.steps[this.currentStepIdx],
                    loopTime: this.loopTime,
                    stepElapsed: this.stepElapsed,
                    state: this.paramState,
                    isDark: isDarkThemeActive(),
                    helpers: CanvasHelpers,
                });
            }

            ctx.restore();
        }
    }

    function mountInteractiveStudio(options) {
        if (activeStudioInstance) {
            activeStudioInstance.destroy();
            activeStudioInstance = null;
        }
        const instance = new TheoryStudioController(options);
        instance.mount();
        activeStudioInstance = instance;
        return instance;
    }

    function destroyActiveStudio() {
        if (activeStudioInstance) {
            activeStudioInstance.destroy();
            activeStudioInstance = null;
        }
    }

    global.TheoryStudio = {
        mount: mountInteractiveStudio,
        destroy: destroyActiveStudio,
        renderRichMath,
        escapeHtml,
        CanvasHelpers,
    };
    global.TheorySceneRegistry = TheorySceneRegistry;
})(window);
