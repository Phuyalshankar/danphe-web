/**
 * TitanParser.js
 * Danphe-Native Pro Compiler
 *
 * Formal Recursive-Descent AST Parser with 100% ZERO REGULAR EXPRESSIONS.
 * Converts token streams into structured 16-Bit Register AST Definitions.
 * Base Address strictly defaults to Dynamic Memory Space: 0x8000 - 0xFFFF.
 * Supports Optional Type Annotations: `user { name: string, age: int, isVerified: bool }`.
 */

'use strict';

const { TokenType } = require('./TitanTokens');
const TitanLexer = require('./TitanLexer');
const TitanDiagnosticError = require('./TitanDiagnostics');
const { TITAN_TYPE, resolveTypeName } = require('./TitanTypeSystem');

class ASTNode {
    constructor(type) {
        this.type = type;
    }
}

class RegisterSlotNode extends ASTNode {
    /**
     * @param {string} name - Field name (e.g. "email")
     * @param {number} regAddress - 16-bit register address (0x0000 - 0xFFFF)
     * @param {number} slotIndex - 8-bit slot index (0 - 255)
     * @param {number} [dataType=TITAN_TYPE.RAW] - TITAN_TYPE enum
     */
    constructor(name, regAddress, slotIndex, dataType = TITAN_TYPE.RAW) {
        super('RegisterSlot');
        this.name = name;
        this.reg = regAddress;
        this.slot = slotIndex;
        this.dataType = dataType;
    }
}

class RegisterGroupNode extends ASTNode {
    /**
     * @param {string} name - Group name (e.g. "user")
     * @param {number} baseAddress - 16-bit base register address (default 0x8000+)
     */
    constructor(name, baseAddress) {
        super('RegisterGroup');
        this.name = name;
        this.baseReg = baseAddress;
        this.fields = new Map(); // name -> RegisterSlotNode | RegisterGroupNode
    }

    addField(fieldNode) {
        this.fields.set(fieldNode.name, fieldNode);
    }
}

class TitanParser {
    /**
     * @param {TitanLexer|string} input - Lexer instance or raw source string
     * @param {number} [defaultBaseAddress=0x8000] - Dynamic User Space starts at 0x8000
     */
    constructor(input, defaultBaseAddress = 0x8000) {
        this.lexer = typeof input === 'string' ? new TitanLexer(input) : input;
        this.currentToken = this.lexer.nextToken();
        this.currentBaseAddress = defaultBaseAddress;
        this.nextAutoAddress = defaultBaseAddress;
    }

    /**
     * Advance to the next token.
     * @returns {import('./TitanTokens').Token}
     */
    consume() {
        const prev = this.currentToken;
        this.currentToken = this.lexer.nextToken();
        return prev;
    }

    /**
     * Assert and consume the expected token type.
     * @param {string} expectedType - TokenType enum
     * @param {string} [customError]
     * @returns {import('./TitanTokens').Token}
     */
    expect(expectedType, customError) {
        if (this.currentToken.type === expectedType) {
            return this.consume();
        }
        const msg = customError || `Expected token '${expectedType}' but found '${this.currentToken.type}' ("${this.currentToken.value}")`;
        throw new TitanDiagnosticError(
            msg,
            this.lexer.source,
            this.currentToken.line,
            this.currentToken.column,
            'Parser'
        );
    }

    /**
     * Parse the complete declaration:
     * e.g. "user { name: string, email: string, phone: int }"
     * @returns {RegisterGroupNode}
     */
    parse() {
        // Group Identifier
        const groupToken = this.expect(TokenType.IDENT, 'Expected group identifier (e.g. user, hardware, form)');
        const groupName = groupToken.value;

        let baseAddress = this.currentBaseAddress;

        // Optional base address override: user = 0x8100 { ... }
        if (this.currentToken.type === TokenType.ASSIGN) {
            this.consume(); // '='
            const addrToken = this.expect(TokenType.NUMBER, 'Expected base address number after "="');
            baseAddress = addrToken.value;
        }

        const groupNode = new RegisterGroupNode(groupName, baseAddress);

        // Body: either '{' ... '}' or '(' ... ')'
        if (this.currentToken.type === TokenType.LBRACE) {
            this.parseBlock(groupNode, baseAddress, TokenType.LBRACE, TokenType.RBRACE);
        } else if (this.currentToken.type === TokenType.LPAREN) {
            this.parseBlock(groupNode, baseAddress, TokenType.LPAREN, TokenType.RPAREN);
        } else {
            throw new TitanDiagnosticError(
                `Expected '{' or '(' after group name '${groupName}'`,
                this.lexer.source,
                this.currentToken.line,
                this.currentToken.column,
                'Parser'
            );
        }

        return groupNode;
    }

