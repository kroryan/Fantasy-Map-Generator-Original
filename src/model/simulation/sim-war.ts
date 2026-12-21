// Wars of the simulation: declaration, fronts that move cell by cell, battles, landings and peace
import { CASUS_BELLI, type CasusBelli } from "@/data/simulation";
import { Burgs } from "@/model/political/burgs-generator";
import { Military } from "@/model/political/military-generator";
import { States } from "@/model/political/states-generator";
import { Events } from "@/model/story/events";
import { getAdjective } from "@/utils/language-utils";
import { P, rand } from "@/utils/probability-utils";
import {
  alliesOf,
  atWar,
  chronicle,
  effect,
  living,
  nationOf,
  record,
  sim,
  strength,
  type TickChanges,
  today,
  vassalsOf,
  type War
} from "./sim-world";

const MIN_MONTHS = 6;
const MAX_MONTHS = 180;
const TRUCE_MONTHS = 60;

type Side = "attackers" | "defenders";

/** Where each state's armies fight this month: cells they can take; not saved */
export const frontLines = new Map<number, [number, number][]>();

/** Battles of the last months, for the map to flash them; not saved */
export const lastBattles: { x: number; y: number; m: number; winner: number }[] = [];
const other = (side: Side): Side => (side === "attackers" ? "defenders" : "attackers");

export const control = (cell: number): number => sim().occupation[cell] ?? pack.cells.state[cell];
const stateName = (id: number): string => pack.states[id]?.name ?? "?";

export function declareWar(attacker: number, defender: number, cb: CasusBelli, changes: TickChanges): War | null {
  if (!living(attacker) || !living(defender) || attacker === defender || atWar(attacker, defender)) return null;
  const { name: kind } = CASUS_BELLI[cb];
  const name =
    cb === "rebellion" || cb === "succession" || cb === "independence"
      ? `${stateName(defender)} ${kind}`
      : `${stateName(attacker)}-${getAdjective(stateName(defender))} ${kind}`;
  const event = Events.add({
    type: "war",
    name,
    start: today(),
    attackers: [attacker],
    defenders: [defender],
    tags: ["war", cb]
  });
  const state = sim();
  const war: War = {
    i: state.nextWar++,
    event,
    name,
    cb,
    attackers: [attacker],
    defenders: [defender],
    start: state.month,
    score: 0,
    battles: [0, 0],
    losses: [0, 0]
  };
  state.wars.push(war);
  States.setRelation(attacker, defender, "Enemy");
  record(changes, declaration(attacker, defender, cb), "war", [attacker, defender], true);
  callAllies(war, changes);
  return war;
}

function declaration(attacker: number, defender: number, cb: CasusBelli): string {
  const [a, d] = [stateName(attacker), stateName(defender)];
  if (cb === "rebellion") return `${a} sends its armies to crush the rebels of ${d}`;
  if (cb === "succession") return `${a} marches on ${d} to seize the throne`;
  if (cb === "independence") return `${a} takes up arms for its independence from ${d}`;
  return `${a} declares war on ${d}: ${CASUS_BELLI[cb].name}`;
}

function join(war: War, stateId: number, side: Side, changes: TickChanges): void {
  if (!living(stateId) || war.attackers.includes(stateId) || war.defenders.includes(stateId)) return;
  const enemies = war[other(side)];
  if (enemies.some(enemy => pack.states[stateId].diplomacy?.[enemy] === "Ally")) return; // torn between friends
  war[side].push(stateId);
  Events.update(war.event, side === "attackers" ? { attackers: war.attackers } : { defenders: war.defenders });
  for (const enemy of enemies) if (living(enemy)) States.setRelation(stateId, enemy, "Enemy");
  record(changes, `${stateName(stateId)} joins the ${war.name}`, "war", [stateId, war[side][0]]);
}

