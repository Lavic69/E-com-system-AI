require('reflect-metadata');
const { bootstrap, runMigrations, TransactionalConnection } = require('@vendure/core');
// `--g1` : composition G1, pour fabriquer la base de départ de l'essai de montée de version.
const { config } = require(`../../../apps/commerce/dist/${process.argv.includes('--g1') ? 'g1-config' : 'vendure-config'}`);
(async () => {
  await runMigrations(config);
  const app = await bootstrap(config);
  if (process.argv.includes('--schema-check')) {
    // Aucune requête restante : les migrations ordonnées décrivent exactement les entités de la composition.
    const pending = await app.get(TransactionalConnection).rawConnection.driver.createSchemaBuilder().log();
    process.send?.({ ready: true, pendingSchemaQueries: pending.upQueries.map(item => item.query) });
    await app.close();
    process.exit(0);
  }
  app.enableShutdownHooks();
  process.once('disconnect', () => void app.close().then(() => process.exit(0)));
  process.send?.({ ready: true });
})().catch(error => { console.error(error.message); process.exit(1); });