    /**
     * Parse fields inside { ... } or ( ... )
     * Supports:
     * - `name` (auto slot, RAW/STRING)
     * - `name: string` (auto slot, typed)
     * - `name: 2` (explicit slot, RAW)
     * - `name: 2: string` (explicit slot, typed)
     * - `address: { city, zip }` (nested group)
     */
    parseBlock(parentGroup, regAddress, openType, closeType) {
        this.expect(openType);

        let currentSlot = 1; // Slot 0 is reserved for Group State / Dirty Flags

        while (this.currentToken.type !== closeType && this.currentToken.type !== TokenType.EOF) {
            const fieldToken = this.expect(TokenType.IDENT, 'Expected field identifier');
            const fieldName = fieldToken.value;

            let slot = currentSlot;
            let dataType = TITAN_TYPE.RAW;

            if (this.currentToken.type === TokenType.COLON) {
                this.consume(); // ':'

                if (this.currentToken.type === TokenType.LBRACE) {
                    // Nested sub-group (allocate next base register address)
                    this.nextAutoAddress++;
                    const subGroup = new RegisterGroupNode(fieldName, this.nextAutoAddress);
                    this.parseBlock(subGroup, this.nextAutoAddress, TokenType.LBRACE, TokenType.RBRACE);
                    parentGroup.addField(subGroup);
                    this._consumeOptionalComma(closeType);
                    continue;
                } else if (this.currentToken.type === TokenType.NUMBER) {
                    // Explicit slot number override
                    slot = this.consume().value;

                    // Check for trailing type annotation after slot: `field: 2: string`
                    if (this.currentToken.type === TokenType.COLON) {
                        this.consume();
                        const typeToken = this.expect(TokenType.IDENT, 'Expected type name after slot number');
                        dataType = resolveTypeName(typeToken.value);
                    }
                } else if (this.currentToken.type === TokenType.IDENT) {
                    // Type annotation on auto slot: `field: string`
                    const typeToken = this.consume();
                    dataType = resolveTypeName(typeToken.value);
                    currentSlot++;
                } else {
                    throw new TitanDiagnosticError(
                        `Invalid token after ':' for field '${fieldName}'`,
                        this.lexer.source,
                        this.currentToken.line,
                        this.currentToken.column,
                        'Parser'
                    );
                }
            } else {
                // Auto sequential slot without type annotation
                currentSlot++;
            }

            if (slot > 255) {
                throw new TitanDiagnosticError(
                    `Register 0x${regAddress.toString(16)} exceeded 255 slots limit for field '${fieldName}'`,
                    this.lexer.source,
                    fieldToken.line,
                    fieldToken.column,
                    'Parser'
                );
            }

            parentGroup.addField(new RegisterSlotNode(fieldName, regAddress, slot, dataType));
            this._consumeOptionalComma(closeType);
        }

        this.expect(closeType, `Expected closing delimiter '${closeType}'`);
    }

    _consumeOptionalComma(closeType) {
        if (this.currentToken.type === TokenType.COMMA) {
            this.consume();
        } else if (this.currentToken.type !== closeType && this.currentToken.type !== TokenType.EOF) {
            throw new TitanDiagnosticError(
                `Expected ',' or closing delimiter '${closeType}'`,
                this.lexer.source,
                this.currentToken.line,
                this.currentToken.column,
                'Parser'
            );
        }
    }
}

module.exports = {
    ASTNode,
    RegisterSlotNode,
    RegisterGroupNode,
    TitanParser
};
