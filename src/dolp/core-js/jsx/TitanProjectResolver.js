/**
 * core-js/jsx/TitanProjectResolver.js
 * Danphe-Native Pro
 *
 * 100% Zero-Regex, Zero-JSON Multi-File JSX Project Resolver.
 * Resolves `import Name from './path'` statements and expands `<Name />`
 * component tags recursively across the entire project directory.
 * Strictly <= 220 lines.
 */

'use strict';

const fs = require('fs');
const path = require('path');

class TitanProjectResolver {
    /**
     * Resolve entry JSX file and all imported sub-components into a unified JSX source.
     * @param {string} entryPath
     * @returns {string}
     */
    static resolve(entryPath) {
        const absEntry = path.resolve(entryPath);
        const visited = new Set();
        const hoistedRegs = [];
        const seenRegs = new Set();

        const expandedBody = this._resolveFile(absEntry, visited, hoistedRegs, seenRegs, true);
        if (hoistedRegs.length === 0) {
            return expandedBody;
        }
        return hoistedRegs.join('\n') + '\n\n' + expandedBody;
    }

    static _resolveFile(filePath, visited, hoistedRegs, seenRegs, isEntry) {
        if (!fs.existsSync(filePath)) return '';
        if (visited.has(filePath)) return '';
        visited.add(filePath);

        const raw = fs.readFileSync(filePath, 'utf8');
        const dir = path.dirname(filePath);
        const lines = raw.split('\n');

        const imports = new Map(); // ComponentName -> resolvedFilePath
        const bodyLines = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();

            if (trimmed.startsWith('import ')) {
                const parsed = this._parseImportLine(trimmed, dir);
                if (parsed) {
                    imports.set(parsed.name, parsed.targetPath);
                }
                continue;
            }

            if (!isEntry && trimmed.startsWith('const ') && trimmed.includes('= reg(')) {
                if (!seenRegs.has(trimmed)) {
                    seenRegs.add(trimmed);
                    hoistedRegs.push(trimmed);
                }
                continue;
            }

            bodyLines.push(line);
        }

        let bodySource = bodyLines.join('\n');
        if (!isEntry) {
            bodySource = this._extractReturnedJsx(bodySource);
        }

        if (imports.size === 0) {
            return bodySource;
        }

        // Expand any imported component tags in bodySource
        for (const [compName, targetPath] of imports.entries()) {
            const childVisited = new Set(visited);
            const childJsx = this._resolveFile(targetPath, childVisited, hoistedRegs, seenRegs, false);
            if (childJsx) {
                bodySource = this._replaceComponentTags(bodySource, compName, childJsx);
            }
        }

