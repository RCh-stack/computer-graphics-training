#include <cmath>
#include <algorithm>
#include <chrono>
#include <utility>
#include "ao_tracer.h"

AmbientOcclusionTracer::AmbientOcclusionTracer(int width, int height)
    : width(width),
      height(height),
      accum_buffer(static_cast<size_t>(width) * height, Vec3f(0.f, 0.f, 0.f)),
      output_rgba(static_cast<size_t>(width) * height * 4, 0)
{
    reset();
}

void AmbientOcclusionTracer::reset()
{
    accumulated_samples = 0;
    accumulated_time_ms = 0.0;
    last_metrics = RenderMetrics{};
    std::fill(accum_buffer.begin(), accum_buffer.end(), Vec3f(0.f, 0.f, 0.f));
}

void AmbientOcclusionTracer::setSeed(uint32_t seed)
{
    base_seed = seed ? seed : 1u;
}

uintptr_t AmbientOcclusionTracer::getBufferPointer() const
{
    return reinterpret_cast<uintptr_t>(output_rgba.data());
}

void AmbientOcclusionTracer::setAOParams(
    float max_distance,
    int ao_rays_per_hit,
    int sampling_mode,
    int output_mode,
    bool use_any_hit,
    float falloff_power,
    bool ignore_glass)
{
    config.max_distance = std::max(0.05f, max_distance);
    config.ao_rays_per_hit = std::max(1, std::min(64, ao_rays_per_hit));
    config.sampling = (sampling_mode == 1)
        ? AmbientOcclusion::AOSamplingStrategy::UNIFORM_HEMISPHERE
        : AmbientOcclusion::AOSamplingStrategy::COSINE_WEIGHTED;

    if (output_mode == 0) config.output_mode = AmbientOcclusion::AOOutputMode::PURE_AO;
    else if (output_mode == 2) config.output_mode = AmbientOcclusion::AOOutputMode::WHITTED_UNOCCLUDED;
    else config.output_mode = AmbientOcclusion::AOOutputMode::COMPOSITE_WHITTED;

    config.use_any_hit = use_any_hit;
    config.falloff_power = std::max(0.0f, falloff_power);
    config.ignore_glass = ignore_glass;
}

void AmbientOcclusionTracer::setEnvironmentParams(bool enabled, float intensity, float rotation_deg)
{
    constexpr float DEG_TO_RAD = 3.14159265358979323846f / 180.0f;
    env_map.enabled = enabled;
    env_map.intensity = std::max(0.0f, intensity);
    env_map.rotationRad = rotation_deg * DEG_TO_RAD;
}

void AmbientOcclusionTracer::setEnvironmentMap(int tex_width, int tex_height, uintptr_t rgba_ptr)
{
    if (tex_width <= 0 || tex_height <= 0 || rgba_ptr == 0) {
        env_map.texture.clear();
        return;
    }

    const size_t byte_count = static_cast<size_t>(tex_width) * static_cast<size_t>(tex_height) * 4;
    const auto *src = reinterpret_cast<const uint8_t *>(rgba_ptr);
    std::vector<uint8_t> buffer(src, src + byte_count);
    env_map.texture.setPixels(tex_width, tex_height, std::move(buffer));
}

void AmbientOcclusionTracer::clearTextures()
{
    for (auto &tex : textures) {
        tex.clear();
    }
    textures.clear();
}

void AmbientOcclusionTracer::setTexture(int slot, int tex_width, int tex_height, uintptr_t rgba_ptr)
{
    if (slot < 0) return;
    if (static_cast<size_t>(slot) >= textures.size()) {
        textures.resize(static_cast<size_t>(slot) + 1);
    }

    if (tex_width <= 0 || tex_height <= 0 || rgba_ptr == 0) {
        textures[slot].clear();
        return;
    }

    const size_t byte_count = static_cast<size_t>(tex_width) * static_cast<size_t>(tex_height) * 4;
    const auto *src = reinterpret_cast<const uint8_t *>(rgba_ptr);
    std::vector<uint8_t> buffer(src, src + byte_count);
    textures[slot].setPixels(tex_width, tex_height, std::move(buffer));
}

void AmbientOcclusionTracer::renderPassWithMeshes(
    int samples,
    float fov,
    const Vec3f &bg_color,
    int max_depth,
    const std::vector<Sphere> &spheres,
    const std::vector<Mesh> &meshes,
    const std::vector<Light> &lights)
{
    const auto t_start = std::chrono::high_resolution_clock::now();

    const float aspect = static_cast<float>(width) / static_cast<float>(height);
    const float tan_half_fov = std::tan(fov * 0.5f);
    const size_t safe_max_depth = static_cast<size_t>(std::max(0, max_depth));

    for (int s = 0; s < samples; s++)
    {
        const uint32_t sample_idx = static_cast<uint32_t>(accumulated_samples + s);

        for (int y = 0; y < height; y++)
        {
            for (int x = 0; x < width; x++)
            {
                const uint32_t pixel_idx = static_cast<uint32_t>(y * width + x);
                AmbientOcclusion::AoRng rng(
                    AmbientOcclusion::hash_ao_seed(pixel_idx, sample_idx, base_seed)
                );

                const float jx = (sample_idx == 0 && samples == 1) ? 0.5f : rng.nextFloat();
                const float jy = (sample_idx == 0 && samples == 1) ? 0.5f : rng.nextFloat();

                const float ndc_x = (2.0f * (x + jx) / static_cast<float>(width) - 1.0f) * aspect * tan_half_fov;
                const float ndc_y = (1.0f - 2.0f * (y + jy) / static_cast<float>(height)) * tan_half_fov;
                const Vec3f dir = Vec3f(ndc_x, ndc_y, -1.0f).normalize();

                last_metrics.primaryRays++;

                Vec3f col = AmbientOcclusion::trace_ao_ray(
                    Vec3f(0.f, 0.f, 0.f), dir, bg_color,
                    spheres, meshes, lights,
                    0, safe_max_depth, config, rng, last_metrics, env_map, textures
                );

                accum_buffer[pixel_idx] = accum_buffer[pixel_idx] + col;
            }
        }
    }

    accumulated_samples += samples;
    resolveBuffer();

    const auto t_end = std::chrono::high_resolution_clock::now();
    accumulated_time_ms += std::chrono::duration<double, std::milli>(t_end - t_start).count();

    last_metrics.spp = accumulated_samples;
    last_metrics.renderTimeMs = accumulated_time_ms;
    last_metrics.totalRays = last_metrics.primaryRays + last_metrics.shadowRays + last_metrics.secondaryRays;
}

void AmbientOcclusionTracer::resolveBuffer()
{
    const float inv_spp = 1.0f / static_cast<float>(std::max(1, accumulatedSamples));
    const float inv_gamma = 1.0f / 2.2f;
    const size_t count = static_cast<size_t>(width) * height;

    for (size_t i = 0; i < count; i++)
    {
        const Vec3f c = accum_buffer[i] * inv_spp;
        const float r = std::pow(std::max(0.f, std::min(1.f, c.x)), inv_gamma);
        const float g = std::pow(std::max(0.f, std::min(1.f, c.y)), inv_gamma);
        const float b = std::pow(std::max(0.f, std::min(1.f, c.z)), inv_gamma);

        output_rgba[i * 4 + 0] = static_cast<uint8_t>(r * 255.0f + 0.5f);
        output_rgba[i * 4 + 1] = static_cast<uint8_t>(g * 255.0f + 0.5f);
        output_rgba[i * 4 + 2] = static_cast<uint8_t>(b * 255.0f + 0.5f);
        output_rgba[i * 4 + 3] = 255;
    }
}