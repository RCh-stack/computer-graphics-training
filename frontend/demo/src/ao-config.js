const WIDTH = 1168;
const HEIGHT = 638;

const TARGET_PREVIEW_MS = 16;
const MIN_PREVIEW_SCALE = 0.15;
const MAX_PREVIEW_SCALE = 0.50;
const DEFAULT_PREVIEW_SCALE = 0.30;
const PREVIEW_SCALE_STEP = 0.05;

const AO_STEPS = [
    {
        id: 0,
        title: "0. WHITTED RT (CONSTANT AMBIENT)",
        outputMode: 2,
        useAnyHit: true,
        falloffPower: 0.0,
        desc: "Базовый алгоритм Уиттеда без Ambient Occlusion (A(x) = 1). Фоновое освещение константно во всех точках сцены, из-за чего в углах, стыках стен и под объектами пропадает ощущение глубины."
    },
    {
        id: 1,
        title: "1. PURE AO PASS (VISIBILITY MAP)",
        outputMode: 0,
        useAnyHit: true,
        falloffPower: 0.0,
        desc: "Карта доступности окружения A(x) ∈ [0, 1] в градациях серого. Из каждой точки выпускаются лучи в верхнюю полусферу в пределах радиуса R_max для стохастической оценки видимости."
    },
    {
        id: 2,
        title: "2. COMPOSITE WHITTED + RTAO (ANY-HIT)",
        outputMode: 1,
        useAnyHit: true,
        falloffPower: 0.0,
        desc: "Композитный рендер: прямое освещение по Фонгу, отражения и преломления объединяются с фоновым светом и IBL, модулированными коэффициентом A(x). BVH работает в быстром режиме Any-Hit (ранний выход)."
    },
    {
        id: 3,
        title: "3. DISTANCE FALLOFF (CLOSEST-HIT)",
        outputMode: 1,
        useAnyHit: false,
        falloffPower: 1.2,
        desc: "Плавное затухание окклюзии по расстоянию V(t) = (t / R_max)^p. Устраняет резкую границу тени на дистанции отсечения R_max за счёт поиска ближайшего пересечения в BVH."
    }
];

const AO_MATERIAL_PRESETS = {
    matte: {
        name: "Матовый (Ламберт)",
        albedo: { x: 1.0, y: 0.0, z: 0.0, w: 0.0 },
        specularExponent: 10.0,
        refractiveIndex: 1.0,
        roughness: 1.0,
        emissionIntensity: 0.0
    },
    glossy: {
        name: "Глянцевый (Plastic / Specular)",
        albedo: { x: 0.65, y: 0.45, z: 0.25, w: 0.0 },
        specularExponent: 180.0,
        refractiveIndex: 1.0,
        roughness: 0.2,
        emissionIntensity: 0.0
    },
    mirror: {
        name: "Зеркало (Ideal Specular)",
        albedo: { x: 0.0, y: 1.0, z: 1.0, w: 0.0 },
        specularExponent: 1425.0,
        refractiveIndex: 1.0,
        roughness: 0.0,
        emissionIntensity: 0.0
    },
    glass: {
        name: "Стекло / Хрусталь (Френель)",
        albedo: { x: 0.0, y: 0.5, z: 0.1, w: 0.9 },
        specularExponent: 125.0,
        refractiveIndex: 1.5,
        roughness: 0.02,
        emissionIntensity: 0.0
    }
};

