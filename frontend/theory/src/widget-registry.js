(function (global) {
    'use strict';

    global.WidgetRegistry = {
        widgets: {},

        register(id, initFunction) {
            this.widgets[id] = initFunction;
        },

        mount(id, containerElement, configData = {}) {
            if (this.widgets[id]) {
                return this.widgets[id](containerElement, configData);
            }
            console.warn(`Виджет "${id}" не найден в реестре.`);
            return null;
        },

        resolveScene(widgets = []) {
            if (!Array.isArray(widgets) || !global.TheorySceneRegistry) {
                return null;
            }

            for (const w of widgets) {
                if (!w) continue;
                const config = w.config || {};
                const candidateId = w.widgetId === 'STEP_ANIMATION_SCENE'
                    ? (config.sceneId || w.sceneId)
                    : (w.widgetId || w.type);

                const baseScene = candidateId ? global.TheorySceneRegistry.get(candidateId) : null;
                if (baseScene) {
                    const mergedScene = {
                        ...baseScene,
                        title: config.title || baseScene.title,
                        subtitle: config.subtitle || baseScene.subtitle,
                        steps: Array.isArray(config.steps) && config.steps.length > 0
                            ? config.steps
                            : baseScene.steps,
                    };
                    return { scene: mergedScene, widgetConfig: config };
                }
            }

            return null;
        },
    };
})(window);
