/**
 * TitanDataBus.js
 * Danphe-Native Pro
 *
 * Dedicated State, Sensor, and Hardware Telemetry Highway.
 * High-throughput asynchronous pipeline for camera frames, audio streams, and form states.
 * Kept strictly under 130 lines.
 */

const { BusType, DualBusProtocol } = require('./DualBusProtocol');

class TitanDataBus {
    constructor() {
        this.subscribers = new Set();
        this.rawBufferSubscribers = new Set();
    }

    /**
     * Transmit primitive value (integer or string) on the Data Bus.
     * @param {number} reg
     * @param {number} slot
     * @param {number|string} value
     */
    tx(reg, slot, value) {
        let packet;
        if (typeof value === 'number') {
            packet = DualBusProtocol.frameInt(BusType.DATA, reg, slot, value);
        } else {
            packet = DualBusProtocol.frameString(BusType.DATA, reg, slot, String(value));
        }
        this.emit(packet);
    }

    /**
     * Transmit raw binary buffer (e.g. PCM Audio chunk).
     * @param {number} reg
     * @param {number} slot
     * @param {Uint8Array} buffer
     */
    txBuffer(reg, slot, buffer) {
        const packet = DualBusProtocol.frameRawBuffer(BusType.DATA, reg, slot, buffer);
        this.emit(packet);
    }

    /**
     * Internal emit to subscribers.
     * @param {Uint8Array} packet
     */
    emit(packet) {
        for (const sub of this.subscribers) {
            try {
                sub(packet);
            } catch (err) {
                console.error('[TitanDataBus Error]', err);
            }
        }
    }

    /**
     * Subscribe to incoming packets.
     * @param {function(Uint8Array): void} callback
     */
    subscribe(callback) {
        this.subscribers.add(callback);
        return () => this.subscribers.delete(callback);
    }
}

// Global Data Bus Singleton
const dataBus = new TitanDataBus();

module.exports = {
    TitanDataBus,
    dataBus
};
