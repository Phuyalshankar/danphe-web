#include <jni.h>
#include <string>
#include <vector>
#include <fstream>
#include <sys/stat.h>
#include <android/log.h>
#include "TitanDataIO.hpp"
#include "TitanMediaDisk.hpp"
#include "TitanVdiskSync.hpp"
#include "TitanDolpReader.hpp"
#include "TitanRingPool.hpp"
#include "TitanJsonSisoEdge.hpp"
#include "TitanSocketCore.hpp"
#include "RegSymbols.hpp"
#include "titan_unified_bus.h"
#include "titan_device_finder.h"
#undef REG_UDP_TELEMETRY_CTRL

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "DanpheEmbeddedCPP", __VA_ARGS__)

static DanpheVDisk::TitanDataIO g_dataIO;
static DanpheVDisk::TitanMediaDisk g_mediaDisk;
static DanpheVDisk::TitanVdiskSync g_vdiskSync;
static DanpheRelay::TitanRingPool g_ringPool(65536);
static DanpheRelay::TitanSocketCore g_socketCore(g_ringPool);
static TitanUnifiedBus* g_unifiedBus = nullptr;
static JavaVM* g_jvm = nullptr;
static jclass g_bridgeClass = nullptr;
static jmethodID g_onSisoIntMethod = nullptr;
static jmethodID g_onSisoStringMethod = nullptr;
static jmethodID g_onSisoBytesMethod = nullptr;
static jmethodID g_onUdpMediaMethod = nullptr;
static std::string g_baseDir;
static bool g_initialized = false;

static std::string sanitizeAssetPath(const std::string& rel) {
    std::string clean;
    clean.reserve(rel.size());
    for (char c : rel) {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
            (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '-') {
            clean.push_back(c);
        } else if (c == '/' || c == '\\') {
            clean.push_back('_');
        }
    }
    return clean;
}

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
    g_jvm = vm;
    return JNI_VERSION_1_6;
}

static std::string jstrToStd(JNIEnv* env, jstring jstr) {
    if (!jstr) return "";
    const char* chars = env->GetStringUTFChars(jstr, nullptr);
    std::string res = chars ? chars : "";
    if (chars) env->ReleaseStringUTFChars(jstr, chars);
    return res;
}

static void dispatchSisoIntToKotlin(uint16_t reg, uint8_t slot, int16_t val) {
    if (!g_jvm || !g_bridgeClass || !g_onSisoIntMethod) return;
    JNIEnv* env = nullptr;
    bool attached = false;
    if (g_jvm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
        if (g_jvm->AttachCurrentThread(&env, nullptr) != JNI_OK) return;
        attached = true;
    }
    env->CallStaticVoidMethod(g_bridgeClass, g_onSisoIntMethod,
                              static_cast<jint>(reg), static_cast<jint>(slot), static_cast<jint>(val));
    if (env->ExceptionCheck()) env->ExceptionClear();
    if (attached) g_jvm->DetachCurrentThread();
}

static void dispatchSisoStringToKotlin(uint16_t reg, uint8_t slot, const std::string& str) {
    if (!g_jvm || !g_bridgeClass || !g_onSisoStringMethod) return;
    JNIEnv* env = nullptr;
    bool attached = false;
    if (g_jvm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
        if (g_jvm->AttachCurrentThread(&env, nullptr) != JNI_OK) return;
        attached = true;
    }
    jstring jStr = env->NewStringUTF(str.c_str());
    env->CallStaticVoidMethod(g_bridgeClass, g_onSisoStringMethod,
                              static_cast<jint>(reg), static_cast<jint>(slot), jStr);
    if (jStr) env->DeleteLocalRef(jStr);
    if (env->ExceptionCheck()) env->ExceptionClear();
    if (attached) g_jvm->DetachCurrentThread();
}

static void dispatchSisoBytesToKotlin(uint16_t reg, uint8_t slot, void* ptr, jlong len) {
    if (!g_jvm || !g_bridgeClass || !g_onSisoBytesMethod || !ptr || len <= 0) return;
    JNIEnv* env = nullptr;
    bool attached = false;
    if (g_jvm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
        if (g_jvm->AttachCurrentThread(&env, nullptr) != JNI_OK) return;
        attached = true;
    }
    jobject directBuf = env->NewDirectByteBuffer(ptr, len);
    if (directBuf) {
        env->CallStaticVoidMethod(g_bridgeClass, g_onSisoBytesMethod,
                                  static_cast<jint>(reg), static_cast<jint>(slot), directBuf);
        env->DeleteLocalRef(directBuf);
    }
    if (env->ExceptionCheck()) env->ExceptionClear();
    if (attached) g_jvm->DetachCurrentThread();
}