function callAllies(war: War, changes: TickChanges): void {
  const [attacker, defender] = [war.attackers[0], war.defenders[0]];
  for (const vassal of vassalsOf(defender)) join(war, vassal, "defenders", changes);
  for (const ally of alliesOf(defender)) if (P(0.75)) join(war, ally, "defenders", changes);
  for (const vassal of vassalsOf(attacker)) if (P(0.7)) join(war, vassal, "attackers", changes);
  for (const ally of alliesOf(attacker))
    if ((nationOf(ally)?.opinion[defender] ?? 0) < 0 && P(0.5)) join(war, ally, "attackers", changes);
  if (war.cb !== "rebellion" && war.cb !== "independence") return;
  for (const rival of pack.states[attacker].neighbors ?? []) // the oppressor's rivals back the rebels
    if (rival !== defender && (nationOf(rival)?.opinion[attacker] ?? 0) < -30 && P(0.35))
      join(war, rival, "defenders", changes);
}

/** A month of every war */
export function warTick(changes: TickChanges): void {
  frontLines.clear();
  for (const war of [...sim().wars]) {
    war.attackers = war.attackers.filter(living);
    war.defenders = war.defenders.filter(living);
    if (!war.attackers.length || !war.defenders.length) {
      endWar(war, war.attackers.length ? "attackers" : war.defenders.length ? "defenders" : null, changes);
      continue;
    }
    fight(war, changes);
    const verdict = judge(war);
    if (verdict !== undefined) endWar(war, verdict, changes);
  }
}

/** Fronts move, armies meet */
function fight(war: War, changes: TickChanges): void {
  const { cells } = pack;
  const sides = { attackers: new Set(war.attackers), defenders: new Set(war.defenders) };
  const power = { attackers: sideStrength(war.attackers), defenders: sideStrength(war.defenders) };
  const total = power.attackers + power.defenders || 1;

  const fronts: Record<Side, number[]> = { attackers: [], defenders: [] };
  const landCells = new Set<number>();
  for (const cell of cells.i) {
    if (cells.h[cell] < 20) continue;
    const holder = control(cell);
    const side: Side | null = sides.attackers.has(holder)
      ? "attackers"
      : sides.defenders.has(holder)
        ? "defenders"
        : null;
    if (!side) continue;
    landCells.add(cell);
    const enemy = sides[other(side)];
    if (cells.c[cell].some(n => cells.h[n] >= 20 && enemy.has(control(n)))) fronts[other(side)].push(cell);
  }

  for (const side of ["attackers", "defenders"] as Side[]) {
    const points = fronts[side]
      .filter((_, n) => n % Math.max(1, Math.floor(fronts[side].length / 24)) === 0)
      .map(cell => cells.p[cell]);
    for (const id of war[side]) frontLines.set(id, [...(frontLines.get(id) ?? []), ...points]);
  }

  let battleWinner: Side | null = null;
  if (fronts.attackers.length && fronts.defenders.length && P(0.55))
    battleWinner = battle(war, fronts.attackers, power, changes);

  for (const side of ["attackers", "defenders"] as Side[]) {
    if (!fronts[side].length && side === "attackers" && P(0.25)) land(war, sides.attackers, changes);
    const front = fronts[side];
    if (!front.length) continue;
    const share = power[side] / total;
    const pace = Math.max(1, Math.round(Math.sqrt(landCells.size) / 6));
    const guerrilla = side === "attackers" && war.cb === "rebellion" ? 0.45 : 1; // rebels know their land
    let captures = Math.round(pace * 2 * share * guerrilla * (0.5 + Math.random()) * (battleWinner === side ? 1.6 : 1));
    const targets = targetCapitals(war[other(side)]);
    front.sort((a, b) => nearest(a, targets) - nearest(b, targets));
    for (let n = 0; n < front.length && captures > 0; n++) {
      const cell = front[rand(0, Math.min(front.length - 1, n + 3))];
      if (cells.h[cell] > 60 && P(0.5)) continue; // mountains hold
      const taker = cells.c[cell].map(control).find(holder => sides[side].has(holder));
      if (!taker) continue;
      occupy(cell, taker);
      captures--;
      changes.occupation = true;
    }
  }
  checkCapitals(war, changes);
  scoreWar(war);
  const months = sim().month - war.start;
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = nationOf(id);
    if (nation) nation.weariness = Math.min(100, nation.weariness + 0.6 + (months > 60 ? 0.6 : 0));
  }
}

