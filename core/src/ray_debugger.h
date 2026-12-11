#ifndef RAY_DEBUGGER_H
#define RAY_DEBUGGER_H

#include <cmath>
#include <cstdint>
#include <sstream>
#include <iomanip>
#include <string>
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
#include "ray_math.h"

namespace RayDebugger
{
    constexpr float PI = 3.14159265358979323846f;
    constexpr float RAD2DEG = 180.0f / PI;

    struct ShadowRayLog
    {
        int lightIndex = 0;
        float distance = 0.0f;
        bool occluded = false;
        float nDotL = 0.0f;
        Vec3f diffuse{0.f, 0.f, 0.f};
        Vec3f specular{0.f, 0.f, 0.f};
    };

    struct RaySegmentLog
    {
        int id = 0;
        int parentId = -1;
        int depth = 0;
        std::string rayType = "primary";
        Vec3f origin{0.f, 0.f, 0.f};
        Vec3f dir{0.f, 0.f, -1.f};

        std::string hitType = "none"; // "none", "sphere", "mesh"
        int objectIndex = -1;
        float distance = -1.0f;
        Vec3f hitPoint{0.f, 0.f, 0.f};
        Vec3f normal{0.f, 0.f, 0.f};

        uint32_t aabbTests = 0;
        uint32_t triangleTests = 0;
        uint32_t sphereTests = 0;

        float incidenceDeg = 0.0f;
        float reflectionDeg = 0.0f;
        float refractionDeg = -1.0f;
        bool tir = false;
        float fresnelKr = 0.0f;
        float ior = 1.0f;
        float roughness = 1.0f;
        float metallic = 0.0f;

        Vec3f albedo{0.f, 0.f, 0.f};
        Vec3f emission{0.f, 0.f, 0.f};
        Vec3f diffuseTotal{0.f, 0.f, 0.f};
        Vec3f specularTotal{0.f, 0.f, 0.f};
        Vec3f reflectContrib{0.f, 0.f, 0.f};
        Vec3f refractContrib{0.f, 0.f, 0.f};
        Vec3f segmentColor{0.f, 0.f, 0.f};

        std::vector<ShadowRayLog> shadowRays;
    };

    struct DebugSummary
    {
        int pixelX = 0;
        int pixelY = 0;
        Vec3f finalColor{0.f, 0.f, 0.f};
        uint32_t totalAabbTests = 0;
        uint32_t totalTriangleTests = 0;
        uint32_t totalSphereTests = 0;
        uint32_t totalShadowRays = 0;
        int maxDepthReached = 0;
        std::vector<RaySegmentLog> segments;
    };

    inline float computeFresnelSchlick(float cosTheta, float ior, float metallic)
    {
        float f0 = (1.0f - ior) / (1.0f + ior);
        f0 = f0 * f0;
        if (metallic > 0.0f) {
            f0 = f0 * (1.0f - metallic) + 0.85f * metallic;
        }
        const float c = std::max(0.0f, std::min(1.0f, 1.0f - std::fabs(cosTheta)));
        const float c5 = c * c * c * c * c;
        return std::max(0.0f, std::min(1.0f, f0 + (1.0f - f0) * c5));
    }

