// Règles des échecs, sans dépendance.
// Cases en interne : 0 = a1, 7 = h1, 63 = h8. Pièces : 'wP', 'bK', etc.

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const toIndex = (name) => (name.charCodeAt(1) - 49) * 8 + name.charCodeAt(0) - 97;
export const toName = (i) => 'abcdefgh'[i % 8] + (Math.floor(i / 8) + 1);

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const DIAGONAL = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
const STRAIGHT = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const ALL = [...STRAIGHT, ...DIAGONAL];

// Case décalée de (df, dr), ou -1 si on sort de l'échiquier.
function offset(i, df, dr) {
  const f = (i % 8) + df;
  const r = Math.floor(i / 8) + dr;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}

function isAttacked(board, square, by) {
  const has = (i, types) => i >= 0 && board[i]?.[0] === by && types.includes(board[i][1]);
  const dr = by === 'w' ? -1 : 1;
  if (has(offset(square, -1, dr), 'P') || has(offset(square, 1, dr), 'P')) return true;
  if (KNIGHT.some(([f, r]) => has(offset(square, f, r), 'N'))) return true;
  if (ALL.some(([f, r]) => has(offset(square, f, r), 'K'))) return true;
  for (const [dirs, types] of [[STRAIGHT, 'RQ'], [DIAGONAL, 'BQ']]) {
    for (const [f, r] of dirs) {
      let i = offset(square, f, r);
      while (i >= 0 && !board[i]) i = offset(i, f, r);
      if (has(i, types)) return true;
    }
  }
  return false;
}

export class Chess {
  constructor(fen = START_FEN) {
    this.load(fen);
  }