function occupy(cell: number, taker: number): void {
  if (pack.cells.state[cell] === taker) delete sim().occupation[cell];
  else sim().occupation[cell] = taker;
}

const sideStrength = (ids: number[]): number => ids.reduce((sum, id) => sum + strength(id), 0);

function targetCapitals(ids: number[]): [number, number][] {
  return ids.flatMap(id => {
    const burg = pack.burgs[pack.states[id]?.capital ?? 0];
    return burg?.i ? [[burg.x, burg.y] as [number, number]] : [];
  });
}

function nearest(cell: number, targets: [number, number][]): number {
  const [x, y] = pack.cells.p[cell];
  let best = Infinity;
  for (const [tx, ty] of targets) best = Math.min(best, (tx - x) ** 2 + (ty - y) ** 2);
  return best;
}

/** Armies meet on the front: casualties, a chronicle entry and momentum for the winner */
function battle(war: War, front: number[], power: Record<Side, number>, changes: TickChanges): Side {
  const cell = front[rand(0, front.length - 1)];
  const defenderBonus = pack.cells.h[cell] > 50 ? 1.25 : 1;
  const a = power.attackers ** 1.2;
  const d = (power.defenders * defenderBonus) ** 1.2;
  const winner: Side = Math.random() < a / (a + d || 1) ? "attackers" : "defenders";
  const loser = other(winner);
  const engaged = { attackers: rand(15, 45) / 100, defenders: rand(15, 45) / 100 };
  const lossRate = { [winner]: rand(3, 9) / 100, [loser]: rand(10, 25) / 100 } as Record<Side, number>;
  let fallen = 0;
  for (const side of ["attackers", "defenders"] as Side[]) {
    let lost = 0;
    for (const id of war[side]) {
      const nation = nationOf(id);
      if (!nation) continue;
      const loss = nation.army * engaged[side] * lossRate[side];
      nation.army = Math.max(0, nation.army - loss);
      lost += loss;
    }
    war.losses[side === "attackers" ? 0 : 1] += lost;
    fallen += lost;
  }
  war.battles[winner === "attackers" ? 0 : 1]++;
  war.score += winner === "attackers" ? rand(3, 7) : -rand(3, 7);
  changes.military = true;

  const place = placeName(cell);
  const name = `Battle of ${place}`;
  const [x, y] = pack.cells.p[cell];
  const troops = Military.getTroops(fallen);
  if (fallen > 0.5)
    Events.add({
      type: "battle",
      name,
      start: today(),
      end: today(),
      parent: war.event,
      cell,
      x,
      y,
      attackers: [...war.attackers],
      defenders: [...war.defenders],
      winner,
      status: winner === "attackers" ? ["victory", "defeat"] : ["defeat", "victory"],
      tags: ["battle"]
    });
  const victor = stateName(war[winner][0]);
  record(
    changes,
    `${name}: ${victor} wins (${troops.toLocaleString()} fallen)`,
    "battle",
    [war.attackers[0], war.defenders[0]],
    troops > 20000
  );
  lastBattles.push({ x, y, m: sim().month, winner: war[winner][0] });
  return winner;
}

/** Where a battle is fought: the burg on the cell, the province or the state */
function placeName(cell: number): string {
  const { cells, burgs, provinces } = pack;
  const burg = cells.burg[cell];
  if (burg) return burgs[burg].name ?? "";
  for (const n of cells.c[cell]) if (cells.burg[n]) return burgs[cells.burg[n]].name ?? "";
  const province = provinces[cells.province[cell]];
  return province?.name ?? stateName(cells.state[cell]);
}

