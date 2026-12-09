#ifndef DENOISER_H
#define DENOISER_H

#include <cmath>
#include <vector>
#include <algorithm>
#include "geometry.h"
#include "gbuffer.h"

namespace Denoiser
{
    inline unsigned char linearToSrgbByte(float linearVal)
    {
        float clamped = std::max(0.0f, linearVal);
        if (clamped > 1.0f) {
            clamped = 1.0f - std::exp(-clamped);
        }
        float srgb = std::pow(std::min(1.0f, clamped), 1.0f / 2.2f);
        return static_cast<unsigned char>(255.0f * srgb + 0.5f);
    }

    // Edge-stopping A-Trous Wavelet Joint-Bilateral Denoiser guided by Normal, Depth & Albedo
    inline void applyATrousWavelet(
        int width,
        int height,
        const std::vector<Vec3f> &inputLinear,
        const std::vector<GBufferPixel> &gbuf,
        int iterations,
        float sigmaColor,
        float sigmaNormal,
        float sigmaDepth,
        std::vector<unsigned char> &outRgba)
    {
        const size_t pixelCount = static_cast<size_t>(width) * static_cast<size_t>(height);
        if (inputLinear.size() < pixelCount || gbuf.size() < pixelCount) return;

        const int passes = std::max(1, std::min(5, iterations));
        const float safeSigmaC = std::max(0.05f, sigmaColor);
        const float safeSigmaN = std::max(0.02f, sigmaNormal);
        const float safeSigmaD = std::max(0.05f, sigmaDepth);

        const float inv2SigmaN2 = 1.0f / (2.0f * safeSigmaN * safeSigmaN);
        const float inv2SigmaD2 = 1.0f / (2.0f * safeSigmaD * safeSigmaD);

        // Separable 5-tap B3-spline weights: 1/16, 1/4, 3/8, 1/4, 1/16
        static constexpr float K1D[5] = { 0.0625f, 0.25f, 0.375f, 0.25f, 0.0625f };

        std::vector<Vec3f> ping = inputLinear;
        std::vector<Vec3f> pong(pixelCount);

        for (int iter = 0; iter < passes; iter++) {
            const int step = 1 << iter;
            // Attenuate color bandwidth slightly per octave to preserve crisp details
            const float passSigmaC = safeSigmaC * std::pow(0.62f, static_cast<float>(iter));
            const float inv2SigmaC2 = 1.0f / (2.0f * passSigmaC * passSigmaC);

            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) {
                    const size_t cIdx = static_cast<size_t>(x + y * width);
                    const Vec3f cVal = ping[cIdx];
                    const GBufferPixel &cG = gbuf[cIdx];

                    // Background sky pixels don't need cross-object blurring
                    if (!cG.hitMask) {
                        pong[cIdx] = cVal;
                        continue;
                    }

                    Vec3f sum(0.f, 0.f, 0.f);
                    float wSum = 0.0f;

                    for (int ky = -2; ky <= 2; ky++) {
                        const int sy = std::max(0, std::min(height - 1, y + ky * step));
                        const float wy = K1D[ky + 2];

                        for (int kx = -2; kx <= 2; kx++) {
                            const int sx = std::max(0, std::min(width - 1, x + kx * step));
                            const size_t sIdx = static_cast<size_t>(sx + sy * width);
                            const GBufferPixel &sG = gbuf[sIdx];
                            if (!sG.hitMask) continue;

                            const Vec3f sVal = ping[sIdx];
                            const Vec3f dc = cVal - sVal;
                            const float distC2 = norm2(dc);
                            const float wC = std::exp(-distC2 * inv2SigmaC2);

                            const Vec3f dn = cG.normal - sG.normal;
                            const float distN2 = norm2(dn);
                            const float wN = std::exp(-distN2 * inv2SigmaN2);

                            const float dd = (cG.depth - sG.depth) / std::max(1.0f, cG.depth * 0.15f);
                            const float wD = std::exp(-(dd * dd) * inv2SigmaD2);

                            const Vec3f da = cG.albedo - sG.albedo;
                            const float wA = std::exp(-norm2(da) * 14.0f);

                            const float w = (wy * K1D[kx + 2]) * wC * wN * wD * wA;
                            sum = sum + sVal * w;
                            wSum += w;
                        }
                    }

                    pong[cIdx] = (wSum > 1e-6f) ? (sum * (1.0f / wSum)) : cVal;
                }
            }

            ping.swap(pong);
        }

        outRgba.resize(pixelCount * 4);
        for (size_t i = 0; i < pixelCount; i++) {
            const size_t o = i * 4;
            outRgba[o]     = linearToSrgbByte(ping[i].x);
            outRgba[o + 1] = linearToSrgbByte(ping[i].y);
            outRgba[o + 2] = linearToSrgbByte(ping[i].z);
            outRgba[o + 3] = 255;
        }
    }
}

#endif // DENOISER_H
