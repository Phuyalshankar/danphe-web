#include "titan_device_finder.h"
#include <string.h>
#include <stdio.h>

#ifdef _WIN32
  #include <winsock2.h>
  #include <ws2tcpip.h>
  typedef SOCKET finder_sock_t;
  #define FINDER_INVALID_SOCK INVALID_SOCKET
  #define finder_close_sock closesocket
#else
  #include <unistd.h>
  #include <pthread.h>
  #include <sys/types.h>
  #include <sys/socket.h>
  #include <sys/time.h>
  #include <netinet/in.h>
  #include <arpa/inet.h>
  typedef int finder_sock_t;
  #define FINDER_INVALID_SOCK (-1)
  #define finder_close_sock close
#endif

static uint64_t finder_now_ms(void) {
#ifdef _WIN32
    return (uint64_t)GetTickCount64();
#else
    struct timeval tv;
    gettimeofday(&tv, NULL);
    return (uint64_t)tv.tv_sec * 1000ULL + (uint64_t)(tv.tv_usec / 1000ULL);
#endif
}

static size_t clamp_str_len(const char* s, size_t cap) {
    if (!s) return 0;
    size_t n = strlen(s);
    return n > cap ? cap : n;
}

int titan_finder_encode(
    uint8_t kind, uint8_t flags, uint16_t tcp_port, uint16_t udp_port,
    const char* peer_id, const char* peer_name, const char* ip,
    uint8_t* out_buf, size_t max_len
) {
    if (!out_buf) return -1;
    size_t id_len = clamp_str_len(peer_id, 63);
    size_t name_len = clamp_str_len(peer_name, 63);
    size_t ip_len = clamp_str_len(ip, 47);
    size_t total = TITAN_FINDER_HEADER_SIZE + id_len + name_len + ip_len;
    if (total > max_len) return -1;

    out_buf[0] = TITAN_FINDER_MAGIC_0;
    out_buf[1] = TITAN_FINDER_MAGIC_1;
    out_buf[2] = kind;
    out_buf[3] = flags;
    out_buf[4] = (uint8_t)((tcp_port >> 8) & 0xFF);
    out_buf[5] = (uint8_t)(tcp_port & 0xFF);
    out_buf[6] = (uint8_t)((udp_port >> 8) & 0xFF);
    out_buf[7] = (uint8_t)(udp_port & 0xFF);
    out_buf[8] = (uint8_t)id_len;
    out_buf[9] = (uint8_t)name_len;
    out_buf[10] = (uint8_t)ip_len;

    size_t off = TITAN_FINDER_HEADER_SIZE;
    if (id_len > 0) { memcpy(out_buf + off, peer_id, id_len); off += id_len; }
    if (name_len > 0) { memcpy(out_buf + off, peer_name, name_len); off += name_len; }
    if (ip_len > 0) { memcpy(out_buf + off, ip, ip_len); off += ip_len; }
    return (int)off;
}

int titan_finder_decode(const uint8_t* buf, size_t len, TitanDiscoveredPeer* out_peer) {
    if (!buf || !out_peer || len < TITAN_FINDER_HEADER_SIZE) return -1;
    if (buf[0] != TITAN_FINDER_MAGIC_0 || buf[1] != TITAN_FINDER_MAGIC_1) return -1;

    uint8_t id_len = buf[8];
    uint8_t name_len = buf[9];
    uint8_t ip_len = buf[10];
    size_t needed = (size_t)TITAN_FINDER_HEADER_SIZE + id_len + name_len + ip_len;
    if (len < needed) return -1;

    memset(out_peer, 0, sizeof(*out_peer));
    out_peer->kind = buf[2];
    out_peer->flags = buf[3];
    out_peer->tcp_port = (uint16_t)(((uint16_t)buf[4] << 8) | buf[5]);
    out_peer->udp_port = (uint16_t)(((uint16_t)buf[6] << 8) | buf[7]);

    size_t off = TITAN_FINDER_HEADER_SIZE;
    size_t cp_id = id_len < 63 ? id_len : 63;
    size_t cp_name = name_len < 63 ? name_len : 63;
    size_t cp_ip = ip_len < 47 ? ip_len : 47;

    if (cp_id > 0) memcpy(out_peer->peer_id, buf + off, cp_id);
    off += id_len;
    if (cp_name > 0) memcpy(out_peer->peer_name, buf + off, cp_name);
    off += name_len;
    if (cp_ip > 0) memcpy(out_peer->ip, buf + off, cp_ip);
    out_peer->last_seen_ms = finder_now_ms();
    return 0;
}

