# Feuille de route

## Étape 1 — Essai par des praticiens (avant tout nouveau développement)

- [x] Installer la version Windows et vérifier son fonctionnement.
- [ ] La faire essayer à deux ou trois criminologues, avec des dossiers fictifs.
- [ ] Valider les quatre dimensions du passage à l'acte et leurs rôles.
- [ ] Valider les neuf types de mission et le plan de chaque rapport.
- [ ] Demander ce qu'ils utilisent aujourd'hui et ce qui leur manque.

## Étape 2 — Indispensable avant un usage réel

- [ ] Avis d'un juriste ou d'un DPO : données pénales (RGPD, article 10), santé, durées de conservation, information des personnes.
- [ ] Suppression et archivage des dossiers selon ces durées ; effacement réel des données supprimées.
- [ ] Essai avec NVDA et audit RGAA.
- [ ] Vérifier le démarrage du logiciel compilé dans la compilation automatique.
- [ ] Mettre à jour les dépendances signalées par `npm audit` (outils de compilation).
- [x] Sauvegarde automatique et rappel si elle n’est pas activée.
- [ ] Déverrouillage par Windows Hello (à étudier).

## Étape 3 — Confort de travail (ordre à fixer après les essais)

- [x] Modèles de rapport modifiables et en-tête du cabinet.
- [x] Export PDF avec filigrane.
- [ ] Protection du PDF par mot de passe.
- [x] Bibliothèque de paragraphes types.
- [x] Recherche dans tous les dossiers.
- [x] Recherche dans le contenu des fichiers joints (lot M).
- [x] Comparaison d’évaluations et rappel de réévaluation.
- [ ] Agenda des rendez-vous et échéances.
- [x] Schéma de relations et frise chronologique, avec une version texte accessible.
- [ ] Placer les éléments du schéma à la main et le reprendre dans le rapport.
- [ ] Lettre de mission, devis et suivi des honoraires (la facturation suit des règles légales à vérifier).

## Cahier des charges « Dossier »

- [x] Lot 1 : acteurs et références judiciaires, statuts, étiquettes, glisser-déposer, lieu des faits.
- [x] Lot 2 : tableau de bord, Ctrl+L, chronomètre, journal des exports.
- [ ] Lot 3 : contrôles avant export, PDF protégé par mot de passe.
- [ ] Lot 4 : devis et paiements, puis factures et mémoires de frais (barèmes à reprendre des textes officiels).

## Documents pour la justice

- [x] Rapport d'expertise criminologique et victimologique.
- [x] Mémoire de frais en PDF.
- [x] Saisie guidée du portail avec boutons « Copier ».
- [ ] XML Chorus Pro (flux E3, UBL Invoice 2.2, format FSO1120A). Source : annexe EDI V5.1 du dossier de spécifications externes v1.2 (portail.chorus-pro.gouv.fr, article KB0011471).
  Référentiels V2.11 intégrés (src/core/chorus-ref.json). Manque : le générateur, sa validation XSD et un essai de dépôt.
  Règles à respecter : au moins une pièce jointe typée (REQ, RIB…), identifiant de 16 caractères alphanumériques au plus, débiteur SIRET 11000201100044, 50 lignes au plus conseillées.
- [ ] Barèmes réglementés préremplis, à partir des textes officiels.

## Profils métiers (un seul exécutable)

Un profil, choisi à la création du cabinet et modifiable, adapte vocabulaire, champs, modèles et modules.

- [ ] Lot A : sélecteur de profil (criminologue ou psychologue, enquêteur privé, expert technique) et masquage des modules.
- [x] Lot B, enquêteur privé : agréments CNAPS, assurance, mention de l'article L. 612-14 du CSI (texte à vérifier), intérêt légitime et proportionnalité, sujets et véhicules, journal de vacations, rapport d'enquête.
- [ ] Lot C, enquêteur privé : provisions, devis, factures, décompte des heures et kilomètres ; planches photos horodatées (originaux et EXIF conservés).
- [x] Lot D, expert technique : registre des scellés, réunions, dires et réponses, dates de la note de synthèse.
- [ ] Lot D bis : courriers de convocation, photos avant et après analyse des scellés.
- [ ] Lot E, expert technique : consignations, ordonnance de taxe, demande de déblocage.

## Briques du quotidien

