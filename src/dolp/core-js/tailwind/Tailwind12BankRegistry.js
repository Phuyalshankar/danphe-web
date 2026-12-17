/**
 * Tailwind12BankRegistry.js
 * Danphe-Native Pro Tailwind Engine
 *
 * Master Registry and Fault-Isolated Coordinator for all 12 Tailwind Register Banks (0x2000 - 0x200B).
 * Enforces strict modularity: failure in one bank never impacts any other bank.
 * 100% REGEX-FREE, 100% ZERO-JSON. Kept strictly <= 1000 lines.
 */

'use strict';

const Bank00_Palette    = require('./banks/Bank00_Palette');
const Bank01_Padding    = require('./banks/Bank01_Padding');
const Bank02_Margin     = require('./banks/Bank02_Margin');
const Bank03_FontSize   = require('./banks/Bank03_FontSize');
const Bank04_FontStyle  = require('./banks/Bank04_FontStyle');
const Bank05_Flexbox    = require('./banks/Bank05_Flexbox');
const Bank06_Alignment  = require('./banks/Bank06_Alignment');
const Bank07_GridGap    = require('./banks/Bank07_GridGap');
const Bank08_Radius     = require('./banks/Bank08_Radius');
const Bank09_Stroke     = require('./banks/Bank09_Stroke');
const Bank10_Dimensions = require('./banks/Bank10_Dimensions');
const Bank11_Effects    = require('./banks/Bank11_Effects');
const Bank12_Overflow   = require('./banks/Bank12_Overflow');
const DolphinCssRegistry = require('./DolphinCssRegistry');

const BANKS = [
    Bank00_Palette,    // 0x2000
    Bank01_Padding,    // 0x2001
    Bank02_Margin,     // 0x2002
    Bank03_FontSize,   // 0x2003
    Bank04_FontStyle,  // 0x2004
    Bank05_Flexbox,    // 0x2005
    Bank06_Alignment,  // 0x2006
    Bank07_GridGap,    // 0x2007
    Bank08_Radius,     // 0x2008
    Bank09_Stroke,     // 0x2009
    Bank10_Dimensions, // 0x200A
    Bank11_Effects,    // 0x200B
    Bank12_Overflow    // 0x200C
];

class Tailwind12BankRegistry {
    static get banks() { return BANKS; }

    /**
     * Create a fresh, pristine layout state.
     * @returns {object}
     */
    static createDefaultState() {
        return {
            width: Bank10_Dimensions.WRAP_CONTENT,
            height: Bank10_Dimensions.WRAP_CONTENT,
            flex: 0,
            grow: 0,
            shrink: 0,
            dir: 0, // 0 = col, 1 = row
            wrap: 0,
            gap: 0,
            gapX: 0,
            gapY: 0,
            gravity: 0,
            justify: 0,
            items: 0,
            self: 0,
            textAlign: 'left',
            paddingTop: 0,
            paddingRight: 0,
            paddingBottom: 0,
            paddingLeft: 0,
            marginTop: 0,
            marginRight: 0,
            marginBottom: 0,
            marginLeft: 0,
            bgColorId: 0,
            bgShade: 0,
            textColorId: 0,
            textShade: 0,
            fontSizeSp: 16,
            fontWeight: 400,
            fontFamily: 'sans-serif',
            radius: 0,
            borderWidth: 0,
            borderColorId: 0,
            borderColorShade: 128,
            borderStyleSlot: 0,
            opacity: 1.0,
            elevation: 0,
            scale: 1.0,
            rotate: 0,
            durationMs: 0,
            overflow: 'visible',
            overflowX: 'visible',
            overflowY: 'visible',
            isScrollContainer: false,
            scrollAxis: null,
            scrollY: 0,
            scrollX: 0,
            clip: 0,
            gradDir: 0,
            fxMode: 0,
            gradFromColorId: 0,
            gradFromShade: 0,
            gradToColorId: 0,
            gradToShade: 0,
            gradViaColorId: 0,
            gradViaShade: 0,
            animType: 0,
            mdDir: -1,
            mdWidth: 0,
            position: 'static',
            posCode: 0,
            top: null,
            right: null,
            bottom: null,
            left: null,
            zIndex: 0,
            isHidden: 0,
            // Tokens that no bank claimed. Diagnostic only: never affects encoding.
            // See register-plan/23_DOLP_WIRE_CONTRACT.md §8 (0xE001).
            unknownTokens: []
        };
    }

