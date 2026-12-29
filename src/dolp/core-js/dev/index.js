/**
 * index.js (Dev Coordinator)
 * Danphe-Native Pro
 *
 * Clean, Modular Developer Hub & Server Coordinator.
 * ZERO MONOLITH: Combines HttpDashboardServer, TcpRegisterHighway, HotpatchEngine, and TitanBusWatcher.
 * Kept strictly under 110 lines.
 */

const HttpDashboardServer = require('./HttpDashboardServer');
const TcpRegisterHighway = require('./TcpRegisterHighway');
const { HotpatchEngine } = require('./HotpatchEngine');
const { TitanBusWatcher } = require('./TitanBusWatcher');
const { UdpDeviceFinder } = require('./UdpDeviceFinder');
const { TelemetryBridge } = require('./TelemetryBridge');
const FileWatcher = require('./FileWatcher');

class DanpheDevHub {
    /**
     * @param {object} options
     * @param {number} [options.httpPort=9090]
     * @param {number} [options.tcpPort=9091]
     * @param {string} [options.entryFile]
     */
    constructor(options = {}) {
        this.httpPort = options.httpPort || 9090;
        this.tcpPort = options.tcpPort || 9091;
        this.entryFile = options.entryFile || null;
        this.symbolProvider = options.symbolProvider || null;
        this.telemetryUrl = options.telemetryUrl || null;
        this.repoRoot = options.repoRoot || null;

        this.httpServer = new HttpDashboardServer({ port: this.httpPort, tcpPort: this.tcpPort, entryFile: this.entryFile, repoRoot: this.repoRoot });
        this.tcpHighway = new TcpRegisterHighway({ port: this.tcpPort, appId: options.appId || null });
        this.udpFinder = new UdpDeviceFinder({ tcpPort: this.tcpPort });
        this.hotpatchEngine = new HotpatchEngine();
        this.titanBusWatcher = null;
        this.telemetryBridge = null;

        // Connect live device list provider & TB CRUD broadcaster to dashboard
        this.httpServer.devicesProvider = () => this.tcpHighway.getDeviceList();
        this.httpServer.crudBroadcaster = (pkt) => this.tcpHighway.broadcast(pkt);

        // Sync device counts to HTTP Dashboard
        this.tcpHighway.onDeviceChange = () => {
            this.httpServer.updateStats(this.hotpatchEngine.totalPatchesCount);
        };

        // Persist incoming phone 'TB' CRUD frames (0x2A/0x2C/0x2D) into local TitanDB (/db console)
        this.tcpHighway.onTitanCrud = async (cmd, col, data) => {
            if (!col || col === 'siso_strings' || !data) return;
            try {
                const store = await this.httpServer._getFlipStore();
                const docId = data._id || data.id || data.deviceId || null;
                if (cmd === 0x2D) {
                    if (docId) await store.remove(col, String(docId));
                } else {
                    await store.put(col, data);
                }
            } catch (_) {}
        };
    }

    start(callback) {
        let started = 0;
        const checkDone = () => {
            started++;
            if (started === 2 && callback) callback();
        };

        this.httpServer.start(checkDone);
        this.tcpHighway.start(checkDone);
        this.udpFinder.start();

        if (this.entryFile) {
            this.titanBusWatcher = new TitanBusWatcher({
                targetFile: this.entryFile,
                tcpHighway: this.tcpHighway,
                hotpatchEngine: this.hotpatchEngine,
                symbolProvider: this.symbolProvider,
                repoRoot: this.repoRoot
            });
            this.titanBusWatcher.start();
        }

        if (this.telemetryUrl) {
            this.telemetryBridge = new TelemetryBridge({
                telemetryUrl: this.telemetryUrl,
                tcpHighway: this.tcpHighway,
                symbolProvider: this.symbolProvider
            });
            const prevOnConnect = this.tcpHighway.onClientConnected;
            this.tcpHighway.onClientConnected = (socket, meta) => {
                if (prevOnConnect) prevOnConnect(socket, meta);
                if (this.telemetryBridge) this.telemetryBridge.replayToSocket(socket);
            };
            this.telemetryBridge.start();
        }
    }

    broadcastPatch(reg, header24) {
        const map = new Map([[reg, header24]]);
        this.hotpatchEngine.computeAndDispatch(map, (packet) => {
            this.tcpHighway.broadcast(packet);
            this.httpServer.updateStats(this.tcpHighway.deviceCount, this.hotpatchEngine.totalPatchesCount);
        });
    }

    stop(callback) {
        if (this.telemetryBridge) {
            this.telemetryBridge.stop();
            this.telemetryBridge = null;
        }
        if (this.titanBusWatcher) {
            this.titanBusWatcher.close();
            this.titanBusWatcher = null;
        }
        if (this.udpFinder) this.udpFinder.stop();
        this.httpServer.stop(() => {
            this.tcpHighway.stop(callback);
        });
    }
}

module.exports = {
    DanpheDevHub,
    HttpDashboardServer,
    TcpRegisterHighway,
    HotpatchEngine,
    TitanBusWatcher,
    FileWatcher
};
