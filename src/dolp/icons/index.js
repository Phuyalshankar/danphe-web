/**
 * danphe-native-pro/icons/index.js
 * Danphe-Native Pro
 *
 * 560 Vector Icons Registry & Helper
 * Pure JavaScript, Zero-Regex, Zero External Dependencies.
 */

'use strict';

const fs = require('fs');
const path = require('path');

let _iconsMap = null;
let _iconsList = null;

function loadIcons() {
    if (_iconsMap) return _iconsMap;
    const jsonPath = path.join(__dirname, 'danphe_icons.json');
    const raw = fs.readFileSync(jsonPath, 'utf8');
    const data = JSON.parse(raw);
    _iconsMap = new Map();
    _iconsList = [];

    for (const [key, icon] of Object.entries(data)) {
        const id = icon.id !== undefined ? icon.id : parseInt(key, 10);
        const name = (icon.name || '').trim().toLowerCase();
        const def = {
            id: id,
            name: name,
            label: icon.label || name,
            theme: icon.theme || 'slate',
            path: icon.path || '',
            pathData: icon.pathData || icon.path || ''
        };
        _iconsList.push(def);
        _iconsMap.set(String(id), def);
        _iconsMap.set(name, def);
        _iconsMap.set(name.replace(/_/g, '-'), def);
        _iconsMap.set(name.replace(/-/g, '_'), def);
    }
    return _iconsMap;
}

/**
 * Get icon definition by name or ID.
 * Examples: getIcon('home_dashboard'), getIcon('idle_phone'), getIcon(10)
 */
function getIcon(nameOrId) {
    if (nameOrId === undefined || nameOrId === null) return null;
    const map = loadIcons();
    const str = String(nameOrId).trim().toLowerCase();
    return map.get(str) || null;
}

/**
 * Get all 560 icon definitions.
 */
function getAllIcons() {
    loadIcons();
    return _iconsList;
}

/**
 * Render raw SVG XML string for a given icon.
 */
function getSvg(nameOrId, options = {}) {
    const icon = getIcon(nameOrId);
    if (!icon) return '';
    const width = options.width || 24;
    const height = options.height || 24;
    const viewBox = options.viewBox || '0 0 24 24';
    const cls = options.className ? ` class="${options.className}"` : '';
    return `<svg viewBox="${viewBox}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"${cls}>${icon.path}</svg>`;
}

/**
 * Declarative Icon component for JSX:
 * `<Icon name="home_dashboard" className="w-6 h-6 text-cyan-400" />`
 */
function Icon(props) {
    return {
        tag: 'icon',
        props: props || {},
        children: []
    };
}

module.exports = {
    getIcon,
    getAllIcons,
    getSvg,
    Icon,
    totalIcons: 560
};
