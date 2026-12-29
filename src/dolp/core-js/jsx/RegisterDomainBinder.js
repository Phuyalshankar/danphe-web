/**
 * RegisterDomainBinder.js
 * Danphe-Native Pro
 *
 * Maps built-in hardware/driver/OS/custom reg('domain { ... }') declarations
 * onto canonical 16-bit TitanBus register/slot entries.
 * Zero JSON, zero regex. Strictly <= 1000 lines (Rule 1).
 */

'use strict';

function bindDeclaredDomainFields(lower, varName, fields, fieldBindings, explicitBase, declaredRegisters, globalSymbolTable, resolveSymbol, compilerClass) {
    if (lower === 'network' || lower === 'connectivity') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow.includes('wifistate')) sym = { reg: 0x0161, slot: 0 };
            else if (fLow.includes('wifirssi') || fLow === 'wifi') sym = { reg: 0x0161, slot: 1 };
            else if (fLow.includes('cellstate')) sym = { reg: 0x0165, slot: 0 };
            else if (fLow.includes('cellsignal') || fLow === 'cell') sym = { reg: 0x0165, slot: 1 };
            else if (fLow.includes('btstate') || fLow === 'bluetooth') sym = { reg: 0x0162, slot: 0 };
            else sym = { reg: 0x0161, slot: 1 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'hardware') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'torch') sym = { reg: 0x0103, slot: 0, val: 1 };
            else if (fLow === 'volume' || fLow === 'audio') sym = { reg: 0x0102, slot: 1 };
            else if (fLow === 'haptic') sym = { reg: 0x0104, slot: 0 };
            else if (fLow === 'brightness' || fLow === 'display') sym = { reg: 0x0105, slot: 0 };
            else sym = { reg: 0x0104, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'sensors' || lower === 'sensor') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow.includes('accelpower')) sym = { reg: 0x0121, slot: 0 };
            else if (fLow.includes('accelx')) sym = { reg: 0x0121, slot: 1 };
            else if (fLow.includes('accely')) sym = { reg: 0x0121, slot: 2 };
            else if (fLow.includes('accelz')) sym = { reg: 0x0121, slot: 3 };
            else if (fLow.includes('gyropower')) sym = { reg: 0x0122, slot: 0 };
            else if (fLow.includes('gyrox')) sym = { reg: 0x0122, slot: 1 };
            else if (fLow.includes('gyroy')) sym = { reg: 0x0122, slot: 2 };
            else if (fLow.includes('gyroz')) sym = { reg: 0x0122, slot: 3 };
            else if (fLow.includes('gravx')) sym = { reg: 0x0123, slot: 1 };
            else if (fLow.includes('gravy')) sym = { reg: 0x0123, slot: 2 };
            else if (fLow.includes('gravz')) sym = { reg: 0x0123, slot: 3 };
            else if (fLow.includes('linx')) sym = { reg: 0x0124, slot: 1 };
            else if (fLow.includes('liny')) sym = { reg: 0x0124, slot: 2 };
            else if (fLow.includes('linz')) sym = { reg: 0x0124, slot: 3 };
            else if (fLow.includes('azimuth')) sym = { reg: 0x0125, slot: 1 };
            else if (fLow.includes('pitch')) sym = { reg: 0x0125, slot: 2 };
            else if (fLow.includes('roll')) sym = { reg: 0x0125, slot: 3 };
            else if (fLow.includes('stepcounter') || fLow === 'steps') sym = { reg: 0x0126, slot: 1 };
            else if (fLow.includes('stepdetector') || fLow === 'stepevent') sym = { reg: 0x0127, slot: 1 };
            else if (fLow.includes('heart') || fLow === 'bpm') sym = { reg: 0x012A, slot: 1 };
            else if (fLow.includes('magx')) sym = { reg: 0x0141, slot: 1 };
            else if (fLow.includes('magy')) sym = { reg: 0x0141, slot: 2 };
            else if (fLow.includes('magz')) sym = { reg: 0x0141, slot: 3 };
            else if (fLow.includes('proxdist')) sym = { reg: 0x0142, slot: 2 };
            else if (fLow.includes('prox')) sym = { reg: 0x0142, slot: 1 };
            else if (fLow.includes('light')) sym = { reg: 0x0143, slot: 1 };
            else if (fLow.includes('press')) sym = { reg: 0x0144, slot: 1 };
            else if (fLow.includes('temp')) sym = { reg: 0x0145, slot: 1 };
            else if (fLow.includes('humid')) sym = { reg: 0x0146, slot: 1 };
            else sym = { reg: 0x0121, slot: 1 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'webview' || lower === 'browser') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'ctrl' || fLow === 'cmd') sym = { reg: 0x0490, slot: 0 };
            else if (fLow === 'url') sym = { reg: 0x0491, slot: 0 };
            else if (fLow === 'title') sym = { reg: 0x0491, slot: 1 };
            else if (fLow === 'fill' || fLow === 'inputfill' || fLow === 'prompt') sym = { reg: 0x0491, slot: 2 };
            else if (fLow === 'cookies' || fLow === 'cookie' || fLow === 'persist') sym = { reg: 0x0491, slot: 3 };
            else if (fLow === 'state' || fLow === 'status') sym = { reg: 0x0492, slot: 0 };
            else if (fLow === 'progress') sym = { reg: 0x0492, slot: 1 };
            else if (fLow === 'callback' || fLow === 'oauth' || fLow === 'payment') sym = { reg: 0x0492, slot: 2 };
            else if (fLow === 'dlfolder' || fLow === 'folder' || fLow === 'downloadfolder') sym = { reg: 0x0493, slot: 0 };
            else if (fLow === 'dlpath' || fLow === 'savedpath' || fLow === 'download') sym = { reg: 0x0493, slot: 1 };
            else if (fLow === 'dlask' || fLow === 'askfolder') sym = { reg: 0x0493, slot: 2 };
            else if (fLow === 'dlstate' || fLow === 'downloadstate') sym = { reg: 0x0493, slot: 3 };
            else sym = { reg: 0x0491, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'dataio' || lower === 'query') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'search' || fLow === 'q') sym = { reg: 0x0382, slot: 0 };
            else if (fLow === 'filter' || fLow === 'where') sym = { reg: 0x0404, slot: 0 };
            else if (fLow === 'sort' || fLow === 'order') sym = { reg: 0x0405, slot: 0 };
            else sym = { reg: 0x0382, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'camera') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            const sym = (fLow === 'keyframe') ? { reg: 0x0101, slot: 2 } : { reg: 0x0101, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'audio' || lower === 'mic') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'mute') sym = { reg: 0x0102, slot: 0 };
            else if (fLow === 'volume' || fLow === 'vol') sym = { reg: 0x0102, slot: 1 };
            else if (fLow === 'speaker' || fLow === 'speakerphone') sym = { reg: 0x0102, slot: 2 };
            else if (fLow === 'capture' || fLow === 'record') sym = { reg: 0x0102, slot: 3 };
            else if (fLow === 'rms') sym = { reg: 0x0102, slot: 4 };
            else if (fLow === 'vad') sym = { reg: 0x0102, slot: 5 };
            else sym = { reg: 0x0102, slot: 1 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'notification' || lower === 'notify') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'channel') sym = { reg: 0x0600, slot: 1 };
            else if (fLow === 'post' || fLow === 'send') sym = { reg: 0x0620, slot: 0 };
            else if (fLow === 'title') sym = { reg: 0x0621, slot: 0 };
            else if (fLow === 'body' || fLow === 'message') sym = { reg: 0x0621, slot: 1 };
            else if (fLow === 'category') sym = { reg: 0x0621, slot: 2 };
            else if (fLow === 'clickpage' || fLow === 'clickaction' || fLow === 'page' || fLow === 'route') sym = { reg: 0x0621, slot: 3 };
            else if (fLow === 'clickreg' || fLow === 'routereg') sym = { reg: 0x0621, slot: 4 };
            else sym = { reg: 0x0620, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'wake') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'status') sym = { reg: 0x0642, slot: 0 };
            else if (fLow === 'sms') sym = { reg: 0x0643, slot: 0 };
            else if (fLow === 'call') sym = { reg: 0x0644, slot: 0 };
            else if (fLow === 'notif') sym = { reg: 0x0645, slot: 0 };
            else sym = { reg: 0x0641, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'push' || lower === 'fcm') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'provider' || fLow === 'mode') sym = { reg: 0x0650, slot: 1 };
            else if (fLow === 'topic' || fLow === 'subscribe') sym = { reg: 0x0650, slot: 2 };
            else if (fLow === 'cmd' || fLow === 'ctrl' || fLow === 'refresh') sym = { reg: 0x0650, slot: 3 };
            else if (fLow === 'wire' || fLow === 'payload' || fLow === 'last') sym = { reg: 0x0650, slot: 4 };
            else sym = { reg: 0x0650, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'serial' || lower === 'serialhttp') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'state' || fLow === 'status') sym = { reg: 0x0410, slot: 1 };
            else if (fLow === 'cmd' || fLow === 'ctrl') sym = { reg: 0x0410, slot: 2 };
            else if (fLow === 'seq' || fLow === 'cursor') sym = { reg: 0x0410, slot: 3 };
            else if (fLow === 'txcount' || fLow === 'tx') sym = { reg: 0x0410, slot: 4 };
            else if (fLow === 'rxcount' || fLow === 'rx') sym = { reg: 0x0410, slot: 5 };
            else sym = { reg: 0x0410, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'error' || lower === 'diagnostics') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'code') sym = { reg: 0x00F0, slot: 0 };
            else if (fLow === 'line') sym = { reg: 0x00F0, slot: 1 };
            else if (fLow === 'col' || fLow === 'faultreg') sym = { reg: 0x00F0, slot: 2 };
            else if (fLow === 'count') sym = { reg: 0x00F0, slot: 3 };
            else if (fLow === 'source' || fLow === 'file') sym = { reg: 0x00F1, slot: 0 };
            else if (fLow === 'message' || fLow === 'msg') sym = { reg: 0x00F2, slot: 0 };
            else if (fLow === 'context' || fLow === 'snippet') sym = { reg: 0x00F2, slot: 1 };
            else if (fLow === 'ctrl' || fLow === 'clear') sym = { reg: 0x00F3, slot: 0 };
            else sym = { reg: 0x00F2, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'gl' || lower === 'lidar' || lower === 'radar3d' || lower === 'gpu') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'points' || fLow === 'vertices') sym = { reg: 0x0760, slot: 0 };
            else if (fLow === 'mode') sym = { reg: 0x0761, slot: 0 };
            else if (fLow === 'pitch') sym = { reg: 0x0761, slot: 1 };
            else if (fLow === 'yaw') sym = { reg: 0x0761, slot: 2 };
            else if (fLow === 'zoom') sym = { reg: 0x0761, slot: 3 };
            else if (fLow === 'count') sym = { reg: 0x0762, slot: 0 };
            else if (fLow === 'fps') sym = { reg: 0x0762, slot: 1 };
            else if (fLow === 'ready') sym = { reg: 0x0762, slot: 2 };
            else if (fLow === 'bg' || fLow === 'clearcolor') sym = { reg: 0x0763, slot: 0 };
            else if (fLow === 'ctrl' || fLow === 'cmd') sym = { reg: 0x0764, slot: 0 };
            else if (fLow === 'sprites' || fLow === 'quads') sym = { reg: 0x0766, slot: 0 };
            else if (fLow === 'collisiona') sym = { reg: 0x0767, slot: 0 };
            else if (fLow === 'collisionb') sym = { reg: 0x0767, slot: 1 };
            else if (fLow.length === 2 && fLow[0] === 'u' && fLow[1] >= '0' && fLow[1] <= '7') {
                sym = { reg: 0x0765, slot: fLow.charCodeAt(1) - 48 };
            } else sym = { reg: 0x0760, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'sfx' || lower === 'soundfx') {
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym;
            if (fLow === 'volume' || fLow === 'vol') sym = { reg: 0x0109, slot: 1 };
            else if (fLow === 'mute') sym = { reg: 0x0109, slot: 2 };
            else if (fLow === 'load') sym = { reg: 0x0109, slot: 3 };
            else sym = { reg: 0x0109, slot: 0 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'storage' || lower === 'kv' || lower === 'db') {
        const canonical = {
            op: 'Storage.KV_Ctrl.opCode', opcode: 'Storage.KV_Ctrl.opCode',
            status: 'Storage.KV_Ctrl.status', error: 'Storage.KV_Ctrl.error',
            targetbank: 'Storage.KV_Ctrl.targetBank', key: 'Storage.KV_Key.strPtr',
            strptr: 'Storage.KV_Key.strPtr', hash: 'Storage.KV_Key.hash',
            keylen: 'Storage.KV_Key.len', val: 'Storage.KV_Val.dataPtr',
            value: 'Storage.KV_Val.dataPtr', dataptr: 'Storage.KV_Val.dataPtr',
            intval: 'Storage.KV_Val.intVal', vallen: 'Storage.KV_Val.len', type: 'Storage.KV_Val.type'
        };
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym = null;
            const explicitTarget = fieldBindings[f];
            if (explicitTarget) sym = resolveSymbol(explicitTarget);
            else if (canonical[fLow]) sym = resolveSymbol(canonical[fLow]);
            if (!sym) sym = resolveSymbol('Storage.KV_Ctrl.opCode');
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'p2p' || lower === 'p2psync') {
        const slotMap = {
            col: 1, collection: 1, target: 2, peer: 2,
            payload: 3, draft: 3, text: 3, message: 3, data: 3,
            send: 4, push: 4, status: 5, clear: 6, count: 7,
            tag: 8, type: 8, group: 9, room: 9,
            filesend: 10, filepct: 11, filestatus: 12, fileopen: 13,
            autosharech: 14, autoshare: 14, filecancel: 15, cancel: 15,
            fileacceptmode: 16, acceptmode: 16,
            notifpage: 17, filepage: 17
        };
        let nextAppSlot = 48;
        declaredRegisters[varName].reg = 0x03B1;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, 0x03B1, 0);
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            const slot = slotMap[fLow] !== undefined ? slotMap[fLow] : (nextAppSlot <= 255 ? nextAppSlot++ : 255);
            const sym = { reg: 0x03B1, slot };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'rel' || lower === 'rellink') {
        const slotMap = {
            parent: 1, toggle: 2, child: 2, badge: 3, label: 3,
            count: 4, gatereg: 5, gateval: 6, clear: 7
        };
        let nextAppSlot = 16;
        declaredRegisters[varName].reg = 0x03B2;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, 0x03B2, 0);
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            const slot = slotMap[fLow] !== undefined ? slotMap[fLow] : (nextAppSlot <= 255 ? nextAppSlot++ : 255);
            const sym = { reg: 0x03B2, slot };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'peerpolicy' || lower === 'peer') {
        const slotMap = {
            mode: 0, policy: 0, state: 0,
            peer: 1, id: 1, target: 1,
            label: 2, status: 2,
            msgonly: 3, mutecalls: 3,
            dnd: 4, mute: 4,
            block: 5, blocked: 5
        };
        declaredRegisters[varName].reg = 0x03B3;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, 0x03B3, 0);
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            const slot = slotMap[fLow] !== undefined ? slotMap[fLow] : 0;
            const sym = { reg: 0x03B3, slot };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'history') {
        const slotMap = {
            cmd: 1, record: 1, undo: 2, redo: 3, clear: 4, count: 5, cursor: 6,
            watchreg: 16, watch: 16, unwatchreg: 17, unwatch: 17,
            filter: 18, sortorder: 19, sort: 19, tag: 20, list: 32
        };
        let nextAppSlot = 48;
        declaredRegisters[varName].reg = 0x03B0;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, 0x03B0, 0);
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            const slot = slotMap[fLow] !== undefined ? slotMap[fLow] : (nextAppSlot <= 255 ? nextAppSlot++ : 255);
            const sym = { reg: 0x03B0, slot };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'modal' || lower === 'message') {
        const canonical = {
            state: 'Modal.ctrl.state', presentation: 'Modal.ctrl.presentation',
            dismiss: 'Modal.ctrl.dismissOnTouch', dismissontouch: 'Modal.ctrl.dismissOnTouch',
            component: 'Modal.ctrl.componentReg', componentreg: 'Modal.ctrl.componentReg',
            kind: 'Modal.ctrl.kind', autoclose: 'Modal.ctrl.autoCloseMs', autoclosems: 'Modal.ctrl.autoCloseMs',
            title: 'Modal.text.title', message: 'Modal.text.message', body: 'Modal.text.message',
            text: 'Modal.text.message', detail: 'Modal.text.detail',
            primary: 'Modal.text.primaryLabel', primarylabel: 'Modal.text.primaryLabel',
            ok: 'Modal.text.primaryLabel', secondary: 'Modal.text.secondaryLabel',
            secondarylabel: 'Modal.text.secondaryLabel'
        };
        fields.forEach((f) => {
            const fLow = f.toLowerCase();
            let sym = null;
            const explicitTarget = fieldBindings[f];
            if (explicitTarget) sym = resolveSymbol(explicitTarget);
            else if (canonical[fLow]) sym = resolveSymbol(canonical[fLow]);
            if (!sym) sym = resolveSymbol('Modal.ctrl.state');
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else if (lower === 'role' || lower === 'profsync' || lower === 'profileview') {
        const pBase = lower === 'role' ? 0x039B : (lower === 'profsync' ? 0x0393 : 0x0399);
        declaredRegisters[varName].reg = pBase;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, pBase, 0);
        fields.forEach((f, idx) => {
            const sym = { reg: pBase, slot: idx + 1 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    } else {
        const semanticBases = {
            userprofile: 0x8100, survey: 0x0168, locationsurvey: 0x0168, deviceinfo: 0x00A0,
            audionote: 0x0747, audiouri: 0x0748, serial: 0x017B, drawer: 0x0560,
            extdisplay: 0x017C, ipixel: 0x017C, led: 0x017C,
            analog: 0x4100, transform: 0x4100, anim: 0x4700, timer: 0x5001
        };
        const provider = compilerClass._currentProvider;
        if (provider && provider.semanticBases) {
            for (const domain in provider.semanticBases) {
                semanticBases[domain] = provider.semanticBases[domain];
            }
        }
        const domainFieldMaps = (provider && provider.domainFieldMaps) || {};
        if (!compilerClass._userRegMap) compilerClass._userRegMap = {};
        if (!compilerClass._userRegNext) compilerClass._userRegNext = 0x8000;
        let autoBase = semanticBases[lower] || compilerClass._userRegMap[lower];
        if (!autoBase && !explicitBase) {
            autoBase = compilerClass._userRegNext++;
            compilerClass._userRegMap[lower] = autoBase;
        }
        const base = explicitBase || autoBase || 0x8000;
        declaredRegisters[varName].reg = base;
        declaredRegisters[varName].slot = 0;
        globalSymbolTable.register(varName, base, 0);
        const domainMap = domainFieldMaps[lower];
        fields.forEach((f, idx) => {
            let sym = null;
            const explicitTarget = fieldBindings[f];
            if (explicitTarget) {
                sym = resolveSymbol(explicitTarget);
            } else if (domainMap && domainMap[f.toLowerCase()] !== undefined) {
                sym = { reg: domainMap[f.toLowerCase()], slot: 0 };
            }
            if (!sym) sym = { reg: base, slot: idx + 1 };
            declaredRegisters[`${varName}.${f}`] = sym;
            globalSymbolTable.register(`${varName}.${f}`, sym.reg, sym.slot);
        });
    }
}

module.exports = { bindDeclaredDomainFields };
