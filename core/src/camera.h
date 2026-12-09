#ifndef CAMERA_H
#define CAMERA_H

#include <cmath>
#include <algorithm>
#include <limits>
#include <vector>
#include "geometry.h"
#include "sphere.h"
#include "mesh.h"
#include "render_metrics.h"

struct CameraBasis
{
    Vec3f position;
    Vec3f target;
    Vec3f worldUp;

    Vec3f forward;
    Vec3f right;
    Vec3f up;

    CameraBasis()
        : position(0.f, 0.f, 0.f),
          target(0.f, 0.f, -1.f),
          worldUp(0.f, 1.f, 0.f),
          forward(0.f, 0.f, -1.f),
          right(1.f, 0.f, 0.f),
          up(0.f, 1.f, 0.f) {}

    void reset()
    {
        setLookAt(Vec3f(0.f, 0.f, 0.f), Vec3f(0.f, 0.f, -1.f), Vec3f(0.f, 1.f, 0.f));
    }

    void setLookAt(const Vec3f &pos, const Vec3f &tgt, const Vec3f &upHint)
    {
        position = pos;
        target = tgt;
        worldUp = norm2(upHint) > 1e-10f ? upHint : Vec3f(0.f, 1.f, 0.f);

        Vec3f fwd = target - position;
        if (norm2(fwd) < 1e-10f) {
            fwd = Vec3f(0.f, 0.f, -1.f);
        } else {
            fwd.normalize();
        }
        forward = fwd;

        Vec3f refUp = worldUp;
        refUp.normalize();

        Vec3f r = cross(forward, refUp);
        if (norm2(r) < 1e-8f) {
            Vec3f fallback = (std::fabs(forward.y) > 0.9f) ? Vec3f(0.f, 0.f, -1.f) : Vec3f(0.f, 1.f, 0.f);
            r = cross(forward, fallback);
        }
        right = r.normalize();
        up = cross(right, forward).normalize();
    }

    inline void generatePrimaryRay(float planeX, float planeY, Vec3f &outOrig, Vec3f &outDir) const
    {
        outOrig = position;
        outDir = (right * planeX + up * planeY + forward).normalize();
    }

    inline void generateThinLensRay(
        float planeX,
        float planeY,
        float diskX,
        float diskY,
        float aperture,
        float focalDistance,
        Vec3f &outOrig,
        Vec3f &outDir) const
    {
        const Vec3f centerDir = (right * planeX + up * planeY + forward).normalize();
        const float cosTheta = std::max(1e-4f, centerDir * forward);
        const float tFocus = focalDistance / cosTheta;
        const Vec3f focalPoint = position + centerDir * tFocus;

        outOrig = position + right * (diskX * aperture) + up * (diskY * aperture);
        outDir = (focalPoint - outOrig).normalize();
    }
};

inline float pickCameraFocusDistance(
    const CameraBasis &camera,
    float normX,
    float normY,
    int width,
    int height,
    float fov,
    const std::vector<Sphere> &spheres,
    const std::vector<Mesh> &meshes)
{
    if (width <= 0 || height <= 0) return -1.f;

    const float clampedX = std::max(0.f, std::min(1.f, normX));
    const float clampedY = std::max(0.f, std::min(1.f, normY));
    const float tanHalfFov = std::tan(fov * 0.5f);
    const float aspectRatio = static_cast<float>(width) / static_cast<float>(height);

    const float planeX = (2.f * clampedX - 1.f) * tanHalfFov * aspectRatio;
    const float planeY = -(2.f * clampedY - 1.f) * tanHalfFov;

    Vec3f rayOrig, rayDir;
    camera.generatePrimaryRay(planeX, planeY, rayOrig, rayDir);

    float closestDist = std::numeric_limits<float>::max();
    bool hitAny = false;
    RenderMetrics dummyMetrics;

    for (size_t i = 0; i < spheres.size(); i++) {
        float t = 0.f;
        if (spheres[i].rayCrossingTest(rayOrig, rayDir, t) && t > 1e-4f && t < closestDist) {
            closestDist = t;
            hitAny = true;
        }
    }

    for (size_t i = 0; i < meshes.size(); i++) {
        float meshT = 0.f;
        Vec3f meshN;
        if (meshes[i].intersect(rayOrig, rayDir, closestDist, meshT, meshN, dummyMetrics)) {
            closestDist = meshT;
            hitAny = true;
        }
    }

    if (!hitAny) return -1.f;

    const Vec3f hitPoint = rayOrig + rayDir * closestDist;
    const float projDist = (hitPoint - camera.position) * camera.forward;
    return std::max(0.5f, projDist);
}

#endif // CAMERA_H
