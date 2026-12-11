document.addEventListener('DOMContentLoaded', () => {
    initStudioNavigation();
    loadCourseManifest();
    initScrollTracker();
});

const LOCAL_PROGRESS_KEY = 'vl_theory_local_progress_v1';

let currentLessonState = {
    id: null,
    isCompleted: false,
};
let courseChapters = [];
let flatLessonsList = [];
let isLocalFallbackMode = false;
let scrollTimer = null;
let searchActiveIndex = 0;

function getLocalCompletedSet() {
    try {
        const raw = localStorage.getItem(LOCAL_PROGRESS_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(arr) ? arr : []);
    } catch {
        return new Set();
    }
}

function setLocalCompleted(lessonId, completed) {
    const set = getLocalCompletedSet();
    if (completed) {
        set.add(lessonId);
    } else {
        set.delete(lessonId);
    }
    localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(Array.from(set)));
}

function rebuildFlatLessons(chapters) {
    flatLessonsList = [];
    chapters.forEach((ch) => {
        if (Array.isArray(ch.lessons)) {
            ch.lessons.forEach((les) => {
                flatLessonsList.push({
                    ...les,
                    chapterId: ch.id,
                    chapterTitle: ch.title,
                });
            });
        }
    });
}

function getNextLessonId(currentId) {
    const idx = flatLessonsList.findIndex((l) => l.id === currentId);
    if (idx >= 0 && idx + 1 < flatLessonsList.length) {
        return flatLessonsList[idx + 1].id;
    }
    return null;
}

async function loadLocalManifestFallback() {
    const res = await fetch('content/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Локальный манифест недоступен');

    const manifest = await res.json();
    const completedSet = getLocalCompletedSet();
    let totalLessons = 0;
    let totalCompleted = 0;

    const chapters = (manifest.chapters || []).map((ch) => {
        let chCompleted = 0;
        const lessons = (ch.lessons || []).map((les, idx) => {
            const done = completedSet.has(les.id);
            totalLessons++;
            if (done) {
                chCompleted++;
                totalCompleted++;
            }
            return {
                id: les.id,
                title: les.title,
                order: idx + 1,
                file: les.file,
                sceneId: les.sceneId,
                stepCount: les.stepCount,
                isCompleted: done,
            };
        });

        return {
            id: ch.id,
            title: ch.title,
            lessons,
            completedCount: chCompleted,
            totalCount: lessons.length,
        };
    });

    const overallProgress = totalLessons > 0 ? Math.round((totalCompleted / totalLessons) * 100) : 0;
    isLocalFallbackMode = true;
    return { chapters, overallProgress, totalLessons, totalCompleted };
}

