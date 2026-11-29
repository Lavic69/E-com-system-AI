require('reflect-metadata');
require('ts-node').register({ project: 'apps/commerce/tsconfig.json', transpileOnly: true });
const path = require('node:path');
const { bootstrap, generateMigration, runMigrations, TransactionalConnection } = require('@vendure/core');
const { config } = require('./vendure-config.ts');

(async () => {
  if (process.argv.includes('--generate')) {
    // Applies the G1 migrations only (publication directory still empty), then diffs the entities.
    await runMigrations(config);
    await generateMigration(config, { name: 'SiteEntries', outputDir: path.resolve(process.argv.at(-1)) });
    return;
  }
  await runMigrations(config);
  const app = await bootstrap(config);
  if (process.argv.includes('--schema-check')) {
    const pending = await app.get(TransactionalConnection).rawConnection.driver.createSchemaBuilder().log();
    process.send?.({ ready: true, pendingSchemaQueries: pending.upQueries.map(item => item.query) });
    await app.close();
    process.exit(0);
  }
  app.enableShutdownHooks();
  process.once('disconnect', () => void app.close().then(() => process.exit(0)));
  process.send?.({ ready: true });
})().catch(error => { console.error(error.message); process.exit(1); });
