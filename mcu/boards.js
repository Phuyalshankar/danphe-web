'use strict';

/**
 * mcu/boards.js
 * Board -> FQBN map (ported from dolphin.cpp `boardFqbns()`) with MCU metadata
 * used by the flash pipeline (sketch template selection, core hints).
 */

const BOARDS = {
    esp32:   { fqbn: 'esp32:esp32:esp32',              core: 'esp32:esp32',              family: 'esp32',   template: 'esp32'   },
    esp8266: { fqbn: 'esp8266:esp8266:nodemcuv2',      core: 'esp8266:esp8266',          family: 'esp8266', template: 'esp8266' },
    uno:     { fqbn: 'arduino:avr:uno',                core: 'arduino:avr',              family: 'avr',     template: 'avr'     },
    nano:    { fqbn: 'arduino:avr:nano',               core: 'arduino:avr',              family: 'avr',     template: 'avr'     },
    mega:    { fqbn: 'arduino:avr:mega',               core: 'arduino:avr',              family: 'avr',     template: 'avr'     },
    stm32:   { fqbn: 'STMicroelectronics:stm32:GenF1', core: 'STMicroelectronics:stm32', family: 'stm32',   template: 'generic' },
    '8051':  { fqbn: 'sdcc:mcs51',                     core: 'sdcc',                     family: 'sdcc',    template: 'generic' },
    sdcc:    { fqbn: 'sdcc:mcs51',                     core: 'sdcc',                     family: 'sdcc',    template: 'generic' },
    pic:     { fqbn: 'sdcc:pic16',                     core: 'sdcc',                     family: 'sdcc',    template: 'generic' }
};

// Boards whose firmware can actually serve the baked HTTP bundle (need WiFi + WebServer).
const BUNDLE_CAPABLE = ['esp32', 'esp8266'];

function getBoard(name) {
    if (!name) return null;
    const key = String(name).toLowerCase().trim();
    return BOARDS[key] ? Object.assign({ name: key }, BOARDS[key]) : null;
}

function listBoards() {
    return Object.keys(BOARDS).map(k => Object.assign({ name: k }, BOARDS[k]));
}

function boardNames() {
    return Object.keys(BOARDS);
}

module.exports = { BOARDS, BUNDLE_CAPABLE, getBoard, listBoards, boardNames };
