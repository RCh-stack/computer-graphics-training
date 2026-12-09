#ifndef QMC_PBR_H
#define QMC_PBR_H

#include <cmath>
#include <cstdint>
#include <algorithm>
#include "geometry.h"

namespace QmcPbr
{
    constexpr float PI = 3.14159265358979323846f;
    constexpr float INV_PI = 1.0f / PI;

    static constexpr uint32_t HALTON_PRIMES[16] = {
        2u, 3u, 5u, 7u, 11u, 13u, 17u, 19u,
        23u, 29u, 31u, 37u, 41u, 43u, 47u, 53u
    };

    inline float radical_inverse(uint32_t index, uint32_t base)
    {
        float f = 1.0f;
        float r = 0.0f;
        const float invBase = 1.0f / static_cast<float>(base);
        while (index > 0u) {
            f *= invBase;
            r += f * static_cast<float>(index % base);
            index /= base;
        }
        return r;
    }

    inline float radical_inverse_base2(uint32_t bits)
    {
        bits = (bits << 16u) | (bits >> 16u);
        bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
        bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
        bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
        bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
        return static_cast<float>(bits) * 2.3283064365386963e-10f;
    }

    inline uint32_t pcg_hash(uint32_t v)
    {
        uint32_t state = v * 747796405u + 2891336453u;
        uint32_t word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
        return (word >> 22u) ^ word;
    }

    // Cranley-Patterson rotated Halton low-discrepancy sample
    inline float halton_shifted(uint32_t sampleIdx, uint32_t dim, uint32_t pixelHash)
    {
        const uint32_t idx = sampleIdx + 1u;
        float h = (dim == 0u)
            ? radical_inverse_base2(idx)
            : radical_inverse(idx, HALTON_PRIMES[dim & 15u]);

        const uint32_t shiftBits = pcg_hash(pixelHash ^ (dim * 0x9E3779B9u));
        const float shift = static_cast<float>(shiftBits >> 8u) * (1.0f / 16777216.0f);
        h += shift;
        if (h >= 1.0f) h -= 1.0f;
        return h;
    }

    // Power Heuristic (beta = 2) for Multiple Importance Sampling (Veach)
    inline float power_heuristic(float pdfA, float pdfB)
    {
        const float a2 = pdfA * pdfA;
        const float b2 = pdfB * pdfB;
        const float denom = a2 + b2;
        return denom > 1e-12f ? (a2 / denom) : 0.0f;
    }

    inline void build_onb(const Vec3f &N, Vec3f &T, Vec3f &B)
    {
        const float sign = std::copysign(1.0f, N.z);
        const float a = -1.0f / (sign + N.z);
        const float b = N.x * N.y * a;
        T = Vec3f(1.0f + sign * N.x * N.x * a, sign * b, -sign * N.x);
        B = Vec3f(b, sign + N.y * N.y * a, -N.y);
    }

    // --- Cook-Torrance Microfacet GGX ---

    inline float ggx_alpha(float roughness)
    {
        const float r = std::max(0.02f, std::min(1.0f, roughness));
        return r * r;
    }

    inline float ggx_ndf(float ndoth, float alpha)
    {
        const float a2 = alpha * alpha;
        const float d = ndoth * ndoth * (a2 - 1.0f) + 1.0f;
        return a2 / std::max(1e-7f, PI * d * d);
    }

    inline float smith_g1_ggx(float ndotv, float alpha)
    {
        const float a2 = alpha * alpha;
        const float v = std::max(1e-5f, ndotv);
        return (2.0f * v) / (v + std::sqrt(a2 + (1.0f - a2) * v * v));
    }

    inline float smith_g_ggx(float ndotv, float ndotl, float alpha)
    {
        return smith_g1_ggx(ndotv, alpha) * smith_g1_ggx(ndotl, alpha);
    }

    inline Vec3f fresnel_schlick_vec3(float cosTheta, const Vec3f &F0)
    {
        const float om = std::max(0.0f, 1.0f - std::max(0.0f, std::min(1.0f, cosTheta)));
        const float om2 = om * om;
        const float f = om2 * om2 * om;
        return Vec3f(
            F0.x + (1.0f - F0.x) * f,
            F0.y + (1.0f - F0.y) * f,
            F0.z + (1.0f - F0.z) * f
        );
    }

    inline Vec3f compute_f0(const Vec3f &linearAlbedo, float metallic, float ior = 1.5f)
    {
        const float m = std::max(0.0f, std::min(1.0f, metallic));
        float diel = (1.0f - ior) / (1.0f + ior);
        diel = std::max(0.04f, diel * diel);
        return Vec3f(
            diel * (1.0f - m) + linearAlbedo.x * m,
            diel * (1.0f - m) + linearAlbedo.y * m,
            diel * (1.0f - m) + linearAlbedo.z * m
        );
    }

    // Importance-sample GGX microfacet half-vector H
    inline Vec3f sample_ggx_half_vector(const Vec3f &N, float alpha, float u1, float u2)
    {
        const float phi = 2.0f * PI * u1;
        const float a2 = alpha * alpha;
        const float cosTheta = std::sqrt(std::max(0.0f, (1.0f - u2) / std::max(1e-7f, 1.0f + (a2 - 1.0f) * u2)));
        const float sinTheta = std::sqrt(std::max(0.0f, 1.0f - cosTheta * cosTheta));

        Vec3f T, B;
        build_onb(N, T, B);
        return (T * (sinTheta * std::cos(phi)) + B * (sinTheta * std::sin(phi)) + N * cosTheta).normalize();
    }

    inline float ggx_reflection_pdf(float ndoth, float vdoth, float alpha)
    {
        if (ndoth <= 1e-5f || vdoth <= 1e-5f) return 0.0f;
        const float D = ggx_ndf(ndoth, alpha);
        return (D * ndoth) / std::max(1e-6f, 4.0f * vdoth);
    }

    // Evaluate Cook-Torrance specular + energy-conserving Lambertian diffuse BRDF
    inline Vec3f eval_cook_torrance_brdf(
        const Vec3f &N,
        const Vec3f &V,
        const Vec3f &L,
        const Vec3f &linearAlbedo,
        float roughness,
        float metallic,
        float specularWeight)
    {
        const float ndotl = N * L;
        const float ndotv = N * V;
        if (ndotl <= 1e-5f || ndotv <= 1e-5f) return Vec3f(0.f, 0.f, 0.f);

        Vec3f H = V + L;
        if (norm2(H) < 1e-10f) return Vec3f(0.f, 0.f, 0.f);
        H.normalize();

        const float ndoth = std::max(0.0f, N * H);
        const float vdoth = std::max(0.0f, V * H);
        const float alpha = ggx_alpha(roughness);
        const Vec3f F0 = compute_f0(linearAlbedo, metallic);
        const Vec3f F = fresnel_schlick_vec3(vdoth, F0);
        const float D = ggx_ndf(ndoth, alpha);
        const float G = smith_g_ggx(ndotv, ndotl, alpha);

        const float denom = std::max(1e-5f, 4.0f * ndotv * ndotl);
        const Vec3f spec = F * ((D * G / denom) * specularWeight);

        const float m = std::max(0.0f, std::min(1.0f, metallic));
        const Vec3f kd(
            (1.0f - F.x) * (1.0f - m),
            (1.0f - F.y) * (1.0f - m),
            (1.0f - F.z) * (1.0f - m)
        );
        const Vec3f diff = cwise_mul(kd, linearAlbedo) * INV_PI;
        return diff + spec;
    }
}

#endif // QMC_PBR_H
