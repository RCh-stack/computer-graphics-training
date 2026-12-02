#ifndef AO_TRACER_H
#define AO_TRACER_H

#include <vector>
#include <cstdint>
#include "ao_math.h"

class AmbientOcclusionTracer {
public:
    AmbientOcclusionTracer(int width, int height);

    void reset();
    void setSeed(uint32_t seed);
    int getAccumulatedSamples() const { return accumulated_samples; }
    uintptr_t getBufferPointer() const;
    RenderMetrics getLastMetrics() const { return last_metrics; }

    void setAOParams(
        float max_distance,
        int ao_rays_per_hit,
        int sampling_mode,
        int output_mode,
        bool use_any_hit,
        float falloff_power,
        bool ignore_glass
    );

    void setEnvironmentParams(bool enabled, float intensity, float rotation_deg);
    void setEnvironmentMap(int tex_width, int tex_height, uintptr_t rgba_ptr);
    void clearTextures();
    void setTexture(int slot, int tex_width, int tex_height, uintptr_t rgba_ptr);

    void renderPassWithMeshes(
        int samples,
        float fov,
        const Vec3f &bg_color,
        int max_depth,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        const std::vector<Light> &lights
    );

private:
    int width;
    int height;
    int accumulated_samples = 0;
    uint32_t base_seed = 42u;
    double accumulated_time_ms = 0.0;

    AmbientOcclusion::AOConfig config;
    RenderMetrics last_metrics{};
    EnvironmentMap env_map;
    std::vector<TextureBuffer> textures;

    std::vector<Vec3f> accum_buffer;
    std::vector<uint8_t> output_rgba;

    void resolveBuffer();
};

#endif // AO_TRACER_H