/** With no land front, ships carry an army to the enemy shore */
function land(war: War, attackers: Set<number>, changes: TickChanges): void {
  const { cells } = pack;
  const ports = [...attackers].some(id =>
    pack.burgs.some(burg => burg?.i && !burg.removed && burg.state === id && burg.port)
  );
  if (!ports) return;
  const shore = war.defenders.flatMap(id =>
    Array.from(cells.i).filter(cell => cells.state[cell] === id && cells.t[cell] === 1 && control(cell) === id)
  );
  if (!shore.length) return;
  const targets = targetCapitals(war.defenders);
  shore.sort((a, b) => nearest(a, targets) - nearest(b, targets));
  const cell = shore[rand(0, Math.min(shore.length - 1, 8))];
  occupy(cell, war.attackers[0]);
  changes.occupation = true;
  record(changes, `${stateName(war.attackers[0])} lands an army near ${placeName(cell)}`, "war", [
    war.attackers[0],
    pack.cells.state[cell]
  ]);
}

function checkCapitals(war: War, changes: TickChanges): void {
  for (const id of [...war.attackers, ...war.defenders]) {
    const state = pack.states[id];
    const cell = pack.burgs[state.capital]?.cell;
    if (cell === undefined) continue;
    const occupier = sim().occupation[cell];
    if (!occupier) continue;
    const nation = nationOf(id);
    if (nation && !nation.capitalLost) {
      nation.capitalLost = true;
      nation.stability = Math.max(0, nation.stability - 20);
      record(
        changes,
        `${stateName(occupier)} captures ${pack.burgs[state.capital].name}, the capital of ${state.name}`,
        "war",
        [occupier, id],
        true
      );
    }
  }
}

/** Share of a side's land the other holds, the capital counting a fifth */
function occupiedShare(ids: number[]): number {
  const { cells } = pack;
  const occupation = sim().occupation;
  let owned = 0;
  let lost = 0;
  const set = new Set(ids);
  for (const cell of cells.i) {
    if (!set.has(cells.state[cell]) || cells.h[cell] < 20) continue;
    owned++;
    if (occupation[cell]) lost++;
  }
  const capitalsLost = ids.filter(id => occupation[pack.burgs[pack.states[id].capital]?.cell ?? -1]).length;
  return owned ? (lost / owned) * 0.8 + (capitalsLost / ids.length) * 0.2 : 1;
}

function scoreWar(war: War): void {
  war.score *= 0.97; // battles fade
  war.score = Math.max(-40, Math.min(40, war.score));
}

/** The side that has won, null for a peace of exhaustion; undefined while it goes on */
function judge(war: War): Side | null | undefined {
  const months = sim().month - war.start;
  if (months < MIN_MONTHS) return undefined;
  const total = (occupiedShare(war.defenders) - occupiedShare(war.attackers)) * 120 + war.score;
  const goal = CASUS_BELLI[war.cb].goal;
  const needed = goal === "annex" ? 70 : goal === "vassalize" ? 55 : 35;
  if (total >= needed) return "attackers";
  if (total <= -35 || (goal === "annex" && months > 36 && total < 10)) return "defenders";
  const [leadA, leadD] = [nationOf(war.attackers[0]), nationOf(war.defenders[0])];
  const tired = Math.max(leadA?.weariness ?? 0, leadD?.weariness ?? 0);
  if (months > 24 && tired > 85 && P(0.15)) return total > 10 ? "attackers" : total < -10 ? "defenders" : null;
  if (months > MAX_MONTHS) return null;
  return undefined;
}

