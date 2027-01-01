# Syndesinoema

*Relier pour donner du sens.* (anciennement « Criminologie Expert » ; les données créées sous ce nom sont retrouvées telles quelles.)

Logiciel de bureau, hors ligne, pour le criminologue expert libéral. Version 0.1 : prototype à présenter à des praticiens.

## Quelle version prendre ?

- **Installateur** : ouverture rapide, données dans le profil Windows.
- **Portable en dossier** : à décompresser une fois, puis lancer `Syndesinoema.exe`. Ouverture rapide ; les données restent dans le dossier, qui peut aller sur une clé USB.
- **Portable en un seul fichier** : pratique à copier, mais il se décompresse à chaque lancement, ce qui prend du temps.

## Missions couvertes

Le type de mission choisit les onglets du dossier et le plan du rapport Word.

| Type | Pour qui | Usage |
|---|---|---|
| Évaluation criminologique | Personne | Passage à l'acte, risques et protections |
| Enquête de personnalité | Personne | Parcours et environnement (habilitation requise) |
| Accompagnement et suivi | Personne | Prévention de la récidive |
| Aide aux victimes | Personne | Retentissement et besoins de protection |
| Analyse de dossier | Avocat | Incohérences, lacunes, pistes, affaires anciennes |
| Avis sur une expertise | Avocat | Lecture critique, demande de contre-expertise |
| Prévention et sûreté | Organisation | Diagnostic et recommandations |
| Formation et conférence | Organisation | Programme, séances, bilan |
| Étude et recherche | Organisation | Étude, publication, avis technique |

« Criminologue » n'est pas un titre protégé en France et ne donne pas la qualité d'expert judiciaire.

## Documents pour la justice

- **Expertise criminologique judiciaire** et **victimologique** : page de garde, bandeau de confidentialité, attestation, opérations, anamnèse, analyse, réponses point par point, signature numérisée.
- **Mémoire de frais de justice** : PDF avec somme en toutes lettres, certification et cadre du magistrat. Aucun tarif n'est fourni et aucun XML Chorus Pro n'est produit : la saisie se fait sur le portail.
- **Saisie guidée Portail** : une fenêtre flottante reprend les champs du formulaire Chorus Pro dans l'ordre, avec un bouton « Copier ». Les listes (juridictions, autorités, prestations) viennent des référentiels AIFE V2.11. Le presse-papiers est vidé à la fermeture.
- Les textes d'attestation et les mentions sont à faire valider par un expert inscrit avant tout dépôt.

## Autres modèles de rapports

- **Enquête privée** : agréments CNAPS, légitimité du mandat, sujets surveillés, journal de vacations, planches photos avec empreinte SHA-256.
- **Expertise judiciaire technique** : consignation, réunions, scellés, dires et réponses.
- **Note de conseil** : contexte, sources, risques, préconisations.
- La formule d'usage du rapport d'enquête est modifiable ; aucun article n'est cité par défaut. La recevabilité d'un rapport dépend de son contenu et des faits : faites valider les modèles par un praticien.

## Lecture et recherche dans les pièces

- PDF, PDF numérisés, images (PNG, JPEG, WebP), Word (.docx), OpenDocument (.odt) et texte : le contenu est lu sur le poste, page par page, et chiffré avec la base. Rien n'est envoyé ni téléchargé.
- Un PDF qui porte déjà un texte est repris tel quel ; s'il est mauvais, le menu de la pièce propose « Relire l’image des pages (OCR) ».
- « Voir le texte » permet de corriger une page à la main ; la correction est cherchable et survit à une relecture.
- « Lire et annoter » : zoom, sélection de lignes ou zone tracée en glissant la souris, cinq surligneurs dont on nomme les sujets.
- La reconnaissance (Tesseract, français) prend de quelques secondes à environ une minute pour une grande page de journal ; elle reprend où elle s'était arrêtée après un verrouillage.
- Elle se trompe parfois et lit mal l'écriture manuscrite : toute citation se vérifie sur l'original.

