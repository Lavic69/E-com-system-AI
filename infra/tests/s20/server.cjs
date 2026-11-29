const path = require('node:path');
const { bootstrap, generateMigration, runMigrations, TransactionalConnection } = require('@vendure/core');
const { config } = require('./config.cjs');

async function main() {
  if (process.argv.includes('--generate')) {
    await runMigrations(config);
    await generateMigration(config, { name: 'CheckoutS20', outputDir: path.resolve('apps/commerce/src/plugins/checkout/migrations') });
    return;
  }
  await runMigrations(config);
  const app = await bootstrap(config);
  if (process.argv.includes('--schema-check')) {
    // Aucune requête restante : la migration candidate décrit exactement les entités chargées.
    const pending = await app.get(TransactionalConnection).rawConnection.driver.createSchemaBuilder().log();
    process.send?.({ pendingSchemaQueries: pending.upQueries.map(item => item.query) });
    await app.close();
    return;
  }
  process.on('SIGTERM', () => { void app.close().then(() => process.exit(0)); });
  if (process.send) process.once('disconnect', () => { void app.close().then(() => process.exit(0)); });
  process.send?.({ ready: true });
}
main().catch(error => { console.error(error.message); process.exit(1); });
