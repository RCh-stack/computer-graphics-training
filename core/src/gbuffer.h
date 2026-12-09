#ifndef GBUFFER_H
#define GBUFFER_H

#include <cmath>
#include <cstdint>
#include <vector>
#include <algorithm>
#include <limits>
#include "geometry.h"
#include "material.h"
#include "sphere.h"
#include "mesh.h"
#include "light.h"
#include "texture.h"
#include "camera.h"
#include "render_metrics.h"

enum class AovChannel : int
{
    BEAUTY = 0,
    BVH_HEATMAP = 1,
    NORMAL = 2,
    DEPTH = 3,
    ALBEDO = 4
};

struct GBufferPixel
{
    Vec3f normal{0.f, 0.f, 0.f};
    float depth = 0.0f;
    Vec3f albedo{0.f, 0.f, 0.f};
    float bvhCost = 0.0f;
    uint8_t hitMask = 0;
};

struct PickResult
{
    int hitType = 0;   // 0 = none, 1 = sphere, 2 = mesh, 3 = light
    int index = -1;
    float distance = -1.0f;
    Vec3f hitPoint{0.f, 0.f, 0.f};
};

namespace GBufferTools
{
    constexpr float PI = 3.14159265358979323846f;

    inline Vec3f thermalColormap(float t)
    {
        const float x = std::max(0.0f, std::min(1.0f, t));
        // Dark indigo -> cyan -> emerald -> yellow -> orange -> hot red/white
        if (x < 0.2f) {
            const float u = x / 0.2f;
            return Vec3f(0.03f * (1.f - u) + 0.05f * u, 0.05f * (1.f - u) + 0.25f * u, 0.16f * (1.f - u) + 0.65f * u);
        } else if (x < 0.45f) {
            const float u = (x - 0.2f) / 0.25f;
            return Vec3f(0.05f * (1.f - u) + 0.10f * u, 0.25f * (1.f - u) + 0.80f * u, 0.65f * (1.f - u) + 0.68f * u);
        } else if (x < 0.72f) {
            const float u = (x - 0.45f) / 0.27f;
            return Vec3f(0.10f * (1.f - u) + 0.98f * u, 0.80f * (1.f - u) + 0.86f * u, 0.68f * (1.f - u) + 0.14f * u);
        } else if (x < 0.90f) {
            const float u = (x - 0.72f) / 0.18f;
            return Vec3f(0.98f, 0.86f * (1.f - u) + 0.22f * u, 0.14f * (1.f - u) + 0.06f * u);
        } else {
            const float u = (x - 0.90f) / 0.10f;
            return Vec3f(1.0f, 0.22f + 0.78f * u, 0.06f + 0.94f * u);
        }
    }

    inline bool intersectRaySphereLight(const Vec3f &orig, const Vec3f &dir, const Vec3f &center, float radius, float &tOut)
    {
        const float r = std::max(0.35f, radius);
        const Vec3f L = center - orig;
        const float tca = L * dir;
        const float d2 = L * L - tca * tca;
        const float r2 = r * r;
        if (d2 > r2) return false;
        const float thc = std::sqrt(r2 - d2);
        float t = tca - thc;
        if (t < 1e-4f) t = tca + thc;
        if (t < 1e-4f) return false;
        tOut = t;
        return true;
    }

