/**
 * TitanLexer.js
 * Danphe-Native Pro Compiler
 *
 * High-performance Character Scanner (Lexer) with 100% ZERO REGULAR EXPRESSIONS.
 * Walks source code character-by-character using integer char codes.
 */

const { TokenType, Token, CharClassifier } = require('./TitanTokens');
const TitanDiagnosticError = require('./TitanDiagnostics');

class TitanLexer {
    /**
     * @param {string} source - The raw source text (e.g. "user { name, email, password }")
     */
    constructor(source) {
        this.source = source || '';
        this.cursor = 0;
        this.length = this.source.length;
        this.line = 1;
        this.column = 1;
    }

    /**
     * Look ahead at the current character code without advancing cursor.
     * @returns {number} CharCode or NaN if at EOF
     */
    peek() {
        if (this.cursor >= this.length) return NaN;
        return this.source.charCodeAt(this.cursor);
    }

    /**
     * Look ahead at the next character code without advancing cursor.
     * @returns {number} CharCode or NaN if beyond EOF
     */
    peekNext() {
        if (this.cursor + 1 >= this.length) return NaN;
        return this.source.charCodeAt(this.cursor + 1);
    }

    /**
     * Advance the cursor by one character and track line/column numbers.
     * @returns {number} CharCode consumed
     */
    advance() {
        if (this.cursor >= this.length) return NaN;
        const code = this.source.charCodeAt(this.cursor);
        this.cursor++;
        if (code === 10) { // newline
            this.line++;
            this.column = 1;
        } else {
            this.column++;
        }
        return code;
    }

    /**
     * Skip all whitespace characters and line comments (//...).
     */
    skipWhitespaceAndComments() {
        while (this.cursor < this.length) {
            const code = this.peek();

            if (CharClassifier.isWhitespace(code)) {
                this.advance();
                continue;
            }

            // Check for single-line comment: //
            if (code === 47 && this.peekNext() === 47) { // 47 is '/'
                this.advance(); // consume first /
                this.advance(); // consume second /
                while (this.cursor < this.length && this.peek() !== 10) {
                    this.advance(); // skip until newline
                }
                continue;
            }

            break;
        }
    }

    /**
     * Scan an identifier or keyword (e.g. "user", "torch", "name").
     * @returns {Token}
     */
    scanIdentifier() {
        const startLine = this.line;
        const startColumn = this.column;
        const startPos = this.cursor;

        while (this.cursor < this.length && CharClassifier.isAlphaNumeric(this.peek())) {
            this.advance();
        }

        const value = this.source.slice(startPos, this.cursor);
        return new Token(TokenType.IDENT, value, startLine, startColumn);
    }

    /**
     * Scan a numeric literal (e.g. "128", "0x0101").
     * Supports both Decimal and Hexadecimal.
     * @returns {Token}
     */
    scanNumber() {
        const startLine = this.line;
        const startColumn = this.column;
        const startPos = this.cursor;

        // Check for Hex prefix: 0x or 0X
        if (this.peek() === 48) { // '0'
            const next = this.peekNext();
            if (next === 120 || next === 88) { // 'x' or 'X'
                this.advance(); // '0'
                this.advance(); // 'x'
                while (this.cursor < this.length && CharClassifier.isHexDigit(this.peek())) {
                    this.advance();
                }
                const rawHex = this.source.slice(startPos, this.cursor);
                const numericValue = parseInt(rawHex, 16);
                return new Token(TokenType.NUMBER, numericValue, startLine, startColumn);
            }
        }

        // Decimal integer
        while (this.cursor < this.length && CharClassifier.isDigit(this.peek())) {
            this.advance();
        }

        const rawDec = this.source.slice(startPos, this.cursor);
        const numericValue = parseInt(rawDec, 10);
        return new Token(TokenType.NUMBER, numericValue, startLine, startColumn);
    }

    /**
     * Scan and return the next token in the stream.
     * @returns {Token}
     */
    nextToken() {
        this.skipWhitespaceAndComments();

        if (this.cursor >= this.length) {
            return new Token(TokenType.EOF, '', this.line, this.column);
        }

        const startLine = this.line;
        const startCol = this.column;
        const code = this.peek();

        // 1. Identifiers
        if (CharClassifier.isAlpha(code)) {
            return this.scanIdentifier();
        }

        // 2. Numbers
        if (CharClassifier.isDigit(code)) {
            return this.scanNumber();
        }

        // 3. Single-character punctuation tokens
        this.advance();
        switch (code) {
            case 123: return new Token(TokenType.LBRACE, '{', startLine, startCol);
            case 125: return new Token(TokenType.RBRACE, '}', startLine, startCol);
            case 40:  return new Token(TokenType.LPAREN, '(', startLine, startCol);
            case 41:  return new Token(TokenType.RPAREN, ')', startLine, startCol);
            case 44:  return new Token(TokenType.COMMA, ',', startLine, startCol);
            case 58:  return new Token(TokenType.COLON, ':', startLine, startCol);
            case 59:  return new Token(TokenType.SEMICOLON, ';', startLine, startCol);
            case 46:  return new Token(TokenType.DOT, '.', startLine, startCol);
            case 61:  return new Token(TokenType.ASSIGN, '=', startLine, startCol);
            default:
                throw new TitanDiagnosticError(
                    `Unexpected character '${String.fromCharCode(code)}' (ASCII ${code})`,
                    this.source,
                    startLine,
                    startCol,
                    'Lexer'
                );
        }
    }

    /**
     * Helper to tokenize the entire source string into an array of tokens.
     * @returns {Token[]}
     */
    tokenizeAll() {
        const tokens = [];
        let token;
        do {
            token = this.nextToken();
            tokens.push(token);
        } while (token.type !== TokenType.EOF);
        return tokens;
    }
}

module.exports = TitanLexer;