async function loadCourseManifest(silent = false) {
    const menuContainer = document.getElementById('course-menu');

    if (!silent && menuContainer && window.Skeleton) {
        Skeleton.render(menuContainer, Skeleton.courseMenu(3, 3));
    }

    let data = null;

    try {
        const token = localStorage.getItem('authToken');
        const response = await fetch('/api/v1/ebook/lessons', {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token ? `Bearer ${token}` : '',
            },
        });

        if (response.ok) {
            const apiData = await response.json();
            if (Array.isArray(apiData.chapters) && apiData.chapters.length > 0) {
                isLocalFallbackMode = false;
                data = apiData;
            }
        }
    } catch (err) {
        console.warn('API учебника недоступен, пробуем локальный манифест:', err.message);
    }

    if (!data) {
        try {
            data = await loadLocalManifestFallback();
        } catch (fallbackErr) {
            console.error('Ошибка загрузки меню:', fallbackErr);
            if (!silent && menuContainer) {
                menuContainer.innerHTML = `<div class="text-rose-500 p-2 text-xs">Ошибка загрузки оглавления</div>`;
            }
            return;
        }
    }

    courseChapters = data.chapters || [];
    rebuildFlatLessons(courseChapters);
    updateOverallProgressUI(data.overallProgress || 0, data.totalCompleted, data.totalLessons);
    renderSidebarMenu(courseChapters, menuContainer);

    if (!currentLessonState.id && flatLessonsList.length > 0) {
        const hashId = decodeURIComponent((window.location.hash || '').replace(/^#/, '').trim());
        const matched = hashId ? flatLessonsList.find((l) => l.id === hashId) : null;
        loadLesson(matched ? matched.id : flatLessonsList[0].id);
    }
}

function updateOverallProgressUI(percent, completed, total) {
    const bar = document.getElementById('overall-progress-bar');
    const text = document.getElementById('overall-progress-text');
    if (bar) bar.style.width = `${percent}%`;
    if (text) {
        text.innerText = typeof total === 'number' && total > 0
            ? `${completed || 0}/${total} (${percent}%)`
            : `${percent}% завершено`;
    }
}

function renderSidebarMenu(chapters, container) {
    if (!container) return;
    container.innerHTML = '';

    chapters.forEach((chapter) => {
        const chapterHeader = document.createElement('div');
        chapterHeader.className = 'mt-3 mb-1 px-2 flex justify-between items-center gap-2';
        chapterHeader.innerHTML = `
            <span class="font-bold text-[var(--text-muted)] uppercase text-[10px] tracking-wider truncate" title="${chapter.title}">${chapter.title}</span>
            <span class="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-500 border border-blue-500/25 shrink-0">${chapter.completedCount}/${chapter.totalCount}</span>
        `;
        container.appendChild(chapterHeader);

        if (Array.isArray(chapter.lessons)) {
            chapter.lessons.forEach((lesson) => {
                const lessonLink = document.createElement('a');
                lessonLink.href = '#';
                lessonLink.dataset.lessonId = lesson.id;

                const checkIcon = lesson.isCompleted
                    ? `<span class="text-emerald-500 font-bold ml-auto text-xs shrink-0">✓</span>`
                    : `<span class="text-[var(--text-muted)] opacity-50 ml-auto text-xs shrink-0">○</span>`;

                lessonLink.className = 'lesson-link flex items-center justify-between p-2 rounded-xl border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)] text-[var(--text-muted)] transition text-xs gap-2';
                lessonLink.innerHTML = `<span class="truncate">${lesson.title}</span>${checkIcon}`;

                lessonLink.addEventListener('click', (e) => {
                    e.preventDefault();
                    closeMobileSidebar();
                    loadLesson(lesson.id);
                });

                container.appendChild(lessonLink);
            });
        }
    });

    if (currentLessonState.id) {
        updateActiveMenuItem(currentLessonState.id);
    }
}

async function fetchLocalLesson(lessonId) {
    const meta = flatLessonsList.find((l) => l.id === lessonId);
    if (!meta || !meta.file) throw new Error('Урок не найден в манифесте');

    const res = await fetch(meta.file, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Не удалось загрузить файл урока');
    const json = await res.json();
    const blocks = Array.isArray(json.blocks) ? json.blocks : [];
    const widgetBlocks = blocks.filter((b) => b.type === 'widget');
    const textBlock = blocks.find((b) => b.type === 'text');

    let html = json.html || '';
    if (!html && textBlock?.content) {
        const cleanRel = textBlock.content.replace(/^\/?frontend\/theory\//, '');
        try {
            const htmlRes = await fetch(cleanRel, { cache: 'no-cache' });
            if (htmlRes.ok) html = await htmlRes.text();
        } catch {
            // Optional extended notes
        }
    }

    return {
        id: meta.id,
        title: json.title || meta.title,
        chapterTitle: meta.chapterTitle,
        html,
        widgets: widgetBlocks,
        isCompleted: getLocalCompletedSet().has(meta.id),
    };
}

async function loadLesson(lessonId) {
    const contentContainer = document.getElementById('lesson-content');

    if (scrollTimer) {
        clearTimeout(scrollTimer);
        scrollTimer = null;
    }

    window.TheoryStudio?.destroy();

    currentLessonState.id = lessonId;
    updateActiveMenuItem(lessonId);

    if (contentContainer && window.Skeleton) {
        Skeleton.render(contentContainer, Skeleton.lessonArticle());
    }

    try {
        let lesson = null;

        if (!isLocalFallbackMode) {
            const token = localStorage.getItem('authToken');
            const response = await fetch(`/api/v1/ebook/lessons/${lessonId}`, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': token ? `Bearer ${token}` : '',
                },
            });

            if (response.ok) {
                const data = await response.json();
                if (data.status === 'success' && data.lesson) {
                    lesson = data.lesson;
                }
            }
        }

        if (!lesson) {
            lesson = await fetchLocalLesson(lessonId);
        }

        currentLessonState.isCompleted = Boolean(lesson.isCompleted);
        renderLessonContent(lesson, contentContainer);
    } catch (error) {
        console.error('Ошибка загрузки урока:', error);
        if (contentContainer) {
            contentContainer.innerHTML = `<div class="max-w-2xl mx-auto p-8 text-rose-500 text-xs">Не удалось загрузить материал урока.</div>`;
        }
        window.Toast?.error('Ошибка загрузки', 'Не удалось открыть материал урока');
    }
}

function renderLessonContent(lesson, container) {
    if (!container) return;
    container.innerHTML = '';

    const resolved = window.WidgetRegistry?.resolveScene(lesson.widgets || []);
    if (resolved && window.TheoryStudio) {
        const nextId = getNextLessonId(lesson.id);
        window.TheoryStudio.mount({
            root: container,
            lesson,
            scene: resolved.scene,
            widgetConfig: resolved.widgetConfig,
            hasNextLesson: Boolean(nextId),
            onCompleteLesson: (id, status) => updateLessonCompletion(id, status, { silentToast: status }),
            onNextLesson: () => {
                if (nextId) loadLesson(nextId);
            },
            onOpenArticleModal: (les) => openNotesModal(les),
        });
        container.scrollTop = 0;
        return;
    }

    // Fallback: Classic Quill HTML article + legacy custom widgets (if any)
    const wrapper = document.createElement('div');
    wrapper.className = 'max-w-3xl mx-auto p-6 sm:p-8 space-y-6 pb-12';

    const header = document.createElement('div');
    header.className = 'border-b border-[var(--border-color)] pb-4 flex justify-between items-start gap-4';
    header.innerHTML = `
        <div>
            <span class="text-xs font-mono text-blue-500 font-bold uppercase">${lesson.chapterTitle || 'Урок'}</span>
            <h2 class="text-2xl font-extrabold mt-1 text-[var(--text-main)]">${lesson.title}</h2>
        </div>
    `;
    wrapper.appendChild(header);

    if (lesson.html) {
        const htmlBlock = document.createElement('div');
        htmlBlock.className = 'html-content-block text-sm text-[var(--text-main)] leading-relaxed space-y-4';
        htmlBlock.innerHTML = lesson.html;
        wrapper.appendChild(htmlBlock);
    }

    const widgets = lesson.widgets || [];
    widgets.forEach((widgetBlock) => {
        if (window.WidgetRegistry && widgetBlock.widgetId) {
            const widgetBox = document.createElement('div');
            widgetBox.className = 'ui-card p-4 space-y-3';
            wrapper.appendChild(widgetBox);
            window.WidgetRegistry.mount(widgetBlock.widgetId, widgetBox, widgetBlock.config || {});
        }
    });

    const footerBlock = document.createElement('div');
    footerBlock.id = 'lesson-completion-footer';
    footerBlock.className = 'border-t border-[var(--border-color)] pt-6 mt-8 flex justify-center';
    renderCompletionButton(footerBlock, lesson.id, currentLessonState.isCompleted);
    wrapper.appendChild(footerBlock);

    container.appendChild(wrapper);
    container.scrollTop = 0;

    if (!currentLessonState.isCompleted) {
        checkAutoCompletion();
    }
}

function renderCompletionButton(container, lessonId, isCompleted) {
    if (!container) return;

    if (isCompleted) {
        container.innerHTML = `
            <button id="btn-toggle-completion" type="button" class="px-5 py-2.5 bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 rounded-xl font-semibold text-xs flex items-center gap-2 hover:bg-emerald-500/25 transition cursor-pointer">
                <span>✓ Изучено</span>
                <span class="text-[10px] text-[var(--text-muted)] underline ml-1">(отменить)</span>
            </button>
        `;
    } else {
        container.innerHTML = `
            <button id="btn-toggle-completion" type="button" class="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold text-xs shadow-sm transition flex items-center gap-2 cursor-pointer">
                <span>Отметить как изученное</span>
            </button>
        `;
    }

    const btn = container.querySelector('#btn-toggle-completion');
    btn?.addEventListener('click', (e) => {
        e.preventDefault();
        updateLessonCompletion(lessonId, !isCompleted);
    });
}

async function updateLessonCompletion(lessonId, targetStatus, opts = {}) {
    if (scrollTimer) {
        clearTimeout(scrollTimer);
        scrollTimer = null;
    }

    const btn = document.getElementById('btn-toggle-completion');
    if (btn) btn.disabled = true;

    if (isLocalFallbackMode) {
        setLocalCompleted(lessonId, targetStatus);
        currentLessonState.isCompleted = targetStatus;
        await loadCourseManifest(true);
        const footer = document.getElementById('lesson-completion-footer');
        if (footer) renderCompletionButton(footer, lessonId, targetStatus);
        if (!opts.silentToast) {
            window.Toast?.[targetStatus ? 'success' : 'info'](
                targetStatus ? 'Урок отмечен как изученный' : 'Отметка об изучении снята'
            );
        }
        return;
    }

    const token = localStorage.getItem('authToken');
    try {
        const res = await fetch(`/api/v1/ebook/lessons/${lessonId}/progress`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token ? `Bearer ${token}` : '',
            },
            body: JSON.stringify({ completed: targetStatus }),
        });

        if (res.ok) {
            currentLessonState.isCompleted = targetStatus;
            await loadCourseManifest(true);

            const footer = document.getElementById('lesson-completion-footer');
            if (footer) renderCompletionButton(footer, lessonId, targetStatus);

            if (!opts.silentToast) {
                if (targetStatus) {
                    window.Toast?.success('Урок отмечен как изученный');
                } else {
                    window.Toast?.info('Отметка об изучении снята');
                }
            }
        } else {
            window.Toast?.error('Не удалось обновить статус урока');
        }
    } catch (err) {
        console.error('Ошибка сохранения статуса урока:', err);
        window.Toast?.error('Ошибка соединения при сохранении прогресса');
    } finally {
        const currentBtn = document.getElementById('btn-toggle-completion');
        if (currentBtn) currentBtn.disabled = false;
    }
}