    inline Vec3f traceDebugRecursive(
        const Vec3f &orig,
        const Vec3f &dir,
        const Vec3f &backg,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights,
        const std::vector<TextureBuffer> &textures,
        int depth,
        int maxDepth,
        int parentId,
        const std::string &rayType,
        DebugSummary &summary)
    {
        if (depth > maxDepth || summary.segments.size() >= 18) {
            return backg;
        }

        const int segIndex = static_cast<int>(summary.segments.size());
        summary.segments.emplace_back();
        summary.segments[segIndex].id = segIndex;
        summary.segments[segIndex].parentId = parentId;
        summary.segments[segIndex].depth = depth;
        summary.segments[segIndex].rayType = rayType;
        summary.segments[segIndex].origin = orig;
        summary.segments[segIndex].dir = dir;
        if (depth > summary.maxDepthReached) {
            summary.maxDepthReached = depth;
        }

        RenderMetrics segMetrics;
        float closest = std::numeric_limits<float>::max();
        int hitKind = 0; // 0 = none, 1 = sphere, 2 = mesh
        int hitIdx = -1;
        Vec3f hitN(0.f, 1.f, 0.f);
        Material hitMat;
        float hitU = 0.f, hitV = 0.f;

        for (size_t i = 0; i < spheres.size(); i++) {
            segMetrics.intersectionTests++;
            float t = 0.f;
            if (spheres[i].rayCrossingTest(orig, dir, t) && t > 1e-4f && t < closest) {
                closest = t;
                hitKind = 1;
                hitIdx = static_cast<int>(i);
                Vec3f p = orig + dir * t;
                hitN = (p - spheres[i].center).normalize();
                hitMat = spheres[i].material;
                hitU = 0.5f + std::atan2(hitN.z, hitN.x) / (2.0f * PI);
                hitV = 0.5f - std::asin(std::max(-1.0f, std::min(1.0f, hitN.y))) / PI;
            }
        }

        for (size_t i = 0; i < meshes.size(); i++) {
            float meshT = 0.f;
            Vec3f meshN;
            if (meshes[i].intersect(orig, dir, closest, meshT, meshN, segMetrics)) {
                closest = meshT;
                hitKind = 2;
                hitIdx = static_cast<int>(i);
                hitN = meshN;
                hitMat = meshes[i].material;
                Vec3f p = orig + dir * meshT;
                hitU = p.x * 0.25f;
                hitV = p.z * 0.25f;
            }
        }

        summary.segments[segIndex].aabbTests = segMetrics.aabbTests;
        summary.segments[segIndex].triangleTests = segMetrics.triangleTests;
        summary.segments[segIndex].sphereTests = static_cast<uint32_t>(spheres.size());
        summary.totalAabbTests += segMetrics.aabbTests;
        summary.totalTriangleTests += segMetrics.triangleTests;
        summary.totalSphereTests += static_cast<uint32_t>(spheres.size());

        if (hitKind == 0) {
            summary.segments[segIndex].hitType = "none";
            summary.segments[segIndex].segmentColor = backg;
            return backg;
        }

        const Vec3f hitPoint = orig + dir * closest;
        const Vec3f surfaceColor = TextureSampling::resolveSurfaceColor(hitMat, hitPoint, hitU, hitV, textures, false);

        // Ensure front-facing normal for angle & shading calculations
        const bool entering = (dir * hitN) < 0.0f;
        const Vec3f ffN = entering ? hitN : (hitN * -1.0f);
        const float cosThetaI = std::max(0.0f, std::min(1.0f, -(dir * ffN)));
        const float incidenceDeg = std::acos(cosThetaI) * RAD2DEG;

        // Reflection & Refraction angles (Snell's Law)
        const float etaI = entering ? 1.0f : std::max(1.0f, hitMat.refractive_index);
        const float etaT = entering ? std::max(1.0f, hitMat.refractive_index) : 1.0f;
        const float etaRatio = etaI / etaT;
        const float sinThetaI = std::sqrt(std::max(0.0f, 1.0f - cosThetaI * cosThetaI));
        const float sinThetaT = etaRatio * sinThetaI;
        bool isTir = false;
        float refractionDeg = -1.0f;
        if (hitMat.albedo[3] > 0.01f || hitMat.refractive_index > 1.01f) {
            if (sinThetaT >= 1.0f) {
                isTir = true;
            } else {
                refractionDeg = std::asin(std::max(0.0f, std::min(1.0f, sinThetaT))) * RAD2DEG;
            }
        }

        const float fresnelKr = computeFresnelSchlick(cosThetaI, hitMat.refractive_index, hitMat.metallic);

        // Direct lighting & shadow rays
        Vec3f diffuseSum(0.f, 0.f, 0.f);
        Vec3f specularSum(0.f, 0.f, 0.f);
        std::vector<ShadowRayLog> shadowLogs;

        const Vec3f shadowOrig = hitPoint + ffN * 1e-3f;
        for (size_t li = 0; li < lights.size(); li++) {
            Vec3f toLight = lights[li].stand - hitPoint;
            const float lightDist = toLight.norm();
            if (lightDist < 1e-5f) continue;
            Vec3f lightDir = toLight * (1.0f / lightDist);

            RenderMetrics shadowM;
            const bool occluded = RayTracing::scene_occluded(shadowOrig, lightDir, lightDist, spheres, meshes, shadowM);
            summary.totalAabbTests += shadowM.aabbTests;
            summary.totalTriangleTests += shadowM.triangleTests;
            summary.totalShadowRays++;

            ShadowRayLog slog;
            slog.lightIndex = static_cast<int>(li);
            slog.distance = lightDist;
            slog.occluded = occluded;
            slog.nDotL = std::max(0.0f, lightDir * ffN);

            if (!occluded && slog.nDotL > 0.0f) {
                const Vec3f lightCol = lights[li].color * lights[li].depth;
                const float diffW = hitMat.albedo[0] * (1.0f - 0.85f * hitMat.metallic);
                slog.diffuse = Vec3f(
                    surfaceColor.x * lightCol.x * slog.nDotL * diffW,
                    surfaceColor.y * lightCol.y * slog.nDotL * diffW,
                    surfaceColor.z * lightCol.z * slog.nDotL * diffW
                );
                Vec3f reflL = RayTracing::reflect(lightDir * -1.0f, ffN).normalize();
                const float specBase = std::max(0.0f, -(reflL * dir));
                const float specPow = std::pow(specBase, std::max(1.0f, hitMat.specular_exponent)) * hitMat.albedo[1];
                Vec3f specTint = hitMat.metallic > 0.0f
                    ? (Vec3f(1.f, 1.f, 1.f) * (1.0f - hitMat.metallic) + surfaceColor * hitMat.metallic)
                    : Vec3f(1.f, 1.f, 1.f);
                slog.specular = Vec3f(
                    specTint.x * lightCol.x * specPow,
                    specTint.y * lightCol.y * specPow,
                    specTint.z * lightCol.z * specPow
                );

                diffuseSum = diffuseSum + slog.diffuse;
                specularSum = specularSum + slog.specular;
            }
            shadowLogs.push_back(slog);
        }

        // Write pre-recursion fields before vector might reallocate on child push_back
        {
            RaySegmentLog &seg = summary.segments[segIndex];
            seg.hitType = (hitKind == 1) ? "sphere" : "mesh";
            seg.objectIndex = hitIdx;
            seg.distance = closest;
            seg.hitPoint = hitPoint;
            seg.normal = ffN;
            seg.incidenceDeg = incidenceDeg;
            seg.reflectionDeg = incidenceDeg;
            seg.refractionDeg = refractionDeg;
            seg.tir = isTir;
            seg.fresnelKr = fresnelKr;
            seg.ior = hitMat.refractive_index;
            seg.roughness = hitMat.roughness;
            seg.metallic = hitMat.metallic;
            seg.albedo = surfaceColor;
            seg.emission = hitMat.emission;
            seg.diffuseTotal = diffuseSum;
            seg.specularTotal = specularSum;
            seg.shadowRays = std::move(shadowLogs);
        }

        Vec3f reflectContrib(0.f, 0.f, 0.f);
        Vec3f refractContrib(0.f, 0.f, 0.f);

        const float reflWeight = std::max(hitMat.albedo[2], hitMat.metallic * 0.7f);
        if (depth < maxDepth && reflWeight > 0.01f) {
            Vec3f rDir = RayTracing::reflect(dir, ffN).normalize();
            Vec3f rOrig = hitPoint + ffN * 1e-3f;
            Vec3f rCol = traceDebugRecursive(
                rOrig, rDir, backg, spheres, meshes, lights, textures,
                depth + 1, maxDepth, segIndex, "reflection", summary
            );
            Vec3f tint = hitMat.metallic > 0.0f
                ? (Vec3f(1.f, 1.f, 1.f) * (1.0f - hitMat.metallic) + surfaceColor * hitMat.metallic)
                : Vec3f(1.f, 1.f, 1.f);
            reflectContrib = Vec3f(rCol.x * tint.x * reflWeight, rCol.y * tint.y * reflWeight, rCol.z * tint.z * reflWeight);
        }

        const float refrWeight = hitMat.albedo[3];
        if (depth < maxDepth && refrWeight > 0.01f && !isTir) {
            Vec3f tDir = RayTracing::refract(dir, hitN, hitMat.refractive_index).normalize();
            if (tDir.norm() > 0.1f) {
                Vec3f tOrig = (tDir * hitN < 0.0f) ? (hitPoint - hitN * 1e-3f) : (hitPoint + hitN * 1e-3f);
                Vec3f tCol = traceDebugRecursive(
                    tOrig, tDir, backg, spheres, meshes, lights, textures,
                    depth + 1, maxDepth, segIndex, "refraction", summary
                );
                refractContrib = tCol * refrWeight;
            }
        }

        Vec3f totalCol = hitMat.emission + diffuseSum + specularSum + reflectContrib + refractContrib;
        summary.segments[segIndex].reflectContrib = reflectContrib;
        summary.segments[segIndex].refractContrib = refractContrib;
        summary.segments[segIndex].segmentColor = totalCol;
        return totalCol;
    }

