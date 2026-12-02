#ifndef AO_MATH_H
#define AO_MATH_H

#include <vector>
#include <cstdint>
#include "geometry.h"
#include "material.h"
#include "sphere.h"
#include "mesh.h"
#include "light.h"
#include "render_metrics.h"
#include "texture.h"

namespace AmbientOcclusion
{
    enum class AOSamplingStrategy : int {
        COSINE_WEIGHTED = 0,
        UNIFORM_HEMISPHERE = 1
    };

    enum class AOOutputMode : int {
        PURE_AO = 0,
        COMPOSITE_WHITTED = 1,
        WHITTED_UNOCCLUDED = 2
    };

    struct AOConfig {
        float max_distance = 4.0f;
        int ao_rays_per_hit = 4;
        AOSamplingStrategy sampling = AOSamplingStrategy::COSINE_WEIGHTED;
        AOOutputMode output_mode = AOOutputMode::COMPOSITE_WHITTED;
        bool use_any_hit = true;
        float falloff_power = 0.0f;
        bool ignore_glass = true;
    };

    struct AoRng {
        uint32_t state;

        explicit AoRng(uint32_t seed = 1u) : state(seed ? seed : 1u) {}

        inline uint32_t nextUint() {
            uint32_t x = state;
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            state = x;
            return x;
        }

        inline float nextFloat() {
            return static_cast<float>(nextUint() >> 8) * (1.0f / 16777216.0f);
        }
    };

    uint32_t hash_ao_seed(uint32_t pixel_idx, uint32_t sample_idx, uint32_t base_seed);

    float compute_ambient_occlusion(
        const Vec3f &point,
        const Vec3f &N,
        const AOConfig &config,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        AoRng &rng,
        RenderMetrics &metrics
    );

    Vec3f trace_ao_ray(
        const Vec3f &orig,
        const Vec3f &dir,
        const Vec3f &backg,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights,
        size_t depth,
        size_t max_depth,
        const AOConfig &config,
        AoRng &rng,
        RenderMetrics &metrics,
        const EnvironmentMap &envMap,
        const std::vector<TextureBuffer> &textures
    );
}

#endif // AO_MATH_H