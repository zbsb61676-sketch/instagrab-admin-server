const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

const app = createApp(loadConfig(process.env));

module.exports = app;
