/**
 * HtmlOpcodes.js
 * Danphe-Native Pro
 *
 * 100% Pure HTML Tag to Register Opcode Mapping.
 * ZERO custom view classes (No Row, No Column).
 * Kept strictly under 150 lines.
 */

'use strict';

const HtmlOpcode = Object.freeze({
    // --- Containers & Semantic Structure ---
    div: 0x10,
    Div: 0x10,
    DIV: 0x10,
    section: 0x19,
    main: 0x1A,
    header: 0x1B,
    footer: 0x1C,
    nav: 0x1D,
    aside: 0x1E,
    article: 0x1F,
    form: 0x24,
    appbar: 0x25,
    AppBar: 0x25,
    APPBAR: 0x25,
    tabbar: 0x26,
    TabBar: 0x26,
    TABBAR: 0x26,

    // --- Typography & Text Elements ---
    span: 0x11,
    p: 0x12,
    h1: 0x13,
    h2: 0x14,
    h3: 0x15,
    h4: 0x16,
    h5: 0x17,
    h6: 0x18,
    label: 0x23,
    icon: 0x23,
    Icon: 0x23,
    ICON: 0x23,
    i: 0x23,
    I: 0x23,
    a: 0x27,

    // --- Interactive & Form Controls ---
    button: 0x20,
    Button: 0x20,
    BUTTON: 0x20,
    input: 0x21,
    textarea: 0x22,
    
    // --- Form Input Types (Type-specific opcodes) ---
    checkbox: 0x40,
    Checkbox: 0x40,
    radio: 0x41,
    Radio: 0x41,
    range: 0x42,
    slider: 0x42,
    Slider: 0x42,
    number: 0x43,
    password: 0x44,
    switch: 0x45,
    Switch: 0x45,
    toggle: 0x45,
    Toggle: 0x45,
    datepicker: 0x46,
    DatePicker: 0x46,
    timepicker: 0x47,
    TimePicker: 0x47,
    colorpicker: 0x48,
    ColorPicker: 0x48,
    email: 0x49,
    tel: 0x4A,

    // --- Lists & Cards ---
    ul: 0x28,
    ol: 0x29,
    li: 0x2A,
    list: 0x32,
    List: 0x32,
    LIST: 0x32,
    card: 0x36,
    Card: 0x36,
    CARD: 0x36,

    // --- Media & Visual Elements ---
    img: 0x30,
    image: 0x30,
    video: 0x31,
    canvas: 0x33,
    svg: 0x34,
    hr: 0x35,
    
    // --- Layout & Scroll Containers ---
    scroll: 0x37,
    Scroll: 0x37,
    SCROLL: 0x37,
    scrollview: 0x37,
    
    // --- Dropdown / Select ---
    select: 0x38,
    Select: 0x38,
    SELECT: 0x38,
    dropdown: 0x38,
    Dropdown: 0x38,
    option: 0x39,
    Option: 0x39,
    OPTION: 0x39,
    // --- Embedded WebView / OAuth / Payment ---
    webview: 0x3A,
    WebView: 0x3A,
    WEBVIEW: 0x3A,
    iframe: 0x3A,
    Iframe: 0x3A,
    // --- Message Modal Overlay (register-plan/10 §2) ---
    modal: 0x3C,
    Modal: 0x3C,
    MODAL: 0x3C,
    // --- Universal OpenGL ES 3.0 GPU Canvas (LiDAR / Radar / Gaming / Shaders) ---
    glview: 0x3B,
    GLView: 0x3B,
    GLVIEW: 0x3B,
    lidar: 0x3B,
    Lidar: 0x3B,
    radar3d: 0x3B,
    gpu: 0x3B,
    ScrollView: 0x37,
    // --- Generic Panel / SCADA / Vector VM Primitives (0x58..0x5E) ---
    gauge: 0x58,
    Gauge: 0x58,
    GAUGE: 0x58,
    chart: 0x59,
    Chart: 0x59,
    CHART: 0x59,
    datatable: 0x5A,
    DataTable: 0x5A,
    'data-table': 0x5A,
    'data_table': 0x5A,
    flowgraph: 0x5B,
    FlowGraph: 0x5B,
    'flow-graph': 0x5B,
    'flow_graph': 0x5B,
    metricmatrix: 0x5C,
    MetricMatrix: 0x5C,
    'metric-matrix': 0x5C,
    'metric_matrix': 0x5C,
    schemaform: 0x5D,
    SchemaForm: 0x5D,
    'schema-form': 0x5D,
    'schema_form': 0x5D,
    drawvm: 0x5E,
    DrawVM: 0x5E,
    'draw-vm': 0x5E,
    'draw_vm': 0x5E
});

const OpcodeToHtmlTag = new Map([
    [0x10, 'div'],
    [0x11, 'span'],
    [0x12, 'p'],
    [0x13, 'h1'],
    [0x14, 'h2'],
    [0x15, 'h3'],
    [0x16, 'h4'],
    [0x17, 'h5'],
    [0x18, 'h6'],
    [0x19, 'section'],
    [0x1A, 'main'],
    [0x1B, 'header'],
    [0x1C, 'footer'],
    [0x1D, 'nav'],
    [0x1E, 'aside'],
    [0x1F, 'article'],
    [0x20, 'button'],
    [0x21, 'input'],
    [0x22, 'textarea'],
    [0x23, 'label'],
    [0x24, 'form'],
    [0x25, 'appbar'],
    [0x26, 'tabbar'],
    [0x27, 'a'],
    [0x28, 'ul'],
    [0x29, 'ol'],
    [0x2A, 'li'],
    [0x30, 'img'],
    [0x31, 'video'],
    [0x32, 'list'],
    [0x33, 'canvas'],
    [0x34, 'svg'],
    [0x35, 'hr'],
    [0x36, 'card'],
    [0x37, 'scroll'],
    [0x38, 'select'],
    [0x39, 'option'],
    [0x3A, 'webview'],
    [0x3B, 'glview'],
    [0x3C, 'modal'],
    [0x40, 'checkbox'],
    [0x41, 'radio'],
    [0x42, 'slider'],
    [0x43, 'number'],
    [0x44, 'password'],
    [0x45, 'switch'],
    [0x46, 'datepicker'],
    [0x47, 'timepicker'],
    [0x48, 'colorpicker'],
    [0x49, 'email'],
    [0x4A, 'tel'],
    [0x58, 'gauge'],
    [0x59, 'chart'],
    [0x5A, 'data-table'],
    [0x5B, 'flow-graph'],
    [0x5C, 'metric-matrix'],
    [0x5D, 'schema-form'],
    [0x5E, 'draw-vm']
]);

function resolveHtmlTag(tag) {
    if (!tag) return HtmlOpcode.div;
    const clean = String(tag).trim();
    if (HtmlOpcode[clean] !== undefined) return HtmlOpcode[clean];
    const lower = clean.toLowerCase();
    if (HtmlOpcode[lower] !== undefined) return HtmlOpcode[lower];
    return HtmlOpcode.div;
}

function isHtmlTextNode(opcode) {
    return (opcode >= 0x11 && opcode <= 0x18) || opcode === 0x23 || opcode === 0x27;
}

module.exports = {
    HtmlOpcode,
    OpcodeToHtmlTag,
    resolveHtmlTag,
    isHtmlTextNode
};