  load(fen) {
    const [placement, turn = 'w', castling = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
    const ranks = placement.split('/');
    if (ranks.length !== 8) throw new Error(`FEN invalide : ${fen}`);
    const board = Array(64).fill(null);
    ranks.forEach((row, y) => {
      let f = 0;
      for (const c of row) {
        if (/[1-8]/.test(c)) f += Number(c);
        else if (/[pnbrqk]/i.test(c)) board[(7 - y) * 8 + f++] = (c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase();
        else throw new Error(`FEN invalide : ${fen}`);
      }
      if (f !== 8) throw new Error(`FEN invalide : ${fen}`);
    });
    this.board = board;
    this.turn = turn;
    this.castling = castling === '-' ? '' : castling;
    this.ep = ep === '-' ? -1 : toIndex(ep);
    this.halfmove = Number(half);
    this.fullmove = Number(full);
    this.history = [];
  }

  fen() {
    return `${this.#positionKey()} ${this.halfmove} ${this.fullmove}`;
  }

  #positionKey() {
    const rows = [];
    for (let r = 7; r >= 0; r--) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 8 + f];
        if (!p) { empty++; continue; }
        if (empty) row += empty;
        empty = 0;
        row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
      }
      rows.push(row + (empty || ''));
    }
    return `${rows.join('/')} ${this.turn} ${this.castling || '-'} ${this.ep < 0 ? '-' : toName(this.ep)}`;
  }

  get(square) {
    return this.board[toIndex(square)];
  }

  kingSquare(color = this.turn) {
    const i = this.board.indexOf(color + 'K');
    return i < 0 ? null : toName(i);
  }

  inCheck(color = this.turn) {
    const king = this.board.indexOf(color + 'K');
    return king >= 0 && isAttacked(this.board, king, color === 'w' ? 'b' : 'w');
  }

  // Coups légaux, de toute la position ou d'une seule case.
  moves(square) {
    const list = [];
    if (square) this.#pseudoMoves(toIndex(square), list);
    else for (let i = 0; i < 64; i++) this.#pseudoMoves(i, list);
    return list.filter((m) => {
      const color = this.turn;
      const undo = this.#apply(m);
      const legal = !this.inCheck(color);
      undo();
      return legal;
    }).map((m) => ({ ...m, from: toName(m.from), to: toName(m.to) }));
  }

  // Joue un coup. Retourne le coup joué, ou null s'il est illégal.
  move({ from, to, promotion = 'Q' }) {
    const m = this.moves(from).find((x) => x.to === to && (!x.promotion || x.promotion === promotion));
    if (!m) return null;
    const key = this.#positionKey();
    const undo = this.#apply({ ...m, from: toIndex(m.from), to: toIndex(m.to) });
    this.history.push({ move: m, key, undo });
    return m;
  }

  // Notation algébrique (« Cf3 » s'écrit « Nf3 ») d'un coup pas encore joué.
  san({ from, to, promotion = 'Q' }) {
    const all = this.moves();
    const m = all.find((x) => x.from === from && x.to === to && (!x.promotion || x.promotion === promotion));
    if (!m) return null;
    const type = m.piece[1];
    let san;
    if (m.castle) {
      san = to[0] === 'g' ? 'O-O' : 'O-O-O';
    } else if (type === 'P') {
      san = (m.captured ? `${from[0]}x` : '') + to + (m.promotion ? `=${m.promotion}` : '');
    } else {
      // Précise le départ si une autre pièce identique vise la même case.
      const rivals = all.filter((x) => x.to === to && x.piece === m.piece && x.from !== from);
      let origin = '';
      if (rivals.length) {
        if (rivals.every((x) => x.from[0] !== from[0])) origin = from[0];
        else if (rivals.every((x) => x.from[1] !== from[1])) origin = from[1];
        else origin = from;
      }
      san = type + origin + (m.captured ? 'x' : '') + to;
    }
    this.move(m);
    if (this.inCheck()) san += this.moves().length ? '+' : '#';
    this.undo();
    return san;
  }

  undo() {
    const last = this.history.pop();
    if (!last) return null;
    last.undo();
    return last.move;
  }

  // 'checkmate' | 'stalemate' | 'insufficient' | 'fifty' | 'repetition' | null
  status() {
    if (!this.moves().length) return this.inCheck() ? 'checkmate' : 'stalemate';
    if (this.#insufficientMaterial()) return 'insufficient';
    if (this.halfmove >= 100) return 'fifty';
    const key = this.#positionKey();
    if (this.history.filter((h) => h.key === key).length >= 2) return 'repetition';
    return null;
  }

  #insufficientMaterial() {
    const others = this.board.map((p, i) => p && p[1] !== 'K' && { type: p[1], shade: (i + Math.floor(i / 8)) % 2 }).filter(Boolean);
    if (!others.length) return true;
    if (others.length === 1) return 'NB'.includes(others[0].type);
    return others.every((p) => p.type === 'B' && p.shade === others[0].shade);
  }

  #pseudoMoves(from, list) {
    const piece = this.board[from];
    if (!piece || piece[0] !== this.turn) return;
    const [color, type] = piece;
    const enemy = color === 'w' ? 'b' : 'w';
    const add = (to, extra = {}) => list.push({ from, to, piece, captured: this.board[to], ...extra });

    if (type === 'P') {
      const dir = color === 'w' ? 1 : -1;
      const rank = Math.floor(from / 8);
      const push = (to, extra) => {
        if (to >= 56 || to < 8) for (const promotion of 'QNRB') add(to, { ...extra, promotion });
        else add(to, extra);
      };
      const one = offset(from, 0, dir);
      if (one >= 0 && !this.board[one]) {
        push(one);
        const two = offset(from, 0, 2 * dir);
        if (rank === (color === 'w' ? 1 : 6) && !this.board[two]) add(two, { double: true });
      }
      for (const df of [-1, 1]) {
        const to = offset(from, df, dir);
        if (to < 0) continue;
        if (this.board[to]?.[0] === enemy) push(to);
        else if (to === this.ep) add(to, { enPassant: true, captured: enemy + 'P' });
      }
      return;
    }

    const slides = { B: DIAGONAL, R: STRAIGHT, Q: ALL }[type];
    if (slides) {
      for (const [f, r] of slides) {
        for (let to = offset(from, f, r); to >= 0; to = offset(to, f, r)) {
          if (this.board[to]?.[0] === color) break;
          add(to);
          if (this.board[to]) break;
        }
      }
      return;
    }

    for (const [f, r] of type === 'N' ? KNIGHT : ALL) {
      const to = offset(from, f, r);
      if (to >= 0 && this.board[to]?.[0] !== color) add(to);
    }

    const home = color === 'w' ? 4 : 60;
    if (type !== 'K' || from !== home || isAttacked(this.board, home, enemy)) return;
    const [short, long] = color === 'w' ? ['K', 'Q'] : ['k', 'q'];
    const free = (...d) => d.every((x) => !this.board[home + x]);
    const safe = (...d) => d.every((x) => !isAttacked(this.board, home + x, enemy));
    if (this.castling.includes(short) && this.board[home + 3] === color + 'R' && free(1, 2) && safe(1, 2)) {
      add(home + 2, { castle: { from: toName(home + 3), to: toName(home + 1) } });
    }
    if (this.castling.includes(long) && this.board[home - 4] === color + 'R' && free(-1, -2, -3) && safe(-1, -2)) {
      add(home - 2, { castle: { from: toName(home - 4), to: toName(home - 1) } });
    }
  }

  // Applique un coup (indices) et retourne la fonction qui l'annule.
  #apply(m) {
    const { board, turn, castling, ep, halfmove, fullmove } = this;
    const before = { turn, castling, ep, halfmove, fullmove };
    const saved = [];
    const set = (i, value) => { saved.push([i, board[i]]); board[i] = value; };

    set(m.from, null);
    if (m.enPassant) set(m.to + (turn === 'w' ? -8 : 8), null);
    set(m.to, m.promotion ? turn + m.promotion : m.piece);
    if (m.castle) {
      const rook = toIndex(m.castle.from);
      set(toIndex(m.castle.to), board[rook]);
      set(rook, null);
    }

    // Un droit de roque disparaît dès que le roi ou la tour bouge (ou est prise).
    const lost = { 0: 'Q', 4: 'KQ', 7: 'K', 56: 'q', 60: 'kq', 63: 'k' };
    const gone = (lost[m.from] ?? '') + (lost[m.to] ?? '');
    this.castling = [...castling].filter((c) => !gone.includes(c)).join('');
    // La prise en passant n'est notée que si un pion adverse peut la faire.
    const enemyPawn = (turn === 'w' ? 'b' : 'w') + 'P';
    const canBeTaken = m.double && [-1, 1].some((d) => board[offset(m.to, d, 0)] === enemyPawn);
    this.ep = canBeTaken ? (m.from + m.to) / 2 : -1;
    this.halfmove = m.piece[1] === 'P' || m.captured ? 0 : halfmove + 1;
    if (turn === 'b') this.fullmove++;
    this.turn = turn === 'w' ? 'b' : 'w';

    return () => {
      for (let i = saved.length - 1; i >= 0; i--) board[saved[i][0]] = saved[i][1];
      Object.assign(this, before);
    };
  }
}
