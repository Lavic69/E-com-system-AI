// Lanceur de la recette manuelle S22b (Responsively) :
//   node infra/tests/s22/dev.mjs [--stage=empty|phase1|final] [--ttl=<secondes>]
// Il démarre PostgreSQL, l'API, la remise et le Dashboard sur les ressources de la session C, applique le
// jeu de calcul jusqu'à l'étape choisie, puis s'arrête seul à l'échéance, sur SIGTERM ou sur Ctrl+C.
// Les identifiants locaux restent dans le session.json de .data/v2-s22-c/tests-*.
import { startRecipe } from './recipe.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const stage = arg('stage', 'final');
const ttl = Number(arg('ttl', '1800'));
if (!['empty', 'phase1', 'final'].includes(stage) || !(ttl > 0)) {
  console.error('Usage : node infra/tests/s22/dev.mjs [--stage=empty|phase1|final] [--ttl=<secondes>]');
  process.exit(2);
}
const recipe = await startRecipe({ log: console.log });
let stopping = false;
const stop = async (code = 0) => {
  if (stopping) return;
  stopping = true;
  await recipe.stop();
  console.log('Ressources S22b arrêtées.');
  process.exit(code);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
try {
  if (stage !== 'empty') await recipe.stages.phase1();
  if (stage === 'final') await recipe.stages.final();
  console.log(`Étape ${stage} prête : ${recipe.dashboardUrl}measurement/sales et ${recipe.dashboardUrl}measurement/funnel`);
  console.log(`Session : ${recipe.session.file}. Lecteur ${recipe.reader.email}, sans droit ${recipe.outsider.email}.`);
  console.log(`Arrêt automatique dans ${ttl} s.`);
  setTimeout(() => void stop(), ttl * 1000);
} catch (error) {
  console.error(error);
  await stop(1);
}