function checkAutoCompletion() {
    const contentBox = document.getElementById('lesson-content');
    if (!contentBox || !currentLessonState.id || currentLessonState.isCompleted) return;
    if (contentBox.querySelector('#ts-stage-canvas')) return; // Studio tracks step completion explicitly

    const scrollPosition = contentBox.scrollTop + contentBox.clientHeight;
    const totalHeight = contentBox.scrollHeight;
    const isShortPage = totalHeight <= contentBox.clientHeight + 50;
    const isScrolledToBottom = (scrollPosition / totalHeight) >= 0.85;

    if (isShortPage || isScrolledToBottom) {
        if (!scrollTimer) {
            scrollTimer = setTimeout(() => {
                updateLessonCompletion(currentLessonState.id, true);
                scrollTimer = null;
            }, 3000);
        }
    } else if (scrollTimer) {
        clearTimeout(scrollTimer);
        scrollTimer = null;
    }
}

function initScrollTracker() {
    const contentBox = document.getElementById('lesson-content');
    if (!contentBox) return;

    contentBox.addEventListener('scroll', () => {
        checkAutoCompletion();
    });
}

function updateActiveMenuItem(activeLessonId) {
    document.querySelectorAll('.lesson-link').forEach((link) => {
        if (link.dataset.lessonId === activeLessonId) {
            link.classList.add('bg-blue-500/10', 'text-blue-500', 'font-semibold', 'border-blue-500/30');
            link.classList.remove('text-[var(--text-muted)]', 'border-transparent');
        } else {
            link.classList.remove('bg-blue-500/10', 'text-blue-500', 'font-semibold', 'border-blue-500/30');
            link.classList.add('text-[var(--text-muted)]', 'border-transparent');
        }
    });
}

