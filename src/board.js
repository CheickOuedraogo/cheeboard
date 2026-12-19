// Échiquier interactif. Voir README.md pour l'API.
import { Chess, START_FEN, toIndex, toName } from './chess.js';

const SVG = 'http://www.w3.org/2000/svg';

// Couleur d'une annotation selon la touche maintenue au clic droit.
const modifier = (e) => (e.shiftKey ? 'shift' : e.ctrlKey || e.metaKey ? 'ctrl' : e.altKey ? 'alt' : 'none');
const ARROW_COLORS = { none: '#ffaa00', shift: '#9fcf3f', ctrl: '#f8553f', alt: '#48c1f9' };
const MARK_COLORS = { none: '#eb6150', shift: '#acce59', ctrl: '#ffaa00', alt: '#52b0dc' };

function el(className, parent) {
  const node = document.createElement('div');
  node.className = className;
  parent?.append(node);
  return node;
}

export class ChessBoard {
  constructor(container, {
    fen = START_FEN,
    orientation = 'w',
    pieceUrl = (p) => new URL(`../assets/pieces/${p}.svg`, import.meta.url).href,
    onMove = () => {},
    movable = 'both',
    premoves = false,
  } = {}) {
    this.game = new Chess(fen);
    this.orientation = orientation;
    this.pieceUrl = pieceUrl;
    this.onMove = onMove;
    this.movable = movable; // camp que l'utilisateur peut jouer : 'w', 'b', 'both' ou 'none'
    // Pré-coups : quand ce n'est pas au camp `movable` de jouer, un coup se prépare et part dès
    // que l'adversaire a joué, s'il est alors légal.
    this.premoves = premoves;
    this.premove = null; // { from, to }
    this.editor = null; // en mode édition, fonction appelée à chaque clic sur une case
    this.badges = [];

    this.selected = null;
    this.drag = null;
    this.drawing = null;
    this.promotion = null;
    this.lastMove = null;
    this.line = []; // tous les coups joués ; game.history s'arrête au coup affiché
    this.marks = new Map(); // case -> couleur
    this.arrows = new Map(); // "e2e4" -> { from, to, color }
    this.engineArrows = [];
    this.pieces = new Map(); // case -> élément

    this.root = el('cb-board', container);
    this.layers = {};
    for (const name of ['squares', 'highlights', 'hints', 'pieces', 'badges']) this.layers[name] = el(`cb-layer cb-${name}`, this.root);
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.classList.add('cb-layer', 'cb-arrows');
    this.root.append(this.svg);

    this.root.addEventListener('pointerdown', (e) => this.#down(e));
    this.root.addEventListener('pointermove', (e) => this.#move(e));
    this.root.addEventListener('pointerup', (e) => this.#up(e));
    this.root.addEventListener('pointercancel', () => this.#cancel());
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    this.#renderSquares();
    this.#renderPieces();
  }

  // --- API ---

  setPosition(fen = START_FEN) {
    this.game.load(fen);
    this.line = [];
    this.lastMove = null;
    this.#refresh();
  }

  fen() {
    return this.game.fen();
  }

  // Joue un coup depuis le code (réponse d'un moteur, partie rejouée...).
  move(from, to, promotion) {
    this.goTo(this.line.length);
    return this.#play(from, to, promotion, true);
  }

  // Supprime le dernier coup de la partie.
  undo() {
    if (!this.line.length) return;
    this.goTo(this.line.length);
    this.goTo(this.line.length - 1);
    this.line.pop();
  }

  // Coups de la partie : { from, to, piece, san, number, ... }
  history() {
    return [...this.line];
  }

  // Nombre de demi-coups joués dans la position affichée.
  get ply() {
    return this.game.history.length;
  }

  // Affiche la position après `ply` demi-coups (0 = début), sans effacer la suite.
  goTo(ply) {
    const target = Math.max(0, Math.min(this.line.length, ply));
    const start = this.ply;
    if (target === start) return;
    this.#cancel();
    this.#closePromotion();
    while (this.ply > target) this.game.undo();
    while (this.ply < target) this.game.move(this.line[this.ply]);
    this.lastMove = this.line[target - 1] ?? null;
    // Un seul coup d'écart : on l'anime. Sinon on redessine la position.
    if (target === start + 1) this.#movePieces(this.line[start], true);
    else if (target === start - 1) this.#unmovePieces(this.line[target]);
    else this.#renderPieces();
    this.#resetOverlays();
  }

  flip() {
    this.orientation = this.orientation === 'w' ? 'b' : 'w';
    this.#cancel();
    this.#closePromotion();
    this.#renderSquares();
    this.#renderPieces();
    this.#renderState();
  }

  // Flèches du programme (moteur d'analyse). Un clic ne les efface pas.
  // [{ from: 'e2', to: 'e4', color: '#81b64c' }]
  setArrows(arrows) {
    this.engineArrows = arrows;
    this.#renderArrows();
  }

  // Cases colorées par le programme, par exemple les cibles d'un plan. Un clic ne les efface pas.
  // [{ square: 'e5', color: '#d24a2c' }]
  setMarks(marks) {
    this.engineMarks = marks;
    this.#renderHighlights();
  }

  // Pastilles dans le coin d'une case, par exemple la qualité du dernier coup.
  // [{ square: 'f6', text: '!!', color: '#26c2a3', title: 'Coup brillant' }]
  setBadges(badges) {
    this.badges = badges;
    this.#renderBadges();
  }

  // Mode édition : chaque clic sur une case appelle callback(case, bouton) au lieu de jouer.
  // bouton : 0 pour le clic gauche, 2 pour le droit. edit(null) rend l'échiquier jouable.
  edit(callback) {
    this.#cancel();
    this.#closePromotion();
    this.editor = callback;
    this.#select(null);
  }

  // Annule le pré-coup en attente.
  cancelPremove() {
    if (!this.premove) return;
    this.premove = null;
    this.#renderHighlights();
  }

  clearAnnotations() {
    this.marks.clear();
    this.arrows.clear();
    this.#renderHighlights();
    this.#renderArrows();
  }

  // --- Coordonnées ---

  // Colonne et ligne à l'écran (0,0 = en haut à gauche).
  #xy(square) {
    const i = toIndex(square);
    const [f, r] = [i % 8, Math.floor(i / 8)];
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  #squareAt(x, y) {
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return toName(this.orientation === 'w' ? (7 - y) * 8 + x : y * 8 + 7 - x);
  }

  // Position du pointeur en unités de case.
  #pointer(e) {
    const box = this.root.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * 8, ((e.clientY - box.top) / box.height) * 8];
  }

  #eventSquare(e) {
    const [x, y] = this.#pointer(e);
    return this.#squareAt(Math.floor(x), Math.floor(y));
  }