## Personnes et documents

- **Fiches** (onglet « Personnes » du dossier, ou « Mission » pour les types sans personne examinée) : plusieurs personnes peuvent être concernées par la mission ; rôle, naissance, profession, coordonnées, renseignements.
- **Joindre d'après la cote** (onglet « Pièces ») : un fichier nommé « P4 - … » rejoint la pièce P4 si elle n'a pas encore de fichier.

## Rédiger, écouter, regarder

- **Éditeur** (TinyMCE 6, sur le poste) dans les grands champs : titres, gras, italique, couleur du texte, surlignement, listes, citations, tableaux, recherche et remplacement, plein écran. Le texte est enregistré en texte simple balisé, sans HTML ; le rapport, la comparaison de versions et la pseudonymisation le reprennent. Le collage perd sa mise en forme.
- **Entretiens** : des types et des trames par type ; chaque rubrique d'une trame est un champ à remplir. La **chronologie** a une frise cliquable rangée par année.
- **Audio et vidéo** : mp3, wav, ogg, m4a, flac, mp4 (H.264), webm. Vitesse réglable, repères horodatés, transcription cherchable. La pièce est lue depuis la base chiffrée, sans copie en clair sur le disque. Les formats wma, avi et la plupart des vidéos HEVC ne sont pas lus.
- **OpenDocument** : le rapport, le bordereau, le relevé d'annotations, les versions figées et la version pseudonymisée s'exportent aussi en .odt ; les pièces .odt sont lues pour la recherche.

## Ne rien perdre

- **Empreintes** : SHA-256 de chaque fichier à l'import. « Paramètres › Sécurité » relit la base et les fichiers et signale tout écart. Une empreinte montre qu'un fichier n'a pas changé depuis son calcul, pas d'où il vient.
- **Sauvegardes** : chaque copie automatique est comparée à l'original. « Tester une sauvegarde » l'ouvre et la relit sans rien remplacer.
- **Clé de secours** : 32 caractères montrés une seule fois, jamais enregistrés. Le mot de passe est chiffré pour cette clé (X25519, AES-256-GCM) dans `dossiers.db.secours`, copié avec les sauvegardes. Qui a la clé et ces fichiers peut tout lire.
- **Export complet** (onglet « Clôture et export ») : pièces, texte lu, rapport Word, `index.html`, `donnees.json`, `empreintes.txt`. Non chiffré.
- **Clôture** : points à vérifier, date de fin de conservation, réouverture avec motif. Rien n'est supprimé automatiquement.
- **Changer d'ordinateur** : sauvegarde manuelle sur clé USB, installation, puis « Restaurer une sauvegarde » sur le premier écran.

## Piloter

