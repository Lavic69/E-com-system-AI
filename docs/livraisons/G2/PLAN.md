# Intégration G2

29 novembre 2026. Démonstration commune de la vague V2 : un achat fait depuis le storefront est visible dans l'administration et dans les mesures.

Base : `eff93d7b49fc29e7ad1f9592856d867a83d55335` (`feat/integration/g2`, qui réunit S20a, S20b, S21 jalons 1 à 4, S22a et S22b). Base de vague : `f861ebe`, fusion de la PR #1. Branche de travail : `timon/task/62ff02db-cd7f-4aeb-8474-1aca017f1b7a`.

1. Composer les trois plugins dans `vendure-config.ts`, garder une composition G1 explicite pour les recettes des lots et la montée de version. Vérifier compilation, build du Dashboard et recettes des lots.
2. Ordonner les dix migrations et les appliquer sur une copie froide d'une base G1 remplie. Vérifier schéma exact et conservation du produit, de la page et de l'action.
3. Aiguiller le journal de sortie S12 par domaine et traduire la vente confirmée par S20 en événements lus par S22. Vérifier remise unique, rejeu et reprise.
4. Raccorder la boutique publiée S21 au checkout S20 et à la collecte de navigation S22. Vérifier le parcours d'un acheteur par HTTP, puis dans un navigateur.
5. Écrire `infra/tests/g2/` : parcours commun sur deux marchés, redémarrages, retour arrière, régressions G1. Rejouer `test:all`.
6. Relire, conserver les preuves, lister ce qui reste simulé et les fiches V3 à préparer.

Hors périmètre du plan initial : S21d (édition par conversation) et S21e (édition de code), alors sur leurs branches ; lancement de V3 ; mise à jour de l'état global du plan, qui suit la validation de Victor.

Mise à jour du 30 novembre 2026 : S21d et S21e sont depuis intégrées dans `feat/integration/g2` (tête `67a5400`), avec douze migrations. Leur effet dans la composition commune et les contrôles rejoués sont décrits dans [RESULTAT.md](RESULTAT.md).

## Clôture technique

Les étapes 1 à 6 sont réalisées. `npm run test:all` passe sur l'état final, G1 compris. La recette Responsively reste à faire : voir [RECETTE_RESPONSIVELY.md](RECETTE_RESPONSIVELY.md). Aucun push, aucune PR, aucune fusion.
