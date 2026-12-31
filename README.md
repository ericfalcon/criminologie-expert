# Criminologie Expert

Logiciel de bureau, hors ligne, pour le criminologue expert libéral. Version 0.1 : prototype à présenter à des praticiens.

## Ce qu'il fait

- **Missions** : commanditaire, questions posées, échéance, temps passé.
- **Dossier** : personne évaluée, pièces reçues (fichiers joints), chronologie des faits.
- **Entretiens** : trames personnalisables et comptes rendus.
- **Passage à l'acte** : éléments classés en quatre dimensions (biologique, psychologique, sociale, situationnelle, renommables), avec leur rôle et leurs sources.
- **Évaluation** : grilles configurables, facteurs de risque et de protection, sources citées. Aucun score automatique.
- **Rapport** : export Word prérempli.
- **Sécurité** : base chiffrée (SQLCipher), verrouillage après 15 minutes, sauvegarde et restauration.

## Lancer

```bash
npm ci
```

```bash
npm start
```

Tests : `npm test`. Installateur Windows : `npm run build`, ou l'action GitHub « Build Windows ».

## Limites connues

- Un seul utilisateur par poste.
- Le mot de passe perdu ne se récupère pas.
- Les fichiers exportés (rapport, pièces) ne sont pas chiffrés.
- Pas encore de schéma de relations, de statistiques, de facturation ni d'export PDF.
- Installateur non signé : Windows affichera un avertissement.

## Avant un usage réel

- Faire valider par un juriste ou un DPO le traitement des données pénales (RGPD, article 10) et de santé.
- Ne pas saisir un outil d'évaluation protégé sans en détenir la licence.
- N'utiliser que des données fictives tant que ces points ne sont pas réglés.
