#include <iostream>
#include <vector>
#include <cstdint>
#include <cmath>
#include <algorithm>
#include <chrono>
#include <emscripten/bind.h>
#include <emscripten/val.h>

#include "src/ray_math.h"
#include "src/path_math.h"
#include "src/dist_math.h"
#include "src/ao_math.h"
#include "src/mesh.h"
#include "src/render_metrics.h"
#include "src/texture.h"
#include "src/camera.h"
#include "src/gbuffer.h"
#include "src/denoiser.h"
#include "src/ray_debugger.h"

using namespace RayTracing;
using namespace PathTracing;
using namespace DistributionRayTracing;
using namespace AmbientOcclusion;

bool isSimdEnabled() {
#if defined(__wasm_simd128__)
    return true;
#else
    return false;
#endif
}

namespace {
    inline unsigned char linearToSrgbByte(float linearVal) {
        float clamped = std::max(0.0f, linearVal);
        if (clamped > 1.0f) {
            clamped = 1.0f - std::exp(-clamped);
        }
        float srgb = std::pow(std::min(1.0f, clamped), 1.0f / 2.2f);
        return static_cast<unsigned char>(255.0f * srgb + 0.5f);
    }

    inline void accumulateMetrics(RenderMetrics &dst, const RenderMetrics &src, double elapsedMs, uint32_t totalSpp) {
        dst.spp = totalSpp;
        dst.renderTimeMs += elapsedMs;
        dst.primaryRays += src.primaryRays;
        dst.shadowRays += src.shadowRays;
        dst.secondaryRays += src.secondaryRays;
        dst.intersectionTests += src.intersectionTests;
        dst.aabbTests += src.aabbTests;
        dst.triangleTests += src.triangleTests;
        dst.envLookups += src.envLookups;
        dst.totalRays = dst.primaryRays + dst.shadowRays + dst.secondaryRays;
    }
}

class RayTracer {
private:
    int width;
    int height;
    std::vector<unsigned char> rgbaBuffer;
    std::vector<unsigned char> tileRgbaBuffer;
    RenderMetrics lastMetrics;
    RenderMetrics lastTileMetrics;
    EnvironmentMap envMap;
    std::vector<TextureBuffer> sceneTextures;
    CameraBasis camera;

    void ensureFullBuffer() {
        const size_t needed = static_cast<size_t>(width) * static_cast<size_t>(height) * 4;
        if (rgbaBuffer.size() != needed) {
            rgbaBuffer.resize(needed, 0);
        }
    }

public:
    RayTracer(int w, int h) : width(w), height(h) {}

    void setCamera(Vec3f pos, Vec3f target, Vec3f up) {
        camera.setLookAt(pos, target, up);
    }

    void resetCamera() {
        camera.reset();
    }

    float pickFocusDistance(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes) const
    {
        return pickCameraFocusDistance(camera, normX, normY, width, height, fov, spheres, meshes);
    }

    PickResult pickObject(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights) const
    {
        return GBufferTools::pickSceneObject(camera, normX, normY, width, height, fov, spheres, meshes, lights);
    }

    void setEnvironmentMap(int w, int h, emscripten::val rgbaUint8) {
        if (w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        envMap.texture.setPixels(w, h, std::move(pixels));
        envMap.enabled = true;
    }

    void setEnvironmentParams(bool enabled, float intensity, float rotationDeg) {
        envMap.enabled = enabled && envMap.texture.isValid();
        envMap.intensity = std::max(0.0f, intensity);
        envMap.rotationRad = rotationDeg * (3.14159265359f / 180.0f);
    }

    void clearEnvironmentMap() {
        envMap.enabled = false;
        envMap.texture.clear();
    }

    void uploadTexture(int slotId, int w, int h, emscripten::val rgbaUint8) {
        if (slotId < 0 || slotId > 64 || w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        if (static_cast<size_t>(slotId) >= sceneTextures.size()) {
            sceneTextures.resize(static_cast<size_t>(slotId) + 1);
        }
        sceneTextures[static_cast<size_t>(slotId)].setPixels(w, h, std::move(pixels));
    }

    void renderScene(float fov, Vec3f backg, int current_step, const std::vector<Sphere>& spheres, const std::vector<Light>& lights)
    {
        static const std::vector<Mesh> emptyMeshes;
        renderSceneWithMeshes(fov, backg, current_step, spheres, emptyMeshes, lights);
    }

    void renderSceneWithMeshes(
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        ensureFullBuffer();
        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics metrics;
        metrics.spp = 1;
        metrics.primaryRays = static_cast<uint32_t>(width * height);

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);

        for (int j = 0; j < height; j++) {
            const float y = -(2.f * (j + 0.5f) * invHeight - 1.f) * tanHalfFov;

            for (int i = 0; i < width; i++) {
                const float x = (2.f * (i + 0.5f) * invWidth - 1.f) * tanHalfFov * aspectRatio;

                Vec3f rayOrig, dir;
                camera.generatePrimaryRay(x, y, rayOrig, dir);
                Vec3f pixelColor = cast_ray_step_dispatcher(
                    rayOrig, dir, backg, spheres, meshes, lights, 0, current_step, metrics, envMap, sceneTextures
                );
                size_t rgbaIndex = static_cast<size_t>(i + j * width) * 4;

                rgbaBuffer[rgbaIndex]     = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[0])));
                rgbaBuffer[rgbaIndex + 1] = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[1])));
                rgbaBuffer[rgbaIndex + 2] = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[2])));
                rgbaBuffer[rgbaIndex + 3] = 255;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        metrics.renderTimeMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();
        metrics.totalRays = metrics.primaryRays + metrics.shadowRays + metrics.secondaryRays;
        lastMetrics = metrics;
    }

    void renderTileWithMeshes(
        int x0, int y0, int x1, int y1,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        x0 = std::max(0, std::min(width, x0));
        y0 = std::max(0, std::min(height, y0));
        x1 = std::max(x0, std::min(width, x1));
        y1 = std::max(y0, std::min(height, y1));

        const int tileW = x1 - x0;
        const int tileH = y1 - y0;
        if (tileW <= 0 || tileH <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        tileRgbaBuffer.resize(static_cast<size_t>(tileW) * static_cast<size_t>(tileH) * 4);
        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics metrics;
        metrics.spp = 1;
        metrics.primaryRays = static_cast<uint32_t>(tileW * tileH);

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);

        for (int j = y0; j < y1; j++) {
            const float y = -(2.f * (j + 0.5f) * invHeight - 1.f) * tanHalfFov;
            const int localY = j - y0;

            for (int i = x0; i < x1; i++) {
                const float x = (2.f * (i + 0.5f) * invWidth - 1.f) * tanHalfFov * aspectRatio;

                Vec3f rayOrig, dir;
                camera.generatePrimaryRay(x, y, rayOrig, dir);
                Vec3f pixelColor = cast_ray_step_dispatcher(
                    rayOrig, dir, backg, spheres, meshes, lights, 0, current_step, metrics, envMap, sceneTextures
                );

                const size_t rgbaIndex = static_cast<size_t>((i - x0) + localY * tileW) * 4;
                tileRgbaBuffer[rgbaIndex]     = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[0])));
                tileRgbaBuffer[rgbaIndex + 1] = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[1])));
                tileRgbaBuffer[rgbaIndex + 2] = static_cast<unsigned char>(255.f * std::max(0.f, std::min(1.f, pixelColor[2])));
                tileRgbaBuffer[rgbaIndex + 3] = 255;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        metrics.renderTimeMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();
        metrics.totalRays = metrics.primaryRays + metrics.shadowRays + metrics.secondaryRays;
        lastTileMetrics = metrics;
    }

    uintptr_t getBufferPointer() {
        ensureFullBuffer();
        return reinterpret_cast<uintptr_t>(rgbaBuffer.data());
    }

    uintptr_t getTileBufferPointer() {
        return reinterpret_cast<uintptr_t>(tileRgbaBuffer.data());
    }

    RenderMetrics getLastMetrics() const {
        return lastMetrics;
    }

    RenderMetrics getLastTileMetrics() const {
        return lastTileMetrics;
    }
};

