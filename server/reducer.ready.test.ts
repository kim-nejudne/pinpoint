import { describe, expect, it } from 'vitest';
import { ALL_READY_MS, EMOJI, RESUME_COUNTDOWN_MS } from '#shared/constants.js';
import type { Category, Difficulty, GameSettings, Place, Room } from '#shared/types.js';
import { type Action, type Effect, ERRORS, playerIdentity, reduce } from './reducer.js';
import { createRoom } from './roomStore.js';

// F62: the scoreboard waits until every connected player presses Ready, or the VIP presses Next.

const CODE = 'ABCD';
const T0 = 1_000_000;

const key = (n: number) => `key-${String(n).padStart(17, '0')}`;
const idOf = (n: number) => playerIdentity(CODE, key(n)).id;
const join = (n: number): Action => ({
  type: 'player:join',
  playerKey: key(n),
  name: `P${n}`,
  emoji: EMOJI[n]!,
});
const ready = (n: number): Action => ({ type: 'player:ready', by: idOf(n) });
const drop = (n: number): Action => ({
  type: 'player:connection',
  playerId: idOf(n),
  connected: false,
});
const back = (n: number): Action => ({
  type: 'player:connection',
  playerId: idOf(n),
  connected: true,
});
const lockIn = (n: number): Action => ({ type: 'player:lockIn', by: idOf(n), lat: 35, lng: 139 });

function category(): Category {
  const live: Category['live'] = {};
  for (const level of ['easy', 'medium', 'hard'] as Difficulty[])
    live[level] = {
      places: Array.from({ length: 6 }, (_, i): Place => ({
        id: `${level}${i}`,
        kind: 'city',
        name: `${level}${i}`,
        displayName: `${level}${i}`,
        autoDisplayName: true,
        fact: 'A fact.',
        lat: 35 + i,
        lng: 139,
        coordsSource: 'wikidata',
        wikidataId: 'Q1',
        countryId: 'Q2',
        countryName: 'Testland',
      })),
      reviewed: true,
      updatedAt: 0,
    };
  return {
    id: 'japan',
    name: 'Japan',
    emoji: '🗾',
    box: { south: 30, west: 129, north: 46, east: 146 },
    labelStyle: 'city',
    draftMeta: null,
    hidden: false,
    live,
    draft: {},
    createdAt: 0,
    updatedAt: 0,
  };
}

interface Step {
  room: Room;
  effects: Effect[];
}

function step(room: Room, action: Action, now: number): Step {
  const res = reduce(room, action, now);
  expect(res.error).toBeUndefined();
  return res;
}
const schedules = (effects: Effect[], timer: string) =>
  effects.filter((e) => e.type === 'schedule' && e.timer === timer);
function scheduled(effects: Effect[], timer: string) {
  const s = schedules(effects, timer)[0];
  if (!s || s.type !== 'schedule') throw new Error(`no ${timer} scheduled`);
  return s;
}
const fire = (room: Room, effects: Effect[], timer: string, at?: number): Step => {
  const s = scheduled(effects, timer);
  return step(room, { ...s, type: 'timer' }, at ?? s.at);
};

/** The VIP's Next once the reveal is done. */
const endReveal = (s: Step): Step =>
  step(s.room, { type: 'vip:next', by: idOf(1) }, scheduled(s.effects, 'revealDone').at);

/** Players 1…n and a Screen, at SCOREBOARD after round 1 of a game of `rounds`. */
function scoreboard(n = 3, settings: Partial<GameSettings> = {}): Step {
  let room = createRoom(CODE, T0, 7);
  for (let i = 1; i <= n; i++) room = step(room, join(i), T0 + i).room;
  room = step(room, { type: 'screen:join' }, T0 + 50).room;
  room = step(
    room,
    {
      type: 'vip:settings',
      by: idOf(1),
      settings: { categoryId: 'japan', rounds: 5, ...settings },
      liveIds: ['japan'],
    },
    T0 + 60,
  ).room;
  let s = step(room, { type: 'vip:start', by: idOf(1), category: category() }, T0 + 100);
  s = fire(s.room, s.effects, 'introDone');
  s = fire(s.room, s.effects, 'guessUp');
  return endReveal(s);
}
const S = 2_000_000; // a moment well inside the scoreboard

