'use strict';

const path = require('path');
const fs = require('fs');
const { DevServer } = require('./src/runtime/DevServer');

// Distinct Port for Danphe-Web (to prevent collision with Danphe-Native APK ports 9090/9091)
const httpPort = parseInt(process.env.HTTP_PORT || process.argv[2] || '7080', 10);
const tcpPort = parseInt(process.env.TCP_PORT || process.argv[3] || '7081', 10);

// 🎴 Optional Modbus instrument bridge (solar inverters, meters...): DANPHE_MODBUS_CONFIG=/path/to/modbus.json
let modbusConfig = null;
try {
    const modbusCfgPath = process.env.DANPHE_MODBUS_CONFIG || '';
    if (modbusCfgPath && fs.existsSync(modbusCfgPath)) modbusConfig = JSON.parse(fs.readFileSync(modbusCfgPath, 'utf8'));
} catch (e) { console.warn('⚠️ [Modbus] config load failed:', e.message); }

const devServer = new DevServer({
    host: '0.0.0.0',
    port: tcpPort,
    httpPort: httpPort,
    watchDir: process.env.WATCH_DIR || __dirname,
    modbus: modbusConfig
});

// ⚡ Pure JavaScript Logic Engine (Zero Circuits, Zero Hardware Bloat)
try {
    let appLogic = {};
    const logicPath = path.join(__dirname, 'app.logic.js');
    if (fs.existsSync(logicPath)) {
        appLogic = require(logicPath);
    }

    const stateMap = new Map();

    const tx = (addr, val) => {
        const key = String(addr);
        if (!stateMap.has(key) && stateMap.size >= 10000) {
            console.warn(`⚠️ [State TX] Register cap 10000 reached, dropping new key: ${key}`);
            return;
        }
        stateMap.set(key, val);
        console.log(`📡 [State TX] ${key} = ${val}`);
        if (typeof addr === 'number' || (!isNaN(Number(addr)) && !String(addr).includes(':'))) {
            const numAddr = Number(addr) & 0xFFFF;
            const numVal = typeof val === 'number' ? val : (parseInt(val, 10) || 0);
            devServer.broadcastRegister(numAddr, numVal);
        }
        // Broadcast SSE patch to all browser clients
        devServer._pushSse(JSON.stringify({ type: 'patch', key: key, value: val }));
    };

    const rx = (addr) => {
        const key = String(addr);
        return stateMap.has(key) ? stateMap.get(key) : 0;
    };

    // Attach Pure JS Action Handler
    devServer.attachApp((action, value, deviceId, values) => {
        if (!action) return;
        let actionKey = null;
        if (typeof action === 'number') {
            actionKey = action & 0xFFFF;
        } else if (typeof action === 'string') {
            const clean = action.replace(/^bus:/i, '').trim();
            if (clean.startsWith('0x') || clean.startsWith('0X')) {
                actionKey = parseInt(clean, 16) & 0xFFFF;
            } else if (!isNaN(Number(clean)) && !clean.includes(':')) {
                actionKey = parseInt(clean, 10) & 0xFFFF;
            } else {
                actionKey = clean;
            }
        }

        const handler = appLogic[actionKey] || appLogic[action] || appLogic[String(actionKey)];
        if (typeof handler === 'function') {
            console.log(`⚡ [Pure JS Logic] Executing action: ${actionKey}`);
            try {
                const ctx = { rx, tx, store: null, value, data: value, values: values || {} };
                handler(ctx, ctx);
            } catch (err) {
                console.error(`❌ [Logic Error] ${actionKey}:`, err.message);
            }
            return true;
        } else if (typeof actionKey === 'string' && actionKey.startsWith('nav::')) {
            const page = actionKey.replace(/^nav::/, '').trim().toLowerCase();
            console.log(`🧭 [Navigation Auto-Router] Switched to: ${page}`);
            tx('nav::current', page);
            const pageMap = { 'home': 0, 'telemetry': 1, 'controls': 2, 'settings': 3, 'icons': 4, 'about': 5, 'contact': 6 };
            if (pageMap[page] !== undefined) {
                tx(10, pageMap[page]);
            }
            return true;
        }
        return false;
    }, Object.keys(appLogic));

    console.log('⚡ [Danphe Web] Pure JavaScript Logic Engine Successfully Mounted');

    // 🎴 Flip CRUD demo seed (shared TitanDB with DevServer target: delegation)
    try {
        const TitanDB = require('./src/database/TitanDB');
        const flipDb = new TitanDB({ filePath: require('path').join(__dirname, 'titan_data.wal') });
        if (flipDb.find('items').length === 0) {
            flipDb.put('items', { id: '1', slot_1: 'कीबोर्ड', slot_2: 'gear', slot_4: '1500' });
            flipDb.put('items', { id: '2', slot_1: 'माउस', slot_2: 'input', slot_4: '800' });
            console.log('🎴 [Flip Demo] Seeded 2 items into TitanDB');
        }
        flipDb.close();
    } catch (e) { console.warn('⚠️ [Flip Demo] Seed skipped:', e.message); }
} catch (e) {
    console.warn('⚠️ [Server] Logic mount warning:', e.message);
}

devServer.start().catch((err) => {
    console.error('❌ Failed to start Danphe Dev Server:', err);
    process.exit(1);
});