/* =========================================================
   Mobile Sidebar, Notes Reader Modal & Ctrl+K Search
   ========================================================= */

function closeMobileSidebar() {
    const sidebar = document.getElementById('ts-course-sidebar');
    const backdrop = document.getElementById('ts-sidebar-backdrop');
    sidebar?.classList.add('-translate-x-full');
    backdrop?.classList.add('hidden');
}

function openMobileSidebar() {
    const sidebar = document.getElementById('ts-course-sidebar');
    const backdrop = document.getElementById('ts-sidebar-backdrop');
    sidebar?.classList.remove('-translate-x-full');
    backdrop?.classList.remove('hidden');
}

function openNotesModal(lesson) {
    const modal = document.getElementById('ts-notes-modal');
    const title = document.getElementById('ts-notes-title');
    const body = document.getElementById('ts-notes-body');
    if (!modal || !body) return;

    if (title) title.textContent = lesson.title || 'Полный конспект';
    body.innerHTML = lesson.html || '<p class="text-[var(--text-muted)]">Дополнительный конспект отсутствует.</p>';
    modal.classList.remove('hidden');
}

function closeNotesModal() {
    document.getElementById('ts-notes-modal')?.classList.add('hidden');
}

function openSearchModal() {
    const modal = document.getElementById('ts-search-modal');
    const input = document.getElementById('ts-search-input');
    if (!modal) return;
    modal.classList.remove('hidden');
    searchActiveIndex = 0;
    if (input) {
        input.value = '';
        renderSearchResults('');
        setTimeout(() => input.focus(), 10);
    }
}

