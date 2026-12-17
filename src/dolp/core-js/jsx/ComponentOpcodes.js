/**
 * ComponentOpcodes.js
 * Danphe-Native Pro
 *
 * Named opcodes used by the encoder and its tests. Every value here MUST equal
 * the same tag's value in HtmlOpcodes.js — that file is the single authority.
 *
 * 2026-12-06: removed STACK (0x15 = <h3>), GRID (0x18 = <h6>), SCROLL 0x17
 * (0x17 = <h5>) and ICON 0x19 (0x19 = <section>). Those aliases silently
 * disagreed with the HTML table, which is how 0x1E/0x20 became "ScrollView".
 * Kept strictly under 100 lines.
 */

const ComponentOpcode = Object.freeze({
    // Containers
    DIV: 0x10,
    CONTAINER: 0x10,

    // Text & Visual Elements (Aligned with register-plan/01_HTML_DOM_REGISTERS.md)
    TEXT: 0x11,
    SPAN: 0x11,
    P: 0x12,
    BUTTON: 0x20,
    INPUT: 0x21,
    ICON: 0x23,
    IMAGE: 0x30,
    VIDEO: 0x31,
    CANVAS: 0x33,
    SVG: 0x34,
    HR: 0x35,
    SCROLL: 0x37,
    MODAL: 0x3C,

    // Generic Panel / SCADA / Draw VM Primitives (0x58..0x5E)
    GAUGE: 0x58,
    CHART: 0x59,
    DATA_TABLE: 0x5A,
    FLOW_GRAPH: 0x5B,
    METRIC_MATRIX: 0x5C,
    SCHEMA_FORM: 0x5D,
    DRAW_VM: 0x5E,

    // Layout Sizing Constants
    MATCH_PARENT: 0xFFFF,
    WRAP_CONTENT: 0xFFFE
});

module.exports = ComponentOpcode;
