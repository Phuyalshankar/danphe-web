#ifndef TITAN_SOCKET_CORE_HPP
#define TITAN_SOCKET_CORE_HPP

#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <thread>
#include <atomic>
#include <functional>

#ifndef _WIN32
#include <sys/types.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <netdb.h>
#include <unistd.h>
#include <poll.h>
#endif

#include "TitanRingPool.hpp"

namespace DanpheRelay {

/**
 * Pure C++17 Lightweight Embedded Telemetry Socket Core.
 * - Listens on UDP/TCP port (e.g. 9093) for high-frequency ESP32 / Solar / CAN
 *   6-byte Micro SISO frames ['S','I', regHi, regLo, valHi, valLo] -> TitanRingPool.
 * - Provides lightweight POSIX HTTP GET client for http:// local/LAN REST pulls.
 */
class TitanSocketCore {
public:
    using SisoFrameCallback = std::function<void(uint16_t reg, uint8_t slot, int16_t val)>;

    TitanSocketCore(TitanRingPool& ringPool)
        : m_ring(ringPool), m_running(false), m_udpFd(-1) {}

    ~TitanSocketCore() { stop(); }

    bool startUdpIngest(uint16_t port, SisoFrameCallback onSiso) {
#ifdef _WIN32
        (void)port; (void)onSiso;
        return false;
#else
        if (m_running.load()) return true;

        int fd = ::socket(AF_INET, SOCK_DGRAM, 0);
        if (fd < 0) return false;

        int reuse = 1;
        ::setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));

        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_addr.s_addr = INADDR_ANY;
        addr.sin_port = htons(port);

        if (::bind(fd, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) < 0) {
            ::close(fd);
            return false;
        }

        m_udpFd = fd;
        m_running.store(true);
        m_thread = std::thread([this, onSiso]() {
            uint8_t buf[1500];
            pollfd pfd{};
            pfd.fd = m_udpFd;
            pfd.events = POLLIN;

            while (m_running.load()) {
                int rc = ::poll(&pfd, 1, 200);
                if (rc <= 0) continue;

                ssize_t n = ::recvfrom(m_udpFd, buf, sizeof(buf), 0, nullptr, nullptr);
                if (n <= 0) continue;

                // Push raw telemetry packet into Circular Ring Pool
                m_ring.pushFrame(buf, static_cast<uint32_t>(n));

                // Parse packed 6-byte Micro SISO frames: ['S','I', regHi, regLo, valHi, valLo]
                ssize_t off = 0;
                while (off + 6 <= n) {
                    if (buf[off] == 0x53 && buf[off + 1] == 0x49) {
                        uint16_t reg = (static_cast<uint16_t>(buf[off + 2]) << 8) | buf[off + 3];
                        int16_t val = static_cast<int16_t>((static_cast<uint16_t>(buf[off + 4]) << 8) | buf[off + 5]);
                        if (onSiso) onSiso(reg, 0, val);
                        off += 6;
                    } else {
                        off++;
                    }
                }
            }
        });
        return true;
#endif
    }

    void stop() {
        m_running.store(false);
#ifndef _WIN32
        if (m_udpFd >= 0) {
            ::close(m_udpFd);
            m_udpFd = -1;
        }
#endif
        if (m_thread.joinable()) {
            m_thread.join();
        }
    }

    /**
     * Lightweight C++ HTTP GET for plain http:// LAN/IoT endpoints.
     */
    static int httpGet(const std::string& host, uint16_t port, const std::string& path, std::string& outBody) {
#ifdef _WIN32
        (void)host; (void)port; (void)path; (void)outBody;
        return 0;
#else
        struct addrinfo hints{}, *res = nullptr;
        hints.ai_family = AF_INET;
        hints.ai_socktype = SOCK_STREAM;
        std::string portStr = std::to_string(port);
        if (::getaddrinfo(host.c_str(), portStr.c_str(), &hints, &res) != 0 || !res) {
            return 0;
        }

        int sock = ::socket(res->ai_family, res->ai_socktype, res->ai_protocol);
        if (sock < 0) {
            ::freeaddrinfo(res);
            return 0;
        }

        timeval tv{5, 0};
        ::setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
        ::setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

        if (::connect(sock, res->ai_addr, res->ai_addrlen) < 0) {
            ::close(sock);
            ::freeaddrinfo(res);
            return 0;
        }
        ::freeaddrinfo(res);

        std::string req = "GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nConnection: close\r\n\r\n";
        ::send(sock, req.data(), req.size(), 0);

        std::string raw;
        char chunk[2048];
        ssize_t n;
        while ((n = ::recv(sock, chunk, sizeof(chunk), 0)) > 0) {
            raw.append(chunk, static_cast<size_t>(n));
        }
        ::close(sock);

        size_t hdrEnd = raw.find("\r\n\r\n");
        if (hdrEnd == std::string::npos) return 0;

        int statusCode = 200;
        size_t sp1 = raw.find(' ');
        if (sp1 != std::string::npos && sp1 < hdrEnd) {
            statusCode = std::atoi(raw.c_str() + sp1 + 1);
        }
        outBody = raw.substr(hdrEnd + 4);
        return statusCode;
#endif
    }

private:
    TitanRingPool& m_ring;
    std::atomic<bool> m_running;
    int m_udpFd;
    std::thread m_thread;
};

} // namespace DanpheRelay

#endif // TITAN_SOCKET_CORE_HPP