    inline PickResult pickSceneObject(
        const CameraBasis &camera,
        float normX,
        float normY,
        int width,
        int height,
        float fov,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights)
    {
        PickResult res;
        if (width <= 0 || height <= 0) return res;

        const float cx = std::max(0.f, std::min(1.f, normX));
        const float cy = std::max(0.f, std::min(1.f, normY));
        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspect = static_cast<float>(width) / static_cast<float>(height);
        const float planeX = (2.f * cx - 1.f) * tanHalfFov * aspect;
        const float planeY = -(2.f * cy - 1.f) * tanHalfFov;

        Vec3f rayOrig, rayDir;
        camera.generatePrimaryRay(planeX, planeY, rayOrig, rayDir);

        float closest = std::numeric_limits<float>::max();
        RenderMetrics dummy;

        for (size_t i = 0; i < spheres.size(); i++) {
            float t = 0.f;
            if (spheres[i].rayCrossingTest(rayOrig, rayDir, t) && t > 1e-4f && t < closest) {
                closest = t;
                res.hitType = 1;
                res.index = static_cast<int>(i);
            }
        }

        for (size_t i = 0; i < meshes.size(); i++) {
            float meshT = 0.f;
            Vec3f meshN;
            if (meshes[i].intersect(rayOrig, rayDir, closest, meshT, meshN, dummy)) {
                closest = meshT;
                res.hitType = 2;
                res.index = static_cast<int>(i);
            }
        }

        for (size_t i = 0; i < lights.size(); i++) {
            float tL = 0.f;
            if (intersectRaySphereLight(rayOrig, rayDir, lights[i].stand, lights[i].radius, tL) && tL < closest) {
                closest = tL;
                res.hitType = 3;
                res.index = static_cast<int>(i);
            }
        }

        if (res.hitType != 0) {
            res.distance = closest;
            res.hitPoint = rayOrig + rayDir * closest;
        }
        return res;
    }

    inline void computeGBufferPass(
        int width,
        int height,
        const CameraBasis &camera,
        float fov,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights,
        const std::vector<TextureBuffer> &textures,
        std::vector<GBufferPixel> &outBuffer,
        float &outMaxDepth,
        float &outMaxBvhCost)
    {
        const size_t count = static_cast<size_t>(width) * static_cast<size_t>(height);
        outBuffer.resize(count);
        outMaxDepth = 1.0f;
        outMaxBvhCost = 1.0f;

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspect = static_cast<float>(width) / static_cast<float>(height);
        const float invW = 1.0f / static_cast<float>(width);
        const float invH = 1.0f / static_cast<float>(height);

        for (int j = 0; j < height; j++) {
            const float y = -(2.f * (j + 0.5f) * invH - 1.f) * tanHalfFov;
            for (int i = 0; i < width; i++) {
                const float x = (2.f * (i + 0.5f) * invW - 1.f) * tanHalfFov * aspect;

                Vec3f rayOrig, dir;
                camera.generatePrimaryRay(x, y, rayOrig, dir);

                RenderMetrics pxMetrics;
                float closest = std::numeric_limits<float>::max();
                int hitSphere = -1;
                int hitLight = -1;
                Vec3f hitPt, hitN;
                Material hitMat;
                float hitU = 0.f, hitV = 0.f;
                bool hitAny = false;

                for (size_t s = 0; s < spheres.size(); s++) {
                    pxMetrics.intersectionTests += 1.0;
                    float t = 0.f;
                    if (spheres[s].rayCrossingTest(rayOrig, dir, t) && t > 1e-4f && t < closest) {
                        closest = t;
                        hitSphere = static_cast<int>(s);
                        hitLight = -1;
                        hitAny = true;
                    }
                }

                for (size_t l = 0; l < lights.size(); l++) {
                    if (lights[l].radius > 1e-4f) {
                        float tL = 0.f;
                        if (intersectRaySphereLight(rayOrig, dir, lights[l].stand, lights[l].radius, tL) && tL < closest) {
                            closest = tL;
                            hitLight = static_cast<int>(l);
                            hitSphere = -1;
                            hitAny = true;
                        }
                    }
                }

                if (hitLight >= 0) {
                    hitPt = rayOrig + dir * closest;
                    hitN = (hitPt - lights[hitLight].stand).normalize();
                    hitMat.diffuse_color = lights[hitLight].color;
                } else if (hitSphere >= 0) {
                    hitPt = rayOrig + dir * closest;
                    hitN = (hitPt - spheres[hitSphere].center).normalize();
                    hitMat = spheres[hitSphere].material;
                    hitU = 0.5f + std::atan2(hitN.z, hitN.x) * (1.0f / (2.0f * PI));
                    hitV = 0.5f - std::asin(std::max(-1.0f, std::min(1.0f, hitN.y))) * (1.0f / PI);
                }

                for (size_t m = 0; m < meshes.size(); m++) {
                    float meshT = 0.f;
                    Vec3f meshN;
                    if (meshes[m].intersect(rayOrig, dir, closest, meshT, meshN, pxMetrics)) {
                        closest = meshT;
                        hitPt = rayOrig + dir * meshT;
                        hitN = meshN;
                        hitMat = meshes[m].material;
                        hitAny = true;
                        hitLight = -1;
                        hitSphere = -1;

                        const float ax = std::fabs(meshN.x), ay = std::fabs(meshN.y), az = std::fabs(meshN.z);
                        if (ay >= ax && ay >= az) {
                            hitU = hitPt.x * 0.25f + 0.5f;
                            hitV = hitPt.z * 0.25f + 0.5f;
                        } else if (ax >= ay && ax >= az) {
                            hitU = hitPt.z * 0.25f + 0.5f;
                            hitV = 0.5f - hitPt.y * 0.25f;
                        } else {
                            hitU = hitPt.x * 0.25f + 0.5f;
                            hitV = 0.5f - hitPt.y * 0.25f;
                        }
                    }
                }

                GBufferPixel px;
                px.bvhCost = static_cast<float>(pxMetrics.aabbTests + pxMetrics.triangleTests * 2.0 + pxMetrics.intersectionTests * 0.15);
                if (px.bvhCost > outMaxBvhCost) outMaxBvhCost = px.bvhCost;

                if (hitAny) {
                    px.hitMask = 1;
                    px.normal = hitN;
                    px.depth = closest;
                    if (closest < 200.f && closest > outMaxDepth) outMaxDepth = closest;
                    px.albedo = (hitLight >= 0)
                        ? lights[hitLight].color
                        : TextureSampling::resolveSurfaceColor(hitMat, hitPt, hitU, hitV, textures, false);
                }

                outBuffer[static_cast<size_t>(i + j * width)] = px;
            }
        }
    }