const AO_SCENE_PRESETS = {
    cornell_crevices: {
        fov: 1.15,
        bgColor: "#0f172a",
        maxDistance: 4.5,
        objects: [
            ...MeshLibrary.createCornellBoxWalls().map(w => ({
                ...w,
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo }
            })),
            {
                id: "ao_cb_duck",
                name: "Скульптура утки (.obj)",
                type: "mesh",
                meshKey: "duck",
                x: -1.5, y: -1.5, z: -13.0,
                rotX: 0, rotY: -35, rotZ: 0,
                scale: 2.0,
                smoothShading: true,
                color: "#f8fafc",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_cb_sphere",
                name: "Контактная сфера",
                type: "sphere",
                x: 1.9, y: -1.8, z: -14.0, r: 1.7,
                color: "#e2e8f0",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_cb_lt",
                name: "Верхний источник света",
                type: "light",
                x: 0.5, y: 3.4, z: -12.5,
                intensity: 1.8,
                radius: 0.8,
                color: "#fff7ed"
            }
        ]
    },
    contact_clusters: {
        fov: 1.18,
        bgColor: "#141b29",
        maxDistance: 3.8,
        objects: [
            {
                id: "ao_floor",
                name: "Пол (Опорная плоскость)",
                type: "sphere",
                x: 0.0, y: -103.5, z: -15.0, r: 100.0,
                color: "#cbd5e1",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_sp_center",
                name: "Центральная сфера",
                type: "sphere",
                x: 0.0, y: -1.3, z: -13.5, r: 2.2,
                color: "#f8fafc",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_sp_left",
                name: "Левая контактная сфера",
                type: "sphere",
                x: -3.2, y: -1.9, z: -13.0, r: 1.6,
                color: "#e2e8f0",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_sp_right",
                name: "Правая контактная сфера",
                type: "sphere",
                x: 3.3, y: -1.7, z: -13.2, r: 1.8,
                color: "#94a3b8",
                presetKey: "glossy",
                albedo: { ...AO_MATERIAL_PRESETS.glossy.albedo },
                specularExponent: 180.0,
                refractiveIndex: 1.0,
                roughness: 0.2,
                emissionIntensity: 0.0
            },
            {
                id: "ao_sp_front",
                name: "Малая сфера (Стык)",
                type: "sphere",
                x: -1.3, y: -2.55, z: -11.3, r: 0.95,
                color: "#38bdf8",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_lt_main",
                name: "Основной свет",
                type: "light",
                x: -4.0, y: 8.5, z: -9.0,
                intensity: 1.9,
                radius: 1.0,
                color: "#ffffff"
            }
        ]
    },
    obj_dielectrics: {
        fov: 1.15,
        bgColor: "#141b29",
        maxDistance: 4.0,
        objects: [
            {
                id: "ao_obj_floor",
                name: "Пол (Опорная плоскость)",
                type: "sphere",
                x: 0.0, y: -103.5, z: -14.0, r: 100.0,
                color: "#cbd5e1",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_duck_glass",
                name: "Хрустальная утка (.obj)",
                type: "mesh",
                meshKey: "duck",
                x: -1.5, y: -1.3, z: -10.5,
                rotX: 0, rotY: -28, rotZ: 0,
                scale: 2.1,
                smoothShading: true,
                color: "#bae6fd",
                presetKey: "glass",
                albedo: { ...AO_MATERIAL_PRESETS.glass.albedo },
                specularExponent: 125.0,
                refractiveIndex: 1.5,
                roughness: 0.02,
                emissionIntensity: 0.0
            },
            {
                id: "ao_prism_matte",
                name: "Матовая призма (.obj)",
                type: "mesh",
                meshKey: "prism",
                x: 2.8, y: -1.6, z: -11.5,
                rotX: 0, rotY: 22, rotZ: 0,
                scale: 1.9,
                smoothShading: false,
                color: "#f1f5f9",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "ao_obj_lt",
                name: "Направленный свет",
                type: "light",
                x: -3.0, y: 7.5, z: -9.5,
                intensity: 2.0,
                radius: 1.0,
                color: "#fff7ed"
            }
        ]
    },
    rt_classic: {
        fov: 1.50,
        bgColor: "#33b2cc",
        maxDistance: 5.0,
        objects: [
            {
                id: "sp_1",
                name: "Сфера 1",
                type: "sphere",
                x: -5.0, y: 0.0, z: -16.0, r: 3.0,
                color: "#66664d",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            {
                id: "sp_2",
                name: "Сфера 2",
                type: "sphere",
                x: 3.0, y: 3.0, z: -16.0, r: 5.0,
                color: "#451717",
                presetKey: "matte",
                albedo: { ...AO_MATERIAL_PRESETS.matte.albedo },
                specularExponent: 10.0,
                refractiveIndex: 1.0,
                roughness: 1.0,
                emissionIntensity: 0.0
            },
            { id: "lt_1", name: "Свет 1", type: "light", x: -20.0, y: 20.0, z: 20.0, intensity: 1.5, radius: 1.0, color: "#ffffff" },
            { id: "lt_2", name: "Свет 2", type: "light", x: -10.0, y: 10.0, z: 10.0, intensity: 1.2, radius: 1.0, color: "#ffffff" },
            { id: "lt_3", name: "Свет 3", type: "light", x: -30.0, y: 10.0, z: 10.0, intensity: 1.2, radius: 1.0, color: "#ffffff" }
        ]
    }
};