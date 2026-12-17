/**
 * StringTable.js
 * Danphe-Native Pro i18n Engine
 *
 * Binary Multi-Locale String Table ('DSTR' v1) aligned with 0x00B0 (REG_SYS_LOCALE).
 * Assigns deterministic 16-bit key IDs across locales so one JSX template compiles
 * identically to separate binary locale tables (ne, en, ar, etc.).
 * 100% REGEX-FREE, 100% ZERO-JSON. Strictly <= 1000 lines.
 */

'use strict';

const MAGIC = 'DSTR';
const VERSION = 1;
const LOCALE_REG = 0x00B0;

class StringTable {
    constructor(defaultLocale = 'ne') {
        this.defaultLocale = defaultLocale;
        this.keyToId = new Map();
        this.idToKey = [];
        this.locales = new Map(); // locale -> Map<keyId, string>
    }

    /**
     * Register a translation key with a map/array of [locale, text] or plain object { ne, en }.
     * Returns deterministic 16-bit keyId.
     */
    register(key, translations) {
        if (!key || typeof key !== 'string') {
            throw new Error('[StringTable] Translation key must be a non-empty string.');
        }
        let id = this.keyToId.get(key);
        if (id === undefined) {
            id = this.idToKey.length;
            if (id > 0xFFFF) throw new Error('[StringTable] Exceeded 65535 translation keys.');
            this.keyToId.set(key, id);
            this.idToKey.push(key);
        }

        if (translations && typeof translations === 'object') {
            const entries = (translations instanceof Map)
                ? Array.from(translations.entries())
                : Object.entries(translations);
            for (let i = 0; i < entries.length; i++) {
                const [loc, text] = entries[i];
                if (typeof text !== 'string') continue;
                let locMap = this.locales.get(loc);
                if (!locMap) {
                    locMap = new Map();
                    this.locales.set(loc, locMap);
                }
                locMap.set(id, text);
            }
        }
        return id;
    }

    getKeyId(key) {
        return this.keyToId.get(key);
    }

    t(key, locale = this.defaultLocale) {
        const id = this.keyToId.get(key);
        if (id === undefined) return key;
        const locMap = this.locales.get(locale);
        if (locMap && locMap.has(id)) return locMap.get(id);
        const defMap = this.locales.get(this.defaultLocale);
        if (defMap && defMap.has(id)) return defMap.get(id);
        return key;
    }

    /**
     * Compile a single locale into a compact binary DSTR v1 Buffer:
     * [4B 'DSTR'][1B ver][2B locale ASCII][2B count][entries: 2B keyId + 2B byteLen + UTF8]
     */
    compile(locale = this.defaultLocale) {
        const locCode = (locale + '  ').slice(0, 2);
        const locMap = this.locales.get(locale) || new Map();
        const defMap = this.locales.get(this.defaultLocale) || new Map();

        const records = [];
        let payloadBytes = 0;
        for (let id = 0; id < this.idToKey.length; id++) {
            const str = locMap.has(id) ? locMap.get(id) : (defMap.has(id) ? defMap.get(id) : this.idToKey[id]);
            const utf8 = Buffer.from(str, 'utf8');
            records.push({ id, utf8 });
            payloadBytes += 4 + utf8.length;
        }

        const buf = Buffer.allocUnsafe(9 + payloadBytes);
        buf.write(MAGIC, 0, 4, 'ascii');
        buf.writeUInt8(VERSION, 4);
        buf.write(locCode, 5, 2, 'ascii');
        buf.writeUInt16BE(records.length, 7);

        let pos = 9;
        for (let i = 0; i < records.length; i++) {
            const rec = records[i];
            buf.writeUInt16BE(rec.id, pos); pos += 2;
            buf.writeUInt16BE(rec.utf8.length, pos); pos += 2;
            rec.utf8.copy(buf, pos); pos += rec.utf8.length;
        }
        return buf;
    }

    /**
     * Decode a binary DSTR v1 Buffer back into { version, locale, strings: Map<keyId, string> }.
     */
    static decode(buf) {
        if (!Buffer.isBuffer(buf) || buf.length < 9) {
            throw new Error('[StringTable] Invalid DSTR buffer.');
        }
        if (buf.toString('ascii', 0, 4) !== MAGIC) {
            throw new Error('[StringTable] Bad DSTR magic header.');
        }
        const version = buf.readUInt8(4);
        const locale = buf.toString('ascii', 5, 7).trim();
        const count = buf.readUInt16BE(7);
        const strings = new Map();

        let pos = 9;
        for (let i = 0; i < count; i++) {
            if (pos + 4 > buf.length) throw new Error('[StringTable] Truncated DSTR record.');
            const id = buf.readUInt16BE(pos); pos += 2;
            const len = buf.readUInt16BE(pos); pos += 2;
            if (pos + len > buf.length) throw new Error('[StringTable] Truncated DSTR string payload.');
            strings.set(id, buf.toString('utf8', pos, pos + len));
            pos += len;
        }
        return { version, locale, strings };
    }
}

module.exports = {
    StringTable,
    LOCALE_REG
};
