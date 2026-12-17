/**
 * HotpatchEngine.js
 * Danphe-Native Pro
 *
 * Computes 24-byte binary layout diffs per register address and formats surgical hotpatch packets.
 * Supports:
 *   - 0x01: FULL_RELOAD (Binary Bundle)
 *   - 0x02: PATCH_SCREEN (Screen Components + String Pool)
 *   - 0x03: PATCH_COMPONENT (Single 24-byte Component by Index)
 *   - 0x05: HOTPATCH_REGISTER (Direct 16-Bit Register Ingest)
 * Kept strictly under 130 lines.
 */

const OP_FULL_RELOAD = 0x01;
const OP_PATCH_SCREEN = 0x02;
const OP_PATCH_COMPONENT = 0x03;
const OP_HOTPATCH_REGISTER = 0x05;

class HotpatchEngine {
    constructor() {
        this.previousRegisterTable = new Map(); // regAddress -> 24-byte Uint8Array
        this.totalPatchesCount = 0;
    }

    /**
     * Compute diffs across registered components and invoke onPatch for modified ones.
     * @param {Map<number, Uint8Array>} newComponents
     * @param {function(Buffer, number): void} onPatch
     * @returns {number} Number of patched registers
     */
    computeAndDispatch(newComponents, onPatch) {
        let count = 0;
        let index = 0;

        for (const [reg, newHeader] of newComponents) {
            const oldHeader = this.previousRegisterTable.get(reg);

            if (!oldHeader || !this.areBuffersEqual(oldHeader, newHeader)) {
                const packet = this.createPatchPacket(reg, newHeader);
                if (onPatch) onPatch(packet, reg, index);

                this.previousRegisterTable.set(reg, newHeader);
                count++;
                this.totalPatchesCount++;
            }
            index++;
        }

        return count;
    }

    /** Framed 0x03 PATCH_COMPONENT: [CMD 0x03] [LEN 4B LE (26)] [INDEX 2B LE] [HEADER 24B] */
    createPatchComponentPacket(index, header24) {
        const msg = Buffer.alloc(5 + 2 + 24);
        msg.writeUInt8(OP_PATCH_COMPONENT, 0);
        msg.writeUInt32LE(26, 1);
        msg.writeUInt16LE(index, 5);
        Buffer.from(header24).copy(msg, 7);
        return msg;
    }

    /** Framed 0x02 PATCH_SCREEN: [CMD 0x02] [LEN 4B LE] [nameLen 1B] [name] [compCount 4B] [rawLen 4B] [comps 24B*N] [raw] */
    createPatchScreenPacket(screenName, compBytes, rawData = Buffer.alloc(0)) {
        const nameBuf = Buffer.from(screenName, 'utf8');
        const compBuf = Buffer.from(compBytes);
        const compCount = (compBuf.length / 24) | 0;
        const payloadLen = 1 + nameBuf.length + 4 + 4 + compBuf.length + rawData.length;
        const msg = Buffer.alloc(5 + payloadLen);

        msg.writeUInt8(OP_PATCH_SCREEN, 0);
        msg.writeUInt32LE(payloadLen, 1);

        let offset = 5;
        msg.writeUInt8(nameBuf.length, offset++);
        nameBuf.copy(msg, offset); offset += nameBuf.length;
        msg.writeUInt32LE(compCount, offset); offset += 4;
        msg.writeUInt32LE(rawData.length, offset); offset += 4;
        compBuf.copy(msg, offset); offset += compBuf.length;
        Buffer.from(rawData).copy(msg, offset);

        return msg;
    }

    /** Framed 0x01 FULL_RELOAD: [CMD 0x01] [LEN 4B LE] [layoutLen 4B LE] [layout bytes] [meta bytes] */
    createFullReloadPacket(layoutBuffer, metaBuffer) {
        const lBuf = Buffer.from(layoutBuffer);
        const mBuf = metaBuffer ? Buffer.from(metaBuffer) : Buffer.alloc(0);
        const payloadLen = 4 + lBuf.length + mBuf.length;
        const msg = Buffer.alloc(5 + payloadLen);
        msg.writeUInt8(OP_FULL_RELOAD, 0);
        msg.writeUInt32LE(payloadLen, 1);
        msg.writeUInt32LE(lBuf.length, 5);
        lBuf.copy(msg, 9);
        if (mBuf.length > 0) {
            mBuf.copy(msg, 9 + lBuf.length);
        }
        return msg;
    }

    /** Legacy / SISO Direct Register Packet: [0x05] [Reg 2B] [Header 24B] */
    createPatchPacket(regAddress, header24) {
        const packet = Buffer.alloc(27);
        packet.writeUInt8(OP_HOTPATCH_REGISTER, 0);
        packet.writeUInt16BE(regAddress, 1);
        Buffer.from(header24).copy(packet, 3);
        return packet;
    }

    areBuffersEqual(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    }
}

module.exports = {
    HotpatchEngine,
    OP_FULL_RELOAD,
    OP_PATCH_SCREEN,
    OP_PATCH_COMPONENT,
    OP_HOTPATCH_REGISTER
};
