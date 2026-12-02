#include <cmath>
#include <algorithm>
#include <limits>
#include "ao_math.h"

namespace AmbientOcclusion
{
    namespace
    {
        constexpr float PI = 3.14159265358979323846f;
        constexpr float TWO_PI = 6.28318530717958647692f;
        constexpr float RAY_EPS = 1e-3f;

        inline float clamp01(float v)
        {
            return std::max(0.0f, std::min(1.0f, v));
        }

        inline Vec3f srgb_to_linear(const Vec3f &c)
        {
            return Vec3f(
                std::pow(std::max(0.f, c.x), 2.2f),
                std::pow(std::max(0.f, c.y), 2.2f),
                std::pow(std::max(0.f, c.z), 2.2f)
            );
        }

        inline bool is_transmissive_glass(const Material &material)
        {
            return material.refractive_index > 1.01f && material.albedo[3] > 0.15f;
        }

        inline Vec3f reflect_vec(const Vec3f &I, const Vec3f &N)
        {
            return I - N * (2.f * (I * N));
        }

        inline Vec3f refract_vec(const Vec3f &I, const Vec3f &N, float refractive_index, bool &out_tir)
        {
            float cosi = -std::max(-1.f, std::min(1.f, I * N));
            float etai = 1.f;
            float etat = std::max(1.001f, refractive_index);
            Vec3f n = N;

            if (cosi < 0.f)
            {
                cosi = -cosi;
                std::swap(etai, etat);
                n = -N;
            }

            const float eta = etai / etat;
            const float k = 1.f - eta * eta * (1.f - cosi * cosi);
            if (k < 0.f)
            {
                out_tir = true;
                return Vec3f(0.f, 0.f, 0.f);
            }

            out_tir = false;
            return I * eta + n * (eta * cosi - std::sqrt(k));
        }

        inline void build_onb(const Vec3f &N, Vec3f &tangent, Vec3f &bitangent)
        {
            const float sign = std::copysign(1.0f, N.z);
            const float a = -1.0f / (sign + N.z);
            const float b = N.x * N.y * a;
            tangent = Vec3f(1.0f + sign * N.x * N.x * a, sign * b, -sign * N.x);
            bitangent = Vec3f(b, sign + N.y * N.y * a, -N.y);
        }

        inline Vec3f sample_cosine_hemisphere(AoRng &rng, const Vec3f &N)
        {
            const float u1 = rng.nextFloat();
            const float u2 = rng.nextFloat();

            const float r = std::sqrt(u1);
            const float phi = TWO_PI * u2;
            const float x = r * std::cos(phi);
            const float y = r * std::sin(phi);
            const float z = std::sqrt(std::max(0.0f, 1.0f - u1));

            Vec3f T, B;
            build_onb(N, T, B);
            return (T * x + B * y + N * z).normalize();
        }

        inline Vec3f sample_uniform_hemisphere(AoRng &rng, const Vec3f &N)
        {
            const float z = rng.nextFloat();
            const float u2 = rng.nextFloat();

            const float r = std::sqrt(std::max(0.0f, 1.0f - z * z));
            const float phi = TWO_PI * u2;
            const float x = r * std::cos(phi);
            const float y = r * std::sin(phi);

            Vec3f T, B;
            build_onb(N, T, B);
            return (T * x + B * y + N * z).normalize();
        }

        bool scene_occluded_ao(
            const Vec3f &orig,
            const Vec3f &dir,
            float max_dist,
            bool ignore_glass,
            const std::vector<Sphere> &spheres,
            const std::vector<Mesh> &meshes,
            RenderMetrics &metrics)
        {
            for (size_t i = 0; i < spheres.size(); i++)
            {
                if (ignore_glass && is_transmissive_glass(spheres[i].material))
                    continue;

                metrics.intersectionTests += 1.0;
                float dist_i = 0.f;
                if (spheres[i].rayCrossingTest(orig, dir, dist_i) && dist_i > 1e-4f && dist_i < max_dist)
                {
                    return true;
                }
            }

            for (size_t i = 0; i < meshes.size(); i++)
            {
                if (ignore_glass && is_transmissive_glass(meshes[i].material))
                    continue;

                if (meshes[i].occluded(orig, dir, max_dist, metrics))
                {
                    return true;
                }
            }

            return false;
        }

