/**
 * TitanTokens.js
 * Danphe-Native Pro Compiler
 *
 * Formal Token Type definitions and character-level classification utilities.
 * 100% REGEX-FREE: All classification is performed via pure ASCII CharCode comparisons.
 */

const TokenType = Object.freeze({
    IDENT: 'IDENT',         // e.g. user, name, torch, camera
    NUMBER: 'NUMBER',       // e.g. 10, 255, 0x0101
    LBRACE: 'LBRACE',       // {
    RBRACE: 'RBRACE',       // }
    LPAREN: 'LPAREN',       // (
    RPAREN: 'RPAREN',       // )
    COMMA: 'COMMA',         // ,
    COLON: 'COLON',         // :
    SEMICOLON: 'SEMICOLON', // ;
    DOT: 'DOT',             // .
    ASSIGN: 'ASSIGN',       // =
    EOF: 'EOF'              // End of Input Stream
});

class Token {
    /**
     * @param {string} type - TokenType enum
     * @param {string|number} value - Raw string or parsed number
     * @param {number} line - 1-based source line
     * @param {number} column - 1-based source column
     */
    constructor(type, value, line, column) {
        this.type = type;
        this.value = value;
        this.line = line;
        this.column = column;
    }

    toString() {
        return `Token(${this.type}, "${this.value}", L${this.line}:C${this.column})`;
    }
}

/**
 * Pure CharCode classifier utilities (ZERO REGEX).
 */
class CharClassifier {
    static isAlpha(code) {
        // A-Z (65-90), a-z (97-122), _ (95), $ (36)
        return (code >= 65 && code <= 90) ||
               (code >= 97 && code <= 122) ||
               code === 95 || code === 36;
    }

    static isDigit(code) {
        // 0-9 (48-57)
        return code >= 48 && code <= 57;
    }

    static isAlphaNumeric(code) {
        return CharClassifier.isAlpha(code) || CharClassifier.isDigit(code);
    }

    static isHexDigit(code) {
        // 0-9, A-F (65-70), a-f (97-102)
        return CharClassifier.isDigit(code) ||
               (code >= 65 && code <= 70) ||
               (code >= 97 && code <= 102);
    }

    static isWhitespace(code) {
        // space (32), tab (9), newline (10), carriage return (13)
        return code === 32 || code === 9 || code === 10 || code === 13;
    }
}

module.exports = {
    TokenType,
    Token,
    CharClassifier
};
