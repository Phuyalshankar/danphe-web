/**
 * SvgTagCanonical.js
 * Danphe-Native Pro
 *
 * SVG is an XML dialect: element names are case-sensitive (linearGradient, clipPath,
 * textPath, feGaussianBlur ...). The HTML parser lowercases tag names, so the canonical
 * casing must be restored before the tree reaches ThorVG, whose tag table is case-sensitive.
 *
 * Keep this list in sync with core-cpp/thorvg loader tag tables.
 * Zero regex, zero JSON, <= 1000 lines.
 */

'use strict';

const SVG_CANONICAL_TAGS = {
    clippath: 'clipPath',
    lineargradient: 'linearGradient',
    radialgradient: 'radialGradient',
    textpath: 'textPath',
    fecolormatrix: 'feColorMatrix',
    fecomponenttransfer: 'feComponentTransfer',
    fecomposite: 'feComposite',
    fedisplacementmap: 'feDisplacementMap',
    fedropshadow: 'feDropShadow',
    fegaussianblur: 'feGaussianBlur',
    feflood: 'feFlood',
    fefunca: 'feFuncA',
    fefuncb: 'feFuncB',
    fefuncg: 'feFuncG',
    fefuncr: 'feFuncR',
    feimage: 'feImage',
    femerge: 'feMerge',
    femergenode: 'feMergeNode',
    femorphology: 'feMorphology',
    feoffset: 'feOffset',
    feturbulence: 'feTurbulence',
    foreignobject: 'foreignObject',
    animatemotion: 'animateMotion',
    animatetransform: 'animateTransform'
};

/**
 * Resolve the canonical SVG element name.
 * @param {string} rawTag - tag name exactly as authored (may already be correct)
 * @param {string} fallbackTag - parser-normalised (lowercased) tag name
 * @returns {string}
 */
function canonicalSvgTag(rawTag, fallbackTag) {
    const raw = (rawTag || '').trim();
    const lower = (fallbackTag || raw || 'g').trim().toLowerCase();
    // Author already wrote the exact SVG casing -> trust it
    if (raw.length > 0 && raw !== lower) return raw;
    return SVG_CANONICAL_TAGS[lower] || lower || 'g';
}

module.exports = { SVG_CANONICAL_TAGS, canonicalSvgTag };
