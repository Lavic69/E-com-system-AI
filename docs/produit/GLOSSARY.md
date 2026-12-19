# Vocabulaire de la plateforme e-commerce

Ce vocabulaire s'applique au cahier produit, à l'architecture et aux interfaces. Il distingue les objets commerciaux, les contenus et les actions des agents.

## Commerce

**Boutique** :
Activité commerciale administrée avec son catalogue, ses clients, ses commandes et ses réglages. Une boutique peut desservir plusieurs marchés. Elle reste une seule boutique, qu'elle existe en atelier, en ligne ou les deux.
_Éviter_ : site, thème ou marché pour désigner la boutique ; deux boutiques pour désigner l'atelier et la boutique en ligne.

**Marchand** :
Personne ou entreprise qui exploite la boutique et décide de ses règles commerciales.
_Éviter_ : client lorsque l'on parle de l'exploitant.

**Membre** :
Personne disposant d'un accès à l'administration, avec des responsabilités et des autorisations définies.
_Éviter_ : client, administrateur pour tous les niveaux d'accès.

**Administration** :
Interface privée dans laquelle les membres gèrent la boutique.
_Éviter_ : dashboard, back-office.

**Client** :
Personne ou entreprise qui achète auprès de la boutique.
_Éviter_ : utilisateur pour désigner indistinctement un acheteur et un membre.

**Marché** :
Contexte de vente qui détermine notamment la devise, les prix applicables, la fiscalité et les conditions de livraison.
_Éviter_ : boutique lorsqu'il s'agit d'une déclinaison commerciale de la même activité.

**Produit** :
Article présenté au catalogue, avec ses caractéristiques communes et ses contenus.
_Éviter_ : variante pour désigner toute la fiche.

**Variante** :
Déclinaison achetable d'un produit, distinguée notamment par sa taille, sa couleur ou son conditionnement.
_Éviter_ : produit lorsque l'on désigne une référence précise.

**Commande** :
Engagement d'achat dont sont suivis les articles, les montants, les paiements et la préparation.
_Éviter_ : paiement ou expédition comme synonymes.

**Paiement** :
Opération d'encaissement liée à une commande, avec son propre état.
_Éviter_ : commande payée pour désigner une simple tentative.

**Remboursement** :
Restitution totale ou partielle d'un montant encaissé.
_Éviter_ : retour, qui concerne les articles et leur traitement.

**Stock disponible** :
Quantité qu'une boutique peut encore proposer à la vente selon ses règles de réservation et de disponibilité.
_Éviter_ : stock physique lorsque des réservations réduisent la quantité vendable.

**Réservation de stock** :
Engagement temporaire d'une quantité pour une commande. Son échéance ne prouve pas qu'un paiement en cours ne peut plus aboutir.
_Éviter_ : achat confirmé.

## Application et mise en ligne

**Application** :
Programme installé sur l'ordinateur du marchand, dans lequel s'ouvre l'administration.
_Éviter_ : administration pour désigner le programme.

**Atelier** :
Exemplaire de la boutique sur l'ordinateur du marchand, où il construit et essaie sans clients ni commandes réelles.
_Éviter_ : boutique locale, brouillon, aperçu.

**Boutique en ligne** :
Exemplaire hébergé de la boutique, qui reçoit les clients, les commandes et les paiements réels.
_Éviter_ : site de vente, qui n'en est que l'interface publique.

**Mise en ligne** :
Passage de ce qui a été construit dans l'atelier vers la boutique en ligne.
_Éviter_ : publication du site, qui ne met à disposition qu'une version du site.

**Ligne de commande** :
Moyen de réaliser les opérations de l'application par des commandes écrites, pour un agent ou pour le marchand.
_Éviter_ : terminal, API.

## Site et communication

**Site de vente** :
Interface publique dans laquelle l'acheteur consulte le catalogue, prépare son panier et passe commande.
_Éviter_ : administration.

**Thème** :
Ensemble de règles de présentation et de composants qui donnent leur apparence aux pages.
_Éviter_ : boutique, qui comprend aussi les données commerciales.

**Version de page** :
État identifiable du contenu et de la présentation d'une page.
_Éviter_ : sauvegarde de boutique.

**Réservation d'édition** :
Protection temporaire d'une partie de contenu contre des modifications incompatibles, notamment pendant une expérience.
_Éviter_ : réservation de stock.

**Publication du site** :
Mise à disposition d'une version vérifiée du site sur son adresse de production.
_Éviter_ : aperçu, enregistrement ou diffusion sociale.

**Campagne** :
Ensemble coordonné d'actions de communication poursuivant un objectif commercial, sur une période et pour un public définis.
_Éviter_ : publicité pour désigner toutes les campagnes.

**Création** :
Contenu marketing identifiable, tel qu'une image, une vidéo, un texte ou une combinaison de ces éléments.
_Éviter_ : campagne lorsqu'il s'agit d'un seul contenu.

**Diffusion** :
Envoi ou mise en ligne d'une création sur un canal de communication.
_Éviter_ : génération, qui ne prouve aucun envoi.

**Activation publicitaire** :
Autorisation de faire diffuser une annonce avec un budget publicitaire.
_Éviter_ : brouillon de campagne.

## Amélioration et agents

**Expérience** :
Comparaison planifiée de variantes pour évaluer une hypothèse au moyen de données.
_Éviter_ : amélioration prouvée dès le lancement.

**Variante expérimentale** :
Version proposée d'un élément comparée à une référence pendant une expérience.
_Éviter_ : variante produit.

**Exposition** :
Présentation effective d'une variante expérimentale à un visiteur éligible.
_Éviter_ : attribution, qui décide du groupe sans prouver que le contenu a été vu.

**Revenu attribué** :
Montant de vente associé à une campagne ou un canal selon une règle d'attribution donnée.
_Éviter_ : revenu incrémental, qui suppose une estimation de l'effet causal.

**Opportunité SEO** :
Amélioration possible de la visibilité d'une page ou d'un ensemble de pages, étayée par des observations et une hypothèse.
_Éviter_ : gain de position garanti.

**Action proposée** :
Modification préparée et consultable avant son application, avec une justification et un périmètre.
_Éviter_ : action exécutée.

**Dossier d'action** :
Vue qui rassemble l'objectif, les données utilisées, les changements, les validations, les coûts et le résultat d'une action.
_Éviter_ : simple conversation pour désigner cette trace complète.

**Opération** :
Effet métier identifiable dans un dossier d'action. Une nouvelle tentative de transport ne crée pas à elle seule une nouvelle opération.
_Éviter_ : tentative pour désigner l'effet métier.

**Résultat incertain** :
Situation dans laquelle l'effet d'une opération ne peut être confirmé ni exclu.
_Éviter_ : échec, absence de coût.

**Preuve d'action** :
Référence à une observation datée qui permet de vérifier un résultat annoncé.
_Éviter_ : intention, résultat déduit d'un accusé de réception.

**Exécution d'agent** :
Traitement d'un objectif qui peut comporter plusieurs actions et périodes d'attente.
_Éviter_ : message, dont la réception ne prouve pas l'exécution.

**Autonomie déléguée** :
Autorisation donnée à un agent d'agir dans des limites précises de responsabilité, de coût et de portée.
_Éviter_ : accès illimité.

**Connexion externe** :
Accès autorisé d'une boutique à un compte ou à un service tiers.
_Éviter_ : intégration opérationnelle tant que le parcours n'a pas été vérifié.