static finder_sock_t g_sock = FINDER_INVALID_SOCK;
static volatile int g_running = 0;
static int g_port = TITAN_FINDER_DEFAULT_PORT;
static uint8_t g_flags = 0;
static uint16_t g_tcp_port = 9091;
static uint16_t g_udp_port = 9093;
static char g_self_id[64] = {0};
static char g_self_name[64] = {0};
static char g_self_ip[48] = {0};
static TitanDiscoveredPeer g_peers[TITAN_FINDER_MAX_PEERS];
static int g_peer_count = 0;

#ifndef _WIN32
static pthread_t g_thread;
static int g_thread_started = 0;
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
#endif

static void upsert_peer(const TitanDiscoveredPeer* peer, const char* src_ip) {
    if (!peer || peer->peer_id[0] == '\0') return;
    if (strcmp(peer->peer_id, g_self_id) == 0) return;

    TitanDiscoveredPeer entry = *peer;
    if (entry.ip[0] == '\0' && src_ip && src_ip[0] != '\0') {
        strncpy(entry.ip, src_ip, sizeof(entry.ip) - 1);
    }

#ifndef _WIN32
    pthread_mutex_lock(&g_lock);
#endif
    int found = -1;
    for (int i = 0; i < g_peer_count; i++) {
        if (strcmp(g_peers[i].peer_id, entry.peer_id) == 0) {
            found = i;
            break;
        }
    }
    if (found >= 0) {
        g_peers[found] = entry;
    } else if (g_peer_count < TITAN_FINDER_MAX_PEERS) {
        g_peers[g_peer_count++] = entry;
    }
#ifndef _WIN32
    pthread_mutex_unlock(&g_lock);
#endif
}

static void send_packet_to(const char* ip, int port, uint8_t kind) {
    if (g_sock == FINDER_INVALID_SOCK || !ip) return;
    uint8_t pkt[256];
    int pkt_len = titan_finder_encode(
        kind, g_flags, g_tcp_port, g_udp_port,
        g_self_id, g_self_name, g_self_ip, pkt, sizeof(pkt)
    );
    if (pkt_len <= 0) return;

    struct sockaddr_in dst;
    memset(&dst, 0, sizeof(dst));
    dst.sin_family = AF_INET;
    dst.sin_port = htons((uint16_t)port);
    if (inet_pton(AF_INET, ip, &dst.sin_addr) == 1) {
        sendto(g_sock, (const char*)pkt, pkt_len, 0, (struct sockaddr*)&dst, sizeof(dst));
    }
}

#ifndef _WIN32
static void* finder_loop(void* arg) {
    (void)arg;
    uint8_t buf[512];
    while (g_running && g_sock != FINDER_INVALID_SOCK) {
        struct sockaddr_in src;
        socklen_t slen = sizeof(src);
        ssize_t n = recvfrom(g_sock, buf, sizeof(buf), 0, (struct sockaddr*)&src, &slen);
        if (n <= 0) continue;

        TitanDiscoveredPeer peer;
        if (titan_finder_decode(buf, (size_t)n, &peer) != 0) continue;

        char src_ip[48] = {0};
        inet_ntop(AF_INET, &src.sin_addr, src_ip, sizeof(src_ip));
        upsert_peer(&peer, src_ip);

        if (peer.kind == TITAN_FINDER_KIND_PROBE && strcmp(peer.peer_id, g_self_id) != 0) {
            send_packet_to(src_ip, ntohs(src.sin_port), TITAN_FINDER_KIND_ANNOUNCE);
        }
    }
    return NULL;
}
#endif