    inline void writeVec3Json(std::ostringstream &os, const Vec3f &v)
    {
        os << "{\"x\":" << v.x << ",\"y\":" << v.y << ",\"z\":" << v.z << "}";
    }

    inline void writeColorJson(std::ostringstream &os, const Vec3f &c)
    {
        os << "{\"r\":" << c.x << ",\"g\":" << c.y << ",\"b\":" << c.z << "}";
    }

    inline std::string tracePixelDebugJson(
        const CameraBasis &camera,
        float normX,
        float normY,
        int width,
        int height,
        float fov,
        const Vec3f &backg,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights,
        const std::vector<TextureBuffer> &textures,
        int maxDepth = 4)
    {
        DebugSummary summary;
        const float cx = std::max(0.0f, std::min(1.0f, normX));
        const float cy = std::max(0.0f, std::min(1.0f, normY));
        summary.pixelX = std::max(0, std::min(width - 1, static_cast<int>(cx * width)));
        summary.pixelY = std::max(0, std::min(height - 1, static_cast<int>(cy * height)));

        const float tanHalfFov = std::tan(fov * 0.5f);
        const float aspect = static_cast<float>(width) / static_cast<float>(std::max(1, height));
        const float planeX = (2.f * cx - 1.f) * tanHalfFov * aspect;
        const float planeY = -(2.f * cy - 1.f) * tanHalfFov;

        Vec3f rayOrig, rayDir;
        camera.generatePrimaryRay(planeX, planeY, rayOrig, rayDir);

        const int clampedDepth = std::max(0, std::min(6, maxDepth));
        summary.finalColor = traceDebugRecursive(
            rayOrig, rayDir, backg, spheres, meshes, lights, textures,
            0, clampedDepth, -1, "primary", summary
        );

        std::ostringstream os;
        os << std::fixed << std::setprecision(4);
        os << "{";
        os << "\"pixelX\":" << summary.pixelX << ",";
        os << "\"pixelY\":" << summary.pixelY << ",";
        os << "\"finalColor\":"; writeColorJson(os, summary.finalColor); os << ",";
        os << "\"totalAabbTests\":" << summary.totalAabbTests << ",";
        os << "\"totalTriangleTests\":" << summary.totalTriangleTests << ",";
        os << "\"totalSphereTests\":" << summary.totalSphereTests << ",";
        os << "\"totalShadowRays\":" << summary.totalShadowRays << ",";
        os << "\"maxDepthReached\":" << summary.maxDepthReached << ",";
        os << "\"segments\":[";

        for (size_t i = 0; i < summary.segments.size(); i++) {
            const RaySegmentLog &s = summary.segments[i];
            if (i > 0) os << ",";
            os << "{";
            os << "\"id\":" << s.id << ",";
            os << "\"parentId\":" << s.parentId << ",";
            os << "\"depth\":" << s.depth << ",";
            os << "\"rayType\":\"" << s.rayType << "\",";
            os << "\"origin\":"; writeVec3Json(os, s.origin); os << ",";
            os << "\"dir\":"; writeVec3Json(os, s.dir); os << ",";
            os << "\"hitType\":\"" << s.hitType << "\",";
            os << "\"objectIndex\":" << s.objectIndex << ",";
            os << "\"distance\":" << s.distance << ",";
            os << "\"hitPoint\":"; writeVec3Json(os, s.hitPoint); os << ",";
            os << "\"normal\":"; writeVec3Json(os, s.normal); os << ",";
            os << "\"aabbTests\":" << s.aabbTests << ",";
            os << "\"triangleTests\":" << s.triangleTests << ",";
            os << "\"sphereTests\":" << s.sphereTests << ",";
            os << "\"incidenceDeg\":" << s.incidenceDeg << ",";
            os << "\"reflectionDeg\":" << s.reflectionDeg << ",";
            os << "\"refractionDeg\":" << s.refractionDeg << ",";
            os << "\"tir\":" << (s.tir ? "true" : "false") << ",";
            os << "\"fresnelKr\":" << s.fresnelKr << ",";
            os << "\"ior\":" << s.ior << ",";
            os << "\"roughness\":" << s.roughness << ",";
            os << "\"metallic\":" << s.metallic << ",";
            os << "\"albedo\":"; writeColorJson(os, s.albedo); os << ",";
            os << "\"emission\":"; writeColorJson(os, s.emission); os << ",";
            os << "\"diffuse\":"; writeColorJson(os, s.diffuseTotal); os << ",";
            os << "\"specular\":"; writeColorJson(os, s.specularTotal); os << ",";
            os << "\"reflectContrib\":"; writeColorJson(os, s.reflectContrib); os << ",";
            os << "\"refractContrib\":"; writeColorJson(os, s.refractContrib); os << ",";
            os << "\"segmentColor\":"; writeColorJson(os, s.segmentColor); os << ",";
            os << "\"shadowRays\":[";
            for (size_t j = 0; j < s.shadowRays.size(); j++) {
                const ShadowRayLog &sh = s.shadowRays[j];
                if (j > 0) os << ",";
                os << "{";
                os << "\"lightIndex\":" << sh.lightIndex << ",";
                os << "\"distance\":" << sh.distance << ",";
                os << "\"occluded\":" << (sh.occluded ? "true" : "false") << ",";
                os << "\"nDotL\":" << sh.nDotL << ",";
                os << "\"diffuse\":"; writeColorJson(os, sh.diffuse); os << ",";
                os << "\"specular\":"; writeColorJson(os, sh.specular);
                os << "}";
            }
            os << "]}";
        }
        os << "]}";
        return os.str();
    }
}

#endif // RAY_DEBUGGER_H
