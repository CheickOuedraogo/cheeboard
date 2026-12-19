# ♞ Cheeboard

**Un échiquier web libre et léger**, avec glisser-déposer, coups légaux et
flèches. JavaScript pur : aucune dépendance, aucune compilation.

![Aperçu de Cheeboard](docs/apercu.png)

## Fonctionnalités

- Déplacement par **clic** ou **glisser-déposer**, à la souris ou au doigt
- Sélection, **coups possibles**, prises et dernier coup mis en évidence
- **Flèches** et cases colorées au clic droit, flèche en L pour le cavalier
- **Règles complètes** : roque, prise en passant, promotion, mat, pat, nulles
- Lecture et écriture des positions au format **FEN**
- **Liste des coups** cliquable (page de démonstration)
- Consultation des anciens coups, sans pouvoir réécrire la partie
- Flèches pilotables par le code, pour brancher un moteur d'analyse

## Démarrage rapide

```sh
git clone https://github.com/CheickOuedraogo/cheeboard.git
cd cheeboard
npm start        # puis ouvrir http://localhost:8000
```

`npm start` utilise le serveur intégré de Python 3. N'importe quel serveur de
fichiers statiques convient.

## Commandes

| Action | Effet |
| --- | --- |
| Clic ou glisser-déposer | Jouer un coup |
| Clic droit | Colorer une case |
| Clic droit + glisser | Tracer une flèche |
| Maj / Ctrl / Alt + clic droit | Changer de couleur |
| Clic gauche | Effacer les annotations |
| <kbd>←</kbd> / <kbd>→</kbd> | Coup précédent / suivant (page de démonstration) |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Début / dernier coup (page de démonstration) |
| <kbd>F</kbd> | Retourner l'échiquier (page de démonstration) |

## Utiliser dans votre projet

Copiez les dossiers `src/` et `assets/`, puis :

```html
<link rel="stylesheet" href="src/board.css">
<div id="board" style="width: 600px"></div>

<script type="module">
  import { ChessBoard } from './src/board.js';

  const board = new ChessBoard(document.getElementById('board'), {
    onMove: (move, game) => console.log(move.from, move.to, game.fen()),
  });

  board.move('e2', 'e4');
  board.setArrows([{ from: 'g8', to: 'f6', color: '#81b64c' }]);
</script>
```

### Options

| Option | Rôle | Par défaut |
| --- | --- | --- |
| `fen` | Position de départ | position initiale |
| `orientation` | Camp en bas : `'w'` ou `'b'` | `'w'` |
| `onMove(move, game)` | Appelée après chaque coup | — |
| `pieceUrl(code)` | Adresse de l'image d'une pièce (`'wN'`, `'bK'`…) | `assets/pieces/` |
| `movable` | Camp que l'utilisateur peut jouer : `'w'`, `'b'`, `'both'` ou `'none'` (aussi modifiable ensuite) | `'both'` |
| `premoves` | Pré-coups : quand ce n'est pas au camp `movable` de jouer, un coup se prépare (cases bleues) et part dès que l'adversaire a joué, s'il est alors légal ; un clic sur une case vide l'annule | `false` |

### Méthodes

| Méthode | Rôle |
| --- | --- |
| `setPosition(fen)` | Charger une position (sans argument : départ) |
| `fen()` | Lire la position |
| `move(from, to, promotion)` | Jouer un coup ; renvoie `null` s'il est illégal |
| `undo()` | Supprimer le dernier coup |
| `history()` | Lire les coups de la partie (avec leur notation `san`) |
| `goTo(ply)` | Afficher la position après `ply` demi-coups (0 : début) |
| `ply` | Demi-coup actuellement affiché |
| `flip()` | Retourner l'échiquier |
| `setArrows(fleches)` | Afficher les flèches du programme |
| `clearAnnotations()` | Effacer les annotations de l'utilisateur |
| `cancelPremove()` | Annuler le pré-coup en attente |
| `setMarks(cases)` | Cases colorées par le programme : `[{ square, color }]` |
| `setBadges(pastilles)` | Pastilles dans le coin d'une case : `[{ square, text, color, title }]` |
| `edit(callback)` | Mode édition : un clic appelle `callback(case, bouton)` au lieu de jouer ; `edit(null)` pour en sortir |

Les règles (`src/chess.js`) fonctionnent aussi seules, par exemple côté serveur.

## Structure

```
src/chess.js    règles des échecs
src/board.js    échiquier interactif
src/board.css   apparence
assets/pieces/  images des pièces
test/           tests des règles
index.html      page de démonstration
```

## Tests

```sh
npm test
```

La génération des coups est vérifiée par des tests *perft* sur cinq positions
de référence.

## Licence

Code sous [licence MIT](LICENSE) : libre pour tous, y compris à des fins
commerciales, à condition de conserver la mention
« Copyright (c) 2026 Ouedraogo Bonaventure Cheick Hamed ».

Les pièces sont de Colin M.L. Burnett, sous [licence BSD](assets/pieces/LICENSE.md).

Projet indépendant, sans lien avec Chess.com.