function closeSearchModal() {
    document.getElementById('ts-search-modal')?.classList.add('hidden');
}

function renderSearchResults(query) {
    const resultsEl = document.getElementById('ts-search-results');
    const countEl = document.getElementById('ts-search-count');
    if (!resultsEl) return;

    const q = query.trim().toLowerCase();
    const matches = flatLessonsList.filter((item) => {
        if (!q) return true;
        return item.title.toLowerCase().includes(q) ||
            (item.chapterTitle || '').toLowerCase().includes(q);
    });

    if (countEl) countEl.textContent = `${matches.length} урок(ов)`;

    if (matches.length === 0) {
        resultsEl.innerHTML = `<div class="p-6 text-center text-xs text-[var(--text-muted)]">Ничего не найдено по запросу «${query}»</div>`;
        return;
    }

    searchActiveIndex = Math.max(0, Math.min(searchActiveIndex, matches.length - 1));

    resultsEl.innerHTML = matches
        .map((item, idx) => {
            const isSel = idx === searchActiveIndex;
            return `
                <button type="button" data-lesson-id="${item.id}" class="ts-search-item w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition cursor-pointer ${
                    isSel ? 'bg-blue-500/15 text-blue-500 border border-blue-500/30' : 'hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-transparent'
                }">
                    <div class="min-w-0">
                        <div class="text-xs font-bold truncate">${item.title}</div>
                        <div class="text-[10px] font-mono text-[var(--text-muted)] truncate">${item.chapterTitle || ''}</div>
                    </div>
                    <span class="text-xs font-mono shrink-0 ${item.isCompleted ? 'text-emerald-500' : 'text-[var(--text-subtle)]'}">
                        ${item.isCompleted ? '✓' : '↵'}
                    </span>
                </button>
            `;
        })
        .join('');

    resultsEl.querySelectorAll('.ts-search-item').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.lessonId;
            closeSearchModal();
            if (id) loadLesson(id);
        });
    });
}

function initStudioNavigation() {
    document.getElementById('ts-mobile-menu-btn')?.addEventListener('click', openMobileSidebar);
    document.getElementById('ts-sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

    document.getElementById('ts-notes-close')?.addEventListener('click', closeNotesModal);
    document.getElementById('ts-notes-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'ts-notes-modal') closeNotesModal();
    });

    document.getElementById('ts-open-search')?.addEventListener('click', openSearchModal);
    document.getElementById('ts-search-close')?.addEventListener('click', closeSearchModal);
    document.getElementById('ts-search-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'ts-search-modal') closeSearchModal();
    });

    const searchInput = document.getElementById('ts-search-input');
    searchInput?.addEventListener('input', (e) => {
        searchActiveIndex = 0;
        renderSearchResults(e.target.value);
    });

    searchInput?.addEventListener('keydown', (e) => {
        const items = document.querySelectorAll('#ts-search-results .ts-search-item');
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (items.length > 0) {
                searchActiveIndex = (searchActiveIndex + 1) % items.length;
                renderSearchResults(searchInput.value);
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (items.length > 0) {
                searchActiveIndex = (searchActiveIndex - 1 + items.length) % items.length;
                renderSearchResults(searchInput.value);
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const chosen = items[searchActiveIndex];
            if (chosen) {
                const id = chosen.dataset.lessonId;
                closeSearchModal();
                if (id) loadLesson(id);
            }
        }
    });

    window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            openSearchModal();
        } else if (e.key === 'Escape') {
            closeSearchModal();
            closeNotesModal();
        }
    });
}