- **Suivi** (onglet d'un dossier) : étape, tâches (personne, échéance, priorité, relance), liste de contrôle, décisions et leurs raisons.
- **Accueil** : à faire (tâches en retard, pièces à relancer, réévaluations), à venir (échéances, audiences, convocations, tâches), reprendre un dossier. La liste des missions, filtrable par type, statut et étape, est à part.
- **Temps automatique** : compté pendant le travail dans un dossier, par jour et par activité, marqué « automatique ». La lecture d'un enregistrement compte, même sans toucher au poste. Il s'arrête après un délai sans action (5, 10 ou 15 minutes, au choix dans « Temps et honoraires »), quand la fenêtre passe au second plan, et pendant que le chronomètre tourne. Le travail fait hors du logiciel n'est pas compté : vérifiez avant de facturer.
- Étapes et listes types se règlent dans « Paramètres › Grilles et trames ». Les listes fournies sont des exemples à adapter, pas un référentiel.
- Les alertes s'affichent dans le logiciel ouvert : il n'envoie ni notification ni courriel.

## Grands fichiers

- Un fichier joint va jusqu'à **10 Go**. Les PDF sont lus en entier, sans découpage ; un long texte s'affiche par tranches.
- Jusqu'à 200 Mo, le fichier est dans la base. Au-delà, il est chiffré (AES-256-GCM, une clé par fichier, gardée dans la base) dans `dossiers.db.fichiers`, à côté d'elle.
- **Copier la base seule ne suffit plus** : utilisez les sauvegardes du logiciel, qui emportent ces fichiers (`fichiers/` pour l'automatique, copié une fois ; `<sauvegarde>.db.fichiers/` pour la manuelle). Déplacez toujours ces dossiers avec la sauvegarde.
- Le texte est cherchable dans les **PDF et fichiers texte de toute taille** jusqu'à 10 Go, lus en arrière-plan, morceau par morceau. Les images et documents Word de plus de 1 Go ne sont pas lus ; l'audio et la vidéo n'ont pas de texte.
- Au-delà de 1,5 Go, un PDF est lu par le Node livré avec le logiciel. Il faut alors une mémoire confortable (de l'ordre de la taille du fichier).
- Le texte lu est rangé dans la base : un très gros fichier texte l'alourdit à peu près d'autant, voire davantage avec l'index, et chaque sauvegarde avec.
- Les imports de courriels restent limités à 200 Mo, comme les pièces jointes à un brouillon.
- Prévoyez la place sur le disque et sur le support de sauvegarde.

## Analyse

Onglet « Analyse » des dossiers à pièces :

- **Contradictions et corroborations** : deux extraits mis face à face, avec leurs sources et l'état (à éclaircir, éclairci, maintenu).
- **Hypothèses** : éléments favorables et défavorables, degré de vérification, historique des changements.
- **Signalements** : extraits ou événements sans pièce, date citée différente de celle de l'événement rattaché (à vérifier, ce peut être légitime), hypothèse sans élément contraire.
- **Avant de conclure** : contradictions, questions posées et hypothèses encore ouvertes.
- **Synthèse** d'une personne, d'un lieu, d'un mot ou d'un événement dans tout le dossier.
- Le statut « Fait établi » exige d'indiquer comment le fait a été vérifié.

Ces outils ne départagent pas les sources. Le rapport reprend les rapprochements et les hypothèses, avec leur état et leur degré ; chacun peut en être écarté (« Reprendre dans le rapport : non »), comme la section entière dans « Modèles de rapport ».

## Échanges et courriels

- **Registre** (onglet « Échanges ») : courriels, courriers, recommandés, appels, réunions, avec l'accusé de réception noté à la main.
- **Import** : enregistrez le message dans votre messagerie (`.eml` ou `.msg`), glissez-le dans le logiciel, vérifiez l'aperçu, validez. Le message d'origine et les pièces jointes retenues deviennent des pièces avec leur empreinte.
- **Brouillon** : le logiciel écrit un fichier `.eml` avec les pièces et un bordereau d'empreintes, et l'ouvre dans la messagerie. Vous envoyez, puis marquez « envoyé ». Ce fichier n'est pas chiffré : supprimez-le après l'envoi.
- Le logiciel ne se connecte à aucune messagerie. Un courriel ordinaire ne prouve pas la réception.

## Transmissions et preuve

Onglet « Transmissions » du dossier :

- **Qui a reçu quoi** : tableau des pièces par destinataire. Il se remplit en notant une transmission (courrier, recommandé, plateforme…) ou en marquant un brouillon de courriel comme envoyé. Une case vide veut dire « rien de noté », pas « non reçue ». Un fichier remplacé depuis l'envoi est signalé. Supprimer l'échange du registre retire aussi ses lignes du tableau.
- **Bordereau** des pièces (Word, PDF) et **rapport de traçabilité** (PDF) : ils rapportent ce que le logiciel a enregistré, sans garantir l'authenticité ni la recevabilité. Ils contiennent les noms en clair.
- **Pièces attendues** avec date de relance, **convocations** et présences ; les deux remontent à l'accueil.
- Chaque pièce a un identifiant fixe (PC-…), et un fichier importé deux fois dans un dossier est signalé.

## Se repérer dans un dossier

Le menu de gauche suit le travail : **le dossier**, **la matière** (pièces, chronologie, entretiens), **l'analyse**, **les échanges**, **les livrables**. Sur une fiche de pièce, les actions moins courantes sont sous « Plus d'actions ». Dans « Pièces », « Proposer un classement » suggère des étiquettes d'après des mots repérés : rien n'est appliqué sans que vous cochiez.

## Annoter un PDF

Sur la fiche d'une pièce PDF, « Lire et annoter » affiche ses pages.

- Cliquez des lignes (ou flèches et Entrée au clavier), puis **Surligner** ou **Commenter** ; **Signet** marque la page. Sur une page numérisée, tracez une zone à la souris (au clavier : commentaire de page).
- Le PDF n'est **pas modifié** : les annotations sont rangées à part, son empreinte reste la même. Si vous remplacez le fichier, les anciennes annotations restent listées mais ne s'affichent plus sur la page.
- « Relever un extrait » reprend les lignes choisies ; le **relevé** des annotations s'exporte en Word ou PDF. La recherche les trouve.

## Versions

- **Pièces** : remplacer le fichier d'une pièce garde l'ancien (chiffré, avec son empreinte). On peut le comparer au fichier actuel, l'exporter ou le supprimer.
- **Rapport** : « Figer » garde le rapport tel qu'il est à cette date (prérapport, définitif…), exportable en Word ou PDF et comparable à l'état actuel ou à la version précédente.
- La comparaison porte sur le **texte, ligne à ligne** : ni les images ni la mise en page. Pour une pièce, elle dépend de la lecture du texte, limitée aux 2 premiers millions de caractères ; l'écran le dit quand elle est incomplète.
- Les anciennes versions prennent de la place, dans la base et dans les sauvegardes.

## Extraits et matrice des faits

Sélectionnez un passage dans le texte d'une pièce et relevez-le : il garde sa page, son auteur et son statut (information tirée d'une pièce, déclaration, observation, hypothèse, analyse, conclusion). La matrice présente les faits en lignes et les sources en colonnes, sans départager les versions. Les extraits retenus sont repris dans le rapport.

## Version pseudonymisée

Depuis l'onglet « Rapport » : les noms, lieux, numéros et coordonnées du dossier sont proposés au remplacement (SUJET_A, VICTIME_1…), la liste se corrige, et l'export n'est possible qu'après relecture de l'aperçu. Images et signature sont retirées. Ce n'est pas une anonymisation : le document reste une donnée personnelle.

## Démonstration et droits

La démonstration cite la presse de 1933 (dossier [Criminocorpus](https://criminocorpus.org/fr/bibliotheque/doc/470/)) ([magazines](https://criminocorpus.org/fr/bibliotheque/doc/471/), [documents divers](https://criminocorpus.org/fr/bibliotheque/doc/469/)) par références et courtes citations. Les images de Criminocorpus ne sont pas fournies : il réserve leur reproduction. Pour les lire dans le logiciel, sur chaque pièce, « Ouvrir le site source » affiche la page d'origine dans votre navigateur ; téléchargez-y votre copie, puis « Joindre un fichier ». Seules les pages 1 et 2 du *Petit Parisien* du 30 septembre 1933 sont jointes (Source gallica.bnf.fr / Bibliothèque nationale de France), pour une réutilisation non commerciale : une version payante demanderait une licence de la BnF, ou leur retrait.

## Essayer

Le dossier [essai](essai/) contient un dossier entièrement fictif (six pièces) et un guide d'essai avec une grille de retours. `node scripts/essai.js` les reconstruit.

## Ce qu'il fait

- **Missions** : annuaire des commanditaires, questions posées, échéances, temps passé et honoraires indicatifs.
- **Dossier judiciaire** : numéro de parquet ou RG, juridiction, magistrat, parties et intervenants, date d'audience.
- **Pièces** : glisser-déposer ou importation multiple, étiquettes.
- **Quotidien** : accueil, temps automatique, chronomètre, temps non facturé, journal des exports, Ctrl+L pour masquer l'écran sans perdre les saisies.
- **Constats** : incohérences, risques et recommandations classés par priorité.
- **Dossier** : personne évaluée, pièces reçues (fichiers joints), chronologie des faits.
- **Entretiens** : trames personnalisables et comptes rendus.
- **Passage à l'acte** : éléments classés en quatre dimensions (biologique, psychologique, sociale, situationnelle, renommables), avec leur rôle et leurs sources.
- **Modèles de rapport** : en-tête du cabinet, sections à inclure, renommer et ordonner par type de mission, paragraphes types.
- **Recherche** dans tous les dossiers, sans tenir compte des accents. Le texte lu dans les pièces et les extraits sont compris.
- **Relations** : schéma des personnes, lieux et faits, avec sa version en listes. Le dessin n'est pas repris dans le rapport Word, seulement les liens.
- **Frise** chronologique à l'échelle, avec les écarts entre les faits.
- **Suivi** : comparaison de deux évaluations et rappel de réévaluation.
- **Évaluation** : grilles configurables, facteurs de risque et de protection, sources citées. Aucun score automatique.
- **Rapport** : export Word ou PDF prérempli, filigrane au choix pour le PDF. Les exports ne sont pas chiffrés.
- **Sécurité** : base chiffrée (SQLCipher), verrouillage après 15 minutes, sauvegarde automatique au verrouillage et à la fermeture (10 copies gardées), restauration.

## Accessibilité

Objectif : RGAA / WCAG 2.2 niveau AA.

- Utilisable au clavier, lien « Aller au contenu », focus visible et replacé après chaque changement d'écran.
- Champs étiquetés, messages annoncés aux lecteurs d'écran, verrouillage annoncé une minute avant.
- Zoom avec Ctrl +, Ctrl - et Ctrl 0 ; mise en page qui se replie.
- Rapport Word structuré par titres, langue déclarée en français.

`scripts/smoke.js` lance un contrôle automatique (axe-core) sur les principaux écrans. Il ne remplace pas un audit RGAA ni un essai avec NVDA, pas encore faits.

## Exemple de démonstration

Le bouton d'accueil charge l'affaire des sœurs Papin (Le Mans, 1933), à partir de sources publiques ([Criminocorpus](https://criminocorpus.org/fr/bibliotheque/doc/470/), [RetroNews](https://www.retronews.fr/faits-divers/echo-de-presse/2017/03/02/lexpeditif-proces-des-soeurs-papin-22)). L'analyse proposée est illustrative et doit être vérifiée. La mission, le commanditaire, l'entretien et la grille sont inventés.

Les documents sont joints à leurs pièces à la création de l'exemple (sauf P1 à P3, cités par leur lien). Ce sont des reproductions de tiers, pour les essais : voir [leurs sources et conditions](src/assets/demo/documents/SOURCES.md).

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
- Sans clé de secours, un mot de passe perdu ne se récupère pas.
- Les fichiers exportés (rapport, pièces) ne sont pas chiffrés.
- Pas encore de statistiques ni de facturation. Le PDF n'est pas protégé par mot de passe.
- Installateur non signé : Windows affichera un avertissement.

## Avant un usage réel

- Faire valider par un juriste ou un DPO le traitement des données pénales (RGPD, article 10) et de santé.
- Ne pas saisir un outil d'évaluation protégé sans en détenir la licence.
- N'utiliser que des données fictives tant que ces points ne sont pas réglés.