        return bodySource;
    }

    static _parseImportLine(trimmed, baseDir) {
        // Format: import Name from './path/File.jsx';
        const afterImport = trimmed.slice(7).trim();
        const fromIdx = afterImport.indexOf(' from ');
        if (fromIdx === -1) return null;

        const name = afterImport.slice(0, fromIdx).trim();
        if (!name || name.includes('{') || name.includes(' ')) return null;

        let spec = afterImport.slice(fromIdx + 6).trim();
        if (spec.endsWith(';')) spec = spec.slice(0, -1).trim();

        const firstCh = spec.charAt(0);
        const lastCh = spec.charAt(spec.length - 1);
        if ((firstCh === '\'' && lastCh === '\'') || (firstCh === '"' && lastCh === '"')) {
            spec = spec.slice(1, -1);
        } else {
            return null;
        }

        if (!spec.startsWith('.')) return null;

        const candidates = [
            path.resolve(baseDir, spec),
            path.resolve(baseDir, spec + '.jsx'),
            path.resolve(baseDir, spec + '.js'),
            path.resolve(baseDir, spec, 'index.jsx')
        ];

        const targetPath = candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile());
        if (!targetPath) return null;

        return { name, targetPath };
    }

    static _extractReturnedJsx(source) {
        let searchFrom = -1;
        const retIdx = source.indexOf('return');
        if (retIdx !== -1 && source.indexOf('<', retIdx + 6) !== -1) {
            searchFrom = retIdx + 6;
        } else {
            const arrowIdx = source.indexOf('=>');
            if (arrowIdx !== -1) searchFrom = arrowIdx + 2;
        }
        if (searchFrom === -1) return '';

        const tagStart = source.indexOf('<', searchFrom);
        if (tagStart === -1) return '';

        // Balance JSX elements from the root tag. Parens/quotes inside
        // JSX text (e.g. "1) ... 2) ...") must not affect extraction, and
        // implicit-return arrow components stop before trailing `export default`.
        let elemDepth = 0;
        let braceDepth = 0;
        let i = tagStart;
        while (i < source.length) {
            const ch = source.charAt(i);
            if (ch === '{') { braceDepth++; i++; continue; }
            if (ch === '}') { braceDepth--; i++; continue; }
            if (ch !== '<' || braceDepth !== 0) { i++; continue; }
            const closing = source.charAt(i + 1) === '/';
            let j = i + 1;
            let inQuote = null;
            let innerBrace = 0;
            let selfClose = false;
            while (j < source.length) {
                const cj = source.charAt(j);
                if (inQuote) {
                    if (cj === inQuote && source.charAt(j - 1) !== '\\') inQuote = null;
                } else if (cj === '"' || cj === '\'') {
                    inQuote = cj;
                } else if (cj === '{') {
                    innerBrace++;
                } else if (cj === '}') {
                    innerBrace--;
                } else if (cj === '>' && innerBrace === 0) {
                    selfClose = source.charAt(j - 1) === '/';
                    break;
                }
                j++;
            }
            if (j >= source.length) break;
            if (closing) elemDepth--;
            else if (!selfClose) elemDepth++;
            i = j + 1;
            if (elemDepth === 0) {
                return source.slice(tagStart, i).trim();
            }
        }
        return source.slice(tagStart).trim();
    }

    static _replaceComponentTags(source, compName, replacementJsx) {
        let out = source;
        const openToken = '<' + compName;
        let searchFrom = 0;

        while (true) {
            const idx = out.indexOf(openToken, searchFrom);
            if (idx === -1) break;

            const nextCh = out.charAt(idx + openToken.length);
            const isBoundary = nextCh === ' ' || nextCh === '\t' || nextCh === '\n' ||
                               nextCh === '\r' || nextCh === '/' || nextCh === '>';
            if (!isBoundary) {
                searchFrom = idx + openToken.length;
                continue;
            }

            // Find end of opening tag (either '/>' or '>')
            let i = idx + openToken.length;
            let inQuote = null;
            let braceDepth = 0;
            let selfClosing = false;
            let tagEnd = -1;

            while (i < out.length) {
                const ch = out.charAt(i);
                if (inQuote) {
                    if (ch === inQuote && out.charAt(i - 1) !== '\\') inQuote = null;
                } else {
                    if (ch === '"' || ch === '\'') inQuote = ch;
                    else if (ch === '{') braceDepth++;
                    else if (ch === '}') braceDepth--;
                    else if (braceDepth === 0) {
                        if (ch === '/' && out.charAt(i + 1) === '>') {
                            selfClosing = true;
                            tagEnd = i + 2;
                            break;
                        } else if (ch === '>') {
                            tagEnd = i + 1;
                            break;
                        }
                    }
                }
                i++;
            }

            if (tagEnd === -1) break;

            let fullEnd = tagEnd;
            let childrenContent = '';
            
            if (!selfClosing) {
                const closeTag = '</' + compName + '>';
                const closeIdx = out.indexOf(closeTag, tagEnd);
                if (closeIdx !== -1) {
                    // Extract children content between opening and closing tags
                    childrenContent = out.slice(tagEnd, closeIdx).trim();
                    fullEnd = closeIdx + closeTag.length;
                }
            }

            // Replace {children} placeholder in component template with actual children.
            // Zero-regex (Rule 3): split/join replaces every occurrence; empty string when
            // the component has no children, which removes the placeholder.
            const expandedTemplate = replacementJsx.includes('{children}')
                ? replacementJsx.split('{children}').join(childrenContent)
                : replacementJsx;

            out = out.slice(0, idx) + expandedTemplate + out.slice(fullEnd);
            searchFrom = idx + expandedTemplate.length;
        }

        return out;
    }
}

module.exports = TitanProjectResolver;