static void publishVdiskIndexToDbAndSiso() {
    if (!g_initialized) return;
    auto s = g_mediaDisk.getIndexStats();
    std::string summary = "total=" + std::to_string(s.totalCount) +
                          "|images=" + std::to_string(s.imageCount) +
                          "|videos=" + std::to_string(s.videoCount) +
                          "|musics=" + std::to_string(s.musicCount) +
                          "|public=" + std::to_string(s.publicCount) +
                          "|private=" + std::to_string(s.privateCount) +
                          "|direct=" + std::to_string(s.directCount) +
                          "|latestId=" + std::to_string(s.latestMediaId) +
                          "|latest=" + s.latestName;
    g_dataIO.put("vdisk:index", summary, DanpheReg::REG_ASSET_DISK, 3, s.latestMediaId);
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 0, static_cast<int16_t>(s.latestMediaId & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 3, static_cast<int16_t>(s.totalCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 4, static_cast<int16_t>(s.imageCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 5, static_cast<int16_t>(s.videoCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 6, static_cast<int16_t>(s.musicCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 7, static_cast<int16_t>(s.publicCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 8, static_cast<int16_t>(s.privateCount & 0x7FFF));
    dispatchSisoIntToKotlin(DanpheReg::REG_ASSET_DISK, 9, static_cast<int16_t>(s.directCount & 0x7FFF));
    if (!s.latestName.empty()) {
        dispatchSisoStringToKotlin(DanpheReg::REG_ASSET_DISK, 1, "disk://" + s.latestName);
    }
}

extern "C" {

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeInit(
    JNIEnv* env, jobject thiz, jstring baseDirJ) {
    std::string baseDir = jstrToStd(env, baseDirJ);
    if (baseDir.empty()) return JNI_FALSE;

    if (!g_bridgeClass) {
        jclass cls = env->GetObjectClass(thiz);
        g_bridgeClass = reinterpret_cast<jclass>(env->NewGlobalRef(cls));
        g_onSisoIntMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoInt", "(III)V");
        g_onSisoStringMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoString", "(IILjava/lang/String;)V");
        g_onSisoBytesMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoBytes", "(IILjava/nio/ByteBuffer;)V");
        g_onUdpMediaMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeUdpMedia", "(IIII[B)V");
        if (env->ExceptionCheck()) env->ExceptionClear();
        env->DeleteLocalRef(cls);
    }

    g_baseDir = baseDir;
    std::string assetDir = g_baseDir + "/vdisk_assets";
    mkdir(assetDir.c_str(), 0755);
    std::string dataPath = baseDir + "/danphe_dataio.bin";
    std::string mediaPath = baseDir + "/media.vdisk";
    g_initialized = g_dataIO.init(dataPath);
    g_mediaDisk.init(mediaPath);
    g_vdiskSync.init(assetDir);
    publishVdiskIndexToDbAndSiso();
    LOGI("Pure C++ TitanEmbeddedCore initialized at %s (kv=%zu, media=%zu)",
         baseDir.c_str(), g_dataIO.count(), g_mediaDisk.count());
    return g_initialized ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativePutKV(
    JNIEnv* env, jobject, jstring keyJ, jstring valJ, jint regId, jint slot, jint mediaId) {
    if (!g_initialized) return JNI_FALSE;
    return g_dataIO.put(
        jstrToStd(env, keyJ), jstrToStd(env, valJ),
        static_cast<uint16_t>(regId), static_cast<uint8_t>(slot), static_cast<uint32_t>(mediaId)
    ) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jstring JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetKV(
    JNIEnv* env, jobject, jstring keyJ) {
    if (!g_initialized) return nullptr;
    std::string val;
    if (!g_dataIO.get(jstrToStd(env, keyJ), val)) return nullptr;
    return env->NewStringUTF(val.c_str());
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeleteKV(
    JNIEnv* env, jobject, jstring keyJ) {
    if (!g_initialized) return JNI_FALSE;
    return g_dataIO.remove(jstrToStd(env, keyJ)) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeSearchKV(
    JNIEnv* env, jobject, jstring queryJ, jint limit) {
    jclass strCls = env->FindClass("java/lang/String");
    if (!g_initialized) return env->NewObjectArray(0, strCls, nullptr);
    auto pairs = g_dataIO.search(jstrToStd(env, queryJ), static_cast<size_t>(limit > 0 ? limit : 50));
    jobjectArray arr = env->NewObjectArray(static_cast<jsize>(pairs.size()), strCls, nullptr);
    for (jsize i = 0; i < static_cast<jsize>(pairs.size()); ++i) {
        std::string line = pairs[i].first + "=" + pairs[i].second;
        jstring s = env->NewStringUTF(line.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetRangeKV(
    JNIEnv* env, jobject, jint startIdx, jint count) {
    jclass strCls = env->FindClass("java/lang/String");
    if (!g_initialized || startIdx < 0 || count <= 0) return env->NewObjectArray(0, strCls, nullptr);
    auto pairs = g_dataIO.getRange(static_cast<size_t>(startIdx), static_cast<size_t>(count));
    jobjectArray arr = env->NewObjectArray(static_cast<jsize>(pairs.size()), strCls, nullptr);
    for (jsize i = 0; i < static_cast<jsize>(pairs.size()); ++i) {
        std::string line = pairs[i].first + "=" + pairs[i].second;
        jstring s = env->NewStringUTF(line.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeCompact(JNIEnv*, jobject) {
    if (!g_initialized) return JNI_FALSE;
    bool ok1 = g_dataIO.compact();
    bool ok2 = g_mediaDisk.compact();
    return (ok1 && ok2) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jintArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetStats(JNIEnv* env, jobject) {
    jintArray arr = env->NewIntArray(5);
    jint stats[5] = {
        static_cast<jint>(g_dataIO.count()),
        static_cast<jint>(g_dataIO.fileSizeBytes()),
        static_cast<jint>(g_ringPool.writeIndex()),
        static_cast<jint>(g_ringPool.readIndex()),
        static_cast<jint>(g_ringPool.drops())
    };
    env->SetIntArrayRegion(arr, 0, 5, stats);
    return arr;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeStartUdpTelemetry(
    JNIEnv*, jobject, jint port) {
    return g_socketCore.startUdpIngest(static_cast<uint16_t>(port), [](uint16_t reg, uint8_t slot, int16_t val) {
        dispatchSisoIntToKotlin(reg, slot, val);
    }) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeStopUdpTelemetry(JNIEnv*, jobject) {
    g_socketCore.stop();
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeConvertJsonToSiso(
    JNIEnv* env, jobject, jstring jsonJ, jint baseReg) {
    jclass strCls = env->FindClass("java/lang/String");
    auto fields = DanpheRelay::TitanJsonSisoEdge::convert(jstrToStd(env, jsonJ), static_cast<uint16_t>(baseReg));
    jobjectArray arr = env->NewObjectArray(static_cast<jsize>(fields.size()), strCls, nullptr);
    for (jsize i = 0; i < static_cast<jsize>(fields.size()); ++i) {
        const auto& f = fields[i];
        std::string line = std::to_string(f.regId) + "|" + std::to_string(f.slot) + "|" + f.keyName + "|" +
                           (!f.strVal.empty() ? f.strVal : std::to_string(f.intVal));
        jstring s = env->NewStringUTF(line.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeIngestJsonToRows(
    JNIEnv* env, jobject, jstring jsonJ, jint regId, jboolean append) {
    if (!g_initialized || regId <= 0) return 0;
    const uint16_t rId = static_cast<uint16_t>(regId);
    if (!append) g_dataIO.clearRows(rId);

    auto fields = DanpheRelay::TitanJsonSisoEdge::convert(jstrToStd(env, jsonJ), rId);
    if (!fields.empty()) {
        uint16_t curGroup = fields[0].regId;
        std::vector<std::pair<std::string, std::string>> rowFields;
        for (const auto& f : fields) {
            if (f.regId != curGroup && !rowFields.empty()) {
                g_dataIO.appendRow(rId, rowFields);
                rowFields.clear();
                curGroup = f.regId;
            }
            rowFields.emplace_back(f.keyName, !f.strVal.empty() ? f.strVal : std::to_string(f.intVal));
        }
        if (!rowFields.empty()) g_dataIO.appendRow(rId, rowFields);
    }
    return static_cast<jint>(g_dataIO.getRowCount(rId));
}

JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetRowCount(
    JNIEnv*, jobject, jint regId) {
    if (!g_initialized || regId <= 0) return 0;
    return static_cast<jint>(g_dataIO.getRowCount(static_cast<uint16_t>(regId)));
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetRowFields(
    JNIEnv* env, jobject, jint regId, jint position) {
    jclass strCls = env->FindClass("java/lang/String");
    if (!g_initialized || regId <= 0 || position < 0) return env->NewObjectArray(0, strCls, nullptr);
    auto fields = g_dataIO.getRow(static_cast<uint16_t>(regId), static_cast<size_t>(position));
    jobjectArray arr = env->NewObjectArray(static_cast<jsize>(fields.size()), strCls, nullptr);
    for (jsize i = 0; i < static_cast<jsize>(fields.size()); ++i) {
        std::string line = fields[i].first + "\x1F" + fields[i].second;
        jstring s = env->NewStringUTF(line.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeUpdateRowField(
    JNIEnv* env, jobject, jint regId, jint position, jstring keyJ, jstring valJ) {
    if (!g_initialized || regId <= 0 || position < 0) return JNI_FALSE;
    return g_dataIO.updateRowField(static_cast<uint16_t>(regId), static_cast<size_t>(position),
                                   jstrToStd(env, keyJ), jstrToStd(env, valJ)) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeleteRow(
    JNIEnv*, jobject, jint regId, jint position) {
    if (!g_initialized || regId <= 0 || position < 0) return JNI_FALSE;
    return g_dataIO.deleteRow(static_cast<uint16_t>(regId), static_cast<size_t>(position)) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeClearRows(
    JNIEnv*, jobject, jint regId) {
    if (!g_initialized || regId <= 0) return JNI_FALSE;
    return g_dataIO.clearRows(static_cast<uint16_t>(regId)) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeAppendRowFields(
    JNIEnv* env, jobject, jint regId, jobjectArray pairsJ) {
    if (!g_initialized || regId <= 0 || !pairsJ) return JNI_FALSE;
    jsize n = env->GetArrayLength(pairsJ);
    std::vector<std::pair<std::string, std::string>> rowFields;
    rowFields.reserve(static_cast<size_t>(n > 0 ? n : 0));
    for (jsize i = 0; i < n; i++) {
        auto sJ = static_cast<jstring>(env->GetObjectArrayElement(pairsJ, i));
        if (!sJ) continue;
        std::string entry = jstrToStd(env, sJ);
        env->DeleteLocalRef(sJ);
        size_t sep = entry.find('\x1F');
        if (sep != std::string::npos && sep > 0) {
            rowFields.emplace_back(entry.substr(0, sep), entry.substr(sep + 1));
        }
    }
    if (rowFields.empty()) return JNI_FALSE;
    g_dataIO.appendRow(static_cast<uint16_t>(regId), rowFields);
    return JNI_TRUE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeBindSisoBridge(JNIEnv* env, jobject thiz) {
    if (!g_bridgeClass) {
        jclass cls = env->GetObjectClass(thiz);
        g_bridgeClass = reinterpret_cast<jclass>(env->NewGlobalRef(cls));
        g_onSisoIntMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoInt", "(III)V");
        g_onSisoStringMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoString", "(IILjava/lang/String;)V");
        g_onSisoBytesMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeSisoBytes", "(IILjava/nio/ByteBuffer;)V");
        g_onUdpMediaMethod = env->GetStaticMethodID(g_bridgeClass, "onNativeUdpMedia", "(IIII[B)V");
        if (env->ExceptionCheck()) env->ExceptionClear();
        env->DeleteLocalRef(cls);
    }
    return (g_bridgeClass && g_onSisoIntMethod && g_onSisoStringMethod && g_onSisoBytesMethod) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativePushSisoInt(JNIEnv*, jobject, jint reg, jint slot, jint val) {
    if (reg == DanpheReg::REG_WAL_CTRL && slot == 1 && g_initialized) {
        g_dataIO.compact();
        g_mediaDisk.compact();
        dispatchSisoIntToKotlin(DanpheReg::REG_WAL_CTRL, 0, 1);
    } else if (reg == DanpheReg::REG_STORAGE_CTRL && slot == 5 && g_initialized) {
        g_dataIO.compact();
        g_mediaDisk.compact();
        dispatchSisoIntToKotlin(DanpheReg::REG_STORAGE_CTRL, 1, 2);
    } else if (reg == DanpheReg::REG_UDP_TELEMETRY_CTRL && slot == 0 && val > 0) {
        g_socketCore.startUdpIngest(static_cast<uint16_t>(val), [](uint16_t r, uint8_t s, int16_t v) {
            dispatchSisoIntToKotlin(r, s, v);
        });
    } else if (reg == DanpheReg::REG_UDP_TELEMETRY_CTRL && slot == 0 && val == 0) {
        g_socketCore.stop();
    }
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeWriteAsset(
    JNIEnv* env, jobject, jstring nameJ, jbyteArray dataJ) {
    if (!g_initialized || g_baseDir.empty() || !nameJ || !dataJ) return JNI_FALSE;
    std::string name = sanitizeAssetPath(jstrToStd(env, nameJ));
    if (name.empty()) return JNI_FALSE;
    jsize len = env->GetArrayLength(dataJ);
    if (len <= 0) return JNI_FALSE;
    std::vector<uint8_t> buf(static_cast<size_t>(len));
    env->GetByteArrayRegion(dataJ, 0, len, reinterpret_cast<jbyte*>(buf.data()));
    uint32_t mediaId = g_mediaDisk.putBlob(name, buf.data(), buf.size());
    if (mediaId == 0) return JNI_FALSE;
    g_dataIO.put("asset:" + name, std::to_string(len), DanpheReg::REG_ASSET_DISK, 1, mediaId);
    return JNI_TRUE;
}

JNIEXPORT jbyteArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeReadAsset(
    JNIEnv* env, jobject, jstring nameJ) {
    if (!g_initialized || g_baseDir.empty() || !nameJ) return nullptr;
    std::string rawName = jstrToStd(env, nameJ);
    std::string name = sanitizeAssetPath(rawName);
    if (rawName.empty() && name.empty()) return nullptr;
    std::vector<uint8_t> blob;
    if ((g_mediaDisk.getBlobByName(rawName, blob) || g_mediaDisk.getBlobByName(name, blob)) && !blob.empty()) {
        jbyteArray arr = env->NewByteArray(static_cast<jsize>(blob.size()));
        if (arr) env->SetByteArrayRegion(arr, 0, static_cast<jsize>(blob.size()),
                                         reinterpret_cast<const jbyte*>(blob.data()));
        return arr;
    }
    // Backward-compatible fallback for legacy vdisk_assets/ files
    std::string fullPath = g_baseDir + "/vdisk_assets/" + name;
    std::ifstream in(fullPath, std::ios::binary | std::ios::ate);
    if (!in.is_open()) return nullptr;
    std::streamsize len = in.tellg();
    if (len <= 0) return nullptr;
    in.seekg(0, std::ios::beg);
    std::vector<char> buf(static_cast<size_t>(len));
    if (!in.read(buf.data(), len)) return nullptr;
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(len));
    if (arr) env->SetByteArrayRegion(arr, 0, static_cast<jsize>(len), reinterpret_cast<const jbyte*>(buf.data()));
    return arr;
}

JNIEXPORT jstring JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetAssetPath(
    JNIEnv* env, jobject, jstring nameJ) {
    if (!g_initialized || g_baseDir.empty() || !nameJ) return nullptr;
    std::string rawName = jstrToStd(env, nameJ);
    std::string name = sanitizeAssetPath(rawName);
    if (name.empty()) return nullptr;
    std::string fullPath = g_baseDir + "/vdisk_assets/" + name;
    struct stat st;
    if (stat(fullPath.c_str(), &st) == 0 && st.st_size > 0) {
        return env->NewStringUTF(fullPath.c_str());
    }
    // Materialize from packed media.vdisk on demand for file-path consumers (e.g. MediaPlayer)
    std::vector<uint8_t> blob;
    if ((!g_mediaDisk.getBlobByName(rawName, blob) && !g_mediaDisk.getBlobByName(name, blob)) || blob.empty()) return nullptr;
    std::ofstream out(fullPath, std::ios::binary | std::ios::trunc);
    if (!out.is_open()) return nullptr;
    out.write(reinterpret_cast<const char*>(blob.data()), static_cast<std::streamsize>(blob.size()));
    out.close();
    return env->NewStringUTF(fullPath.c_str());
}

JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativePutMediaBlob(
    JNIEnv* env, jobject, jstring nameJ, jbyteArray dataJ) {
    if (!g_initialized || !nameJ || !dataJ) return 0;
    std::string name = sanitizeAssetPath(jstrToStd(env, nameJ));
    jsize len = env->GetArrayLength(dataJ);
    if (name.empty() || len <= 0) return 0;
    std::vector<uint8_t> buf(static_cast<size_t>(len));
    env->GetByteArrayRegion(dataJ, 0, len, reinterpret_cast<jbyte*>(buf.data()));
    return static_cast<jint>(g_mediaDisk.putBlob(name, buf.data(), buf.size()));
}

JNIEXPORT jbyteArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetMediaBlobById(
    JNIEnv* env, jobject, jint mediaId) {
    if (!g_initialized || mediaId <= 0) return nullptr;
    std::vector<uint8_t> blob;
    if (!g_mediaDisk.getBlobById(static_cast<uint32_t>(mediaId), blob) || blob.empty()) return nullptr;
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(blob.size()));
    if (arr) env->SetByteArrayRegion(arr, 0, static_cast<jsize>(blob.size()),
                                     reinterpret_cast<const jbyte*>(blob.data()));
    return arr;
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeSetMediaQuota(
    JNIEnv*, jobject, jlong maxQuotaBytes) {
    if (!g_initialized || maxQuotaBytes < 0) return;
    g_mediaDisk.setMaxQuotaBytes(static_cast<uint64_t>(maxQuotaBytes));
}

JNIEXPORT jlongArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetMediaStats(JNIEnv* env, jobject) {
    jlongArray arr = env->NewLongArray(4);
    jlong stats[4] = {
        static_cast<jlong>(g_mediaDisk.count()),
        static_cast<jlong>(g_mediaDisk.activeBytes()),
        static_cast<jlong>(g_mediaDisk.fileSizeBytes()),
        static_cast<jlong>(g_mediaDisk.maxQuotaBytes())
    };
    env->SetLongArrayRegion(arr, 0, 4, stats);
    return arr;
}

JNIEXPORT jintArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetMediaIndexCounts(JNIEnv* env, jobject) {
    jintArray arr = env->NewIntArray(9);
    auto s = g_mediaDisk.getIndexStats();
    jint out[9] = {
        static_cast<jint>(s.totalCount),
        static_cast<jint>(s.imageCount),
        static_cast<jint>(s.videoCount),
        static_cast<jint>(s.musicCount),
        static_cast<jint>(s.otherCount),
        static_cast<jint>(s.privateCount),
        static_cast<jint>(s.publicCount),
        static_cast<jint>(s.directCount),
        static_cast<jint>(s.latestMediaId)
    };
    env->SetIntArrayRegion(arr, 0, 9, out);
    return arr;
}

JNIEXPORT jstring JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativePutMediaWithTail(
    JNIEnv* env, jobject, jstring typeJ, jstring tailJ, jstring extJ, jbyteArray dataJ, jint scope, jstring ownerIdJ, jboolean replaceExisting) {
    if (!g_initialized || !dataJ) return nullptr;
    jsize len = env->GetArrayLength(dataJ);
    if (len <= 0) return nullptr;
    std::vector<uint8_t> buf(static_cast<size_t>(len));
    env->GetByteArrayRegion(dataJ, 0, len, reinterpret_cast<jbyte*>(buf.data()));
    std::string fullName;
    std::string ownerId = ownerIdJ ? jstrToStd(env, ownerIdJ) : "";
    uint32_t id = g_mediaDisk.putWithTail(
        jstrToStd(env, typeJ), jstrToStd(env, tailJ), jstrToStd(env, extJ),
        buf.data(), buf.size(), static_cast<uint8_t>(scope), &fullName, ownerId,
        replaceExisting == JNI_TRUE
    );
    if (id == 0) return nullptr;
    publishVdiskIndexToDbAndSiso();
    std::string out = std::to_string(id) + "|" + fullName;
    return env->NewStringUTF(out.c_str());
}

JNIEXPORT jstring JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeGetLatestMediaByTail(
    JNIEnv* env, jobject, jstring tailJ, jint scopeFilter, jstring ownerFilterJ) {
    if (!g_initialized || !tailJ) return nullptr;
    std::string name;
    uint32_t id = 0;
    std::string ownerFilter = ownerFilterJ ? jstrToStd(env, ownerFilterJ) : "";
    if (!g_mediaDisk.getLatestByTail(jstrToStd(env, tailJ), name, id, static_cast<int>(scopeFilter), ownerFilter)) return nullptr;
    std::string out = std::to_string(id) + "|" + name;
    return env->NewStringUTF(out.c_str());
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeListMediaByTail(
    JNIEnv* env, jobject, jstring tailJ, jint limit, jint scopeFilter) {
    jclass strCls = env->FindClass("java/lang/String");
    if (!g_initialized) return env->NewObjectArray(0, strCls, nullptr);
    auto items = g_mediaDisk.listByTail(
        tailJ ? jstrToStd(env, tailJ) : "",
        static_cast<size_t>(limit > 0 ? limit : 50),
        static_cast<int>(scopeFilter)
    );
    jobjectArray arr = env->NewObjectArray(static_cast<jsize>(items.size()), strCls, nullptr);
    for (jsize i = 0; i < static_cast<jsize>(items.size()); ++i) {
        const auto& it = items[i];
        std::string line = std::to_string(it.mediaId) + "|" + std::to_string(it.scope) + "|" +
                           std::to_string(it.dataLen) + "|" + std::to_string(it.timestamp) + "|" + it.name;
        jstring s = env->NewStringUTF(line.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeSetMediaScope(
    JNIEnv*, jobject, jint mediaId, jint scope) {
    if (!g_initialized || mediaId <= 0) return JNI_FALSE;
    bool ok = g_mediaDisk.setScopeById(static_cast<uint32_t>(mediaId), static_cast<uint8_t>(scope));
    if (ok) publishVdiskIndexToDbAndSiso();
    return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeleteMediaById(
    JNIEnv*, jobject, jint mediaId) {
    if (!g_initialized || mediaId <= 0) return JNI_FALSE;
    bool ok = g_mediaDisk.removeBlobById(static_cast<uint32_t>(mediaId));
    if (ok) publishVdiskIndexToDbAndSiso();
    return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jbyteArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeBuildSyncDeltaFrame(
    JNIEnv* env, jobject, jstring tailJ, jboolean includeDirect) {
    if (!g_initialized || !tailJ) return nullptr;
    auto frame = DanpheVDisk::TitanVdiskSync::buildDeltaHeadFrame(
        g_mediaDisk, jstrToStd(env, tailJ), includeDirect == JNI_TRUE
    );
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(frame.size()));
    if (arr && !frame.empty()) {
        env->SetByteArrayRegion(arr, 0, static_cast<jsize>(frame.size()),
                                reinterpret_cast<const jbyte*>(frame.data()));
    }
    return arr;
}

JNIEXPORT jbyteArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeBuildSyncChunkReq(
    JNIEnv* env, jobject, jint mediaId, jint offset, jint chunkSize) {
    if (!g_initialized || mediaId <= 0 || offset < 0) return nullptr;
    auto frame = DanpheVDisk::TitanVdiskSync::buildChunkReqFrame(
        static_cast<uint32_t>(mediaId), static_cast<uint32_t>(offset),
        static_cast<uint32_t>(chunkSize > 0 ? chunkSize : DanpheVDisk::VS_CHUNK_BYTES)
    );
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(frame.size()));
    if (arr && !frame.empty()) {
        env->SetByteArrayRegion(arr, 0, static_cast<jsize>(frame.size()),
                                reinterpret_cast<const jbyte*>(frame.data()));
    }
    return arr;
}

JNIEXPORT jbyteArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeHandleSyncFrame(
    JNIEnv* env, jobject, jbyteArray frameJ) {
    if (!g_initialized || !frameJ) return nullptr;
    jsize len = env->GetArrayLength(frameJ);
    if (len < 8) return nullptr;
    std::vector<uint8_t> raw(static_cast<size_t>(len));
    env->GetByteArrayRegion(frameJ, 0, len, reinterpret_cast<jbyte*>(raw.data()));
    auto res = g_vdiskSync.handleFrame(g_mediaDisk, raw.data(), raw.size());
    if (res.completed && !res.completedName.empty()) {
        dispatchSisoStringToKotlin(DanpheReg::REG_ASSET_DISK, 2, res.completedName);
        publishVdiskIndexToDbAndSiso();
    }
    if (res.replyFrame.empty()) return nullptr;
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(res.replyFrame.size()));
    if (arr) {
        env->SetByteArrayRegion(arr, 0, static_cast<jsize>(res.replyFrame.size()),
                                reinterpret_cast<const jbyte*>(res.replyFrame.data()));
    }
    return arr;
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeParseDolp(
    JNIEnv* env, jobject, jbyteArray dolpJ) {
    if (!dolpJ) return nullptr;
    jsize len = env->GetArrayLength(dolpJ);
    if (len < 28) return nullptr;
    std::vector<uint8_t> raw(static_cast<size_t>(len));
    env->GetByteArrayRegion(dolpJ, 0, len, reinterpret_cast<jbyte*>(raw.data()));
    auto cap = DanpheVDisk::TitanDolpReader::parse(raw.data(), raw.size());
    if (!cap.valid) return nullptr;

    jclass byteArrCls = env->FindClass("[B");
    jobjectArray out = env->NewObjectArray(2, byteArrCls, nullptr);
    jbyteArray layoutArr = env->NewByteArray(static_cast<jsize>(cap.layoutBytes.size()));
    if (!cap.layoutBytes.empty()) {
        env->SetByteArrayRegion(layoutArr, 0, static_cast<jsize>(cap.layoutBytes.size()),
                                reinterpret_cast<const jbyte*>(cap.layoutBytes.data()));
    }
    jbyteArray metaArr = env->NewByteArray(static_cast<jsize>(cap.metaBytes.size()));
    if (!cap.metaBytes.empty()) {
        env->SetByteArrayRegion(metaArr, 0, static_cast<jsize>(cap.metaBytes.size()),
                                reinterpret_cast<const jbyte*>(cap.metaBytes.data()));
    }
    env->SetObjectArrayElement(out, 0, layoutArr);
    env->SetObjectArrayElement(out, 1, metaArr);
    env->DeleteLocalRef(layoutArr);
    env->DeleteLocalRef(metaArr);
    return out;
}

static void onUnifiedInt(uint16_t reg, uint8_t slot, int32_t value, void*) {
    dispatchSisoIntToKotlin(reg, slot, static_cast<int16_t>(value));
}

static void onUnifiedString(uint16_t reg, uint8_t slot, const char* str, void*) {
    if (str) dispatchSisoStringToKotlin(reg, slot, std::string(str));
}

static void onUnifiedMedia(const TitanUdpHeader* hdr, const void* payload, size_t len, void*) {
    if (!hdr || !g_jvm || !g_bridgeClass || !g_onUdpMediaMethod) return;
    JNIEnv* env = nullptr;
    bool attached = false;
    if (g_jvm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
        if (g_jvm->AttachCurrentThread(&env, nullptr) != JNI_OK) return;
        attached = true;
    }
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(len));
    if (arr) {
        if (payload && len > 0) {
            env->SetByteArrayRegion(arr, 0, static_cast<jsize>(len), reinterpret_cast<const jbyte*>(payload));
        }
        env->CallStaticVoidMethod(
            g_bridgeClass, g_onUdpMediaMethod,
            static_cast<jint>(hdr->packetType),
            static_cast<jint>(hdr->senderId),
            static_cast<jint>(hdr->targetId),
            static_cast<jint>(hdr->codecId),
            arr
        );
        env->DeleteLocalRef(arr);
    }
    if (env->ExceptionCheck()) env->ExceptionClear();
    if (attached) g_jvm->DetachCurrentThread();
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeUnifiedBusInit(
    JNIEnv* env, jobject, jstring hostJ, jint tcpPort, jstring udpHostJ, jint udpPort) {
    if (g_unifiedBus) {
        titan_bus_cleanup(g_unifiedBus);
        g_unifiedBus = nullptr;
    }
    std::string hostStr = hostJ ? jstrToStd(env, hostJ) : "";
    std::string udpHostStr = udpHostJ ? jstrToStd(env, udpHostJ) : "";
    TitanBusConfig cfg{};
    cfg.tcp_host = hostStr.empty() ? nullptr : hostStr.c_str();
    cfg.tcp_port = tcpPort;
    cfg.udp_host = udpHostStr.empty() ? nullptr : udpHostStr.c_str();
    cfg.udp_port = udpPort > 0 ? udpPort : TITAN_UDP_DEFAULT_PORT;
    cfg.on_int = onUnifiedInt;
    cfg.on_string = onUnifiedString;
    cfg.on_media = onUnifiedMedia;
    g_unifiedBus = titan_bus_init(&cfg);
    if (!g_unifiedBus) return JNI_FALSE;
    titan_bus_start(g_unifiedBus, 0);
    return JNI_TRUE;
}

JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeUnifiedBusTxInt(
    JNIEnv*, jobject, jint reg, jint slot, jint value) {
    if (!g_unifiedBus) return -1;
    return titan_bus_tx_int(g_unifiedBus, static_cast<uint16_t>(reg), static_cast<uint8_t>(slot), value);
}

JNIEXPORT jint JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeUnifiedBusSendUdpMedia(
    JNIEnv* env, jobject, jint packetType, jint senderId, jint targetId, jint codecId, jbyteArray payloadJ) {
    if (!g_unifiedBus) return -1;
    jsize len = payloadJ ? env->GetArrayLength(payloadJ) : 0;
    std::vector<uint8_t> buf(static_cast<size_t>(len > 0 ? len : 0));
    if (payloadJ && len > 0) {
        env->GetByteArrayRegion(payloadJ, 0, len, reinterpret_cast<jbyte*>(buf.data()));
    }
    TitanUdpHeader hdr{};
    hdr.signature = TITAN_UDP_SIGNATURE;
    hdr.version = TITAN_UDP_VERSION;
    hdr.packetType = static_cast<uint8_t>(packetType);
    hdr.senderId = senderId;
    hdr.targetId = targetId;
    hdr.codecId = static_cast<uint8_t>(codecId);
    return titan_bus_send_udp_media(g_unifiedBus, &hdr, buf.empty() ? nullptr : buf.data(), buf.size());
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeUnifiedBusStop(JNIEnv*, jobject) {
    if (g_unifiedBus) {
        titan_bus_cleanup(g_unifiedBus);
        g_unifiedBus = nullptr;
    }
}

JNIEXPORT jboolean JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeviceFinderStart(
    JNIEnv* env, jobject, jint listenPort, jint flags, jint tcpPort, jint udpPort,
    jstring selfIdJ, jstring selfNameJ, jstring selfIpJ) {
    std::string selfId = selfIdJ ? jstrToStd(env, selfIdJ) : "";
    std::string selfName = selfNameJ ? jstrToStd(env, selfNameJ) : "";
    std::string selfIp = selfIpJ ? jstrToStd(env, selfIpJ) : "";
    int rc = titan_finder_start(
        listenPort, static_cast<uint8_t>(flags),
        static_cast<uint16_t>(tcpPort), static_cast<uint16_t>(udpPort),
        selfId.c_str(), selfName.c_str(), selfIp.c_str()
    );
    return rc == 0 ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeviceFinderProbe(JNIEnv*, jobject, jint port) {
    titan_finder_probe(port);
}

JNIEXPORT jobjectArray JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeviceFinderGetPeers(JNIEnv* env, jobject) {
    TitanDiscoveredPeer peers[TITAN_FINDER_MAX_PEERS];
    int count = titan_finder_get_peers(peers, TITAN_FINDER_MAX_PEERS);
    jclass strCls = env->FindClass("java/lang/String");
    jobjectArray arr = env->NewObjectArray(count, strCls, nullptr);
    for (int i = 0; i < count; i++) {
        std::string row = std::string(peers[i].peer_id) + "\x1F" +
            peers[i].peer_name + "\x1F" +
            peers[i].ip + "\x1F" +
            std::to_string(peers[i].tcp_port) + "\x1F" +
            std::to_string(peers[i].udp_port) + "\x1F" +
            std::to_string(peers[i].flags);
        jstring s = env->NewStringUTF(row.c_str());
        env->SetObjectArrayElement(arr, i, s);
        env->DeleteLocalRef(s);
    }
    return arr;
}

JNIEXPORT void JNICALL
Java_org_danphe_nativepro_drivers_TitanCppDiskBridge_nativeDeviceFinderStop(JNIEnv*, jobject) {
    titan_finder_stop();
}

} // extern "C"
