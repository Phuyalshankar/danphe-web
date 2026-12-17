/**
 * TitanHtmlParser.js
 * Danphe-Native Pro
 *
 * 100% REGEX-FREE HTML & JSX Parser.
 * Pure Character-by-Character Scanner that parses real HTML/JSX markup:
 * `<div className="..."> <h1>Title</h1> <input reg={...} /> </div>`
 * Converts directly into AST Nodes for the 24-Byte Binary Compiler.
 * Kept strictly under 250 lines.
 */

const { CharClassifier } = require('./TitanTokens');
const TitanDiagnosticError = require('./TitanDiagnostics');

const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// JSX whitespace semantics, regex-free (Rule 3): multi-line text loses
// line-break whitespace (trimmed lines joined with one space); same-line
// text keeps boundary spaces with runs collapsed to one, so inline element
// siblings stay separated exactly as in web rendering.
function normalizeJsxText(raw) {
    if (!raw) return '';
    if (raw.indexOf('\n') === -1 && raw.indexOf('\r') === -1) {
        let out = '';
        let inRun = false;
        for (let i = 0; i < raw.length; i++) {
            const ch = raw.charAt(i);
            if (ch === ' ' || ch === '\t') {
                if (!inRun) { out += ' '; inRun = true; }
            } else {
                out += ch;
                inRun = false;
            }
        }
        return out;
    }
    const parts = [];
    const lines = raw.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t) parts.push(t);
    }
    return parts.join(' ');
}

// Typography-only subset of a parent class list. Synthetic inline text
// segments inherit these; box classes (bg/padding/border) stay on the parent.
function typographyTokens(className) {
    if (!className) return '';
    const out = [];
    const parts = className.split(' ');
    for (let i = 0; i < parts.length; i++) {
        const t = parts[i];
        if (t.startsWith('text-') || t.startsWith('font-') || t.startsWith('leading-') || t.startsWith('tracking-')) out.push(t);
    }
    return out.join(' ');
}

class TitanHtmlParser {
    /**
     * @param {string} source - Raw HTML/JSX markup string
     */
    constructor(source) {
        this.source = source || '';
        this.cursor = 0;
        this.length = this.source.length;
        this.line = 1;
        this.column = 1;
    }

    peek() {
        if (this.cursor >= this.length) return NaN;
        return this.source.charCodeAt(this.cursor);
    }

    advance() {
        if (this.cursor >= this.length) return NaN;
        const code = this.source.charCodeAt(this.cursor);
        this.cursor++;
        if (code === 10) {
            this.line++;
            this.column = 1;
        } else {
            this.column++;
        }
        return code;
    }

    skipWhitespace() {
        while (this.cursor < this.length) {
            const ch = this.peek();
            if (CharClassifier.isWhitespace(ch)) {
                this.advance();
                continue;
            }
            // HTML Comment: <!-- ... -->
            if (ch === 60 && this.source.charCodeAt(this.cursor + 1) === 33 &&
                this.source.charCodeAt(this.cursor + 2) === 45 && this.source.charCodeAt(this.cursor + 3) === 45) {
                this.advance(); this.advance(); this.advance(); this.advance(); // consume <!--
                while (this.cursor < this.length) {
                    if (this.peek() === 45 && this.source.charCodeAt(this.cursor + 1) === 45 && this.source.charCodeAt(this.cursor + 2) === 62) {
                        this.advance(); this.advance(); this.advance(); // consume -->
                        break;
                    }
                    this.advance();
                }
                continue;
            }
            // JS Block Comment: /* ... */
            if (ch === 47 && this.source.charCodeAt(this.cursor + 1) === 42) {
                this.advance(); this.advance(); // consume /*
                while (this.cursor < this.length) {
                    if (this.peek() === 42 && this.source.charCodeAt(this.cursor + 1) === 47) {
                        this.advance(); this.advance(); // consume */
                        break;
                    }
                    this.advance();
                }
                continue;
            }
            // JS Line Comment: // ...
            if (ch === 47 && this.source.charCodeAt(this.cursor + 1) === 47) {
                this.advance(); this.advance(); // consume //
                while (this.cursor < this.length && this.peek() !== 10) {
                    this.advance();
                }
                continue;
            }
            break;
        }
    }

    /**
     * Parse root or snippet of JSX/HTML markup.
     * @returns {object} Root AST Node
     */
    parse() {
        this.skipWhitespace();

        // If wrapped in function or return (...), find the first '<' followed by alpha or '/'
        while (this.cursor < this.length) {
            this.skipWhitespace();
            if (this.peek() === 60) {
                const nextCh = this.source.charCodeAt(this.cursor + 1);
                if (CharClassifier.isAlpha(nextCh) || nextCh === 47) {
                    break;
                } else {
                    this.advance();
                }
            } else {
                this.advance();
            }
        }

        if (this.cursor >= this.length) {
            throw new Error("[TitanHtmlParser] No HTML/JSX element found in source!");
        }

        return this.parseElement();
    }

