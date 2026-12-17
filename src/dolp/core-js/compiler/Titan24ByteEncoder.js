/**
 * Titan24ByteEncoder.js
 * Danphe-Native Pro Compiler
 *
 * Encodes component layout, CSS styles, and register bindings into a strict 24-byte binary block.
 * ZERO STRING POOL: All geometry, colors, paddings, and coordinates are fully self-contained in 24 bytes.
 * Kept strictly under 250 lines.
 */

'use strict';

const ComponentOpcode = require('../jsx/ComponentOpcodes');
const { resolveHtmlTag, HtmlOpcode } = require('../jsx/HtmlOpcodes');
const Tailwind12BankRegistry = require('../tailwind/Tailwind12BankRegistry');

class Titan24ByteEncoder {
    /**
     * Encode component parameters into a pure 24-byte binary Uint8Array.
     *
     * @param {object} params
     * @param {number} [params.opcode] - Component Opcode (e.g. 0x10 Div, 0x20 Button)
     * @param {string} [params.tag] - HTML tag name (e.g. 'div', 'button', 'h1')
     * @param {string} [params.className=""] - Tailwind style class string
     * @param {number} [params.childCount=0] - Number of direct child elements
     * @param {number} [params.regAddress=0] - 16-bit register address (0x0000 - 0xFFFF)
     * @param {number} [params.txReg=0] - 16-bit hardware tx register
     * @param {number} [params.rxReg=0] - 16-bit hardware rx register
     * @param {number} [params.slot=0] - Register slot index
     * @returns {Uint8Array} 24-byte binary header
     */
    static encode(params) {
        const buffer = new Uint8Array(24);
        const view = new DataView(buffer.buffer);

        const className = params.className || '';
        const childCount = params.childCount || 0;
        const regAddress = params.regAddress || 0;

        // Parse through the 13 Tailwind Register Banks with fault isolation FIRST
        const state = Tailwind12BankRegistry.parseClasses(className);

        // Determine opcode: scroll container gets priority, then explicit params, then tag resolution
        let opcode;
        if (state.isScrollContainer) {
            opcode = HtmlOpcode.scroll || 0x37;
        } else if (params.opcode !== undefined) {
            opcode = params.opcode;
        } else if (params.tag) {
            opcode = resolveHtmlTag(params.tag);
        } else {
            opcode = HtmlOpcode.div;
        }

        // --- BYTE PACKING (24 Bytes Exact aligned with Android ProViewFactory & ComponentHeader24) ---
        // Byte 0: Flex (4b) | Gravity (4b)
        buffer[0] = ((state.flex & 0x0F) << 4) | (state.gravity & 0x0F);

        // Byte 1: Opcode
        buffer[1] = opcode & 0xFF;

        // Byte 2: BG Shade (0..255 continuous scale)
        buffer[2] = state.bgShade & 0xFF;

        // Byte 3: BG Color ID (PALETTE_MAP)
        buffer[3] = state.bgColorId & 0xFF;

        // Bytes 4-7: Padding [Top, Right, Bottom, Left]
        buffer[4] = state.paddingTop & 0xFF;
        buffer[5] = state.paddingRight & 0xFF;
        buffer[6] = state.paddingBottom & 0xFF;
        buffer[7] = state.paddingLeft & 0xFF;

        // Bytes 8-11: Margin [Top, Right, Bottom, Left]
        buffer[8] = state.marginTop & 0xFF;
        buffer[9] = state.marginRight & 0xFF;
        buffer[10] = state.marginBottom & 0xFF;
        buffer[11] = state.marginLeft & 0xFF;

        // Byte 12: Direction (high 1b: 1=row, 0=col) | Gap (low 7b: 0..127)
        // Trust Bank05 state.dir (never match lg:flex-row/md:flex-row via substring); HTML <button> (0x20) defaults row unless flex-col.
        const isButtonRowDefault = (opcode === 0x20 && state.dirSlot === undefined);
        const isRow = (state.dir === 1 || isButtonRowDefault) ? 1 : 0;
        const axisGap = isRow === 1
            ? (state.gap || state.gapX || 0)
            : (state.gap || state.gapY || 0);
        const defaultBtnGap = (isButtonRowDefault && axisGap === 0 && childCount > 1) ? 6 : axisGap;
        const gapVal = Math.min(127, Math.max(0, defaultBtnGap));
        buffer[12] = ((isRow & 0x01) << 7) | (gapVal & 0x7F);

        // Byte 13: Child Count
        buffer[13] = childCount & 0xFF;

        // Bytes 14-15: Signature Flags (bit 8: flex-wrap | low byte: opacity 4b | elevation 4b)
        const wrapBit = state.wrap === 1 ? 1 : 0;
        const opacityNibble = Math.round(state.opacity * 15) & 0x0F;
        const elevNibble = Math.min(15, state.elevation) & 0x0F;
        const flags = (wrapBit << 8) | (opacityNibble << 4) | elevNibble;
        view.setUint16(14, flags, false);

        // Bytes 16-17: Width 16-bit Big-Endian (MATCH_PARENT 0xFFFF, WRAP_CONTENT 0xFFFE, or explicit dp)
        view.setUint16(16, state.width, false);

        // Bytes 18-19: Height 16-bit Big-Endian (MATCH_PARENT 0xFFFF, WRAP_CONTENT 0xFFFE, or explicit dp)
        view.setUint16(18, state.height, false);

        // Byte 20: Corner Radius (0..255)
        buffer[20] = state.radius & 0xFF;

        // Byte 21: Border Width Code (3b: 0=0, 1=1, 2=2, 3=4, 4=8) | Border Color ID (5b: 0..31)
        let widthCode = 0;
        if (state.borderWidth >= 8) widthCode = 4;
        else if (state.borderWidth >= 4) widthCode = 3;
        else if (state.borderWidth >= 2) widthCode = 2;
        else if (state.borderWidth >= 1) widthCode = 1;
        buffer[21] = ((widthCode & 0x07) << 5) | (state.borderColorId & 0x1F);

        // Bytes 22-23: Register 16-bit Big-Endian
        view.setUint16(22, regAddress, false);

        return buffer;
    }

    /**
     * Decode 24-byte buffer into a readable diagnostics object.
     * @param {Uint8Array} buffer
     * @returns {object}
     */
    static decode(buffer) {
        if (buffer.length < 24) throw new Error("Buffer must be at least 24 bytes");
        const view = new DataView(buffer.buffer, buffer.byteOffset, 24);

        const borderByte = buffer[21];
        const widthCode = (borderByte >> 5) & 0x07;
        const borderWidth = [0, 1, 2, 4, 8][widthCode] || 0;
        const borderColorId = borderByte & 0x1F;

        return {
            flex: (buffer[0] >> 4) & 0x0F,
            gravity: buffer[0] & 0x0F,
            opcode: buffer[1],
            bgShade: buffer[2],
            bgColorId: buffer[3],
            padding: [buffer[4], buffer[5], buffer[6], buffer[7]],
            margin: [buffer[8], buffer[9], buffer[10], buffer[11]],
            dir: (buffer[12] >> 7) & 0x01,
            gap: buffer[12] & 0x7F,
            childCount: buffer[13],
            flags: view.getUint16(14, false),
            width: view.getUint16(16, false),
            height: view.getUint16(18, false),
            radius: buffer[20],
            border: buffer[21],
            borderWidth: borderWidth,
            borderColorId: borderColorId,
            regAddress: view.getUint16(22, false)
        };
    }
}

module.exports = Titan24ByteEncoder;