class PathTracer {
private:
    int width;
    int height;
    uint32_t baseSeed;
    uint32_t accumulatedSamples;
    bool useQmc;
    bool useMis;
    std::vector<Vec3f> accumBuffer;
    std::vector<unsigned char> rgbaBuffer;
    std::vector<float> tileLinearBuffer;
    RenderMetrics accumulatedMetrics;
    RenderMetrics lastTileMetrics;
    EnvironmentMap envMap;
    std::vector<TextureBuffer> sceneTextures;
    CameraBasis camera;

    void ensureFullBuffers() {
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        if (accumBuffer.size() != pixelCount) {
            accumBuffer.assign(pixelCount, Vec3f(0.f, 0.f, 0.f));
        }
        if (rgbaBuffer.size() != pixelCount * 4) {
            rgbaBuffer.resize(pixelCount * 4, 0);
        }
    }

public:
    PathTracer(int w, int h)
        : width(w), height(h), baseSeed(42u), accumulatedSamples(0u), useQmc(true), useMis(true) {}

    void setSamplingConfig(bool qmc, bool mis) {
        useQmc = qmc;
        useMis = mis;
    }

    void setCamera(Vec3f pos, Vec3f target, Vec3f up) {
        camera.setLookAt(pos, target, up);
    }

    void resetCamera() {
        camera.reset();
    }

    float pickFocusDistance(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes) const
    {
        return pickCameraFocusDistance(camera, normX, normY, width, height, fov, spheres, meshes);
    }

    PickResult pickObject(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights) const
    {
        return GBufferTools::pickSceneObject(camera, normX, normY, width, height, fov, spheres, meshes, lights);
    }