        bool scene_intersect_limited(
            const Vec3f &orig,
            const Vec3f &dir,
            float max_dist,
            const std::vector<Sphere> &spheres,
            const std::vector<Mesh> &meshes,
            float &out_dist,
            Vec3f &hit,
            Vec3f &N,
            Material &material,
            float &hit_u,
            float &hit_v,
            RenderMetrics &metrics)
        {
            float closest_dist = max_dist;
            int closest_sphere = -1;
            bool hit_mesh = false;
            hit_u = 0.f;
            hit_v = 0.f;

            for (size_t i = 0; i < spheres.size(); i++)
            {
                metrics.intersectionTests += 1.0;
                float dist_i = 0.f;
                if (spheres[i].rayCrossingTest(orig, dir, dist_i) && dist_i > 1e-4f && dist_i < closest_dist)
                {
                    closest_dist = dist_i;
                    closest_sphere = static_cast<int>(i);
                }
            }

            if (closest_sphere >= 0)
            {
                hit = orig + dir * closest_dist;
                N = (hit - spheres[closest_sphere].center).normalize();
                material = spheres[closest_sphere].material;
                hit_u = 0.5f + std::atan2(N.z, N.x) * (1.0f / TWO_PI);
                hit_v = 0.5f - std::asin(std::max(-1.0f, std::min(1.0f, N.y))) * (1.0f / PI);
            }

            for (size_t i = 0; i < meshes.size(); i++)
            {
                float mesh_t = 0.f;
                Vec3f mesh_N;
                if (meshes[i].intersect(orig, dir, closest_dist, mesh_t, mesh_N, metrics))
                {
                    closest_dist = mesh_t;
                    hit_mesh = true;
                    hit = orig + dir * mesh_t;
                    N = mesh_N;
                    material = meshes[i].material;

                    const float ax = std::fabs(mesh_N.x), ay = std::fabs(mesh_N.y), az = std::fabs(mesh_N.z);
                    if (ay >= ax && ay >= az) {
                        hit_u = hit.x * 0.25f + 0.5f;
                        hit_v = hit.z * 0.25f + 0.5f;
                    } else if (ax >= ay && ax >= az) {
                        hit_u = hit.z * 0.25f + 0.5f;
                        hit_v = 0.5f - hit.y * 0.25f;
                    } else {
                        hit_u = hit.x * 0.25f + 0.5f;
                        hit_v = 0.5f - hit.y * 0.25f;
                    }
                }
            }

            if (closest_sphere >= 0 || hit_mesh)
            {
                out_dist = closest_dist;
                return true;
            }
            return false;
        }

        Vec3f shade_whitted_direct(
            const Vec3f &point,
            const Vec3f &N,
            const Vec3f &view_dir,
            const Vec3f &linear_diffuse,
            const Material &material,
            const std::vector<Sphere> &spheres,
            const std::vector<Mesh> &meshes,
            const std::vector<Light> &lights,
            RenderMetrics &metrics)
        {
            Vec3f total_direct(0.f, 0.f, 0.f);

            for (size_t i = 0; i < lights.size(); i++)
            {
                const Vec3f to_light = lights[i].stand - point;
                const float dist2 = norm2(to_light);
                if (dist2 <= 1e-8f)
                    continue;

                const float dist = std::sqrt(dist2);
                const Vec3f light_dir = to_light * (1.0f / dist);
                const float ndotl = light_dir * N;

                if (ndotl <= 0.f)
                    continue;

                const Vec3f shadow_orig = point + N * RAY_EPS;
                const float shadow_max_dist = std::max(RAY_EPS, dist - RAY_EPS);
                metrics.shadowRays++;

                if (scene_occluded_ao(shadow_orig, light_dir, shadow_max_dist, false, spheres, meshes, metrics))
                    continue;

                const Vec3f light_rad = srgb_to_linear(lights[i].color) * lights[i].depth;
                const Vec3f diff_term = cwise_mul(linear_diffuse, light_rad) * (ndotl * material.albedo[0]);

                Vec3f spec_term(0.f, 0.f, 0.f);
                const float spec_cos = std::max(0.f, -reflect_vec(-light_dir, N) * view_dir);
                if (spec_cos > 0.f && material.albedo[1] > 1e-4f)
                {
                    const float spec_factor = std::pow(spec_cos, material.specular_exponent) * material.albedo[1];
                    spec_term = light_rad * spec_factor;
                }

                total_direct = total_direct + diff_term + spec_term;
            }

            return total_direct;
        }
    }

    uint32_t hash_ao_seed(uint32_t pixel_idx, uint32_t sample_idx, uint32_t base_seed)
    {
        uint32_t h = pixel_idx * 2246822519u + sample_idx * 3266489917u + base_seed * 668265263u + 374761393u;
        h = (h ^ (h >> 15)) * 2246822519u;
        h = (h ^ (h >> 13)) * 3266489917u;
        h = h ^ (h >> 16);
        return h ? h : 1u;
    }

