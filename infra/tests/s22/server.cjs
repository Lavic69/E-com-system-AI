const { bootstrap, bootstrapWorker, runMigrations } = require('@vendure/core');
const { config } = require('./config.cjs');
const { MeasurementService } = require('../../../apps/commerce/dist/plugins/measurement/measurement.service');
const { OperationsService } = require('../../../apps/commerce/dist/plugins/operations/operations.service');

const mode = ['--worker', '--deliver-hang', '--receive'].find((flag) => process.argv.includes(flag)) ?? '--api';
async function main() {
  if (mode === '--api') {
    await runMigrations(config);
    const app = await bootstrap(config);
    process.on('SIGTERM', () => void app.close().then(() => process.exit(0)));
    process.send?.({ ready: true });
    return;
  }
  const { app } = await bootstrapWorker(config);
  const measurement = app.get(MeasurementService);
  if (mode === '--receive') {
    // Remise directe au consommateur, hors journal de sortie : sert à éprouver le contrôle de provenance.
    const status = await measurement.receive(JSON.parse(process.env.S22_EVENT));
    process.send?.({ status });
    await app.close();
    return;
  }
  if (mode === '--deliver-hang') {
    // Réception validée puis blocage avant l'accusé : le parent tue ce processus.
    await app.get(OperationsService).deliverOne(async (event) => {
      const status = await measurement.receive(event);
      process.send?.({ received: event.eventId, status });
      await new Promise(() => {});
    });
    return;
  }
  let stopped = false;
  process.on('SIGTERM', () => {
    stopped = true;
  });
  process.send?.({ ready: true });
  while (!stopped) {
    try {
      await measurement.drain(50);
    } catch (error) {
      console.error(`Remise interrompue : ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await app.close();
  process.exit(0);
}
main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