    /**
     * Parse a single HTML/JSX element: `<div ...> ... </div>` or `<input ... />`
     */
    parseElement() {
        const startLine = this.line;
        const startCol = this.column;

        // Consume '<'
        this.advance();
        this.skipWhitespace();

        // 1. Tag Name (e.g. div, h1, button, input)
        const tagName = this.scanIdentifier();
        if (!tagName) {
            throw new TitanDiagnosticError("Expected HTML tag name after '<'", this.source, startLine, startCol, "HtmlParser");
        }

        const element = {
            tag: tagName.toLowerCase(),
            // Original casing is load-bearing for SVG (XML is case-sensitive, see
            // core-js/jsx/SvgTagCanonical.js). Never drop it.
            rawTag: tagName,
            className: '',
            props: {},
            children: [],
            text: null
        };

        this.skipWhitespace();

        // 2. Attributes (e.g. className="...", tx={...}, val={1})
        while (this.cursor < this.length && this.peek() !== 62 && this.peek() !== 47) { // not '>' and not '/'
            const attrName = this.scanIdentifier();
            if (!attrName) break;

            this.skipWhitespace();
            let attrVal = true;

            if (this.peek() === 61) { // '='
                this.advance(); // consume '='
                this.skipWhitespace();
                attrVal = this.parseAttributeValue();
            }

            if (attrName === 'className' || attrName === 'class') {
                element.className = String(attrVal);
            } else {
                element.props[attrName] = attrVal;
            }

            this.skipWhitespace();
        }

        // 3. Self-closing tag or void element: `/>` or void tag like <hr>, <input>
        if (this.peek() === 47) { // '/'
            this.advance(); // '/'
            if (this.peek() === 62) { // '>'
                this.advance(); // '>'
                return element;
            }
        }

        // Standard closing tag delimiter: `>`
        if (this.peek() === 62) {
            this.advance(); // '>'
            if (VOID_ELEMENTS.has(element.tag)) {
                return element; // Self-closing void element
            }
        } else {
            throw new TitanDiagnosticError(`Expected '>' or '/>' for <${tagName}>`, this.source, this.line, this.column, "HtmlParser");
        }

        // 4. Children and Text Content
        while (this.cursor < this.length) {
            // Preserve inline leading space for actual text nodes (e.g. `<span>0</span> W/m2`),
            // while skipping pure inter-tag indentation/whitespace so grid/flex child counts stay exact.
            let look = this.cursor;
            let hasTextBeforeTag = false;
            while (look < this.length) {
                const ch = this.source.charCodeAt(look);
                if (ch === 60 || ch === 123) break; // '<' or '{'
                if (!CharClassifier.isWhitespace(ch)) {
                    hasTextBeforeTag = true;
                    break;
                }
                look++;
            }
            if (!hasTextBeforeTag) {
                this.skipWhitespace();
            }

            // Check for closing tag: `</tagName>`
            if (this.peek() === 60 && this.source.charCodeAt(this.cursor + 1) === 47) { // `</`
                this.advance(); // '<'
                this.advance(); // '/'
                this.skipWhitespace();
                const closeTag = this.scanIdentifier();
                this.skipWhitespace();
                if (this.peek() === 62) this.advance(); // '>'

                if (closeTag.toLowerCase() !== tagName.toLowerCase()) {
                    throw new TitanDiagnosticError(`Mismatched closing tag: expected </${tagName}>, found </${closeTag}>`, this.source, this.line, this.column, "HtmlParser");
                }
                break;
            }

            // Child element: `<child ...>`
            if (this.peek() === 60) {
                const childElem = this.parseElement();
                element.children.push(childElem);
            } else if (this.peek() === 123) {
                // JSX expression inside child: `{expression}`
                this.advance(); // '{'
                const start = this.cursor;
                let depth = 1;
                while (this.cursor < this.length && depth > 0) {
                    const c = this.advance();
                    if (c === 123) depth++;
                    else if (c === 125) depth--;
                }
                const expr = this.source.slice(start, this.cursor - 1).trim();
                if (expr && !expr.startsWith('/*')) {
                    this.pushTextChild(element, expr);
                }
            } else {
                // Raw text content
                const textContent = this.scanTextContent();
                if (textContent) {
                    this.pushTextChild(element, textContent);
                }
            }
        }

        this.collapsePureText(element);
        return element;
    }

    // Ordered inline text segment: mixed content keeps text/element order
    // instead of concatenating all text onto the parent (position was lost).
    pushTextChild(element, text) {
        element.children.push({
            tag: 'span',
            rawTag: 'span',
            className: typographyTokens(element.className),
            props: {},
            children: [],
            text: text,
            jsxText: true
        });
    }

    // Pure-text elements keep the legacy single-text encoding (trimmed
    // segments joined with one space); mixed elements keep ordered children.
    collapsePureText(element) {
        if (element.children.length === 0) return;
        for (const c of element.children) {
            if (!c.jsxText) return;
        }
        const parts = [];
        for (const c of element.children) {
            const t = String(c.text).trim();
            if (t) parts.push(t);
        }
        element.text = parts.length > 0 ? parts.join(' ') : null;
        element.children = [];
    }

    scanIdentifier() {
        const start = this.cursor;
        while (this.cursor < this.length && (CharClassifier.isAlphaNumeric(this.peek()) || this.peek() === 45 || this.peek() === 58)) { // '-' or ':'
            this.advance();
        }
        return this.source.slice(start, this.cursor);
    }

    parseAttributeValue() {
        const code = this.peek();

        // String literal: "..." or '...'
        if (code === 34 || code === 39) {
            const quote = this.advance();
            const start = this.cursor;
            while (this.cursor < this.length && this.peek() !== quote) {
                this.advance();
            }
            const val = this.source.slice(start, this.cursor);
            this.advance(); // consume quote
            return val;
        }

        // JSX Expression: {...}
        if (code === 123) {
            this.advance(); // '{'
            const start = this.cursor;
            let depth = 1;
            while (this.cursor < this.length && depth > 0) {
                const c = this.advance();
                if (c === 123) depth++;
                else if (c === 125) depth--;
            }
            return this.source.slice(start, this.cursor - 1).trim();
        }

        return this.scanIdentifier();
    }

    scanTextContent() {
        const start = this.cursor;
        while (this.cursor < this.length && this.peek() !== 60 && this.peek() !== 123) { // stop at '<' or '{'
            this.advance();
        }
        return normalizeJsxText(this.source.slice(start, this.cursor));
    }
}

module.exports = TitanHtmlParser;
