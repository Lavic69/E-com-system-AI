# Jeu de calcul manuel S22

Ce jeu est posé à la main, sans passer par le code de mesure. Le test `infra/tests/s22/measurement.test.mjs` crée les commandes décrites ici dans Vendure, émet les événements, puis compare trois lectures aux valeurs de ce document : la projection S22, le rapprochement S22 et les commandes relues par l'API d'administration native de Vendure. Les valeurs attendues sont recopiées dans [jeu-de-calcul.json](jeu-de-calcul.json), que le test charge telles quelles.

Montants en unités mineures (centimes). Taxe fictive à 0 %. Aucune somme n'est faite entre EUR et USD.

## Entrées

| Marché | Devise | Prix unitaire | Livraison |
|---|---|---:|---:|
| Belgique (`be`) | EUR | 1 290 | 500 |
| États-Unis (`us`) | USD | 1 590 | 500 |

Total d'une commande = quantité × prix unitaire + livraison.

| Commande | Marché | Quantité | Calcul | Total | Paiement fictif |
|---|---|---:|---|---:|---|
| A | be | 1 | 1 × 1 290 + 500 | 1 790 | réglé à la commande |
| B | be | 2 | 2 × 1 290 + 500 | 3 080 | réglé à la commande |
| C | be | 1 | 1 × 1 290 + 500 | 1 790 | autorisé, réglé plus tard |
| G | be | 3 | 3 × 1 290 + 500 | 4 370 | autorisé, réglé plus tard |
| F | be | 1 | 1 × 1 290 + 500 | 1 790 | réglé à la commande |
| D | us | 1 | 1 × 1 590 + 500 | 2 090 | réglé à la commande |
| E | us | 3 | 3 × 1 590 + 500 | 5 270 | réglé à la commande |

## Phase 1

Événements reçus : A, B, D et E complets ; C autorisée, avec un règlement annoncé à la séquence attendue alors que Vendure ne connaît qu'une autorisation (aucun revenu compté) ; G passée, avec un règlement annoncé hors séquence dans la même situation ; aucun événement pour F.

Projection attendue :

| Marché | Commandes | Montant commandé | Encaissé | Autorisé en attente | Entièrement réglées |
|---|---:|---|---|---:|---:|
| be, EUR | 4 (A, B, C, G) | 1 790 + 3 080 + 1 790 + 4 370 = **11 030** | 1 790 + 3 080 = **4 870** | 1 790 (C) | 2 |
| us, USD | 2 (D, E) | 2 090 + 5 270 = **7 360** | **7 360** | 0 | 2 |

G ne compte ni en encaissé ni en autorisé : son seul événement de paiement est refusé, car il annonce plus que ce que Vendure confirme.

Vendure, source de référence :

| Marché | Commandes | Montant commandé | Encaissé |
|---|---:|---|---|
| be, EUR | 5 | 11 030 + 1 790 (F) = **12 820** | 4 870 + 1 790 (F) = **6 660** |
| us, USD | 2 | **7 360** | **7 360** |

Écart attendu : F manque dans la projection belge (`missing_in_projection`). Aucun écart côté américain.

## État final

C et G sont réglées dans Vendure. Les événements de règlement de C et de G, restés en attente, sont rejoués par le rapprochement ; les événements de F sont reçus.

| Marché | Commandes | Montant commandé | Encaissé | Autorisé en attente | Entièrement réglées |
|---|---:|---|---|---:|---:|
| be, EUR | 5 | **12 820** | 4 870 + 1 790 (C) + 4 370 (G) + 1 790 (F) = **12 820** | 0 | 5 |
| us, USD | 2 | **7 360** | **7 360** | 0 | 2 |

Projection et Vendure doivent donner ces mêmes chiffres, sans écart.

## Tunnel

Une session compte dès son premier événement accepté, quelle que soit l'étape. Le test plafonne à 5 événements par session et par jour.

| Marché | Session | Étapes envoyées | Acceptés |
|---|---|---|---:|
| be | s1 | page, produit, panier, commande | 4 |
| be | s2 | page, produit | 2 |
| be | s3 | page, page | 2 |
| be | s4 | produit | 1 |
| be | s5 | six pages | 5, le sixième plafonné |
| us | u1 | page | 1 |

| Marché | Sessions | Avec vue produit | Avec ajout au panier | Avec début de commande |
|---|---:|---:|---:|---:|
| be | 5 (s1 à s5) | 3 (s1, s2, s4) | 1 (s1) | 1 (s1) |
| us | 1 | 0 | 0 | 0 |

Acceptés : 4 + 2 + 2 + 1 + 5 = 14 en Belgique, 1 aux États-Unis. Plafonné : 1 en Belgique.

Taux de commande belge en phase 1 : 4 commandes pour 5 sessions, laissé en fraction. Les deux unités ne sont pas reliées entre elles.
