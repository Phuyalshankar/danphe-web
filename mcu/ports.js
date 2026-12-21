'use strict';

/**
 * mcu/ports.js
 * Serial (COM) port discovery for the MCU flash pipeline.
 *
 * Primary: optional `serialport` dependency (reports USB vendorId).
 * Fallback: `arduino-cli board list --format json` (cross-platform, no deps).
 */

const { execFile } = require('child_process');

// USB vendor IDs of common MCU/ESP bridge chips -> friendly name + ESP hint.
const VENDOR_MAP = {
    '1a86': { vendor: 'WCH (CH340/CH9102)', isEsp: true },
    '10c4': { vendor: 'Silicon Labs (CP210x)', isEsp: true },
    '0403': { vendor: 'FTDI', isEsp: true },
    '303a': { vendor: 'Espressif', isEsp: true },
    '2341': { vendor: 'Arduino', isEsp: false }
};

function normalizeVendor(vid) {
    return String(vid || '').toLowerCase().replace(/^0x/, '');
}

async function listViaSerialport() {
    let SerialPort;
    try {
        ({ SerialPort } = require('serialport'));
    } catch (_) {
        return null;
    }
    try {
        const list = await SerialPort.list();
        return list.map(p => {
            const vid = normalizeVendor(p.vendorId);
            const meta = VENDOR_MAP[vid] || {};
            return {
                path: p.path,
                manufacturer: p.manufacturer || meta.vendor || '',
                vendorId: vid,
                productId: normalizeVendor(p.productId),
                serialNumber: p.serialNumber || '',
                isEsp: Boolean(meta.isEsp)
            };
        });
    } catch (_) {
        return null;
    }
}

function listViaArduinoCli() {
    return new Promise(resolve => {
        execFile('arduino-cli', ['board', 'list', '--format', 'json'], { timeout: 15000 }, (err, stdout) => {
            if (err || !stdout) return resolve([]);
            try {
                const data = JSON.parse(stdout);
                const detected = (data.detected_ports || [])
                    .filter(p => p.port && p.port.protocol === 'serial');
                resolve(detected.map(p => {
                    const boards = p.matching_boards || [];
                    return {
                        path: p.port.address,
                        manufacturer: (boards[0] && boards[0].name) || p.port.protocol_label || '',
                        vendorId: '',
                        productId: '',
                        serialNumber: '',
                        isEsp: boards.some(b => /esp/i.test(b.name || ''))
                    };
                }));
            } catch (_) {
                resolve([]);
            }
        });
    });
}

/**
 * List available serial ports. Returns [] on failure (never throws).
 */
async function listSerialPorts() {
    const viaSerial = await listViaSerialport();
    if (viaSerial && viaSerial.length) return viaSerial;
    const viaCli = await listViaArduinoCli();
    if (viaCli && viaCli.length) return viaCli;
    return viaSerial || [];
}

module.exports = { listSerialPorts, VENDOR_MAP };
