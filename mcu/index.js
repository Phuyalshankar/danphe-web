'use strict';

/**
 * mcu/index.js
 * Public API of the danphe-web MCU `.dolp` flash module.
 *
 * Everything in this feature lives inside `mcu/` (self-contained):
 *   boards.js  board -> FQBN map
 *   dls1.js    DLS1 `server.dolp` codec/compiler (backend + EMBEDDED_UI + DB)
 *   bundle.js  project -> ONE single DLS1 bundle
 *   bake.js    bundle -> PROGMEM `mcu.h`
 *   sketch.js  generated Arduino sketch that parses/serves the baked bundle
 *   ports.js   serial port discovery
 *   flash.js   bundle -> bake -> compile -> upload pipeline
 */

const { getBoard, listBoards, boardNames, BOARDS, BUNDLE_CAPABLE } = require('./boards');
const { listSerialPorts } = require('./ports');
const { verifyDls1Header } = require('./bake');
const dls1 = require('./dls1');
const bundle = require('./bundle');
const flash = require('./flash');

module.exports = Object.assign(
    {
        getBoard,
        listBoards,
        boardNames,
        BOARDS,
        BUNDLE_CAPABLE,
        listSerialPorts,
        verifyDls1Header,
        verifyTitanWal: bundle.verifyTitanWal,
        verifySqliteHeader: bundle.verifySqliteHeader,
        verifyDbHeader: bundle.verifyDbHeader,
        resolveDatabase: bundle.resolveDatabase,
        buildBundle: bundle.buildBundle,
        compileServerDolp: dls1.compileServerDolp,
        mergeBackendWithUi: dls1.mergeBackendWithUi,
        embedDatabaseInBundle: dls1.embedDatabaseInBundle,
        inspectDls1: dls1.inspectDls1,
        decodeDls1: dls1.decodeDls1
    },
    flash
);