export function endWar(war: War, winner: Side | null, changes: TickChanges): void {
  const state = sim();
  state.wars = state.wars.filter(other => other !== war);
  const goal = CASUS_BELLI[war.cb].goal;
  const loser = winner && other(winner);
  const winners = winner ? war[winner].filter(living) : [];
  const losers = loser ? war[loser].filter(living) : [];

  // occupations of the loser's land stay with the winner; the rest go home
  const gains = new Map<number, number[]>();
  const occupation = state.occupation;
  const involved = new Set([...war.attackers, ...war.defenders]);
  for (const key of Object.keys(occupation)) {
    const cell = Number(key);
    const occupier = occupation[cell];
    const owner = pack.cells.state[cell];
    if (!involved.has(occupier) || !involved.has(owner)) continue;
    if (atWarElsewhere(war, occupier, owner)) continue;
    delete occupation[cell];
    if (
      winner &&
      winners.includes(occupier) &&
      losers.includes(owner) &&
      goal !== "vassalize" &&
      goal !== "independence"
    )
      gains.set(occupier, [...(gains.get(occupier) ?? []), cell]);
  }

  let outcome = "white peace";
  const leader = winners[0];
  const beaten = losers[0];
  if (winner === "attackers" && goal === "annex" && living(beaten) && living(leader)) {
    annex(leader, beaten, changes);
    outcome = `${stateName(leader)} annexes ${stateName(beaten)}`;
  } else if (winner === "attackers" && goal === "vassalize" && living(beaten) && living(leader)) {
    States.setRelation(beaten, leader, "Vassal");
    outcome = `${stateName(beaten)} becomes a vassal of ${stateName(leader)}`;
  } else if (winner) {
    let ceded = 0;
    for (const [taker, cellIds] of gains) ceded += cede(taker, cellIds, changes);
    const reparations = losers.reduce((sum, id) => sum + Math.max(0, (nationOf(id)?.treasury ?? 0) * 0.3), 0);
    for (const id of losers) {
      const nation = nationOf(id);
      if (nation) nation.treasury -= Math.max(0, nation.treasury * 0.3);
    }
    const winnerNation = nationOf(leader);
    if (winnerNation) winnerNation.treasury += reparations;
    outcome = ceded ? `${stateName(leader)} wins and takes land` : `${stateName(leader)} wins`;
  }

  for (const a of war.attackers)
    for (const d of war.defenders) {
      if (!living(a) || !living(d)) continue;
      if (relationOf(a, d) === "Enemy") States.setRelation(a, d, "Suspicion");
      const [na, nd] = [nationOf(a), nationOf(d)];
      if (na) na.truces[d] = state.month + TRUCE_MONTHS;
      if (nd) nd.truces[a] = state.month + TRUCE_MONTHS;
      if (na) na.opinion[d] = Math.min(na.opinion[d] ?? 0, -40);
      if (nd) nd.opinion[a] = Math.min(nd.opinion[a] ?? 0, -40);
    }
  if (Events.get(war.event)) Events.update(war.event, { end: today() });
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = nationOf(id);
    if (nation) nation.capitalLost = false;
  }
  changes.occupation = true;
  changes.military = true;
  const sides = [war.attackers[0], war.defenders[0]].filter(id => id !== undefined);
  record(changes, `Peace ends the ${war.name}: ${outcome}`, "peace", sides, true);
  chronicle(`Peace ending the ${war.name}: ${outcome}`, [...war.attackers, ...war.defenders].filter(living), "peace");
}

const relationOf = (a: number, b: number) => pack.states[a]?.diplomacy?.[b];

/** Another war still sets the two against each other */
function atWarElsewhere(war: War, a: number, b: number): boolean {
  return sim().wars.some(
    other =>
      other !== war &&
      ((other.attackers.includes(a) && other.defenders.includes(b)) ||
        (other.attackers.includes(b) && other.defenders.includes(a)))
  );
}

