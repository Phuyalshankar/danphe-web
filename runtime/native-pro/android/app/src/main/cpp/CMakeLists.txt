cmake_minimum_required(VERSION 3.22.1)
project("danphe_native_cpp")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# 1. Core DataIO, RingPool, JsonSisoEdge, SocketCore & Unified Transport
set(TRANSPORT_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/transport)

add_library(danphe_vdisk SHARED
    danphe_vdisk_jni.cpp
    ${TRANSPORT_DIR}/titan_tcp_siso.c
    ${TRANSPORT_DIR}/titan_udp_media.c
    ${TRANSPORT_DIR}/titan_unified_bus.c
    ${TRANSPORT_DIR}/titan_device_finder.c
)

target_include_directories(danphe_vdisk PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/vdisk
    ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/relay
    ${TRANSPORT_DIR}
)

find_library(log-lib log)

target_link_libraries(danphe_vdisk
    ${log-lib}
)

# 2. Separate Official C++ ThorVG Vector Module (Lazy + SISO-Isolated)
set(THORVG_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/thorvg)

file(GLOB THORVG_COMMON_SRC "${THORVG_DIR}/src/common/*.cpp")
file(GLOB THORVG_RENDERER_CORE "${THORVG_DIR}/src/renderer/*.cpp")
file(GLOB THORVG_CPU_SRC "${THORVG_DIR}/src/renderer/cpu_engine/*.cpp")
file(GLOB THORVG_RAW_SRC "${THORVG_DIR}/src/loaders/raw/*.cpp")
file(GLOB THORVG_SVG_SRC "${THORVG_DIR}/src/loaders/svg/*.cpp")

add_library(danphe_vector SHARED
    ${THORVG_COMMON_SRC}
    ${THORVG_RENDERER_CORE}
    ${THORVG_CPU_SRC}
    ${THORVG_RAW_SRC}
    ${THORVG_SVG_SRC}
    danphe_thorvg_jni.cpp
)

target_include_directories(danphe_vector PRIVATE
    ${THORVG_DIR}/inc
    ${THORVG_DIR}/src/common
    ${THORVG_DIR}/src/renderer
    ${THORVG_DIR}/src/renderer/cpu_engine
    ${THORVG_DIR}/src/loaders/raw
    ${THORVG_DIR}/src/loaders/svg
)

target_compile_options(danphe_vector PRIVATE
    -O3 -fvisibility=hidden -fdata-sections -ffunction-sections -fno-rtti
)

target_link_options(danphe_vector PRIVATE
    -Wl,--gc-sections -Wl,-s -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384
)

target_compile_definitions(danphe_vector PRIVATE
    THORVG_SVG_LOADER_SUPPORT=1
    THORVG_SW_ENGINE_SUPPORT=1
    THORVG_CPU_ENGINE_SUPPORT=1
    THORVG_THREAD_SUPPORT=1
    TVG_BUILD=1
    NDEBUG=1
)

target_link_libraries(danphe_vector
    android
    jnigraphics
    ${log-lib}
)

# 3. Offline Dolphin-CPP Logic Module (Zero-Network NDK Register Engine)
set(DOLPHIN_LOGIC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/dolphin)

add_library(danphe_dolphin_logic SHARED
    danphe_dolphin_jni.cpp
    ${DOLPHIN_LOGIC_DIR}/danphe_logic_entry.cpp
)

target_include_directories(danphe_dolphin_logic PRIVATE
    ${DOLPHIN_LOGIC_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../core-cpp/relay
)

target_link_options(danphe_dolphin_logic PRIVATE
    -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384
)

target_link_libraries(danphe_dolphin_logic
    ${log-lib}
)
