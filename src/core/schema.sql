CREATE TABLE IF NOT EXISTS contact (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  qualite TEXT,
  email TEXT,
  telephone TEXT,
  adresse TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS mission (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL,
  titre TEXT NOT NULL,
  type TEXT,
  commanditaire TEXT,
  statut TEXT NOT NULL DEFAULT 'En cours',
  date_mission TEXT,
  echeance TEXT,
  questions TEXT,
  personne_nom TEXT,
  personne_naissance TEXT,
  personne_infos TEXT,
  contexte TEXT,
  passage_acte TEXT,
  methodologie TEXT,
  discussion TEXT,
  conclusions TEXT,
  contact_id INTEGER REFERENCES contact(id) ON DELETE SET NULL,
  taux_horaire REAL
);

CREATE TABLE IF NOT EXISTS constat (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  categorie TEXT NOT NULL,
  description TEXT NOT NULL,
  priorite TEXT NOT NULL DEFAULT 'Moyenne',
  recommandation TEXT,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS seance (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  intitule TEXT NOT NULL,
  public TEXT,
  participants INTEGER,
  duree_min INTEGER,
  objectifs TEXT,
  contenu TEXT,
  bilan TEXT
);

CREATE TABLE IF NOT EXISTS temps (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  activite TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS piece (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  cote TEXT,
  titre TEXT NOT NULL,
  origine TEXT,
  date_reception TEXT,
  note TEXT,
  fichier_nom TEXT,
  fichier BLOB
);

CREATE TABLE IF NOT EXISTS evenement (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  heure TEXT
);

-- Les quatre dimensions du passage à l'acte. Seul leur nom est modifiable.
CREATE TABLE IF NOT EXISTS dimension (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  aide TEXT
);

INSERT OR IGNORE INTO dimension (id, nom, aide) VALUES
  (1, 'Biologique', 'Santé, neurologie, consommation de substances.'),
  (2, 'Psychologique', 'Personnalité, émotions, cognitions, histoire personnelle.'),
  (3, 'Sociale', 'Famille, entourage, emploi, logement, milieu.'),
  (4, 'Situationnelle', 'Circonstances immédiates : opportunité, lieu, victime, élément déclencheur.');

CREATE TABLE IF NOT EXISTS facteur (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  dimension_id INTEGER NOT NULL REFERENCES dimension(id),
  description TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Prédisposant',
  analyse TEXT,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  entretien_id INTEGER REFERENCES entretien(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS trame (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  contenu TEXT
);

CREATE TABLE IF NOT EXISTS entretien (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  personne TEXT NOT NULL,
  lieu TEXT,
  duree_min INTEGER,
  compte_rendu TEXT
);

CREATE TABLE IF NOT EXISTS grille (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS item (
  id INTEGER PRIMARY KEY,
  grille_id INTEGER NOT NULL REFERENCES grille(id) ON DELETE CASCADE,
  libelle TEXT NOT NULL,
  nature TEXT NOT NULL DEFAULT 'Risque',
  aide TEXT
);

CREATE TABLE IF NOT EXISTS evaluation (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  grille_nom TEXT NOT NULL,
  synthese TEXT,
  plan_suivi TEXT,
  prochaine TEXT
);

-- Les items sont copiés dans la cotation : modifier une grille ne change pas les évaluations passées.
CREATE TABLE IF NOT EXISTS cotation (
  id INTEGER PRIMARY KEY,
  evaluation_id INTEGER NOT NULL REFERENCES evaluation(id) ON DELETE CASCADE,
  libelle TEXT NOT NULL,
  nature TEXT NOT NULL,
  aide TEXT,
  niveau TEXT NOT NULL DEFAULT 'Non coté',
  commentaire TEXT,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  entretien_id INTEGER REFERENCES entretien(id) ON DELETE SET NULL
);

-- En-tête des rapports (une seule ligne).
CREATE TABLE IF NOT EXISTS cabinet (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nom TEXT,
  titre TEXT,
  adresse TEXT,
  contact TEXT,
  mention TEXT
);
INSERT OR IGNORE INTO cabinet (id) VALUES (1);

-- Plan de rapport modifié, par type de mission.
CREATE TABLE IF NOT EXISTS plan (
  type TEXT PRIMARY KEY,
  sections TEXT NOT NULL,
  methodologie TEXT
);

CREATE TABLE IF NOT EXISTS paragraphe (
  id INTEGER PRIMARY KEY,
  titre TEXT NOT NULL,
  contenu TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS noeud (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  nom TEXT NOT NULL,
  categorie TEXT NOT NULL DEFAULT 'Personne',
  note TEXT
);

CREATE TABLE IF NOT EXISTS lien (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES noeud(id) ON DELETE CASCADE,
  cible_id INTEGER NOT NULL REFERENCES noeud(id) ON DELETE CASCADE,
  libelle TEXT NOT NULL,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL
);

-- Dossier choisi pour la sauvegarde automatique.
CREATE TABLE IF NOT EXISTS reglage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  dossier_sauvegarde TEXT
);
INSERT OR IGNORE INTO reglage (id) VALUES (1);

CREATE TABLE IF NOT EXISTS acteur (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  nom TEXT NOT NULL,
  coordonnees TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS journal (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  action TEXT NOT NULL
);

-- Un seul chronomètre à la fois ; il survit au verrouillage et à la fermeture.
CREATE TABLE IF NOT EXISTS chrono (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  activite TEXT NOT NULL,
  debut TEXT NOT NULL
);

-- Réponses point par point aux questions de la mission.
CREATE TABLE IF NOT EXISTS reponse (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  reponse TEXT
);

CREATE TABLE IF NOT EXISTS frais (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  categorie TEXT NOT NULL,
  libelle TEXT NOT NULL,
  quantite REAL NOT NULL CHECK (quantite >= 0),
  prix_unitaire REAL NOT NULL CHECK (prix_unitaire >= 0)
);

-- Enquête privée : journal de surveillance.
CREATE TABLE IF NOT EXISTS vacation (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  debut TEXT,
  fin TEXT,
  lieu TEXT,
  meteo TEXT,
  constat TEXT NOT NULL,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL
);

-- Expertise contradictoire : réunions, dires et scellés.
CREATE TABLE IF NOT EXISTS reunion (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  lieu TEXT,
  objet TEXT,
  presents TEXT
);

CREATE TABLE IF NOT EXISTS dire (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  avocat TEXT NOT NULL,
  date_reception TEXT,
  resume TEXT NOT NULL,
  reponse TEXT
);

CREATE TABLE IF NOT EXISTS scelle (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  numero TEXT NOT NULL,
  description TEXT,
  etat TEXT,
  date_ouverture TEXT,
  date_restitution TEXT
);

-- Texte des pièces, page par page, pour la recherche.
CREATE TABLE IF NOT EXISTS texte_piece (
  id INTEGER PRIMARY KEY,
  piece_id INTEGER NOT NULL REFERENCES piece(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  texte TEXT NOT NULL,
  ocr INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS texte_piece_ordre ON texte_piece(piece_id, page);
CREATE VIRTUAL TABLE IF NOT EXISTS texte_fts USING fts5(texte, content='texte_piece', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS texte_ajout AFTER INSERT ON texte_piece BEGIN
  INSERT INTO texte_fts(rowid, texte) VALUES (new.id, new.texte);
END;
CREATE TRIGGER IF NOT EXISTS texte_retrait AFTER DELETE ON texte_piece BEGIN
  INSERT INTO texte_fts(texte_fts, rowid, texte) VALUES ('delete', old.id, old.texte);
END;

-- Remplacements de la version pseudonymisée d'un rapport.
CREATE TABLE IF NOT EXISTS pseudonyme (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  terme TEXT NOT NULL,
  remplacement TEXT NOT NULL
);

-- Passages relevés dans les pièces, avec leur source et leur statut.
CREATE TABLE IF NOT EXISTS extrait (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  page INTEGER,
  texte TEXT NOT NULL,
  auteur TEXT,
  statut TEXT NOT NULL,
  evenement_id INTEGER REFERENCES evenement(id) ON DELETE SET NULL,
  commentaire TEXT,
  retenu TEXT
);

-- Pilotage. Les étapes et les listes types sont modifiables.
CREATE TABLE IF NOT EXISTS etape (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  ordre INTEGER
);

CREATE TABLE IF NOT EXISTS tache (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  titre TEXT NOT NULL,
  personne TEXT,
  echeance TEXT,
  priorite TEXT NOT NULL DEFAULT 'Moyenne',
  etat TEXT NOT NULL DEFAULT 'À faire',
  relance TEXT,
  note TEXT,
  faite_le TEXT
);

CREATE TABLE IF NOT EXISTS modele_controle (
  id INTEGER PRIMARY KEY,
  type TEXT,
  libelle TEXT NOT NULL,
  ordre INTEGER
);

CREATE TABLE IF NOT EXISTS controle (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  libelle TEXT NOT NULL,
  fait INTEGER NOT NULL DEFAULT 0,
  fait_le TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS decision (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  decision TEXT NOT NULL,
  raison TEXT
);

-- Registre des échanges. `jointes` garde la liste et les empreintes telles qu'envoyées ou reçues.
CREATE TABLE IF NOT EXISTS echange (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT,
  sens TEXT NOT NULL DEFAULT 'Reçu',
  moyen TEXT NOT NULL DEFAULT 'Courriel',
  expediteur TEXT,
  destinataires TEXT,
  objet TEXT,
  resume TEXT,
  accuse TEXT,
  relance TEXT,
  jointes TEXT,
  source_piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL
);

-- Analyse. Rien ici ne départage les sources : le praticien qualifie.
CREATE TABLE IF NOT EXISTS rapprochement (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  objet TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT 'Contredit',
  extrait_a INTEGER NOT NULL REFERENCES extrait(id) ON DELETE CASCADE,
  extrait_b INTEGER NOT NULL REFERENCES extrait(id) ON DELETE CASCADE,
  etat TEXT NOT NULL DEFAULT 'À éclaircir',
  note TEXT
);

CREATE TABLE IF NOT EXISTS hypothese (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  enonce TEXT NOT NULL,
  degre TEXT NOT NULL DEFAULT 'Non vérifiée',
  motif TEXT,
  historique TEXT
);

CREATE TABLE IF NOT EXISTS element (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  hypothese_id INTEGER NOT NULL REFERENCES hypothese(id) ON DELETE CASCADE,
  sens TEXT NOT NULL,
  texte TEXT NOT NULL,
  extrait_id INTEGER REFERENCES extrait(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS lacune (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  manque TEXT,
  demarche TEXT,
  etat TEXT NOT NULL DEFAULT 'Ouverte'
);

-- Échanges avec les parties : pièces attendues, convocations, et qui a reçu quoi.
CREATE TABLE IF NOT EXISTS attendue (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  libelle TEXT NOT NULL,
  demandee_a TEXT,
  date_demande TEXT,
  relance TEXT,
  etat TEXT NOT NULL DEFAULT 'Attendue',
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS convocation (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  heure TEXT,
  lieu TEXT,
  objet TEXT,
  personne TEXT NOT NULL,
  qualite TEXT,
  envoyee_le TEXT,
  moyen TEXT,
  presence TEXT NOT NULL DEFAULT 'À venir',
  note TEXT
);

-- Une ligne par pièce et par destinataire. Le libellé et l'empreinte sont figés à l'envoi.
CREATE TABLE IF NOT EXISTS diffusion (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  piece_id INTEGER REFERENCES piece(id) ON DELETE SET NULL,
  echange_id INTEGER REFERENCES echange(id) ON DELETE CASCADE,
  destinataire TEXT NOT NULL,
  date TEXT NOT NULL,
  libelle TEXT NOT NULL,
  empreinte TEXT
);

-- Fichiers remplacés : l'ancien est gardé avec son empreinte et le texte qui en avait été lu.
CREATE TABLE IF NOT EXISTS piece_version (
  id INTEGER PRIMARY KEY,
  piece_id INTEGER NOT NULL REFERENCES piece(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  fichier_nom TEXT,
  fichier BLOB,
  coffre TEXT,
  coffre_cle TEXT,
  taille INTEGER,
  empreinte TEXT,
  empreinte_le TEXT,
  remplacee_le TEXT NOT NULL,
  texte TEXT,
  texte_complet INTEGER NOT NULL DEFAULT 0
);

-- Rapport figé à une date : le contenu tel qu'il aurait été exporté ce jour-là.
CREATE TABLE IF NOT EXISTS rapport_version (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  nom TEXT NOT NULL,
  date TEXT NOT NULL,
  contenu TEXT NOT NULL,
  empreinte TEXT NOT NULL
);

-- Annotations d'un PDF. Le fichier n'est jamais modifié : elles sont rangées à part et liées
-- à son empreinte. `zones` : rectangles [x, y, largeur, hauteur] en fractions de la page.
CREATE TABLE IF NOT EXISTS piece_note (
  id INTEGER PRIMARY KEY,
  mission_id INTEGER NOT NULL REFERENCES mission(id) ON DELETE CASCADE,
  piece_id INTEGER NOT NULL REFERENCES piece(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  genre TEXT NOT NULL,
  zones TEXT,
  texte TEXT,
  commentaire TEXT,
  empreinte TEXT,
  date TEXT NOT NULL
);
