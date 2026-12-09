#ifndef GEOMETRY
#define GEOMETRY

#include <cmath>
#include <vector>
#include <cassert>
#include <iostream>

#if defined(__wasm_simd128__)
#include <wasm_simd128.h>
#endif

template <size_t DIM, typename T> struct vec {
    vec() { for (size_t i=DIM; i--; data_[i] = T()); }
          T& operator[](const size_t i)       { assert(i<DIM); return data_[i]; }
    const T& operator[](const size_t i) const { assert(i<DIM); return data_[i]; }
private:
    T data_[DIM];
};

typedef vec<2, float> Vec2f;
typedef vec<3, float> Vec3f;
typedef vec<3, int  > Vec3i;
typedef vec<4, float> Vec4f;

template <typename T> struct vec<2,T> {
    vec() : x(T()), y(T()) {}
    vec(T X, T Y) : x(X), y(Y) {}
    template <class U> vec<2,T>(const vec<2,U> &v);
          T& operator[](const size_t i)       { assert(i<2); return i<=0 ? x : y; }
    const T& operator[](const size_t i) const { assert(i<2); return i<=0 ? x : y; }
    T x,y;
};

template <typename T> struct vec<3,T> {
    vec() : x(T()), y(T()), z(T()) {}
    vec(T X, T Y, T Z) : x(X), y(Y), z(Z) {}
          T& operator[](const size_t i)       { assert(i<3); return i<=0 ? x : (1==i ? y : z); }
    const T& operator[](const size_t i) const { assert(i<3); return i<=0 ? x : (1==i ? y : z); }
    inline float norm() const { return std::sqrt(x*x+y*y+z*z); }
    inline vec<3,T> & normalize(T l=1) {
        const float n = norm();
        if (n > 1e-12f) {
            const float inv = static_cast<float>(l) / n;
            x = static_cast<T>(x * inv);
            y = static_cast<T>(y * inv);
            z = static_cast<T>(z * inv);
        }
        return *this;
    }
    T x,y,z;
};

template <typename T> struct vec<4,T> {
    vec() : x(T()), y(T()), z(T()), w(T()) {}
    vec(T X, T Y, T Z, T W) : x(X), y(Y), z(Z), w(W) {}
          T& operator[](const size_t i)       { assert(i<4); return i<=0 ? x : (1==i ? y : (2==i ? z : w)); }
    const T& operator[](const size_t i) const { assert(i<4); return i<=0 ? x : (1==i ? y : (2==i ? z : w)); }
    T x,y,z,w;
};

template<size_t DIM,typename T> T operator*(const vec<DIM,T>& lhs, const vec<DIM,T>& rhs) {
    T ret = T();
    for (size_t i=DIM; i--; ret+=lhs[i]*rhs[i]);
    return ret;
}

template<size_t DIM,typename T> vec<DIM,T> operator+(vec<DIM,T> lhs, const vec<DIM,T>& rhs) {
    for (size_t i=DIM; i--; lhs[i]+=rhs[i]);
    return lhs;
}

template<size_t DIM,typename T> vec<DIM,T> operator-(vec<DIM,T> lhs, const vec<DIM,T>& rhs) {
    for (size_t i=DIM; i--; lhs[i]-=rhs[i]);
    return lhs;
}

template<size_t DIM,typename T,typename U> vec<DIM,T> operator*(const vec<DIM,T> &lhs, const U& rhs) {
    vec<DIM,T> ret;
    for (size_t i=DIM; i--; ret[i]=lhs[i]*rhs);
    return ret;
}

template<size_t DIM,typename T,typename U> vec<DIM,T> operator*(const U& lhs, const vec<DIM,T> &rhs) {
    return rhs * lhs;
}

template<size_t DIM,typename T> vec<DIM,T> operator-(const vec<DIM,T> &lhs) {
    return lhs*T(-1);
}

// Fast direct Vec3f overloads (avoid generic loop & branchy operator[])
inline float operator*(const Vec3f &lhs, const Vec3f &rhs) {
    return lhs.x * rhs.x + lhs.y * rhs.y + lhs.z * rhs.z;
}

inline Vec3f operator+(const Vec3f &lhs, const Vec3f &rhs) {
    return Vec3f(lhs.x + rhs.x, lhs.y + rhs.y, lhs.z + rhs.z);
}

inline Vec3f operator-(const Vec3f &lhs, const Vec3f &rhs) {
    return Vec3f(lhs.x - rhs.x, lhs.y - rhs.y, lhs.z - rhs.z);
}

inline Vec3f operator*(const Vec3f &lhs, float rhs) {
    return Vec3f(lhs.x * rhs, lhs.y * rhs, lhs.z * rhs);
}

inline Vec3f operator*(float lhs, const Vec3f &rhs) {
    return Vec3f(rhs.x * lhs, rhs.y * lhs, rhs.z * lhs);
}

inline Vec3f operator-(const Vec3f &lhs) {
    return Vec3f(-lhs.x, -lhs.y, -lhs.z);
}

template <typename T> inline vec<3,T> cross(const vec<3,T> &v1, const vec<3,T> &v2) {
    return vec<3,T>(v1.y*v2.z - v1.z*v2.y, v1.z*v2.x - v1.x*v2.z, v1.x*v2.y - v1.y*v2.x);
}

template <typename T> inline T norm2(const vec<3,T> &v) {
    return v.x * v.x + v.y * v.y + v.z * v.z;
}

template <typename T> inline vec<3,T> cwise_mul(const vec<3,T> &a, const vec<3,T> &b) {
    return vec<3,T>(a.x * b.x, a.y * b.y, a.z * b.z);
}

template <size_t DIM, typename T> std::ostream& operator<<(std::ostream& out, const vec<DIM,T>& v) {
    for(unsigned int i=0; i<DIM; i++) {
        out << v[i] << " " ;
    }
    return out ;
}

#endif // GEOMETRY
