/**
 * TitanUIBus.js
 * Danphe-Native Pro
 *
 * Dedicated UI Rendering Highway.
 * Transmits 24-byte component layout packets, visibility, and 120 FPS transformations.
 * Never blocked by background data tasks.
 * Kept strictly under 120 lines.
 */

const { BusType, DualBusProtocol } = require('./DualBusProtocol');

class TitanUIBus {
    constructor() {
        this.packetQueue = [];
        this.subscribers = new Set();
    }

    /**
     * Dispatch an integer UI update (e.g. visibility, opacity).
     * @param {number} reg - 16-bit register
     * @param {number} slot - 8-bit slot
     * @param {number} value - integer value
     */
    tx(reg, slot, value) {
        const packet = DualBusProtocol.frameInt(BusType.UI, reg, slot, value);
        this.emit(packet);
    }

    /**
     * Dispatch a 24-byte component layout packet.
     * @param {number} reg - Component register
     * @param {Uint8Array} header24 - 24-byte binary header
     */
    txLayoutHeader(reg, header24) {
        const packet = DualBusProtocol.frameRawBuffer(BusType.UI, reg, 0, header24);
        this.emit(packet);
    }

    /**
     * Internal emit to subscribers (e.g. Native Siso Engine).
     * @param {Uint8Array} packet
     */
    emit(packet) {
        for (const sub of this.subscribers) {
            try {
                sub(packet);
            } catch (err) {
                console.error('[TitanUIBus Error]', err);
            }
        }
    }

    /**
     * Subscribe to UI bus packets.
     * @param {function(Uint8Array): void} callback
     */
    subscribe(callback) {
        this.subscribers.add(callback);
        return () => this.subscribers.delete(callback);
    }
}

// Global UI Bus Singleton
const uiBus = new TitanUIBus();

module.exports = {
    TitanUIBus,
    uiBus
};