describe('player:ready', () => {
  it('adds the sender to readyIds, which entering SCOREBOARD left empty', () => {
    const s = scoreboard();
    expect(s.room.phase).toBe('SCOREBOARD');
    expect(s.room.game!.readyIds).toEqual([]);
    expect(s.effects).toEqual([]); // no scoreboard timer: the board waits
    const r = step(s.room, ready(2), S);
    expect(r.room.game!.readyIds).toEqual([idOf(2)]);
    expect(schedules(r.effects, 'allReady')).toEqual([]);
  });

  it('rejects a second Ready', () => {
    const r = step(scoreboard().room, ready(2), S);
    expect(reduce(r.room, ready(2), S + 1).error).toBe(ERRORS.alreadyReady);
  });

  it('is refused outside SCOREBOARD, while paused, and from someone not in the game', () => {
    const s = scoreboard();
    const intro = step(s.room, { type: 'vip:next', by: idOf(1) }, S);
    expect(reduce(intro.room, ready(2), S + 1).error).toBe(ERRORS.notNow);
    const p = step(s.room, { type: 'vip:pause', by: idOf(1) }, S);
    expect(reduce(p.room, ready(2), S + 1).error).toBe(ERRORS.paused);
    expect(reduce(s.room, ready(9), S).error).toBe(ERRORS.notInGame);
  });

  it('the last connected Ready schedules allReady, which opens the next round', () => {
    let s = scoreboard();
    s = step(s.room, ready(1), S);
    s = step(s.room, ready(2), S + 100);
    const last = step(s.room, ready(3), S + 200);
    expect(scheduled(last.effects, 'allReady')).toMatchObject({
      at: S + 200 + ALL_READY_MS,
      round: 1,
      game: 1,
    });
    const next = fire(last.room, last.effects, 'allReady');
    expect(next.room.phase).toBe('INTRO');
    expect(next.room.game!.current!.number).toBe(2);
  });

  it('counts a waiting (mid-game) player', () => {
    let s = scoreboard(2);
    s = step(s.room, join(3), S); // joins in SCOREBOARD: waiting
    expect(s.room.players[idOf(3)]!.waiting).toBe(true);
    s = step(s.room, ready(1), S + 100);
    s = step(s.room, ready(2), S + 200);
    expect(schedules(s.effects, 'allReady')).toEqual([]);
    const last = step(s.room, ready(3), S + 300);
    expect(scheduled(last.effects, 'allReady').at).toBe(S + 300 + ALL_READY_MS);
  });

  it('schedules allReady when the last not-ready player disconnects, leaves or is kicked', () => {
    let s = scoreboard();
    s = step(s.room, ready(1), S);
    s = step(s.room, ready(2), S + 100);
    const dropped = step(s.room, drop(3), S + 200);
    expect(scheduled(dropped.effects, 'allReady').at).toBe(S + 200 + ALL_READY_MS);
    expect(fire(dropped.room, dropped.effects, 'allReady').room.phase).toBe('INTRO');

    const left = step(s.room, { type: 'player:leave', by: idOf(3) }, S + 200);
    expect(scheduled(left.effects, 'allReady')).toBeDefined();
    const kicked = step(s.room, { type: 'vip:kick', by: idOf(1), playerId: idOf(3) }, S + 200);
    expect(scheduled(kicked.effects, 'allReady')).toBeDefined();
    // A ready player dropping changes nothing.
    expect(schedules(step(s.room, drop(2), S + 200).effects, 'allReady')).toEqual([]);
  });

  it('a reconnect before allReady fires keeps the board', () => {
    let s = scoreboard();
    s = step(s.room, ready(1), S);
    s = step(s.room, ready(2), S + 100);
    const dropped = step(s.room, drop(3), S + 200);
    const returned = step(dropped.room, back(3), S + 500);
    const held = fire(returned.room, dropped.effects, 'allReady');
    expect(held.room.phase).toBe('SCOREBOARD');
    expect(held.effects).toEqual([]);
  });

  it('a ready player reconnecting to an empty board schedules allReady', () => {
    let s = scoreboard(2);
    s = step(s.room, ready(1), S);
    s = step(s.room, drop(2), S + 100); // P1 is the only one connected, and ready
    const opening = s;
    s = step(s.room, drop(1), S + 200);
    const back1 = step(s.room, back(1), S + 300);
    expect(scheduled(back1.effects, 'allReady').at).toBe(S + 300 + ALL_READY_MS);
    // The earlier allReady is superseded: only the newest one opens the round.
    expect(fire(back1.room, opening.effects, 'allReady').room.phase).toBe('SCOREBOARD');
    expect(fire(back1.room, back1.effects, 'allReady').room.phase).toBe('INTRO');
  });

  it('with no player connected the board holds', () => {
    let s = scoreboard(2);
    s = step(s.room, drop(1), S);
    s = step(s.room, drop(2), S + 100);
    expect(schedules(s.effects, 'allReady')).toEqual([]);
  });

  it('vip:next still opens the next round at once, whoever is not ready', () => {
    const s = step(scoreboard().room, ready(2), S);
    const n = step(s.room, { type: 'vip:next', by: idOf(1) }, S + 100);
    expect(n.room.phase).toBe('INTRO');
    expect(n.room.game!.current!.number).toBe(2);
  });

  it('a pause holds a pending allReady, and the resume restarts it', () => {
    let s = scoreboard(2);
    s = step(s.room, ready(1), S);
    const all = step(s.room, ready(2), S + 100);
    const p = step(all.room, { type: 'vip:pause', by: idOf(1) }, S + 500);
    expect(p.room.paused!.remainingMs).toEqual({ allReady: ALL_READY_MS - 400 });
    expect(fire(p.room, all.effects, 'allReady').room.phase).toBe('SCOREBOARD'); // stale epoch
    const r = step(p.room, { type: 'vip:resume', by: idOf(1) }, S + 10_000);
    const go = fire(r.room, r.effects, 'resumeGo');
    expect(scheduled(go.effects, 'allReady').at).toBe(
      S + 10_000 + RESUME_COUNTDOWN_MS + ALL_READY_MS - 400,
    );
    expect(fire(go.room, go.effects, 'allReady').room.phase).toBe('INTRO');
  });

  it('readyIds start empty on every scoreboard', () => {
    let s = scoreboard(2);
    s = step(s.room, ready(1), S);
    s = step(s.room, ready(2), S + 100);
    s = fire(s.room, s.effects, 'allReady');
    s = fire(s.room, s.effects, 'introDone');
    s = step(s.room, lockIn(1), S + 5000);
    s = step(s.room, lockIn(2), S + 5100);
    s = fire(s.room, s.effects, 'allLocked');
    s = endReveal(s);
    expect(s.room.phase).toBe('SCOREBOARD');
    expect(s.room.game!.readyIds).toEqual([]);
  });

  it('the last round still goes REVEAL → FINAL', () => {
    let s = scoreboard(2, { rounds: 5 });
    for (let r = 2; r <= 5; r++) {
      s = step(s.room, ready(1), S + r * 100_000);
      s = step(s.room, ready(2), S + r * 100_000 + 1);
      s = fire(s.room, s.effects, 'allReady');
      s = fire(s.room, s.effects, 'introDone');
      s = fire(s.room, s.effects, 'guessUp');
      s = endReveal(s);
    }
    expect(s.room.phase).toBe('FINAL');
    expect(s.room.game!.played).toHaveLength(5);
    expect(s.effects).toEqual([]);
  });
});