    void setEnvironmentMap(int w, int h, emscripten::val rgbaUint8) {
        if (w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        envMap.texture.setPixels(w, h, std::move(pixels));
        envMap.enabled = true;
    }

    void setEnvironmentParams(bool enabled, float intensity, float rotationDeg) {
        envMap.enabled = enabled && envMap.texture.isValid();
        envMap.intensity = std::max(0.0f, intensity);
        envMap.rotationRad = rotationDeg * (3.14159265359f / 180.0f);
    }

    void clearEnvironmentMap() {
        envMap.enabled = false;
        envMap.texture.clear();
    }

    void uploadTexture(int slotId, int w, int h, emscripten::val rgbaUint8) {
        if (slotId < 0 || slotId > 64 || w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        if (static_cast<size_t>(slotId) >= sceneTextures.size()) {
            sceneTextures.resize(static_cast<size_t>(slotId) + 1);
        }
        sceneTextures[static_cast<size_t>(slotId)].setPixels(w, h, std::move(pixels));
    }

    void reset() {
        if (!accumBuffer.empty()) {
            std::fill(accumBuffer.begin(), accumBuffer.end(), Vec3f(0.f, 0.f, 0.f));
        }
        accumulatedSamples = 0u;
        accumulatedMetrics = RenderMetrics{};
    }

    void setSeed(uint32_t seed) {
        baseSeed = seed ? seed : 1u;
    }

    uint32_t getAccumulatedSamples() const {
        return accumulatedSamples;
    }

    void renderPass(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Light>& lights)
    {
        static const std::vector<Mesh> emptyMeshes;
        renderPassWithMeshes(samplesPerPass, fov, backg, current_step, spheres, emptyMeshes, lights);
    }

    void renderPassWithMeshes(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) return;
        ensureFullBuffers();

        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(width * height) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);

        const uint32_t startSample = accumulatedSamples;
        const uint32_t nextTotalSamples = accumulatedSamples + passSpp;
        const float invTotalSamples = 1.0f / static_cast<float>(nextTotalSamples);

        for (int j = 0; j < height; j++) {
            for (int i = 0; i < width; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor = accumBuffer[pixelIdx];

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = startSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    RngState rng(hash_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, dir;
                    camera.generatePrimaryRay(x, y, rayOrig, dir);
                    Vec3f sampleColor = trace_path_step_dispatcher(
                        rayOrig, dir, backg, spheres, meshes, lights, current_step, rng, passMetrics, envMap, sceneTextures, useMis
                    );

                    sumColor = sumColor + sampleColor;
                }

                accumBuffer[pixelIdx] = sumColor;

                const Vec3f avgLinear = sumColor * invTotalSamples;
                const size_t rgbaIndex = static_cast<size_t>(pixelIdx) * 4;
                rgbaBuffer[rgbaIndex]     = linearToSrgbByte(avgLinear.x);
                rgbaBuffer[rgbaIndex + 1] = linearToSrgbByte(avgLinear.y);
                rgbaBuffer[rgbaIndex + 2] = linearToSrgbByte(avgLinear.z);
                rgbaBuffer[rgbaIndex + 3] = 255;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        const double elapsedMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();

        accumulatedSamples = nextTotalSamples;
        accumulateMetrics(accumulatedMetrics, passMetrics, elapsedMs, accumulatedSamples);
    }

    void renderTilePassWithMeshes(
        int x0, int y0, int x1, int y1,
        int startSample,
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        x0 = std::max(0, std::min(width, x0));
        y0 = std::max(0, std::min(height, y0));
        x1 = std::max(x0, std::min(width, x1));
        y1 = std::max(y0, std::min(height, y1));

        const int tileW = x1 - x0;
        const int tileH = y1 - y0;
        if (tileW <= 0 || tileH <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        tileLinearBuffer.resize(static_cast<size_t>(tileW) * static_cast<size_t>(tileH) * 3);
        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        const uint32_t baseSample = static_cast<uint32_t>(std::max(0, startSample));
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(tileW * tileH) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);

        for (int j = y0; j < y1; j++) {
            const int localY = j - y0;
            for (int i = x0; i < x1; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor(0.f, 0.f, 0.f);

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = baseSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    RngState rng(hash_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, dir;
                    camera.generatePrimaryRay(x, y, rayOrig, dir);
                    Vec3f sampleColor = trace_path_step_dispatcher(
                        rayOrig, dir, backg, spheres, meshes, lights, current_step, rng, passMetrics, envMap, sceneTextures, useMis
                    );

                    sumColor = sumColor + sampleColor;
                }

                const size_t outIdx = static_cast<size_t>((i - x0) + localY * tileW) * 3;
                tileLinearBuffer[outIdx]     = sumColor.x;
                tileLinearBuffer[outIdx + 1] = sumColor.y;
                tileLinearBuffer[outIdx + 2] = sumColor.z;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        passMetrics.renderTimeMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();
        passMetrics.totalRays = passMetrics.primaryRays + passMetrics.shadowRays + passMetrics.secondaryRays;
        lastTileMetrics = passMetrics;
    }

    uintptr_t getBufferPointer() {
        ensureFullBuffers();
        return reinterpret_cast<uintptr_t>(rgbaBuffer.data());
    }

    uintptr_t getTileLinearPointer() {
        return reinterpret_cast<uintptr_t>(tileLinearBuffer.data());
    }

    RenderMetrics getLastMetrics() const {
        return accumulatedMetrics;
    }

    RenderMetrics getLastTileMetrics() const {
        return lastTileMetrics;
    }
};

class DistributionRayTracer {
private:
    int width;
    int height;
    uint32_t baseSeed;
    uint32_t accumulatedSamples;
    bool useQmc;
    float lensAperture;
    float focalDistance;
    std::vector<Vec3f> accumBuffer;
    std::vector<unsigned char> rgbaBuffer;
    std::vector<float> tileLinearBuffer;
    RenderMetrics accumulatedMetrics;
    RenderMetrics lastTileMetrics;
    EnvironmentMap envMap;
    std::vector<TextureBuffer> sceneTextures;
    CameraBasis camera;

    void ensureFullBuffers() {
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        if (accumBuffer.size() != pixelCount) {
            accumBuffer.assign(pixelCount, Vec3f(0.f, 0.f, 0.f));
        }
        if (rgbaBuffer.size() != pixelCount * 4) {
            rgbaBuffer.resize(pixelCount * 4, 0);
        }
    }

public:
    DistributionRayTracer(int w, int h)
        : width(w), height(h), baseSeed(42u), accumulatedSamples(0u), useQmc(true),
          lensAperture(0.18f), focalDistance(10.0f) {}

    void setQmcEnabled(bool qmc) {
        useQmc = qmc;
    }

    void setCamera(Vec3f pos, Vec3f target, Vec3f up) {
        camera.setLookAt(pos, target, up);
    }

    void resetCamera() {
        camera.reset();
    }

    float pickFocusDistance(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes) const
    {
        return pickCameraFocusDistance(camera, normX, normY, width, height, fov, spheres, meshes);
    }

    PickResult pickObject(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights) const
    {
        return GBufferTools::pickSceneObject(camera, normX, normY, width, height, fov, spheres, meshes, lights);
    }

    void setEnvironmentMap(int w, int h, emscripten::val rgbaUint8) {
        if (w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        envMap.texture.setPixels(w, h, std::move(pixels));
        envMap.enabled = true;
    }

    void setEnvironmentParams(bool enabled, float intensity, float rotationDeg) {
        envMap.enabled = enabled && envMap.texture.isValid();
        envMap.intensity = std::max(0.0f, intensity);
        envMap.rotationRad = rotationDeg * (3.14159265359f / 180.0f);
    }

    void clearEnvironmentMap() {
        envMap.enabled = false;
        envMap.texture.clear();
    }

    void uploadTexture(int slotId, int w, int h, emscripten::val rgbaUint8) {
        if (slotId < 0 || slotId > 64 || w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        if (static_cast<size_t>(slotId) >= sceneTextures.size()) {
            sceneTextures.resize(static_cast<size_t>(slotId) + 1);
        }
        sceneTextures[static_cast<size_t>(slotId)].setPixels(w, h, std::move(pixels));
    }

    void setCameraLens(float aperture, float focusDist) {
        lensAperture = std::max(0.0f, aperture);
        focalDistance = std::max(0.5f, focusDist);
    }

    void reset() {
        if (!accumBuffer.empty()) {
            std::fill(accumBuffer.begin(), accumBuffer.end(), Vec3f(0.f, 0.f, 0.f));
        }
        accumulatedSamples = 0u;
        accumulatedMetrics = RenderMetrics{};
    }

    void setSeed(uint32_t seed) {
        baseSeed = seed ? seed : 1u;
    }

    uint32_t getAccumulatedSamples() const {
        return accumulatedSamples;
    }

    void renderPass(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Light>& lights)
    {
        static const std::vector<Mesh> emptyMeshes;
        renderPassWithMeshes(samplesPerPass, fov, backg, current_step, spheres, emptyMeshes, lights);
    }

    void renderPassWithMeshes(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) return;
        ensureFullBuffers();

        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(width * height) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);
        const bool enableDof = (static_cast<DistributionTraceStep>(current_step) >= DistributionTraceStep::DEPTH_OF_FIELD)
                               && (lensAperture > 1e-5f);

        const uint32_t startSample = accumulatedSamples;
        const uint32_t nextTotalSamples = accumulatedSamples + passSpp;
        const float invTotalSamples = 1.0f / static_cast<float>(nextTotalSamples);

        for (int j = 0; j < height; j++) {
            for (int i = 0; i < width; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor = accumBuffer[pixelIdx];

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = startSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    DistRng rng(hash_pixel_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, rayDir;
                    if (enableDof && globalSampleIdx > 0) {
                        float diskX = 0.f, diskY = 0.f;
                        sample_concentric_disk(rng, diskX, diskY);
                        camera.generateThinLensRay(x, y, diskX, diskY, lensAperture, focalDistance, rayOrig, rayDir);
                    } else {
                        camera.generatePrimaryRay(x, y, rayOrig, rayDir);
                    }

                    Vec3f sampleColor = trace_distribution_ray(
                        rayOrig, rayDir, backg, spheres, meshes, lights,
                        0, current_step, rng, passMetrics, envMap, sceneTextures
                    );

                    sumColor = sumColor + sampleColor;
                }

                accumBuffer[pixelIdx] = sumColor;

                const Vec3f avgLinear = sumColor * invTotalSamples;
                const size_t rgbaIndex = static_cast<size_t>(pixelIdx) * 4;
                rgbaBuffer[rgbaIndex]     = linearToSrgbByte(avgLinear.x);
                rgbaBuffer[rgbaIndex + 1] = linearToSrgbByte(avgLinear.y);
                rgbaBuffer[rgbaIndex + 2] = linearToSrgbByte(avgLinear.z);
                rgbaBuffer[rgbaIndex + 3] = 255;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        const double elapsedMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();

        accumulatedSamples = nextTotalSamples;
        accumulateMetrics(accumulatedMetrics, passMetrics, elapsedMs, accumulatedSamples);
    }

    void renderTilePassWithMeshes(
        int x0, int y0, int x1, int y1,
        int startSample,
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        x0 = std::max(0, std::min(width, x0));
        y0 = std::max(0, std::min(height, y0));
        x1 = std::max(x0, std::min(width, x1));
        y1 = std::max(y0, std::min(height, y1));

        const int tileW = x1 - x0;
        const int tileH = y1 - y0;
        if (tileW <= 0 || tileH <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        tileLinearBuffer.resize(static_cast<size_t>(tileW) * static_cast<size_t>(tileH) * 3);
        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        const uint32_t baseSample = static_cast<uint32_t>(std::max(0, startSample));
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(tileW * tileH) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);
        const bool enableDof = (static_cast<DistributionTraceStep>(current_step) >= DistributionTraceStep::DEPTH_OF_FIELD)
                               && (lensAperture > 1e-5f);

        for (int j = y0; j < y1; j++) {
            const int localY = j - y0;
            for (int i = x0; i < x1; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor(0.f, 0.f, 0.f);

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = baseSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    DistRng rng(hash_pixel_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, rayDir;
                    if (enableDof && globalSampleIdx > 0) {
                        float diskX = 0.f, diskY = 0.f;
                        sample_concentric_disk(rng, diskX, diskY);
                        camera.generateThinLensRay(x, y, diskX, diskY, lensAperture, focalDistance, rayOrig, rayDir);
                    } else {
                        camera.generatePrimaryRay(x, y, rayOrig, rayDir);
                    }

                    Vec3f sampleColor = trace_distribution_ray(
                        rayOrig, rayDir, backg, spheres, meshes, lights,
                        0, current_step, rng, passMetrics, envMap, sceneTextures
                    );

                    sumColor = sumColor + sampleColor;
                }

                const size_t outIdx = static_cast<size_t>((i - x0) + localY * tileW) * 3;
                tileLinearBuffer[outIdx]     = sumColor.x;
                tileLinearBuffer[outIdx + 1] = sumColor.y;
                tileLinearBuffer[outIdx + 2] = sumColor.z;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        passMetrics.renderTimeMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();
        passMetrics.totalRays = passMetrics.primaryRays + passMetrics.shadowRays + passMetrics.secondaryRays;
        lastTileMetrics = passMetrics;
    }

    uintptr_t getBufferPointer() {
        ensureFullBuffers();
        return reinterpret_cast<uintptr_t>(rgbaBuffer.data());
    }

    uintptr_t getTileLinearPointer() {
        return reinterpret_cast<uintptr_t>(tileLinearBuffer.data());
    }

    RenderMetrics getLastMetrics() const {
        return accumulatedMetrics;
    }

    RenderMetrics getLastTileMetrics() const {
        return lastTileMetrics;
    }
};

class AmbientOcclusionTracer {
private:
    int width;
    int height;
    uint32_t baseSeed;
    uint32_t accumulatedSamples;
    bool useQmc;
    AOConfig aoConfig;
    std::vector<Vec3f> accumBuffer;
    std::vector<unsigned char> rgbaBuffer;
    std::vector<float> tileLinearBuffer;
    RenderMetrics accumulatedMetrics;
    RenderMetrics lastTileMetrics;
    EnvironmentMap envMap;
    std::vector<TextureBuffer> sceneTextures;
    CameraBasis camera;

    void ensureFullBuffers() {
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        if (accumBuffer.size() != pixelCount) {
            accumBuffer.assign(pixelCount, Vec3f(0.f, 0.f, 0.f));
        }
        if (rgbaBuffer.size() != pixelCount * 4) {
            rgbaBuffer.resize(pixelCount * 4, 0);
        }
    }

public:
    AmbientOcclusionTracer(int w, int h)
        : width(w), height(h), baseSeed(42u), accumulatedSamples(0u), useQmc(true) {}

    void setQmcEnabled(bool qmc) {
        useQmc = qmc;
    }

    void setCamera(Vec3f pos, Vec3f target, Vec3f up) {
        camera.setLookAt(pos, target, up);
    }

    void resetCamera() {
        camera.reset();
    }

    float pickFocusDistance(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes) const
    {
        return pickCameraFocusDistance(camera, normX, normY, width, height, fov, spheres, meshes);
    }

    PickResult pickObject(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights) const
    {
        return GBufferTools::pickSceneObject(camera, normX, normY, width, height, fov, spheres, meshes, lights);
    }

    void setEnvironmentMap(int w, int h, emscripten::val rgbaUint8) {
        if (w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        envMap.texture.setPixels(w, h, std::move(pixels));
        envMap.enabled = true;
    }

    void setEnvironmentParams(bool enabled, float intensity, float rotationDeg) {
        envMap.enabled = enabled && envMap.texture.isValid();
        envMap.intensity = std::max(0.0f, intensity);
        envMap.rotationRad = rotationDeg * (3.14159265359f / 180.0f);
    }

    void clearEnvironmentMap() {
        envMap.enabled = false;
        envMap.texture.clear();
    }

    void uploadTexture(int slotId, int w, int h, emscripten::val rgbaUint8) {
        if (slotId < 0 || slotId > 64 || w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        if (static_cast<size_t>(slotId) >= sceneTextures.size()) {
            sceneTextures.resize(static_cast<size_t>(slotId) + 1);
        }
        sceneTextures[static_cast<size_t>(slotId)].setPixels(w, h, std::move(pixels));
    }

    void setAOParams(
        float maxDistance,
        int aoRaysPerHit,
        int samplingMode,
        int outputMode,
        bool useAnyHit,
        float falloffPower,
        bool ignoreGlass)
    {
        aoConfig.max_distance = std::max(0.05f, maxDistance);
        aoConfig.ao_rays_per_hit = std::max(1, std::min(64, aoRaysPerHit));
        aoConfig.sampling = (samplingMode == 1)
            ? AOSamplingStrategy::UNIFORM_HEMISPHERE
            : AOSamplingStrategy::COSINE_WEIGHTED;

        if (outputMode == 0) aoConfig.output_mode = AOOutputMode::PURE_AO;
        else if (outputMode == 2) aoConfig.output_mode = AOOutputMode::WHITTED_UNOCCLUDED;
        else aoConfig.output_mode = AOOutputMode::COMPOSITE_WHITTED;

        aoConfig.use_any_hit = useAnyHit;
        aoConfig.falloff_power = std::max(0.0f, falloffPower);
        aoConfig.ignore_glass = ignoreGlass;
    }

    void reset() {
        if (!accumBuffer.empty()) {
            std::fill(accumBuffer.begin(), accumBuffer.end(), Vec3f(0.f, 0.f, 0.f));
        }
        accumulatedSamples = 0u;
        accumulatedMetrics = RenderMetrics{};
    }

    void setSeed(uint32_t seed) {
        baseSeed = seed ? seed : 1u;
    }

    uint32_t getAccumulatedSamples() const {
        return accumulatedSamples;
    }

    void renderPass(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Light>& lights)
    {
        static const std::vector<Mesh> emptyMeshes;
        renderPassWithMeshes(samplesPerPass, fov, backg, current_step, spheres, emptyMeshes, lights);
    }

    void renderPassWithMeshes(
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) return;
        ensureFullBuffers();

        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(width * height) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);
        const size_t maxDepth = static_cast<size_t>(std::max(1, std::min(5, current_step)));

        const uint32_t startSample = accumulatedSamples;
        const uint32_t nextTotalSamples = accumulatedSamples + passSpp;
        const float invTotalSamples = 1.0f / static_cast<float>(nextTotalSamples);

        for (int j = 0; j < height; j++) {
            for (int i = 0; i < width; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor = accumBuffer[pixelIdx];

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = startSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    AoRng rng(AmbientOcclusion::hash_ao_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, rayDir;
                    camera.generatePrimaryRay(x, y, rayOrig, rayDir);
                    Vec3f sampleColor = trace_ao_ray(
                        rayOrig, rayDir, backg, spheres, meshes, lights,
                        0, maxDepth, aoConfig, rng, passMetrics, envMap, sceneTextures
                    );

                    sumColor = sumColor + sampleColor;
                }

                accumBuffer[pixelIdx] = sumColor;

                const Vec3f avgLinear = sumColor * invTotalSamples;
                const size_t rgbaIndex = static_cast<size_t>(pixelIdx) * 4;
                rgbaBuffer[rgbaIndex]     = linearToSrgbByte(avgLinear.x);
                rgbaBuffer[rgbaIndex + 1] = linearToSrgbByte(avgLinear.y);
                rgbaBuffer[rgbaIndex + 2] = linearToSrgbByte(avgLinear.z);
                rgbaBuffer[rgbaIndex + 3] = 255;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        const double elapsedMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();

        accumulatedSamples = nextTotalSamples;
        accumulateMetrics(accumulatedMetrics, passMetrics, elapsedMs, accumulatedSamples);
    }

    void renderTilePassWithMeshes(
        int x0, int y0, int x1, int y1,
        int startSample,
        int samplesPerPass,
        float fov,
        Vec3f backg,
        int current_step,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        if (samplesPerPass <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        x0 = std::max(0, std::min(width, x0));
        y0 = std::max(0, std::min(height, y0));
        x1 = std::max(x0, std::min(width, x1));
        y1 = std::max(y0, std::min(height, y1));

        const int tileW = x1 - x0;
        const int tileH = y1 - y0;
        if (tileW <= 0 || tileH <= 0) {
            lastTileMetrics = RenderMetrics{};
            return;
        }

        tileLinearBuffer.resize(static_cast<size_t>(tileW) * static_cast<size_t>(tileH) * 3);
        auto tStart = std::chrono::high_resolution_clock::now();

        RenderMetrics passMetrics;
        const uint32_t passSpp = static_cast<uint32_t>(samplesPerPass);
        const uint32_t baseSample = static_cast<uint32_t>(std::max(0, startSample));
        passMetrics.spp = passSpp;
        passMetrics.primaryRays = static_cast<uint32_t>(tileW * tileH) * passSpp;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);
        const float invWidth = 1.0f / static_cast<float>(width);
        const float invHeight = 1.0f / static_cast<float>(height);
        const size_t maxDepth = static_cast<size_t>(std::max(1, std::min(5, current_step)));

        for (int j = y0; j < y1; j++) {
            const int localY = j - y0;
            for (int i = x0; i < x1; i++) {
                const uint32_t pixelIdx = static_cast<uint32_t>(i + j * width);
                Vec3f sumColor(0.f, 0.f, 0.f);

                for (uint32_t s = 0; s < passSpp; s++) {
                    const uint32_t globalSampleIdx = baseSample + s;
                    const uint32_t pixelHash = QmcPbr::pcg_hash(pixelIdx ^ (baseSeed * 0x9E3779B9u));
                    AoRng rng(AmbientOcclusion::hash_ao_seed(pixelIdx, globalSampleIdx, baseSeed), useQmc, globalSampleIdx, pixelHash);

                    const float jx = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();
                    const float jy = (globalSampleIdx == 0) ? 0.5f : rng.nextFloat();

                    const float x = (2.f * (i + jx) * invWidth - 1.f) * tanHalfFov * aspectRatio;
                    const float y = -(2.f * (j + jy) * invHeight - 1.f) * tanHalfFov;

                    Vec3f rayOrig, rayDir;
                    camera.generatePrimaryRay(x, y, rayOrig, rayDir);
                    Vec3f sampleColor = trace_ao_ray(
                        rayOrig, rayDir, backg, spheres, meshes, lights,
                        0, maxDepth, aoConfig, rng, passMetrics, envMap, sceneTextures
                    );

                    sumColor = sumColor + sampleColor;
                }

                const size_t outIdx = static_cast<size_t>((i - x0) + localY * tileW) * 3;
                tileLinearBuffer[outIdx]     = sumColor.x;
                tileLinearBuffer[outIdx + 1] = sumColor.y;
                tileLinearBuffer[outIdx + 2] = sumColor.z;
            }
        }

        auto tEnd = std::chrono::high_resolution_clock::now();
        passMetrics.renderTimeMs = std::chrono::duration<double, std::milli>(tEnd - tStart).count();
        passMetrics.totalRays = passMetrics.primaryRays + passMetrics.shadowRays + passMetrics.secondaryRays;
        lastTileMetrics = passMetrics;
    }

    uintptr_t getBufferPointer() {
        ensureFullBuffers();
        return reinterpret_cast<uintptr_t>(rgbaBuffer.data());
    }

    uintptr_t getTileLinearPointer() {
        return reinterpret_cast<uintptr_t>(tileLinearBuffer.data());
    }

    RenderMetrics getLastMetrics() const {
        return accumulatedMetrics;
    }

    RenderMetrics getLastTileMetrics() const {
        return lastTileMetrics;
    }
};

class SceneDiagnostics {
private:
    int width;
    int height;
    CameraBasis camera;
    std::vector<TextureBuffer> sceneTextures;
    std::vector<GBufferPixel> gbuffer;
    std::vector<unsigned char> aovRgbaBuffer;
    std::vector<unsigned char> denoisedRgbaBuffer;
    std::vector<Vec3f> scratchLinear;
    float maxDepth;
    float maxBvhCost;
    bool gbufferValid;

public:
    SceneDiagnostics(int w, int h)
        : width(w), height(h), maxDepth(1.0f), maxBvhCost(1.0f), gbufferValid(false) {}

    void setCamera(Vec3f pos, Vec3f target, Vec3f up) {
        camera.setLookAt(pos, target, up);
    }

    void resetCamera() {
        camera.reset();
    }

    void uploadTexture(int slotId, int w, int h, emscripten::val rgbaUint8) {
        if (slotId < 0 || slotId > 64 || w <= 0 || h <= 0) return;
        std::vector<uint8_t> pixels = emscripten::vecFromJSArray<uint8_t>(rgbaUint8);
        if (pixels.size() < static_cast<size_t>(w) * static_cast<size_t>(h) * 4) return;
        if (static_cast<size_t>(slotId) >= sceneTextures.size()) {
            sceneTextures.resize(static_cast<size_t>(slotId) + 1);
        }
        sceneTextures[static_cast<size_t>(slotId)].setPixels(w, h, std::move(pixels));
    }

    double computeGBuffer(
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights)
    {
        auto tStart = std::chrono::high_resolution_clock::now();
        GBufferTools::computeGBufferPass(
            width, height, camera, fov, spheres, meshes, lights, sceneTextures,
            gbuffer, maxDepth, maxBvhCost
        );
        gbufferValid = true;
        auto tEnd = std::chrono::high_resolution_clock::now();
        return std::chrono::duration<double, std::milli>(tEnd - tStart).count();
    }

    void renderAov(int channel) {
        if (!gbufferValid) return;
        GBufferTools::encodeAovToRgba(
            width, height, static_cast<AovChannel>(channel),
            gbuffer, maxDepth, maxBvhCost, aovRgbaBuffer
        );
    }

    uintptr_t getAovBufferPointer() {
        return reinterpret_cast<uintptr_t>(aovRgbaBuffer.data());
    }

    float getMaxBvhCost() const {
        return maxBvhCost;
    }

    float getMaxDepth() const {
        return maxDepth;
    }

    double denoiseLinear(
        emscripten::val linearRgbFloat32,
        int spp,
        int iterations,
        float sigmaColor,
        float sigmaNormal,
        float sigmaDepth)
    {
        if (!gbufferValid) return 0.0;
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        std::vector<float> raw = emscripten::vecFromJSArray<float>(linearRgbFloat32);
        if (raw.size() < pixelCount * 3) return 0.0;

        auto tStart = std::chrono::high_resolution_clock::now();
        const float invSpp = 1.0f / static_cast<float>(std::max(1, spp));
        scratchLinear.resize(pixelCount);
        for (size_t i = 0; i < pixelCount; i++) {
            scratchLinear[i] = Vec3f(
                raw[i * 3] * invSpp,
                raw[i * 3 + 1] * invSpp,
                raw[i * 3 + 2] * invSpp
            );
        }

        Denoiser::applyATrousWavelet(
            width, height, scratchLinear, gbuffer,
            iterations, sigmaColor, sigmaNormal, sigmaDepth,
            denoisedRgbaBuffer
        );
        auto tEnd = std::chrono::high_resolution_clock::now();
        return std::chrono::duration<double, std::milli>(tEnd - tStart).count();
    }

    double denoiseRgbaFallback(
        emscripten::val srgbRgbaUint8,
        int iterations,
        float sigmaColor,
        float sigmaNormal,
        float sigmaDepth)
    {
        if (!gbufferValid) return 0.0;
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        std::vector<uint8_t> raw = emscripten::vecFromJSArray<uint8_t>(srgbRgbaUint8);
        if (raw.size() < pixelCount * 4) return 0.0;

        auto tStart = std::chrono::high_resolution_clock::now();
        scratchLinear.resize(pixelCount);
        for (size_t i = 0; i < pixelCount; i++) {
            scratchLinear[i] = Vec3f(
                std::pow(raw[i * 4] * (1.0f / 255.0f), 2.2f),
                std::pow(raw[i * 4 + 1] * (1.0f / 255.0f), 2.2f),
                std::pow(raw[i * 4 + 2] * (1.0f / 255.0f), 2.2f)
            );
        }

        Denoiser::applyATrousWavelet(
            width, height, scratchLinear, gbuffer,
            iterations, sigmaColor, sigmaNormal, sigmaDepth,
            denoisedRgbaBuffer
        );
        auto tEnd = std::chrono::high_resolution_clock::now();
        return std::chrono::duration<double, std::milli>(tEnd - tStart).count();
    }

    uintptr_t getDenoisedBufferPointer() {
        return reinterpret_cast<uintptr_t>(denoisedRgbaBuffer.data());
    }

    PickResult pickObject(
        float normX,
        float normY,
        float fov,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights) const
    {
        return GBufferTools::pickSceneObject(camera, normX, normY, width, height, fov, spheres, meshes, lights);
    }

    std::string debugPixelRay(
        float normX,
        float normY,
        float fov,
        Vec3f backg,
        const std::vector<Sphere>& spheres,
        const std::vector<Mesh>& meshes,
        const std::vector<Light>& lights,
        int maxDepth) const
    {
        return RayDebugger::tracePixelDebugJson(
            camera, normX, normY, width, height, fov, backg,
            spheres, meshes, lights, sceneTextures, maxDepth
        );
    }
};

EMSCRIPTEN_BINDINGS(raytracing_engine) {
    emscripten::function("isSimdEnabled", &isSimdEnabled);

    emscripten::register_vector<float>("VectorFloat");
    emscripten::register_vector<int>("VectorInt");
    emscripten::register_vector<Sphere>("VectorSphere");
    emscripten::register_vector<Mesh>("VectorMesh");
    emscripten::register_vector<Light>("VectorLight");

    emscripten::value_object<PickResult>("PickResult")
        .field("hitType", &PickResult::hitType)
        .field("index", &PickResult::index)
        .field("distance", &PickResult::distance)
        .field("hitPoint", &PickResult::hitPoint);

    emscripten::value_object<RenderMetrics>("RenderMetrics")
        .field("renderTimeMs", &RenderMetrics::renderTimeMs)
        .field("primaryRays", &RenderMetrics::primaryRays)
        .field("shadowRays", &RenderMetrics::shadowRays)
        .field("secondaryRays", &RenderMetrics::secondaryRays)
        .field("totalRays", &RenderMetrics::totalRays)
        .field("intersectionTests", &RenderMetrics::intersectionTests)
        .field("aabbTests", &RenderMetrics::aabbTests)
        .field("triangleTests", &RenderMetrics::triangleTests)
        .field("envLookups", &RenderMetrics::envLookups)
        .field("spp", &RenderMetrics::spp);

    emscripten::class_<Material>("Material")
        .constructor<>()
        .constructor<Vec3f>()
        .constructor<Vec4f, Vec3f, float>()
        .constructor<Vec4f, Vec3f, float, float>()
        .constructor<Vec4f, Vec3f, float, float, Vec3f, float>()
        .property("diffuse_color", &Material::diffuse_color)
        .property("albedo", &Material::albedo)
        .property("specular_exponent", &Material::specular_exponent)
        .property("refractive_index", &Material::refractive_index)
        .property("emission", &Material::emission)
        .property("roughness", &Material::roughness)
        .property("metallic", &Material::metallic)
        .property("texture_type", &Material::texture_type)
        .property("secondary_color", &Material::secondary_color)
        .property("tex_scale", &Material::tex_scale)
        .property("texture_id", &Material::texture_id);

    emscripten::class_<Sphere>("Sphere")
        .constructor<>()
        .constructor<Vec3f, float>()
        .constructor<Vec3f, float, Material>()
        .property("center", &Sphere::center)
        .property("radius", &Sphere::radius)
        .property("material", &Sphere::material);

    emscripten::class_<Mesh>("Mesh")
        .constructor<>()
        .constructor<Material>()
        .function("setGeometry", &Mesh::setGeometry)
        .function("setTransform", &Mesh::setTransform)
        .function("triangleCount", &Mesh::triangleCount)
        .function("bvhNodeCount", &Mesh::bvhNodeCount)
        .property("material", &Mesh::material)
        .property("smoothShading", &Mesh::smoothShading)
        .property("position", &Mesh::position)
        .property("rotation", &Mesh::rotation)
        .property("scale", &Mesh::scale)
        .property("useBVH", &Mesh::useBVH);

    emscripten::class_<Light>("Light")
        .constructor<>()
        .constructor<Vec3f, float>()
        .constructor<Vec3f, float, float>()
        .constructor<Vec3f, float, float, Vec3f>()
        .property("position", &Light::stand)
        .property("intensity", &Light::depth)
        .property("radius", &Light::radius)
        .property("color", &Light::color);

    emscripten::class_<SceneDiagnostics>("SceneDiagnostics")
        .constructor<int, int>()
        .function("setCamera", &SceneDiagnostics::setCamera)
        .function("resetCamera", &SceneDiagnostics::resetCamera)
        .function("uploadTexture", &SceneDiagnostics::uploadTexture)
        .function("computeGBuffer", &SceneDiagnostics::computeGBuffer)
        .function("renderAov", &SceneDiagnostics::renderAov)
        .function("getAovBufferPointer", &SceneDiagnostics::getAovBufferPointer)
        .function("getMaxBvhCost", &SceneDiagnostics::getMaxBvhCost)
        .function("getMaxDepth", &SceneDiagnostics::getMaxDepth)
        .function("denoiseLinear", &SceneDiagnostics::denoiseLinear)
        .function("denoiseRgbaFallback", &SceneDiagnostics::denoiseRgbaFallback)
        .function("getDenoisedBufferPointer", &SceneDiagnostics::getDenoisedBufferPointer)
        .function("pickObject", &SceneDiagnostics::pickObject)
        .function("debugPixelRay", &SceneDiagnostics::debugPixelRay);

    emscripten::class_<RayTracer>("RayTracer")
        .constructor<int, int>()
        .function("setCamera", &RayTracer::setCamera)
        .function("resetCamera", &RayTracer::resetCamera)
        .function("pickFocusDistance", &RayTracer::pickFocusDistance)
        .function("pickObject", &RayTracer::pickObject)
        .function("setEnvironmentMap", &RayTracer::setEnvironmentMap)
        .function("setEnvironmentParams", &RayTracer::setEnvironmentParams)
        .function("clearEnvironmentMap", &RayTracer::clearEnvironmentMap)
        .function("uploadTexture", &RayTracer::uploadTexture)
        .function("renderScene", &RayTracer::renderScene)
        .function("renderSceneWithMeshes", &RayTracer::renderSceneWithMeshes)
        .function("renderTileWithMeshes", &RayTracer::renderTileWithMeshes)
        .function("getBufferPointer", &RayTracer::getBufferPointer)
        .function("getTileBufferPointer", &RayTracer::getTileBufferPointer)
        .function("getLastMetrics", &RayTracer::getLastMetrics)
        .function("getLastTileMetrics", &RayTracer::getLastTileMetrics);

    emscripten::class_<PathTracer>("PathTracer")
        .constructor<int, int>()
        .function("setSamplingConfig", &PathTracer::setSamplingConfig)
        .function("setCamera", &PathTracer::setCamera)
        .function("resetCamera", &PathTracer::resetCamera)
        .function("pickFocusDistance", &PathTracer::pickFocusDistance)
        .function("pickObject", &PathTracer::pickObject)
        .function("setEnvironmentMap", &PathTracer::setEnvironmentMap)
        .function("setEnvironmentParams", &PathTracer::setEnvironmentParams)
        .function("clearEnvironmentMap", &PathTracer::clearEnvironmentMap)
        .function("uploadTexture", &PathTracer::uploadTexture)
        .function("reset", &PathTracer::reset)
        .function("setSeed", &PathTracer::setSeed)
        .function("getAccumulatedSamples", &PathTracer::getAccumulatedSamples)
        .function("renderPass", &PathTracer::renderPass)
        .function("renderPassWithMeshes", &PathTracer::renderPassWithMeshes)
        .function("renderTilePassWithMeshes", &PathTracer::renderTilePassWithMeshes)
        .function("getBufferPointer", &PathTracer::getBufferPointer)
        .function("getTileLinearPointer", &PathTracer::getTileLinearPointer)
        .function("getLastMetrics", &PathTracer::getLastMetrics)
        .function("getLastTileMetrics", &PathTracer::getLastTileMetrics);

    emscripten::class_<DistributionRayTracer>("DistributionRayTracer")
        .constructor<int, int>()
        .function("setQmcEnabled", &DistributionRayTracer::setQmcEnabled)
        .function("setCamera", &DistributionRayTracer::setCamera)
        .function("resetCamera", &DistributionRayTracer::resetCamera)
        .function("pickFocusDistance", &DistributionRayTracer::pickFocusDistance)
        .function("pickObject", &DistributionRayTracer::pickObject)
        .function("setEnvironmentMap", &DistributionRayTracer::setEnvironmentMap)
        .function("setEnvironmentParams", &DistributionRayTracer::setEnvironmentParams)
        .function("clearEnvironmentMap", &DistributionRayTracer::clearEnvironmentMap)
        .function("uploadTexture", &DistributionRayTracer::uploadTexture)
        .function("setCameraLens", &DistributionRayTracer::setCameraLens)
        .function("reset", &DistributionRayTracer::reset)
        .function("setSeed", &DistributionRayTracer::setSeed)
        .function("getAccumulatedSamples", &DistributionRayTracer::getAccumulatedSamples)
        .function("renderPass", &DistributionRayTracer::renderPass)
        .function("renderPassWithMeshes", &DistributionRayTracer::renderPassWithMeshes)
        .function("renderTilePassWithMeshes", &DistributionRayTracer::renderTilePassWithMeshes)
        .function("getBufferPointer", &DistributionRayTracer::getBufferPointer)
        .function("getTileLinearPointer", &DistributionRayTracer::getTileLinearPointer)
        .function("getLastMetrics", &DistributionRayTracer::getLastMetrics)
        .function("getLastTileMetrics", &DistributionRayTracer::getLastTileMetrics);

    emscripten::class_<AmbientOcclusionTracer>("AmbientOcclusionTracer")
        .constructor<int, int>()
        .function("setQmcEnabled", &AmbientOcclusionTracer::setQmcEnabled)
        .function("setCamera", &AmbientOcclusionTracer::setCamera)
        .function("resetCamera", &AmbientOcclusionTracer::resetCamera)
        .function("pickFocusDistance", &AmbientOcclusionTracer::pickFocusDistance)
        .function("pickObject", &AmbientOcclusionTracer::pickObject)
        .function("setEnvironmentMap", &AmbientOcclusionTracer::setEnvironmentMap)
        .function("setEnvironmentParams", &AmbientOcclusionTracer::setEnvironmentParams)
        .function("clearEnvironmentMap", &AmbientOcclusionTracer::clearEnvironmentMap)
        .function("uploadTexture", &AmbientOcclusionTracer::uploadTexture)
        .function("setAOParams", &AmbientOcclusionTracer::setAOParams)
        .function("reset", &AmbientOcclusionTracer::reset)
        .function("setSeed", &AmbientOcclusionTracer::setSeed)
        .function("getAccumulatedSamples", &AmbientOcclusionTracer::getAccumulatedSamples)
        .function("renderPass", &AmbientOcclusionTracer::renderPass)
        .function("renderPassWithMeshes", &AmbientOcclusionTracer::renderPassWithMeshes)
        .function("renderTilePassWithMeshes", &AmbientOcclusionTracer::renderTilePassWithMeshes)
        .function("getBufferPointer", &AmbientOcclusionTracer::getBufferPointer)
        .function("getTileLinearPointer", &AmbientOcclusionTracer::getTileLinearPointer)
        .function("getLastMetrics", &AmbientOcclusionTracer::getLastMetrics)
        .function("getLastTileMetrics", &AmbientOcclusionTracer::getLastTileMetrics);

    emscripten::value_object<Vec3f>("Vec3f")
        .field("x", +[](const Vec3f& v) -> float { return v[0]; }, +[](Vec3f& v, float val) { v[0] = val; })
        .field("y", +[](const Vec3f& v) -> float { return v[1]; }, +[](Vec3f& v, float val) { v[1] = val; })
        .field("z", +[](const Vec3f& v) -> float { return v[2]; }, +[](Vec3f& v, float val) { v[2] = val; });

    emscripten::value_object<Vec4f>("Vec4f")
        .field("x", +[](const Vec4f& v) -> float { return v[0]; }, +[](Vec4f& v, float val) { v[0] = val; })
        .field("y", +[](const Vec4f& v) -> float { return v[1]; }, +[](Vec4f& v, float val) { v[1] = val; })
        .field("z", +[](const Vec4f& v) -> float { return v[2]; }, +[](Vec4f& v, float val) { v[2] = val; })
        .field("w", +[](const Vec4f& v) -> float { return v[3]; }, +[](Vec4f& v, float val) { v[3] = val; });
}
