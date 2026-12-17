#include <jni.h>
#include <android/bitmap.h>
#include <android/log.h>
#include <cmath>
#include <cstring>
#include <mutex>
#include "thorvg.h"

#define TAG "DanpheThorVG"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)

static bool s_tvgInitialized = false;
static std::mutex s_tvgMutex;

struct CachedVectorHandle {
    tvg::SwCanvas* canvas = nullptr;
    tvg::Picture* picture = nullptr;
    uint32_t lastW = 0;
    uint32_t lastH = 0;
};

static void ensureThorVGInit() {
    if (!s_tvgInitialized) {
        // 2 worker threads for smooth 60fps multi-core automotive cluster rendering
        tvg::Initializer::init(2);
        s_tvgInitialized = true;
        LOGI("Official C++ ThorVG Engine initialized (2 threads, Dash-Ready)");
    }
}

extern "C" JNIEXPORT jlong JNICALL
Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeCreateHandle(
    JNIEnv* env,
    jobject,
    jstring svgStr
) {
    if (!svgStr) return 0;
    std::lock_guard<std::mutex> lock(s_tvgMutex);
    try {
        ensureThorVGInit();
        const char* rawSvg = env->GetStringUTFChars(svgStr, nullptr);
        if (!rawSvg) return 0;

        auto* canvas = tvg::SwCanvas::gen();
        auto* picture = tvg::Picture::gen();
        if (!canvas || !picture) {
            if (picture) picture->unref(true);
            delete canvas;
            env->ReleaseStringUTFChars(svgStr, rawSvg);
            return 0;
        }

        uint32_t svgLen = static_cast<uint32_t>(std::strlen(rawSvg));
        auto loadRes = picture->load(rawSvg, svgLen, "svg", nullptr, true);
        env->ReleaseStringUTFChars(svgStr, rawSvg);

        if (loadRes != tvg::Result::Success) {
            picture->unref(true);
            delete canvas;
            return 0;
        }

        canvas->add(picture);
        auto* h = new CachedVectorHandle();
        h->canvas = canvas;
        h->picture = picture;
        return reinterpret_cast<jlong>(h);
    } catch (...) {
        return 0;
    }
}

extern "C" JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeRenderHandle(
    JNIEnv* env,
    jobject,
    jlong handlePtr,
    jobject bitmap,
    jfloat angleDeg
) {
    if (handlePtr == 0 || !bitmap) return -1;
    std::lock_guard<std::mutex> lock(s_tvgMutex);
    try {
        auto* h = reinterpret_cast<CachedVectorHandle*>(handlePtr);
        if (!h || !h->canvas || !h->picture) return -2;

        AndroidBitmapInfo info;
        if (AndroidBitmap_getInfo(env, bitmap, &info) < 0) return -3;
        if (info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) return -4;

        void* pixels = nullptr;
        if (AndroidBitmap_lockPixels(env, bitmap, &pixels) < 0) return -5;

        uint32_t width = info.width;
        uint32_t height = info.height;
        uint32_t stride = (info.stride > 0) ? (info.stride / 4) : width;
        uint32_t* buffer = reinterpret_cast<uint32_t*>(pixels);

        h->canvas->target(buffer, stride, width, height, tvg::ColorSpace::ABGR8888);

        if (h->lastW != width || h->lastH != height) {
            h->picture->size(static_cast<float>(width), static_cast<float>(height));
            h->lastW = width;
            h->lastH = height;
        }

        // Center-pivot 2D rotation matrix (zero SVG re-parse per frame)
        const float rad = angleDeg * 3.14159265358979323846f / 180.0f;
        const float c = std::cos(rad);
        const float s = std::sin(rad);
        const float cx = static_cast<float>(width) * 0.5f;
        const float cy = static_cast<float>(height) * 0.5f;
        tvg::Matrix m{
            c, -s, cx - c * cx + s * cy,
            s,  c, cy - s * cx - c * cy,
            0.0f, 0.0f, 1.0f
        };
        h->picture->transform(m);

        h->canvas->update();
        h->canvas->draw(true);
        h->canvas->sync();

        AndroidBitmap_unlockPixels(env, bitmap);
        return 0;
    } catch (...) {
        return -99;
    }
}

extern "C" JNIEXPORT void JNICALL
Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeDestroyHandle(
    JNIEnv*,
    jobject,
    jlong handlePtr
) {
    if (handlePtr == 0) return;
    std::lock_guard<std::mutex> lock(s_tvgMutex);
    try {
        auto* h = reinterpret_cast<CachedVectorHandle*>(handlePtr);
        if (h) {
            delete h->canvas;
            delete h;
        }
    } catch (...) {}
}

extern "C" JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeRenderSvgCode(
    JNIEnv* env,
    jobject,
    jobject bitmap,
    jstring svgStr
) {
    if (!bitmap || !svgStr) return -1;
    std::lock_guard<std::mutex> lock(s_tvgMutex);
    try {
        ensureThorVGInit();

        AndroidBitmapInfo info;
        if (AndroidBitmap_getInfo(env, bitmap, &info) < 0) return -2;
        if (info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) return -3;

        void* pixels = nullptr;
        if (AndroidBitmap_lockPixels(env, bitmap, &pixels) < 0) return -4;

        const char* rawSvg = env->GetStringUTFChars(svgStr, nullptr);
        if (!rawSvg) {
            AndroidBitmap_unlockPixels(env, bitmap);
            return -5;
        }

        uint32_t width = info.width;
        uint32_t height = info.height;
        uint32_t stride = (info.stride > 0) ? (info.stride / 4) : width;
        uint32_t* buffer = reinterpret_cast<uint32_t*>(pixels);
        std::memset(pixels, 0, info.stride * height);

        auto canvas = tvg::SwCanvas::gen();
        if (!canvas) {
            env->ReleaseStringUTFChars(svgStr, rawSvg);
            AndroidBitmap_unlockPixels(env, bitmap);
            return -6;
        }

        canvas->target(buffer, stride, width, height, tvg::ColorSpace::ABGR8888);

        jint code = -7;
        auto picture = tvg::Picture::gen();
        uint32_t svgLen = static_cast<uint32_t>(std::strlen(rawSvg));
        if (picture) {
            auto loadRes = picture->load(rawSvg, svgLen, "svg", nullptr, true);
            if (loadRes == tvg::Result::Success) {
                picture->size(static_cast<float>(width), static_cast<float>(height));
                canvas->add(picture);
                canvas->draw();
                canvas->sync();
                code = 0;
            } else {
                code = 100 + static_cast<jint>(loadRes);
                picture->unref(true);
            }
        }

        delete canvas;
        env->ReleaseStringUTFChars(svgStr, rawSvg);
        AndroidBitmap_unlockPixels(env, bitmap);
        return code;
    } catch (...) {
        return -99;
    }
}

extern "C" JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeRenderSvg(
    JNIEnv* env,
    jobject thiz,
    jobject bitmap,
    jstring svgStr
) {
    return Java_org_danphe_nativepro_vector_DanpheThorVGBridge_nativeRenderSvgCode(env, thiz, bitmap, svgStr) == 0 ? JNI_TRUE : JNI_FALSE;
}