  // --- Souris et tactile ---

  #down(e) {
    if (this.promotion) {
      this.#closePromotion();
      return;
    }
    const square = this.#eventSquare(e);
    if (!square) return;
    if (this.editor) {
      e.preventDefault();
      if (e.button === 0 || e.button === 2) this.editor(square, e.button);
      return;
    }

    if (e.button === 2) {
      this.root.setPointerCapture(e.pointerId);
      this.drawing = { from: square, to: square, key: modifier(e) };
      return;
    }
    if (e.button !== 0 || this.drag) return;
    e.preventDefault();
    this.clearAnnotations();
    // Un coup passé se consulte seulement : on ne réécrit pas la partie.
    if (this.ply < this.line.length) return;

    if (this.selected && this.#isTarget(this.selected, square)) {
      if (this.#premoving()) this.#setPremove(this.selected, square);
      else this.#tryMove(this.selected, square, true);
      return;
    }
    const piece = this.pieces.get(square);
    const color = this.game.get(square)?.[0];
    if (!piece || (this.movable !== 'both' && color !== this.movable)) {
      this.#select(null);
      this.cancelPremove();
      return;
    }
    this.root.setPointerCapture(e.pointerId);
    this.drag = { from: square, element: piece, wasSelected: this.selected === square };
    piece.classList.add('cb-dragging');
    this.#select(square);
    this.#follow(e);
  }