int titan_finder_start(
    int listen_port, uint8_t flags, uint16_t tcp_port, uint16_t udp_port,
    const char* self_id, const char* self_name, const char* self_ip
) {
    titan_finder_stop();
    g_port = listen_port > 0 ? listen_port : TITAN_FINDER_DEFAULT_PORT;
    g_flags = flags;
    g_tcp_port = tcp_port;
    g_udp_port = udp_port;
    memset(g_self_id, 0, sizeof(g_self_id));
    memset(g_self_name, 0, sizeof(g_self_name));
    memset(g_self_ip, 0, sizeof(g_self_ip));
    if (self_id) strncpy(g_self_id, self_id, sizeof(g_self_id) - 1);
    if (self_name) strncpy(g_self_name, self_name, sizeof(g_self_name) - 1);
    if (self_ip) strncpy(g_self_ip, self_ip, sizeof(g_self_ip) - 1);

    g_sock = socket(AF_INET, SOCK_DGRAM, 0);
    if (g_sock == FINDER_INVALID_SOCK) return -1;

    int yes = 1;
    setsockopt(g_sock, SOL_SOCKET, SO_REUSEADDR, (const char*)&yes, sizeof(yes));
    setsockopt(g_sock, SOL_SOCKET, SO_BROADCAST, (const char*)&yes, sizeof(yes));

#ifndef _WIN32
    struct timeval tv;
    tv.tv_sec = 0;
    tv.tv_usec = 400000;
    setsockopt(g_sock, SOL_SOCKET, SO_RCVTIMEO, (const char*)&tv, sizeof(tv));
#endif

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    addr.sin_port = htons((uint16_t)g_port);
    if (bind(g_sock, (struct sockaddr*)&addr, sizeof(addr)) != 0) {
        finder_close_sock(g_sock);
        g_sock = FINDER_INVALID_SOCK;
        return -1;
    }

    struct ip_mreq mreq;
    memset(&mreq, 0, sizeof(mreq));
    if (inet_pton(AF_INET, TITAN_FINDER_MCAST_GROUP, &mreq.imr_multiaddr) == 1) {
        mreq.imr_interface.s_addr = htonl(INADDR_ANY);
        setsockopt(g_sock, IPPROTO_IP, IP_ADD_MEMBERSHIP, (const char*)&mreq, sizeof(mreq));
    }

    g_running = 1;
#ifndef _WIN32
    if (pthread_create(&g_thread, NULL, finder_loop, NULL) != 0) {
        g_running = 0;
        finder_close_sock(g_sock);
        g_sock = FINDER_INVALID_SOCK;
        return -1;
    }
    g_thread_started = 1;
#endif
    return 0;
}

int titan_finder_probe(int port) {
    int p = port > 0 ? port : g_port;
    send_packet_to("255.255.255.255", p, TITAN_FINDER_KIND_PROBE);
    send_packet_to(TITAN_FINDER_MCAST_GROUP, p, TITAN_FINDER_KIND_PROBE);
    return 0;
}

int titan_finder_get_peers(TitanDiscoveredPeer* out_peers, int max_peers) {
    if (!out_peers || max_peers <= 0) return 0;
#ifndef _WIN32
    pthread_mutex_lock(&g_lock);
#endif
    int count = g_peer_count < max_peers ? g_peer_count : max_peers;
    for (int i = 0; i < count; i++) out_peers[i] = g_peers[i];
#ifndef _WIN32
    pthread_mutex_unlock(&g_lock);
#endif
    return count;
}

void titan_finder_clear(void) {
#ifndef _WIN32
    pthread_mutex_lock(&g_lock);
#endif
    g_peer_count = 0;
#ifndef _WIN32
    pthread_mutex_unlock(&g_lock);
#endif
}

void titan_finder_stop(void) {
    g_running = 0;
    if (g_sock != FINDER_INVALID_SOCK) {
        finder_close_sock(g_sock);
        g_sock = FINDER_INVALID_SOCK;
    }
#ifndef _WIN32
    if (g_thread_started) {
        pthread_join(g_thread, NULL);
        g_thread_started = 0;
    }
#endif
}
