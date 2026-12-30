const { loadConfig } = require('./config');
const { createApp } = require('./app');

const config = loadConfig(process.env);
const app = createApp(config);

app.listen(config.port, () => {
  console.log(`[instagrab-admin-server] listening on port ${config.port} (${config.nodeEnv})`);
});