    inline void encodeAovToRgba(
        int width,
        int height,
        AovChannel channel,
        const std::vector<GBufferPixel> &gbuf,
        float maxDepth,
        float maxBvhCost,
        std::vector<unsigned char> &outRgba)
    {
        const size_t count = static_cast<size_t>(width) * static_cast<size_t>(height);
        outRgba.resize(count * 4);

        const float logMaxCost = std::log2(1.0f + std::max(8.0f, maxBvhCost));
        const float safeMaxDepth = std::max(2.0f, std::min(60.0f, maxDepth));

        for (size_t i = 0; i < count; i++) {
            const GBufferPixel &px = gbuf[i];
            Vec3f c(0.03f, 0.05f, 0.12f);

            if (channel == AovChannel::BVH_HEATMAP) {
                const float normCost = std::log2(1.0f + px.bvhCost) / logMaxCost;
                c = thermalColormap(normCost);
            } else if (channel == AovChannel::NORMAL) {
                if (px.hitMask) {
                    c = Vec3f(px.normal.x * 0.5f + 0.5f, px.normal.y * 0.5f + 0.5f, px.normal.z * 0.5f + 0.5f);
                } else {
                    c = Vec3f(0.08f, 0.09f, 0.14f);
                }
            } else if (channel == AovChannel::DEPTH) {
                if (px.hitMask) {
                    const float dNorm = 1.0f - std::max(0.0f, std::min(1.0f, px.depth / safeMaxDepth));
                    const float curved = std::pow(dNorm, 1.35f);
                    c = Vec3f(curved, curved * 0.96f, std::min(1.0f, curved * 1.08f));
                } else {
                    c = Vec3f(0.0f, 0.0f, 0.0f);
                }
            } else if (channel == AovChannel::ALBEDO) {
                if (px.hitMask) {
                    c = px.albedo;
                } else {
                    c = Vec3f(0.06f, 0.07f, 0.10f);
                }
            }

            const size_t o = i * 4;
            outRgba[o]     = static_cast<unsigned char>(255.0f * std::max(0.0f, std::min(1.0f, c.x)) + 0.5f);
            outRgba[o + 1] = static_cast<unsigned char>(255.0f * std::max(0.0f, std::min(1.0f, c.y)) + 0.5f);
            outRgba[o + 2] = static_cast<unsigned char>(255.0f * std::max(0.0f, std::min(1.0f, c.z)) + 0.5f);
            outRgba[o + 3] = 255;
        }
    }
}

#endif // GBUFFER_H
