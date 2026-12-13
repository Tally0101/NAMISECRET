/**
 * Neon Eights: a shedding card game against Nami (match the colour or the number; 8s are wild
 * and pick the colour). Pure logic, seeded, tested. Just for fun: no betting, no paid rewards.
 */

export const SUITS = ["pink", "cyan", "lime", "gold"] as const;
export type Suit = (typeof SUITS)[number];
export interface Card { suit: Suit; rank: number }      // rank 1..13 (1 = A, 11 J, 12 Q, 13 K)
export type Who = 0 | 1;                                // 0 = Tally, 1 = Nami

export interface EightsState {
  hands: [Card[], Card[]];
  deck: Card[];
  pile: Card[];
  suit: Suit;          // colour to match (changes after an 8)
  turn: Who;
  winner: Who | null;
  drewThisTurn: boolean;
}

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export const label = (c: Card) => (({ 1: "A", 11: "J", 12: "Q", 13: "K" } as Record<number, string>)[c.rank] ?? String(c.rank));

export function newEights(seed: number, handSize = 7): EightsState {
  const r = rng(seed);
  const deck: Card[] = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ suit, rank });
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const hands: [Card[], Card[]] = [deck.splice(0, handSize), deck.splice(0, handSize)];
  // never start on an 8
  let i = deck.findIndex((c) => c.rank !== 8);
  const first = deck.splice(i, 1)[0];
  return { hands, deck, pile: [first], suit: first.suit, turn: 0, winner: null, drewThisTurn: false };
}

export const top = (s: EightsState) => s.pile[s.pile.length - 1];

export function canPlay(s: EightsState, c: Card): boolean {
  return c.rank === 8 || c.suit === s.suit || c.rank === top(s).rank;
}

export function playable(s: EightsState, who: Who): Card[] {
  return s.hands[who].filter((c) => canPlay(s, c));
}

function refill(s: EightsState) {
  if (s.deck.length || s.pile.length < 2) return;
  const keep = s.pile.pop()!;
  s.deck = s.pile;      // old pile becomes the deck (order is already random enough for a casual game)
  s.pile = [keep];
}

/** Play a card. For an 8, `pick` is the new colour. Returns false if not allowed. */
export function play(s: EightsState, who: Who, card: Card, pick?: Suit): boolean {
  if (s.winner !== null || s.turn !== who || !canPlay(s, card)) return false;
  const hand = s.hands[who];
  const i = hand.findIndex((c) => c.suit === card.suit && c.rank === card.rank);
  if (i < 0) return false;
  hand.splice(i, 1);
  s.pile.push(card);
  s.suit = card.rank === 8 ? (pick ?? card.suit) : card.suit;
  if (!hand.length) { s.winner = who; return true; }
  s.turn = (1 - who) as Who;
  s.drewThisTurn = false;
  return true;
}

/** Draw one card (once per turn). If it can't be played... you pass with `pass()`. */
export function draw(s: EightsState, who: Who): Card | null {
  if (s.winner !== null || s.turn !== who || s.drewThisTurn) return null;
  refill(s);
  const c = s.deck.pop() ?? null;
  if (c) s.hands[who].push(c);
  s.drewThisTurn = true;
  return c;
}

export function pass(s: EightsState, who: Who): boolean {
  if (s.turn !== who || (!s.drewThisTurn && s.deck.length + s.pile.length > 1)) return false;
  s.turn = (1 - who) as Who;
  s.drewThisTurn = false;
  return true;
}

/** Colour Nami has most of (for her 8s). */
export function bestSuit(hand: Card[]): Suit {
  const n = Object.fromEntries(SUITS.map((x) => [x, 0])) as Record<Suit, number>;
  for (const c of hand) if (c.rank !== 8) n[c.suit]++;
  return SUITS.reduce((a, b) => (n[b] > n[a] ? b : a));
}

/** Nami's move: a matching non-8 (highest first), an 8 only when stuck, else draw then pass. */
export function namiTurn(s: EightsState): { played: Card | null; drew: boolean; suit?: Suit } {
  let drew = false;
  for (let tries = 0; tries < 2; tries++) {
    const options = playable(s, 1);
    const plain = options.filter((c) => c.rank !== 8).sort((a, b) => b.rank - a.rank);
    const card = plain[0] ?? options[0];
    if (card) {
      const suit = card.rank === 8 ? bestSuit(s.hands[1].filter((c) => c !== card)) : undefined;
      play(s, 1, card, suit);
      return { played: card, drew, suit };
    }
    if (tries === 0 && draw(s, 1)) drew = true;
    else break;
  }
  pass(s, 1);
  return { played: null, drew };
}