/** Hand cells over; a capital among them first moves, or the state is annexed when nothing worth a capital is left */
export function cede(taker: number, cellIds: number[], changes: TickChanges): number {
  const { cells, burgs } = pack;
  const byOwner = new Map<number, number[]>();
  for (const cell of cellIds) byOwner.set(cells.state[cell], [...(byOwner.get(cells.state[cell]) ?? []), cell]);
  let ceded = 0;
  for (const [owner, lost] of byOwner) {
    if (!living(owner) || !living(taker) || owner === taker) continue;
    const ownerState = pack.states[owner];
    const lostSet = new Set(lost);
    const capitalCell = burgs[ownerState.capital]?.cell ?? ownerState.center;
    if (lostSet.has(capitalCell) || lostSet.has(ownerState.center)) {
      const kept = burgs.filter(burg => burg?.i && !burg.removed && burg.state === owner && !lostSet.has(burg.cell));
      if (!kept.length) {
        annex(taker, owner, changes);
        ceded += lost.length;
        continue;
      }
      const seat = kept.reduce((best, burg) => ((burg.population ?? 0) > (best.population ?? 0) ? burg : best));
      Burgs.placeCapital(seat.i);
      record(changes, `${ownerState.name} moves its court to ${seat.name}`, "state", [owner]);
    }
    const centers = new Set(pack.states.filter(state => state.i && !state.removed).map(state => state.center));
    const movable = lost.filter(cell => !centers.has(cell));
    if (!movable.length) continue;
    States.setCells(taker, movable);
    ceded += movable.length;
    changes.territory = true;
  }
  return ceded;
}

export function annex(ruler: number, annexed: number, changes: TickChanges): void {
  if (!living(ruler) || !living(annexed) || ruler === annexed) return;
  for (const war of sim().wars) {
    for (const side of ["attackers", "defenders"] as Side[]) {
      if (!war[side].includes(annexed)) continue;
      war[side] = war[side].filter(id => id !== annexed);
    }
  }
  for (const key of Object.keys(sim().occupation)) {
    const cell = Number(key);
    if (sim().occupation[cell] === annexed || pack.cells.state[cell] === annexed) delete sim().occupation[cell];
  }
  const name = stateName(annexed);
  States.merge(ruler, [annexed]);
  delete sim().nations[annexed];
  changes.territory = true;
  changes.military = true;
  record(changes, `${name} is absorbed into ${stateName(ruler)}`, "state", [ruler, annexed], true);
}

/** Pick a war worth fighting for a state, or none */
export function considerWar(attacker: number, candidates: number[], changes: TickChanges): void {
  const nation = nationOf(attacker);
  if (!nation) return;
  const own = strength(attacker) + alliesOf(attacker).reduce((sum, id) => sum + strength(id) * 0.4, 0);
  let best: { target: number; value: number; cb: CasusBelli } | null = null;
  for (const target of candidates) {
    const relation = relationOf(attacker, target);
    if (!living(target) || relation === "Ally" || relation === "Vassal" || relation === "Suzerain") continue;
    if ((nation.truces[target] ?? 0) > sim().month) continue;
    const theirs =
      strength(target) +
      alliesOf(target).reduce((sum, id) => sum + strength(id) * 0.7, 0) +
      vassalsOf(target).reduce((sum, id) => sum + strength(id), 0);
    const ratio = own / (theirs || 0.01);
    if (ratio < 1.1) continue;
    const opinion = nation.opinion[target] ?? 0;
    const cb = chooseCasusBelli(attacker, target, ratio);
    const value = Math.min(ratio, 4) * (1 - opinion / 100) * (cb === "conquest" ? 1 : 1.3);
    if (!best || value > best.value) best = { target, value, cb };
  }
  if (best && best.value > 1.6) declareWar(attacker, best.target, best.cb, changes);
}

function chooseCasusBelli(attacker: number, target: number, ratio: number): CasusBelli {
  const { cells } = pack;
  const culture = pack.states[attacker].culture;
  const nation = nationOf(attacker)!;
  if (ratio > 4 && (pack.states[target].cells ?? 0) < (pack.states[attacker].cells ?? 0) / 4 && P(0.4))
    return "annexation";
  if (ratio > 2.5 && P(0.35)) return "subjugation";
  let kin = 0;
  let foreignFaith = false;
  for (const cell of cells.i) {
    if (cells.state[cell] !== target) continue;
    if (cells.culture[cell] === culture) kin++;
    if (cells.religion[cell] && cells.religion[cell] !== nation.religion) foreignFaith = true;
  }
  if (kin > 3) return "unification";
  if (foreignFaith && effect(nation, "zeal") > 0.2) return "holy";
  if ((nation.opinion[target] ?? 0) < -60) return "grudge";
  return "conquest";
}
