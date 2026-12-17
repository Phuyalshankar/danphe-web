/**
 * DualBusProtocol.js
 * Danphe-Native Pro Dual-Bus & SISO Engine
 *
 * Deterministic Binary Packet Framing & SISO Protocol.
 * STRICT ZERO JSON POLICY: No JSON.stringify, no JSON.parse.
 * Kept strictly under 150 lines.
 */

const BusType = Object.freeze({
    UI: 0x01,   // Dedicated 120 FPS Rendering & View Highway
    DATA: 0x02  // Dedicated High-Throughput State & Hardware Highway
});

const PacketOpcode = Object.freeze({
    WRITE_INT: 0x01,
    WRITE_STRING: 0x02,
    WRITE_BUFFER: 0x03,
    BATCH_LAYOUT: 0x04
});

class DualBusProtocol {
    /**
     * Frame an integer value into a binary SISO packet.
     * Header format: [Bus: 1B] [Opcode: 1B] [Reg: 2B] [Slot: 1B] [Len: 2B] [Int32: 4B] = 11 Bytes
     *
     * @param {number} bus - BusType.UI or BusType.DATA
     * @param {number} reg - 16-bit register address
     * @param {number} slot - 8-bit slot index
     * @param {number} value - 32-bit signed integer value
     * @returns {Uint8Array}
     */
    static frameInt(bus, reg, slot, value) {
        const buffer = new Uint8Array(11);
        const view = new DataView(buffer.buffer);

        buffer[0] = bus & 0xFF;
        buffer[1] = PacketOpcode.WRITE_INT;
        view.setUint16(2, reg, false);
        buffer[4] = slot & 0xFF;
        view.setUint16(5, 4, false); // Length = 4 bytes for Int32
        view.setInt32(7, value, false);

        return buffer;
    }

    /**
     * Frame a UTF-8 string into a binary SISO packet (Zero JSON).
     *
     * @param {number} bus
     * @param {number} reg
     * @param {number} slot
     * @param {string} text
     * @returns {Uint8Array}
     */
    static frameString(bus, reg, slot, text) {
        const strBytes = Buffer.from(text, 'utf-8');
        const strLen = strBytes.length;
        const totalLen = 7 + strLen;

        const buffer = new Uint8Array(totalLen);
        const view = new DataView(buffer.buffer);

        buffer[0] = bus & 0xFF;
        buffer[1] = PacketOpcode.WRITE_STRING;
        view.setUint16(2, reg, false);
        buffer[4] = slot & 0xFF;
        view.setUint16(5, strLen, false);

        buffer.set(strBytes, 7);
        return buffer;
    }

    /**
     * Frame a raw binary buffer (e.g. PCM Audio chunk or Camera Frame).
     *
     * @param {number} bus
     * @param {number} reg
     * @param {number} slot
     * @param {Uint8Array} payloadBuffer
     * @returns {Uint8Array}
     */
    static frameRawBuffer(bus, reg, slot, payloadBuffer) {
        const payloadLen = payloadBuffer.length;
        const totalLen = 7 + payloadLen;

        const buffer = new Uint8Array(totalLen);
        const view = new DataView(buffer.buffer);

        buffer[0] = bus & 0xFF;
        buffer[1] = PacketOpcode.WRITE_BUFFER;
        view.setUint16(2, reg, false);
        buffer[4] = slot & 0xFF;
        view.setUint16(5, payloadLen, false);

        buffer.set(payloadBuffer, 7);
        return buffer;
    }

    /**
     * Unframe a binary SISO packet.
     * @param {Uint8Array} buffer
     * @returns {object}
     */
    static unframe(buffer) {
        if (buffer.length < 7) throw new Error("Packet buffer too short");
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

        const bus = buffer[0];
        const opcode = buffer[1];
        const reg = view.getUint16(2, false);
        const slot = buffer[4];
        const payloadLen = view.getUint16(5, false);

        let payload = null;
        if (opcode === PacketOpcode.WRITE_INT) {
            payload = view.getInt32(7, false);
        } else if (opcode === PacketOpcode.WRITE_STRING) {
            const rawBytes = buffer.subarray(7, 7 + payloadLen);
            payload = Buffer.from(rawBytes).toString('utf-8');
        } else if (opcode === PacketOpcode.WRITE_BUFFER) {
            payload = buffer.subarray(7, 7 + payloadLen);
        }

        return { bus, opcode, reg, slot, payloadLen, payload };
    }
}

module.exports = {
    BusType,
    PacketOpcode,
    DualBusProtocol
};
