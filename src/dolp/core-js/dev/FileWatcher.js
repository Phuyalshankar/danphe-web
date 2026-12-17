/**
 * FileWatcher.js
 * Danphe-Native Pro
 *
 * Debounced File Watcher for Instant Per-Register Hotpatching.
 * Kept strictly under 60 lines.
 */

const fs = require('fs');
const path = require('path');

class FileWatcher {
    constructor() {
        this.watcher = null;
    }

    watch(filePath, onChange) {
        if (!fs.existsSync(filePath)) return;

        let timer = null;
        this.watcher = fs.watch(filePath, () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (onChange) onChange(filePath);
            }, 50);
        });

        console.log(`👁️ [Watcher] Monitoring ${path.basename(filePath)} for per-register modifications`);
    }

    close() {
        if (this.watcher) {
            this.watcher.close();
            this.watcher = null;
        }
    }
}

module.exports = FileWatcher;