    /**
     * Parse a full className string across all 12 banks with total fault-isolation.
     * Supports responsive variants (e.g. md:flex-row, md:w-1/2, md:hidden).
     *
     * @param {string} className
     * @param {object} [targetState]
     * @returns {object} Layout state
     */
    static parseClasses(className, targetState = null) {
        const state = targetState || this.createDefaultState();
        if (!className || typeof className !== 'string') return state;

        const tokens = className.split(' ');
        for (let i = 0; i < tokens.length; i++) {
            const token = tokens[i].trim();
            if (!token) continue;

            // Handle responsive overrides (e.g. md:flex-row, lg:flex-row, md:w-*, xl:grid-cols-*)
            if (token.startsWith('md:') || token.startsWith('lg:') || token.startsWith('xl:') || token.startsWith('sm:') || token.startsWith('2xl:')) {
                const colonIdx = token.indexOf(':');
                const sub = token.substring(colonIdx + 1);
                if (sub === 'flex-row') state.mdDir = 1;
                else if (sub === 'flex-col') state.mdDir = 0;
                else if (sub.startsWith('grid-cols-')) {
                    const gTmp = { gridCols: 0 };
                    if (Bank07_GridGap.canHandle(sub) && Bank07_GridGap.apply(sub, gTmp) && gTmp.gridCols >= 2) {
                        state.gridCols = gTmp.gridCols;
                        state.gridColsSlot = gTmp.gridColsSlot;
                        state.isGrid = true;
                    }
                } else if (sub.startsWith('w-')) {
                    if (Bank10_Dimensions.canHandle(sub)) {
                        const temp = {};
                        Bank10_Dimensions.apply(sub, temp);
                        if (temp.width !== undefined) state.mdWidth = temp.width;
                    }
                }
                continue;
            }

            // Hover/focus variants: recognized when the inner utility token is
            // known, but NOT applied to the base state. On touch devices the
            // press feedback (ripple) is the native equivalent; applying hover
            // styles statically would corrupt the resting layout.
            if (token.startsWith('hover:') || token.startsWith('focus:')) {
                const sub = token.substring(6);
                const probe = this.createDefaultState();
                this.parseClasses(sub, probe);
                if (probe.unknownTokens.length > 0 && state.unknownTokens) {
                    state.unknownTokens.push(token);
                }
                continue;
            }

            let handled = false;
            // Iterate over 12 banks with isolated try/catch protection
            for (let b = 0; b < BANKS.length; b++) {
                const bank = BANKS[b];
                try {
                    if (bank.canHandle(token)) {
                        handled = bank.apply(token, state);
                        if (handled) break; // Token resolved by this bank
                    }
                } catch (err) {
                    // Fault isolation: one bank failure never crashes another bank
                    console.error(`[Tailwind12BankRegistry] Error in ${bank.name} on token "${token}":`, err.message);
                }
            }

            // DolphinCSS fallback pass: flex/grid shorthands, heritage themes, 0-255 fns, component presets
            if (!handled && DolphinCssRegistry.canHandle(token)) {
                try {
                    handled = DolphinCssRegistry.apply(token, state);
                } catch (err) {
                    console.error(`[DolphinCssRegistry] Error on token "${token}":`, err.message);
                }
            }

            // Fail-fast bookkeeping (diagnostic 0xE001): a token that no bank claims is
            // recorded instead of being silently dropped. Encoding is unchanged.
            if (!handled && state.unknownTokens) state.unknownTokens.push(token);
        }

        return state;
    }

    /**
     * Report every token in a class string that no bank claims.
     * @param {string} className
     * @returns {string[]}
     */
    static audit(className) {
        return this.parseClasses(className).unknownTokens.slice();
    }
}

module.exports = Tailwind12BankRegistry;