- [ ] Lot F : empreinte SHA-256 et date d'import de chaque pièce, annexe d'intégrité au rapport (elle atteste l'absence de modification depuis l'import, pas l'authenticité avant).
- [ ] Lot G : vérification d'un nom ou d'une société dans tous les dossiers, archivés compris (conflits d'intérêts).
- [ ] Lot H : mode audience plein écran (conclusions, chronologie, citations clés).
- [x] Lot I : export pseudonymisé (codes SUJET_A, VICTIME_1), avec relecture obligatoire avant export. Les PDF reçus de tiers se masquent avec Rature, outil séparé.
- [ ] Lot J : purge des dossiers clos, en tenant compte des sauvegardes et de la conservation comptable.
- [ ] Lot K : lecteur audio et vidéo avec repères temporels, sans fichier temporaire en clair.
- [ ] Lot L : transcription locale (Whisper), en option car le modèle est volumineux.

## Derniers piliers

- [x] Lot M : texte des pièces (couche texte des PDF, puis OCR local Tesseract en français) et recherche plein texte (FTS5), en arrière-plan.
- [ ] Mesurer la vitesse et la qualité de lecture sur de vrais documents numérisés (tampons, pages de travers).
- [ ] Lot N : journal complet du dossier, chaîné pour rendre une modification détectable (il ne peut pas être « non modifiable » sur un poste local).
- [ ] Lot O : courriers types (prorogation, convocation, demande de pièces, mandat ou convention d'honoraires), textes à faire valider.
- [ ] Lot P : schéma des relations relié aux fiches acteurs et inséré en image dans le rapport.
- [ ] Factures : émises non modifiables, annulées par avoir ; Factur-X. Avant tout suivi des encaissements, trancher l'obligation de l'article 286 I 3° bis du CGI (certificat ou attestation de l'éditeur). Factur-X seul ne suffit pas : les factures entre professionnels passent par une plateforme agréée.

## Extraits et matrice

- [x] Extraits sourcés avec statut, matrice des faits et des déclarations, reprise dans le rapport.

## Cycle de vie du dossier (analyses de janvier 2027)

Ne figurent ici que les besoins absents des autres sections. Les fonctions déjà listées plus haut (empreintes, journal chaîné, courriers types, facturation, audio, transcription, etc.) n'y sont pas répétées.

### Priorité 1 — Ne rien perdre

- [x] Export complet du dossier, dans un format ouvert, lisible sans le logiciel, avec l'empreinte de chaque fichier.
- [ ] Chiffrement de l'export au choix.
- [x] Empreinte SHA-256 dès l'import et vérification de l'intégrité des pièces et de la base (rappel tous les 30 jours).
- [ ] Annexe d'intégrité au rapport (reste du lot F).
- [x] Chaque copie automatique comparée à l'original ; essai de restauration à la demande (mot de passe requis) ; rappels si la sauvegarde est ancienne ou non testée.
- [x] Clé de secours en cas de mot de passe perdu.
- [ ] Relecture du mécanisme de clé de secours par un spécialiste en sécurité.
- [x] Procédure de migration vers un autre ordinateur, et restauration documentée.
- [x] Clôture : points à vérifier, export comme inventaire, date de fin de conservation, réouverture avec motif.
- [ ] Clôture : factures et règlements (attend la facturation) ; dossier clos en lecture seule.

### Priorité 2 — Piloter

- [x] Tâches par dossier (personne, échéance, priorité), alertes et relances dans le logiciel.
- [ ] Notifications de l'ordinateur et export des échéances vers un agenda.
- [x] Vue de tous les dossiers par étape, avec des étapes personnalisables.
- [x] Listes de contrôle par type de mission, modifiables.
- [ ] Listes types à faire valider par des praticiens.
- [x] Historique des décisions prises sur le dossier et de leurs raisons.

### Priorité 3 — Tracer les échanges et la preuve

- [x] Registre des appels, courriels, courriers et réunions ; pièces transmises et reçues ; accusé de réception noté à la main.
- [x] Import de courriels (.eml, .msg) avec pièces jointes et empreintes ; brouillons avec bordereau.
- [x] Convocations et présences ; demandes de pièces, avec relances à l'accueil.
- [ ] Essai des brouillons et de l'import avec Outlook et Thunderbird sous Windows.
- [x] État du contradictoire : qui a reçu quoi et quand (tableau pièces × destinataires) ; moyen et accusé de réception au registre des échanges.
- [x] Rattacher chaque réponse reçue à l'envoi auquel elle répond.
- [x] Registre des pièces attendues ; bordereau automatique (Word, PDF) ; détection des fichiers identiques.
- [x] Identifiant unique par pièce ; historique de ses opérations ; rapport de traçabilité (il décrit les opérations, il ne garantit ni l'authenticité ni la recevabilité).
- [ ] Original conservé à part des copies de travail ; auteur de chaque opération (logiciel à utilisateur unique aujourd'hui).
- [x] Versions des pièces (fichiers remplacés) et des rapports figés ; comparaison du texte ligne à ligne, dont prérapport et rapport définitif.
- [ ] Comparaison d'images ou de mise en page (seul le texte est comparé).
- [x] Annotation des PDF : surlignage par lignes ou par zone, commentaires, signets, relevé ; le fichier n'est pas modifié.
- [ ] Exporter une copie du PDF portant les annotations.
- [x] Classement proposé par nature (étiquette), à valider.
- [ ] Proposer aussi l'auteur, la date et la partie.

### Expérience utilisateur

- [x] Menu du dossier regroupé en cinq rubriques ; actions rares des pièces repliées.
- [x] Menu principal allégé : commanditaires sous « Missions », réglages sous « Paramètres ».
- [ ] Recueillir ce qui gêne à l'usage : premier lancement, création d'un dossier, trajet d'une pièce jusqu'au rapport.
- [x] Accueil unique (à faire, à venir, reprendre) ; liste des missions à part.
- [x] Temps compté automatiquement pendant le travail dans un dossier.
- [x] Éditeur de rédaction, lecteur audio et vidéo intégrés, export OpenDocument.
- [ ] Passer le dépôt en privé, et retirer les reproductions de Criminocorpus avant toute diffusion commerciale.
- [ ] Passer à un éditeur maintenu : TinyMCE 6 (MIT) a des failles XSS connues, corrigées seulement en 8.x (licence GPL ou commerciale). À trancher avec la licence du logiciel avant tout usage réel.
- [ ] Vue d'ensemble à l'ouverture d'un dossier : ce qui est fait, ce qui reste, prochaine échéance.
- [ ] Alléger les longues listes (filtres, tri).

### Priorité 4 — Analyser

- [x] Matrice des contradictions (dates, déclarations, pièces), sans départager les sources ; éléments qui corroborent et qui contredisent.
- [x] Registre des hypothèses : éléments favorables et défavorables, degré de vérification, évolution.
- [x] Questions sans réponse et éléments manquants pour conclure.
- [x] Statut « fait établi » à ajouter aux statuts des extraits, réservé à un élément vérifié.
- [x] Synthèse par personne, organisation, lieu, événement ou question.
- [x] Retour direct d'un extrait à la page de sa pièce.
- [x] Reprendre hypothèses et contradictions dans le rapport, au choix.

### Par métier

- [ ] Criminologues et victimologues : consentements et informations remises ; distinction entre données cliniques, d'expertise et de recherche ; suivi de l'évolution d'une situation.
- [ ] Enquêteurs privés : préparation de mission, carnet de terrain hors connexion, compte rendu vocal, registre des déplacements, missions à plusieurs enquêteurs et instructions données.
- [ ] Experts judiciaires : import de l'ordonnance et extraction des chefs de mission à valider ; délais de dépôt et prorogations ; feuilles de présence ; archivage par juridiction et année.

### Cabinet, confort et sécurité

- [ ] Plusieurs profils ou cabinets séparés ; plusieurs collaborateurs, droits et attribution par dossier, partage de pièces, sans renoncer au local (architecture à étudier).
- [ ] Mode confidentialité masquant les informations sensibles à l'écran ; authentification renforcée.
- [ ] Mise à jour avec sauvegarde préalable et retour arrière.
- [ ] Mode déplacement avec une sélection de dossiers, si la sécurité le permet.
- [ ] Statistiques d'activité : temps, types de missions, charge, rentabilité.

### Plus tard

- [ ] IA et recherche sémantique sur le poste, avec références aux pièces et validation de chaque extraction.
- [ ] Dictée vocale ; extraction automatique depuis les ordonnances et documents.
- [ ] Bibliothèque de référentiels et de grilles.

## Audit du 1er janvier 2027 (révision 1e91398)

Avis de l'audit : pas de dossiers judiciaires réels avant traitement des points prioritaires et validations juridiques et métier.

Corrigé :
- [x] PDF de plus de 3 000 pages signalé « lecture partielle ».
- [x] Export interrompu : dossier de travail unique, supprimé en cas d'échec.
- [x] Chorus Pro : aucune prestation proposée pour une combinaison absente du référentiel.
- [x] Changement de mot de passe interrompu : la clé de secours reste utilisable.
- [x] Texte d'un document Word limité à 50 Mo décompressés.
- [x] Date de conservation inexistante refusée, date passée à confirmer.
- [x] Tests lancés à chaque envoi.

Reste à faire :
- [ ] Vérifier dans le processus principal que chaque objet demandé appartient au dossier ouvert.
- [ ] Limite cumulée à l'import de nombreux courriels ou fichiers.
- [ ] Reprise de lecture liée à l'empreinte du fichier ; essais d'interruption (lecture, sauvegarde, restauration).
- [ ] Version de schéma numérotée, migrations transactionnelles et sauvegarde préalable.
- [ ] Manifeste d'export signé ou horodaté, si un besoin de preuve est confirmé.
- [ ] Purge des dossiers échus, y compris sauvegardes, exports et brouillons (règles à faire valider).
- [ ] Essais de pseudonymisation : noms composés, homonymes, en-têtes, contexte identifiant.
- [ ] Analyse des dépendances et parcours complet dans la compilation automatique.
- [ ] Validations : TVA et barèmes, référentiel Chorus Pro, modèles, RGPD dont article 10, conservation.

## Grands fichiers

- [x] PDF lus en entier, sans découpage, texte affiché par tranches.
- [x] Recherche dans les PDF et fichiers texte jusqu'à 10 Go.
- [ ] Essai sous Windows d'un PDF de plusieurs gigaoctets (mémoire nécessaire).
- [x] Fichiers jusqu'à 10 Go, chiffrés à côté de la base, inclus dans les sauvegardes, la vérification et l'export.
- [ ] Essai sous Windows avec de vrais fichiers de plusieurs gigaoctets et une clé USB (format exFAT ou NTFS : FAT32 s'arrête à 4 Go).
- [ ] Vérification, sauvegarde et export en arrière-plan, avec avancement (l'écran peut se figer sur de très gros fichiers).

## Compléments des analyses précédentes

Relevés en relisant toutes les analyses reçues, et absents jusqu'ici de cette feuille de route.

### Tableau de bord et organisation

- [ ] Audiences à venir, factures impayées et relances ; encaissé et en attente ; date de la dernière sauvegarde bien visible ; derniers dossiers consultés.
- [ ] Choix de l'emplacement du coffre au premier lancement.
- [ ] Interface regroupée en cinq espaces (cabinet, dossiers, analyse, rapports, sécurité), à valider aux essais.
- [ ] Règle de conception : une information saisie une fois se réutilise partout (dossier, analyse, rapport, annexes, documents administratifs).

### Analyse, audience et terrain

- [x] Signaler les extraits et événements sans pièce, et les dates d'un extrait différentes de celle de son événement.
- [ ] Repérer aussi les affirmations sans source dans le texte du rapport.
- [ ] Fiches thématiques pour l'audience (complète le lot H).
- [ ] Journal de vacations : vérifier la présence du lieu, des horaires et de la météo, et rattacher les photos et vidéos à la minute.

### Sécurité et conservation

- [ ] Protection contre les rançongiciels : au moins une sauvegarde hors de portée du poste, copies anciennes conservées.
- [ ] Durées de conservation propres à chaque catégorie de données (les pièces comptables suivent leurs propres délais, à vérifier).

### Facturation et mémoires de frais

- [ ] Indemnités kilométriques selon la puissance fiscale du véhicule, tarifs réglementés et sur devis (textes officiels à vérifier).
- [ ] Justificatifs joints au XML Chorus Pro.

### À faire valider par un juriste ou un praticien

- [ ] Modèles de rapports et mentions obligatoires (aucun modèle ne garantit la recevabilité).
- [ ] Qualification des données de santé : le fonctionnement local ne dispense pas de toutes les obligations.
- [ ] Obligations de facturation électronique et leur calendrier.

### Commercialisation

- [ ] Lancer d'abord un seul profil métier abouti, puis élargir.
- [ ] Vérifier les chiffres de marché reçus et fixer le prix (repère à vérifier : 180 à 360 € par an pour des logiciels de cabinet).

Choix technique conservé : Electron, et non Tauri ou .NET comme proposé au départ. À revoir seulement sur des mesures (performances, sécurité, entretien).

## Étape 4 — Commercialisation

- [ ] Nom définitif et icône.
- [ ] Licences (réutiliser `esculab-license-api` est à étudier).
- [ ] Signature de l'installateur Windows.
- [ ] Guide utilisateur.

## Écarté pour l'instant

- Aide à la rédaction par IA : demande un modèle installé sur le poste, à étudier après les essais.
- Score automatique de risque : le jugement reste celui de l'expert.