    float compute_ambient_occlusion(
        const Vec3f &point,
        const Vec3f &N,
        const AOConfig &config,
        const std::vector<Sphere> &spheres,
        const std::vector<Mesh> &meshes,
        AoRng &rng,
        RenderMetrics &metrics)
    {
        const Vec3f ray_orig = point + N * RAY_EPS;
        const int num_rays = std::max(1, config.ao_rays_per_hit);
        const bool need_closest = (!config.use_any_hit) || (config.falloff_power > 0.0f);

        float visibility_sum = 0.0f;

        for (int i = 0; i < num_rays; i++)
        {
            Vec3f dir;
            float weight = 1.0f;

            if (config.sampling == AOSamplingStrategy::COSINE_WEIGHTED)
            {
                dir = sample_cosine_hemisphere(rng, N);
                weight = 1.0f;
            }
            else
            {
                dir = sample_uniform_hemisphere(rng, N);
                weight = 2.0f * std::max(0.0f, dir * N);
            }

            metrics.shadowRays++;

            float visibility = 1.0f;
            if (!need_closest)
            {
                if (scene_occluded_ao(ray_orig, dir, config.max_distance, config.ignore_glass, spheres, meshes, metrics))
                {
                    visibility = 0.0f;
                }
            }
            else
            {
                float hit_dist = 0.0f;
                Vec3f occ_hit, occ_N;
                Material occ_mat;
                float u = 0.f, v = 0.f;

                if (scene_intersect_limited(
                        ray_orig, dir, config.max_distance,
                        spheres, meshes, hit_dist, occ_hit, occ_N, occ_mat, u, v, metrics))
                {
                    if (config.ignore_glass && is_transmissive_glass(occ_mat))
                    {
                        visibility = 1.0f;
                    }
                    else if (config.falloff_power > 0.0f)
                    {
                        const float norm_t = clamp01(hit_dist / config.max_distance);
                        visibility = std::pow(norm_t, config.falloff_power);
                    }
                    else
                    {
                        visibility = 0.0f;
                    }
                }
            }

            visibility_sum += visibility * weight;
        }

        return clamp01(visibility_sum / static_cast<float>(num_rays));
    }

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
        const std::vector<TextureBuffer> &textures)
    {
        const Vec3f linear_bg = srgb_to_linear(backg);

        float hit_dist = 0.f;
        Vec3f point, N;
        Material material;
        float hit_u = 0.f, hit_v = 0.f;

        if (depth > max_depth || !scene_intersect_limited(
                orig, dir, 1000.f, spheres, meshes, hit_dist, point, N, material, hit_u, hit_v, metrics))
        {
            return envMap.sample(dir, linear_bg, true, metrics);
        }

        const Vec3f face_N = (dir * N < 0.f) ? N : -N;

        float ao_factor = 1.0f;
        if (config.output_mode != AOOutputMode::WHITTED_UNOCCLUDED)
        {
            if (!is_transmissive_glass(material) || config.output_mode == AOOutputMode::PURE_AO)
            {
                ao_factor = compute_ambient_occlusion(point, face_N, config, spheres, meshes, rng, metrics);
            }
        }

        if (config.output_mode == AOOutputMode::PURE_AO)
        {
            return Vec3f(ao_factor, ao_factor, ao_factor);
        }

        Vec3f surface_col = TextureSampling::resolveSurfaceColor(material, point, hit_u, hit_v, textures, true);
        const Vec3f linear_diffuse = (material.texture_type == TEX_IMAGE) ? surface_col : srgb_to_linear(surface_col);
        const Vec3f linear_emission = srgb_to_linear(material.emission);

        Vec3f reflect_color(0.f, 0.f, 0.f);
        if (material.albedo[2] > 1e-4f && depth < max_depth)
        {
            metrics.secondaryRays++;
            const Vec3f reflect_dir = reflect_vec(dir, N).normalize();
            const Vec3f reflect_orig = (reflect_dir * N < 0.f) ? (point - N * RAY_EPS) : (point + N * RAY_EPS);
            reflect_color = trace_ao_ray(
                reflect_orig, reflect_dir, backg, spheres, meshes, lights,
                depth + 1, max_depth, config, rng, metrics, envMap, textures
            );
        }

        Vec3f refract_color(0.f, 0.f, 0.f);
        if (material.albedo[3] > 1e-4f && depth < max_depth)
        {
            bool tir = false;
            Vec3f raw_refract = refract_vec(dir, N, material.refractive_index, tir);
            metrics.secondaryRays++;

            if (tir)
            {
                const Vec3f tir_dir = reflect_vec(dir, N).normalize();
                const Vec3f tir_orig = (tir_dir * N < 0.f) ? (point - N * RAY_EPS) : (point + N * RAY_EPS);
                refract_color = trace_ao_ray(
                    tir_orig, tir_dir, backg, spheres, meshes, lights,
                    depth + 1, max_depth, config, rng, metrics, envMap, textures
                );
            }
            else if (norm2(raw_refract) > 1e-6f)
            {
                const Vec3f refract_dir = raw_refract.normalize();
                const Vec3f refract_orig = (refract_dir * N < 0.f) ? (point - N * RAY_EPS) : (point + N * RAY_EPS);
                refract_color = trace_ao_ray(
                    refract_orig, refract_dir, backg, spheres, meshes, lights,
                    depth + 1, max_depth, config, rng, metrics, envMap, textures
                );
            }
        }

        const Vec3f direct_color = shade_whitted_direct(
            point, face_N, dir, linear_diffuse, material, spheres, meshes, lights, metrics
        );

        const Vec3f ambient_env = (envMap.enabled && envMap.texture.isValid()) 
            ? envMap.sample(face_N, linear_bg, true, metrics) * 0.35f 
            : Vec3f(0.18f, 0.18f, 0.20f);

        const Vec3f ambient_term = cwise_mul(linear_diffuse, ambient_env) * (material.albedo[0] * ao_factor);

        return linear_emission
             + ambient_term
             + direct_color
             + reflect_color * material.albedo[2]
             + refract_color * material.albedo[3];
    }
}