/**
 * TitanDiagnostics.js
 * Danphe-Native Pro Compiler
 *
 * Industrial-grade Compiler Diagnostic & Error Reporting Engine.
 * Formats syntax and semantic errors with source code previews and column carets (like Rust/Clang).
 * Kept strictly under 120 lines.
 */

class TitanDiagnosticError extends Error {
    /**
     * @param {string} message - Descriptive error message
     * @param {string} source - Full source code text
     * @param {number} line - 1-based line number
     * @param {number} column - 1-based column number
     * @param {string} [stage="Compiler"] - Lexer, Parser, or Encoder
     */
    constructor(message, source, line, column, stage = "Compiler") {
        const formatted = TitanDiagnosticError.format(message, source, line, column, stage);
        super(formatted);
        this.name = 'TitanDiagnosticError';
        this.rawMessage = message;
        this.line = line;
        this.column = column;
        this.stage = stage;
    }

    /**
     * Format a beautiful compiler diagnostic snippet.
     */
    static format(message, source, line, column, stage) {
        const lines = (source || '').split('\n');
        const targetLineText = lines[line - 1] || '';

        const lineNumStr = String(line);
        const padding = ' '.repeat(lineNumStr.length);
        const caretPadding = ' '.repeat(Math.max(0, column - 1));

        return [
            `\n❌ [Titan${stage} Error]: ${message}`,
            `  --> Source at Line ${line}, Column ${column}:`,
            `   ${padding} |`,
            `   ${lineNumStr} | ${targetLineText}`,
            `   ${padding} | ${caretPadding}^`,
            `   ${padding} | ${caretPadding}|--- Error occurred here`
        ].join('\n');
    }
}

module.exports = TitanDiagnosticError;
