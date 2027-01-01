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

## Étape 4 — Commercialisation

- [ ] Nom définitif et icône.
- [ ] Licences (réutiliser `esculab-license-api` est à étudier).
- [ ] Signature de l'installateur Windows.
- [ ] Guide utilisateur.

## Écarté pour l'instant

- Aide à la rédaction par IA : demande un modèle installé sur le poste, à étudier après les essais.
- Score automatique de risque : le jugement reste celui de l'expert.