  #move(e) {
    // Un clic droit pendant un glissement l'annule.
    if (this.drag && e.buttons & 2) {
      this.#cancel();
      return;
    }
    if (this.drag) this.#follow(e);
    if (this.drawing) {
      const square = this.#eventSquare(e);
      if (square && square !== this.drawing.to) {
        this.drawing.to = square;
        this.#renderArrows();
      }
    }
  }

  #up(e) {
    if (e.button === 2 && this.drawing) {
      const { from, to, key } = this.drawing;
      this.drawing = null;
      if (from === to) {
        const color = MARK_COLORS[key];
        if (this.marks.get(from) === color) this.marks.delete(from);
        else this.marks.set(from, color);
        this.#renderHighlights();
      } else {
        const color = ARROW_COLORS[key];
        if (this.arrows.get(from + to)?.color === color) this.arrows.delete(from + to);
        else this.arrows.set(from + to, { from, to, color });
      }
      this.#renderArrows();
      return;
    }
    if (e.button !== 0 || !this.drag) return;

    const { from, wasSelected } = this.drag;
    const to = this.#eventSquare(e);
    const legal = to && this.#isTarget(from, to);
    this.#endDrag();
    if (legal && this.#premoving()) {
      this.#setPremove(from, to);
    } else if (legal) {
      this.#tryMove(from, to, false);
    } else if (to === from) {
      if (wasSelected) this.#select(null);
    } else if (to && this.game.inCheck() && this.game.get(from)?.[0] === this.game.turn) {
      this.#flashKing();
    }
  }

  #follow(e) {
    const [x, y] = this.#pointer(e);
    const clamp = (v) => Math.min(8, Math.max(0, v));
    this.drag.element.style.transform = `translate(${(clamp(x) - 0.5) * 100}%, ${(clamp(y) - 0.5) * 100}%)`;
    this.hover?.remove();
    const square = this.#eventSquare(e);
    this.hover = square ? this.#place(el('cb-hover', this.layers.hints), square) : null;
  }

  #endDrag() {
    if (!this.drag) return;
    const { from, element } = this.drag;
    this.drag = null;
    element.classList.remove('cb-dragging');
    this.#place(element, from);
    this.hover?.remove();
    this.hover = null;
  }

  #cancel() {
    this.#endDrag();
    this.drawing = null;
    this.#renderArrows();
  }

  // --- Coups ---

  #isTarget(from, to) {
    if (this.#premoving()) return this.#reach(from).includes(to);
    return this.game.moves(from).some((m) => m.to === to);
  }

  #premoving() {
    return this.premoves && (this.movable === 'w' || this.movable === 'b') && this.game.turn !== this.movable
      && this.game.get(this.selected ?? this.drag?.from ?? '')?.[0] !== this.game.turn;
  }

  // Cases qu'une pièce pourrait atteindre sur un échiquier où tout peut changer d'ici son tour :
  // ses lignes jusqu'à une pièce de son camp (une pièce adverse peut se déplacer d'ici là, mais
  // pas les nôtres), les prises de pion en diagonale, et le roque.
  #reach(from) {
    const piece = this.game.get(from);
    if (!piece) return [];
    const [color, type] = piece;
    const f = from.charCodeAt(0) - 97;
    const r = Number(from[1]) - 1;
    const out = [];
    const on = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
    const name = (x, y) => String.fromCharCode(97 + x) + (y + 1);
    const mine = (x, y) => this.game.get(name(x, y))?.[0] === color;
    const ray = (dx, dy, max = 7) => {
      for (let i = 1, x = f + dx, y = r + dy; i <= max && on(x, y) && !mine(x, y); i++, x += dx, y += dy) {
        out.push(name(x, y));
        if (this.game.get(name(x, y)) && type !== 'P') break;
      }
    };
    const LINES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    if (type === 'N') {
      for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
        if (on(f + dx, r + dy) && !mine(f + dx, r + dy)) out.push(name(f + dx, r + dy));
      }
    } else if (type === 'P') {
      const dir = color === 'w' ? 1 : -1;
      const home = color === 'w' ? 1 : 6;
      if (on(f, r + dir) && !mine(f, r + dir)) out.push(name(f, r + dir));
      if (r === home && !mine(f, r + dir) && !mine(f, r + 2 * dir)) out.push(name(f, r + 2 * dir));
      for (const dx of [-1, 1]) if (on(f + dx, r + dir) && !mine(f + dx, r + dir)) out.push(name(f + dx, r + dir));
    } else {
      const lines = type === 'R' ? LINES : type === 'B' ? DIAGONALS : [...LINES, ...DIAGONALS];
      for (const [dx, dy] of lines) ray(dx, dy, type === 'K' ? 1 : 7);
      if (type === 'K' && f === 4 && r === (color === 'w' ? 0 : 7)) out.push(name(6, r), name(2, r));
    }
    return out;
  }

  #setPremove(from, to) {
    this.premove = { from, to };
    this.#select(null);
  }

  // Après le coup adverse : le pré-coup part s'il est légal, sinon il tombe.
  #firePremove() {
    const p = this.premove;
    if (!p || this.game.turn !== this.movable) return;
    this.premove = null;
    const move = this.game.moves(p.from).find((m) => m.to === p.to);
    if (move) this.#play(p.from, p.to, move.promotion ? 'Q' : undefined, true);
    else this.#renderHighlights();
  }

  #select(square) {
    this.selected = square;
    this.#renderHighlights();
    this.#renderHints();
  }

  #tryMove(from, to, animate) {
    if (this.game.moves(from).some((m) => m.to === to && m.promotion)) this.#openPromotion(from, to, animate);
    else this.#play(from, to, undefined, animate);
  }

  #play(from, to, promotion, animate) {
    this.#cancel();
    this.#closePromotion();
    const san = this.game.san({ from, to, promotion });
    if (!san) return null;
    const { turn: color, fullmove: number } = this.game;
    const move = { ...this.game.move({ from, to, promotion }), san, color, number };
    this.line.push(move);
    this.selected = null;
    this.lastMove = move;
    this.#movePieces(move, animate);
    this.#renderState();
    this.onMove(move, this.game);
    // Laisse finir le traitement du coup adverse, puis joue le pré-coup.
    if (this.premove) setTimeout(() => this.#firePremove(), 0);
    return move;
  }

  #openPromotion(from, to, animate) {
    const color = this.game.get(from)[0];
    const [x, y] = this.#xy(to);
    const menu = el(`cb-promotion ${y === 0 ? '' : 'cb-from-bottom'}`, this.root);
    menu.style.left = `${x * 12.5}%`;
    for (const type of 'QNRB') {
      const button = el('cb-choice', menu);
      button.style.backgroundImage = `url("${this.pieceUrl(color + type)}")`;
      button.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (e.button === 0) this.#play(from, to, type, animate);
      });
    }
    el('cb-close', menu).textContent = '×';
    this.pieces.get(from).style.visibility = 'hidden';
    this.promotion = { menu, from };
    this.selected = null;
    this.#renderHighlights();
    this.#renderHints();
  }

  #closePromotion() {
    if (!this.promotion) return;
    const { menu, from } = this.promotion;
    this.promotion = null;
    menu.remove();
    const piece = this.pieces.get(from);
    if (piece) piece.style.visibility = '';
  }

  #flashKing() {
    const flash = this.#place(el('cb-flash', this.layers.highlights), this.game.kingSquare());
    flash.addEventListener('animationend', () => flash.remove());
  }

  // --- Affichage ---

  #place(node, square) {
    const [x, y] = this.#xy(square);
    node.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
    return node;
  }

  #refresh() {
    this.#cancel();
    this.#closePromotion();
    this.#renderPieces();
    this.#resetOverlays();
  }

  #resetOverlays() {
    this.selected = null;
    this.premove = null;
    this.engineArrows = [];
    this.engineMarks = [];
    this.badges = [];
    this.marks.clear();
    this.arrows.clear();
    this.#renderState();
  }

  #renderState() {
    this.#renderHighlights();
    this.#renderHints();
    this.#renderArrows();
    this.#renderBadges();
  }

  #renderBadges() {
    this.layers.badges.replaceChildren(...this.badges.map(({ square, text, color, title }) => {
      const holder = this.#place(el('cb-badge-square'), square);
      const badge = el(`cb-badge ${this.#xy(square)[0] === 7 ? 'cb-badge-edge' : ''}`, holder);
      badge.textContent = text;
      if (color) badge.style.backgroundColor = color;
      if (title) badge.title = title;
      return holder;
    }));
  }

  #renderSquares() {
    this.layers.squares.replaceChildren();
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const name = this.#squareAt(x, y);
        const square = el(`cb-square ${(x + y) % 2 ? 'cb-dark' : 'cb-light'}`, this.layers.squares);
        if (x === 0) el('cb-rank', square).textContent = name[1];
        if (y === 7) el('cb-file', square).textContent = name[0];
      }
    }
  }

  #createPiece(code, square) {
    const node = el('cb-piece', this.layers.pieces);
    node.dataset.piece = code;
    node.style.backgroundImage = `url("${this.pieceUrl(code)}")`;
    this.pieces.set(square, node);
    return this.#place(node, square);
  }

  #renderPieces() {
    this.layers.pieces.replaceChildren();
    this.pieces.clear();
    this.game.board.forEach((code, i) => code && this.#createPiece(code, toName(i)));
  }

  // Déplace un élément existant, pour pouvoir animer le coup.
  #shift(from, to, animated) {
    const node = this.pieces.get(from);
    this.pieces.delete(from);
    this.pieces.set(to, node);
    node.classList.toggle('cb-animated', animated);
    node.addEventListener('transitionend', () => node.classList.remove('cb-animated'), { once: true });
    this.#place(node, to);
    return node;
  }

  #setPiece(node, code) {
    node.dataset.piece = code;
    node.style.backgroundImage = `url("${this.pieceUrl(code)}")`;
  }

  #movePieces(move, animate) {
    const captured = move.enPassant ? move.to[0] + move.from[1] : move.to;
    this.pieces.get(captured)?.remove();
    this.pieces.delete(captured);
    const node = this.#shift(move.from, move.to, animate);
    if (move.promotion) this.#setPiece(node, move.piece[0] + move.promotion);
    if (move.castle) this.#shift(move.castle.from, move.castle.to, true);
  }

  #unmovePieces(move) {
    const node = this.#shift(move.to, move.from, true);
    if (move.promotion) this.#setPiece(node, move.piece);
    if (move.captured) this.#createPiece(move.captured, move.enPassant ? move.to[0] + move.from[1] : move.to);
    if (move.castle) this.#shift(move.castle.to, move.castle.from, true);
  }

  #renderHighlights() {
    const layer = this.layers.highlights;
    layer.replaceChildren();
    const add = (square, className, color) => {
      const node = this.#place(el(className, layer), square);
      if (color) node.style.backgroundColor = color;
    };
    const yellow = new Set([this.lastMove?.from, this.lastMove?.to, this.selected].filter(Boolean));
    for (const square of yellow) add(square, 'cb-highlight');
    for (const square of [this.premove?.from, this.premove?.to].filter(Boolean)) add(square, 'cb-premove');
    for (const { square, color } of this.engineMarks ?? []) add(square, 'cb-mark', color);
    for (const [square, color] of this.marks) add(square, 'cb-mark', color);
  }

  #renderHints() {
    this.layers.hints.replaceChildren();
    this.hover = null;
    if (!this.selected) return;
    if (this.#premoving()) {
      for (const to of this.#reach(this.selected)) this.#place(el(this.game.get(to) ? 'cb-capture' : 'cb-hint', this.layers.hints), to);
      return;
    }
    for (const move of this.game.moves(this.selected)) {
      this.#place(el(move.captured ? 'cb-capture' : 'cb-hint', this.layers.hints), move.to);
    }
  }

  #renderArrows() {
    const list = [...this.engineArrows, ...this.arrows.values()];
    const d = this.drawing;
    if (d && d.from !== d.to) list.push({ from: d.from, to: d.to, color: ARROW_COLORS[d.key] });
    this.svg.replaceChildren(...list.map((a) => this.#arrow(a)));
  }

  #arrow({ from, to, color = ARROW_COLORS.none }) {
    const [a, b] = [this.#xy(from), this.#xy(to)].map(([x, y]) => [x + 0.5, y + 0.5]);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const GAP = 0.36; // espace laissé au départ
    const HALF = 0.11; // demi-largeur du trait
    const HEAD = 0.26; // demi-largeur de la pointe
    const LENGTH = 0.36; // longueur de la pointe
    const at = (p, u, s, v = [0, 0], t = 0) => [p[0] + u[0] * s + v[0] * t, p[1] + u[1] * s + v[1] * t];
    let points;

    if (Math.abs(dx * dy) === 2) {
      // Cavalier : flèche en L, la grande branche d'abord.
      const horizontal = Math.abs(dx) === 2;
      const corner = horizontal ? [b[0], a[1]] : [a[0], b[1]];
      const u = horizontal ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
      const v = horizontal ? [0, Math.sign(dy)] : [Math.sign(dx), 0];
      const start = at(a, u, GAP);
      const base = at(b, v, -LENGTH);
      points = [
        at(start, v, HALF), at(corner, u, -HALF, v, HALF), at(base, u, -HALF),
        at(base, u, -HEAD), b, at(base, u, HEAD),
        at(base, u, HALF), at(corner, u, HALF, v, -HALF), at(start, v, -HALF),
      ];
    } else {
      const length = Math.hypot(dx, dy);
      const u = [dx / length, dy / length];
      const n = [-u[1], u[0]];
      const start = at(a, u, GAP);
      const base = at(b, u, -LENGTH);
      points = [
        at(start, n, HALF), at(base, n, HALF), at(base, n, HEAD), b,
        at(base, n, -HEAD), at(base, n, -HALF), at(start, n, -HALF),
      ];
    }

    const polygon = document.createElementNS(SVG, 'polygon');
    polygon.setAttribute('points', points.map((p) => p.join(',')).join(' '));
    polygon.setAttribute('fill', color);
    polygon.dataset.arrow = from + to;
    return polygon;
  }
}
