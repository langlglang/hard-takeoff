'use strict';
const fs = require('fs'), path = require('path');
// engines next to the rig, if they are there (see lib.js); set here so the worker processes inherit it
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(__dirname, '.browsers'))) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, '.browsers');
/* The rig launches its own browsers (lib.js twoPlayers), so there are no per-browser projects here: a spec says which engine it wants. */
module.exports = {
  testDir: './specs',
  outputDir: './out/results',
  timeout: 120000,
  expect: { timeout: 10000 },
  workers: 1,                 // one room at a time: the public PeerJS broker is shared and rate-limited
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: { headless: true }
};
