// Wars of the simulation: declaration, fronts that move cell by cell, sieges, battles, fleets, landings and peace
import { CASUS_BELLI, type CasusBelli, CIVIL_WARS, type WarGoal } from "@/data/simulation";
import { Burgs } from "@/model/political/burgs-generator";
import { Military } from "@/model/political/military-generator";
import { STATE_FORMS, States } from "@/model/political/states-generator";
import { Events } from "@/model/story/events";
import { getAdjective } from "@/utils/language-utils";
import { P, ra, rand } from "@/utils/probability-utils";
import { die, dismissGeneral, generalOf, houseFate, reignOf, setRuler } from "./sim-people";
import { archive } from "./sim-politics";
import {
  alive,
  allianceOf,
  alliesOf,
  attributes,
  atWar,
  chronicle,
  effect,
  houseLog,
  houseOf,
  housesOf,
  living,
  membersOf,
  type Nation,
  nationOf,
  type Person,
  person,
  record,
  relation,
  rulerOf,
  sim,
  stateName,
  strength,
  type TickChanges,
  today,
  vassalsOf,
  type War
} from "./sim-world";

const MIN_MONTHS = 6;
const TRUCE_MONTHS = 60;
const WALLS = 2; // months a walled town holds out
const CITADEL = 2; // more for a citadel

type Side = "attackers" | "defenders";

/** Where each state's armies fight this month: cells they can take; not saved */
export const frontLines = new Map<number, [number, number][]>();

/** Battles of the last months, for the map to flash them; not saved */
export const lastBattles: { x: number; y: number; m: number; winner: number; naval?: boolean }[] = [];
const other = (side: Side): Side => (side === "attackers" ? "defenders" : "attackers");
const goalOf = (war: War): WarGoal => CASUS_BELLI[war.cb].goal;
const isCivil = (war: War): boolean => CIVIL_WARS.includes(war.cb);

export const control = (cell: number): number => sim().occupation[cell] ?? pack.cells.state[cell];

export function declareWar(attacker: number, defender: number, cb: CasusBelli, changes: TickChanges): War | null {
  if (!living(attacker) || !living(defender) || attacker === defender || atWar(attacker, defender)) return null;
  const { name: kind } = CASUS_BELLI[cb];
  const civil = CIVIL_WARS.includes(cb) || ["rebellion", "family", "restoration", "independence"].includes(cb);
  const name = civil
    ? `${stateName(cb === "rebellion" || cb === "family" ? defender : attacker)} ${kind}`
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
  const [a, d] = [nationOf(attacker), nationOf(defender)];
  if (a) a.last.war = state.month;
  if (d) d.last.passive = state.month;
  record(changes, declaration(attacker, defender, cb), "war", [attacker, defender], true);
  callAllies(war, changes);
  return war;
}

function declaration(attacker: number, defender: number, cb: CasusBelli): string {
  const [a, d] = [stateName(attacker), stateName(defender)];
  if (cb === "rebellion" || cb === "family") return `${a} sends its armies to crush the rebels of ${d}`;
  if (cb === "succession") return `${a} marches on ${d} to seize the throne`;
  if (cb === "overthrow") return `The rebels of ${a} march on ${d} to overthrow its ruler`;
  if (cb === "reform") return `The revolutionaries of ${a} march on ${d}`;
  if (cb === "independence" || cb === "secession") return `${a} takes up arms for its independence from ${d}`;
  if (cb === "restoration") return `${a} fights to free itself from ${d}`;
  if (cb === "claim") return `${a} presses its claim to the throne of ${d}`;
  if (cb === "liberation") return `${a} declares war on ${d} to free its subjects`;
  return `${a} declares war on ${d}: ${CASUS_BELLI[cb].name}`;
}

function join(war: War, stateId: number, side: Side, changes: TickChanges): void {
  if (!living(stateId) || war.attackers.includes(stateId) || war.defenders.includes(stateId)) return;
  const enemies = war[other(side)];
  if (enemies.some(enemy => relation(stateId, enemy) === "Ally")) return; // torn between friends
  war[side].push(stateId);
  Events.update(war.event, side === "attackers" ? { attackers: war.attackers } : { defenders: war.defenders });
  for (const enemy of enemies) if (living(enemy)) States.setRelation(stateId, enemy, "Enemy");
  const nation = nationOf(stateId);
  if (nation) nation.last.passive = sim().month;
  record(changes, `${stateName(stateId)} joins the ${war.name}`, "war", [stateId, war[side][0]]);
}

function callAllies(war: War, changes: TickChanges): void {
  const [attacker, defender] = [war.attackers[0], war.defenders[0]];
  if (isCivil(war)) {
    for (const rival of pack.states[defender].neighbors ?? []) // a realm's enemies back its rebels
      if (rival !== attacker && (nationOf(rival)?.opinion[defender] ?? 0) < -40 && P(0.3))
        join(war, rival, "attackers", changes);
    return;
  }
  for (const vassal of vassalsOf(defender)) join(war, vassal, "defenders", changes);
  for (const ally of alliesOf(defender))
    if (P(allianceOf(defender) ? 0.85 : 0.7)) join(war, ally, "defenders", changes);
  for (const vassal of vassalsOf(attacker)) if (P(0.7)) join(war, vassal, "attackers", changes);
  for (const ally of alliesOf(attacker))
    if ((nationOf(ally)?.opinion[defender] ?? 0) < 0 && P(0.5)) join(war, ally, "attackers", changes);
  if (war.cb !== "rebellion" && war.cb !== "independence" && war.cb !== "family") return;
  const oppressor = war.cb === "independence" ? defender : attacker;
  const rebels = war.cb === "independence" ? "attackers" : "defenders";
  for (const rival of pack.states[oppressor].neighbors ?? []) // the oppressor's rivals back the rebels
    if ((nationOf(rival)?.opinion[oppressor] ?? 0) < -30 && P(0.35) && !war[rebels].includes(rival))
      join(war, rival, rebels, changes);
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
    if (!sim().wars.includes(war)) continue; // a capital's fall ended it
    const verdict = judge(war);
    if (verdict !== undefined) endWar(war, verdict, changes);
  }
  const cutoff = sim().month - 3;
  while (lastBattles.length && lastBattles[0].m < cutoff) lastBattles.shift();
}

/** Fronts move, armies meet, towns are besieged */
function fight(war: War, changes: TickChanges): void {
  const { cells, burgs } = pack;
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

  if (P(0.08)) navalBattle(war, changes);
  let battleWinner: Side | null = null;
  if (fronts.attackers.length && fronts.defenders.length && P(0.55))
    battleWinner = battle(war, fronts.attackers, power, changes);

  for (const side of ["attackers", "defenders"] as Side[]) {
    if (!fronts[side].length && side === "attackers" && P(0.25)) land(war, sides.attackers, changes);
    const front = fronts[side];
    if (!front.length) continue;
    const share = power[side] / total;
    const pace = Math.max(1, Math.round(Math.sqrt(landCells.size) / 6));
    const guerrilla = side === "attackers" && (war.cb === "rebellion" || war.cb === "family") ? 0.45 : 1; // rebels know their land
    let captures = Math.round(pace * 2 * share * guerrilla * (0.5 + Math.random()) * (battleWinner === side ? 1.6 : 1));
    const targets = targetCapitals(war[other(side)]);
    front.sort((a, b) => nearest(a, targets) - nearest(b, targets));
    for (let n = 0; n < front.length && captures > 0; n++) {
      const cell = front[rand(0, Math.min(front.length - 1, n + 3))];
      if (cells.h[cell] > 60 && P(0.5)) continue; // mountains hold
      const owner = cells.state[cell];
      const holder = nationOf(control(cell));
      if (holder && owner === holder.i && P(Math.min(0.6, effect(holder, "defense")))) continue; // defenders of their own land
      const taker = cells.c[cell].map(control).find(id => sides[side].has(id));
      if (!taker) continue;
      captures--;
      const burg = burgs[cells.burg[cell]];
      if (burg?.i && !burg.removed && (burg.walls || burg.citadel) && !besieged(cell, burg, taker)) continue;
      occupy(cell, taker);
      changes.occupation = true;
    }
  }
  checkCapitals(war, changes);
  scoreWar(war);
  const months = sim().month - war.start;
  const inner = isCivil(war) || war.cb === "rebellion" || war.cb === "family" ? 0.5 : 1; // a realm's own wars tire it less
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = nationOf(id);
    if (nation)
      nation.weariness = Math.min(
        100,
        nation.weariness + (0.6 + (months > 60 ? 0.6 : 0)) * attributes(id).weariness * inner
      );
  }
}

/** A month of siege; true once the town falls */
function besieged(cell: number, burg: { walls?: number; citadel?: number; capital?: number }, taker: number): boolean {
  const siege = sim().siege;
  const nation = nationOf(taker);
  siege[cell] = (siege[cell] ?? 0) + 1 + (nation ? effect(nation, "siege") : 0);
  const needed = (burg.walls ? WALLS : 0) + (burg.citadel ? CITADEL : 0) + (burg.capital ? 1 : 0);
  if (siege[cell] < needed) return false;
  delete siege[cell];
  return true;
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

/** How much a side's general adds to its odds */
function command(war: War, side: Side): number {
  const nation = nationOf(war[side][0]);
  const general = nation && generalOf(nation);
  return general ? 1 + general.skills[1] / 40 + Math.min(0.2, general.fame / 50) : 1;
}

/** Armies meet on the front: casualties, a chronicle entry and momentum for the winner */
function battle(war: War, front: number[], power: Record<Side, number>, changes: TickChanges): Side {
  const cell = front[rand(0, front.length - 1)];
  const defenderBonus = pack.cells.h[cell] > 50 ? 1.25 : 1;
  const a = (power.attackers * command(war, "attackers")) ** 1.2;
  const d = (power.defenders * defenderBonus * command(war, "defenders")) ** 1.2;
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
  const winnerNation = nationOf(war[winner][0]);
  const general = winnerNation && generalOf(winnerNation);
  if (general) general.fame++;
  const by = general ? `, led by ${general.name}` : "";
  record(
    changes,
    `${name}: ${victor} wins${by} (${troops.toLocaleString()} fallen)`,
    "battle",
    [war.attackers[0], war.defenders[0]],
    troops > 20000
  );
  const loserNation = nationOf(war[loser][0]);
  const beaten = loserNation && generalOf(loserNation);
  if (loserNation && beaten && P(0.06)) {
    die(beaten);
    dismissGeneral(loserNation);
    record(changes, `${beaten.name}, general of ${stateName(loserNation.i)}, falls at ${place}`, "battle", [
      loserNation.i
    ]);
  }
  lastBattles.push({ x, y, m: sim().month, winner: war[winner][0] });
  return winner;
}

/** Fleets meet: the winner rules the sea and may land armies */
function navalBattle(war: War, changes: TickChanges): void {
  const fleet = (ids: number[]) =>
    ids.reduce((sum, id) => {
      const nation = nationOf(id);
      const ships = (pack.states[id].military ?? [])
        .filter(regiment => regiment.n)
        .reduce((total, regiment) => total + regiment.a, 0);
      return sum + ships * (1 + (nation ? effect(nation, "naval") : 0));
    }, 0);
  const [a, d] = [fleet(war.attackers), fleet(war.defenders)];
  if (!a || !d) {
    if (a || d) war.sea = a ? 1 : -1;
    return;
  }
  const winner: Side = Math.random() < a / (a + d) ? "attackers" : "defenders";
  const turned = war.sea !== (winner === "attackers" ? 1 : -1);
  war.sea = winner === "attackers" ? 1 : -1;
  war.score += winner === "attackers" ? 2 : -2;
  for (const id of war[other(winner)])
    for (const regiment of pack.states[id].military ?? [])
      if (regiment.n) {
        regiment.a *= 0.8;
        for (const unit of Object.keys(regiment.u)) regiment.u[unit] *= 0.8;
      }
  const port = pack.burgs.find(
    burg => burg?.i && !burg.removed && burg.port && war[other(winner)].includes(burg.state ?? 0)
  );
  if (!turned) return;
  const place = port ? `off ${port.name}` : "at sea";
  record(changes, `Naval battle ${place}: the fleet of ${stateName(war[winner][0])} takes the sea`, "battle", [
    war.attackers[0],
    war.defenders[0]
  ]);
  if (port) lastBattles.push({ x: port.x, y: port.y, m: sim().month, winner: war[winner][0], naval: true });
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

/** With no land front and the sea in hand, ships carry an army to the enemy shore */
function land(war: War, attackers: Set<number>, changes: TickChanges): void {
  const { cells } = pack;
  if (war.sea === -1) return;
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

/** A fallen capital shakes the realm: a small one is swallowed, a great one's court flees */
function checkCapitals(war: War, changes: TickChanges): void {
  for (const id of [...war.attackers, ...war.defenders]) {
    const state = pack.states[id];
    const cell = pack.burgs[state.capital]?.cell;
    if (cell === undefined) continue;
    const occupier = sim().occupation[cell];
    const nation = nationOf(id);
    if (!occupier || !nation) continue;
    if (nation.capitalLost === undefined) {
      nation.capitalLost = sim().month;
      nation.stability = Math.max(0, nation.stability - 20);
      record(
        changes,
        `${stateName(occupier)} captures ${pack.burgs[state.capital].name}, the capital of ${state.name}`,
        "war",
        [occupier, id],
        true
      );
      continue;
    }
    if (sim().month - nation.capitalLost !== 1) continue;
    const small = (state.provinces?.length ?? 0) <= 1 || (state.cells ?? 0) < 25;
    const pressure = occupiedShare([id]);
    if (small && living(occupier) && P(0.1 + pressure * 0.25) && !isCivil(war)) {
      record(changes, `${state.name} collapses after the fall of its capital`, "war", [occupier, id], true);
      annex(occupier, id, changes, "conquest");
      if (!war.attackers.filter(living).length || !war.defenders.filter(living).length)
        endWar(war, war.attackers.filter(living).length ? "attackers" : "defenders", changes);
      return;
    }
    const refuge = pack.burgs
      .filter(
        burg =>
          burg?.i && !burg.removed && burg.state === id && !sim().occupation[burg.cell] && burg.i !== state.capital
      )
      .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
    if (refuge) {
      Burgs.placeCapital(refuge.i);
      nation.capitalLost = undefined;
      nation.stability = Math.max(0, nation.stability - 10);
      record(changes, `The court of ${state.name} flees to ${refuge.name}`, "state", [id]);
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
  const capitalsLost = ids.filter(id => occupation[pack.burgs[pack.states[id]?.capital ?? 0]?.cell ?? -1]).length;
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
  const goal = goalOf(war);
  const [leadA, leadD] = [nationOf(war.attackers[0]), nationOf(war.defenders[0])];
  const holdout = (nation: Nation | undefined) => 1 + (nation ? effect(nation, "holdout") : 0);
  const needed =
    (goal === "annex" || goal === "throne"
      ? 70
      : goal === "vassalize" || goal === "reform"
        ? 55
        : goal === "reparations"
          ? 25
          : 35) * holdout(leadD);
  if (total >= needed) return "attackers";
  if (total <= -35 * holdout(leadA) || (goal === "annex" && months > 36 && total < 10)) return "defenders";
  const tired = Math.max(leadA?.weariness ?? 0, leadD?.weariness ?? 0);
  if (months > 24 && tired > 85 && P(0.15)) return total > 10 ? "attackers" : total < -10 ? "defenders" : null;
  const limit = sim().settings.maxWar;
  if (limit && months >= limit) return total > 20 ? "attackers" : total < -20 ? "defenders" : null;
  return undefined;
}

export function endWar(war: War, winner: Side | null, changes: TickChanges, outcomeText?: string): void {
  const state = sim();
  if (!state.wars.includes(war)) return;
  state.wars = state.wars.filter(other => other !== war);
  const goal = goalOf(war);
  const loser = winner && other(winner);
  const winners = winner ? war[winner].filter(living) : [];
  const losers = loser ? war[loser].filter(living) : [];
  const leader = winners[0];
  const beaten = losers[0];
  const civil =
    isCivil(war) || war.cb === "rebellion" || war.cb === "family" || war.cb === "restoration" || war.cb === "secession";
  // rebels who lose are taken back by the realm they left
  const crushed =
    civil &&
    winner &&
    (war.cb === "rebellion" || war.cb === "family" ? winner === "attackers" : winner === "defenders");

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
    delete state.siege[cell];
    if (winner && goal === "cede" && winners.includes(occupier) && losers.includes(owner)) {
      const taker = state.settings.assistAllies ? occupier : leader;
      gains.set(taker, [...(gains.get(taker) ?? []), cell]);
    }
  }

  for (const id of winners) {
    const reign = nationOf(id) && reignOf(nationOf(id)!);
    if (reign) reign.won++;
  }
  for (const id of losers) {
    const reign = nationOf(id) && reignOf(nationOf(id)!);
    if (reign) reign.lost++;
  }

  let outcome = outcomeText ?? "white peace";
  if (!outcomeText && winner && living(leader) && living(beaten)) {
    if (crushed) {
      const [realm, rebels] =
        war.cb === "rebellion" || war.cb === "family" ? [leader, beaten] : [leader, war.attackers[0]];
      const house = houseOf(rulerOf(nationOf(rebels)!));
      outcome = `${stateName(realm)} takes back ${stateName(rebels)}`;
      annex(realm, rebels, changes, "reconquest");
      const realmNation = nationOf(realm);
      if (realmNation) realmNation.stability = Math.min(100, realmNation.stability + 8);
      if (house && realmNation && house.i !== realmNation.house) houseFate(realmNation, house, changes);
    } else outcome = settle(war, goal, winner, leader, beaten, gains, losers, changes);
  }

  for (const a of war.attackers)
    for (const d of war.defenders) {
      if (!living(a) || !living(d)) continue;
      if (relation(a, d) === "Enemy") States.setRelation(a, d, "Suspicion");
      const [na, nd] = [nationOf(a), nationOf(d)];
      if (na) na.truces[d] = state.month + TRUCE_MONTHS;
      if (nd) nd.truces[a] = state.month + TRUCE_MONTHS;
      if (na) na.opinion[d] = Math.min(na.opinion[d] ?? 0, -40);
      if (nd) nd.opinion[a] = Math.min(nd.opinion[a] ?? 0, -40);
    }
  if (Events.get(war.event)) Events.update(war.event, { end: today() });
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = nationOf(id);
    if (!nation) continue;
    nation.capitalLost = undefined;
    if (!sim().wars.some(other => other.attackers.includes(id) || other.defenders.includes(id))) dismissGeneral(nation);
  }
  changes.occupation = true;
  changes.military = true;
  const sides = [war.attackers[0], war.defenders[0]].filter(id => id !== undefined);
  record(changes, `Peace ends the ${war.name}: ${outcome}`, "peace", sides, true);
  chronicle(`Peace ending the ${war.name}: ${outcome}`, [...war.attackers, ...war.defenders].filter(living), "peace");
}

/** What the winner takes, by the goal of the war */
function settle(
  war: War,
  goal: WarGoal,
  winner: Side,
  leader: number,
  beaten: number,
  gains: Map<number, number[]>,
  losers: number[],
  changes: TickChanges
): string {
  const attackersWon = winner === "attackers";
  const lead = stateName(leader);
  if (!attackersWon) {
    if (goal === "independence" && suzerainOf(war.attackers[0]) === leader) {
      reparations(losers, leader, 0.3);
      return `${lead} keeps its hold over ${stateName(war.attackers[0])}`;
    }
    reparations(losers, leader, 0.2);
    return `${lead} holds firm`;
  }
  if (goal === "annex") {
    annex(leader, beaten, changes, "conquest");
    return `${lead} annexes ${stateName(beaten)}`;
  }
  if (goal === "vassalize") {
    makeVassal(beaten, leader);
    return `${stateName(beaten)} becomes a vassal of ${lead}`;
  }
  if (goal === "independence") {
    if (relation(leader, beaten) === "Vassal") States.setRelation(leader, beaten, "Neutral");
    const nation = nationOf(leader);
    if (nation) nation.parent = undefined;
    return `${lead} wins its independence`;
  }
  if (goal === "reparations") {
    reparations(losers, leader, 0.5);
    return `${lead} carries off the spoils`;
  }
  if (goal === "convert") {
    convert(beaten, leader, changes);
    return `${stateName(beaten)} must take up the faith of ${lead}`;
  }
  if (goal === "liberate") {
    for (const vassal of vassalsOf(beaten)) States.setRelation(vassal, beaten, "Neutral");
    return `${lead} frees the vassals of ${stateName(beaten)}`;
  }
  if (goal === "throne") return takeThrone(war, leader, beaten, changes);
  if (goal === "reform") return revolution(war, leader, beaten, changes);
  let ceded = 0;
  for (const [taker, cellIds] of gains) ceded += cede(taker, cellIds, changes);
  reparations(losers, leader, 0.3);
  if (!ceded && P(attributes(leader).vassalize * 0.3) && living(beaten) && !suzerainOf(beaten)) {
    makeVassal(beaten, leader);
    return `${stateName(beaten)} bows to ${lead} as a vassal`;
  }
  return ceded ? `${lead} wins and takes land` : `${lead} wins`;
}

const suzerainOf = (stateId: number): number => {
  const index = pack.states[stateId]?.diplomacy?.indexOf("Vassal") ?? -1;
  return index > 0 && living(index) ? index : 0;
};

function makeVassal(vassal: number, overlord: number): void {
  if (!living(vassal) || !living(overlord)) return;
  States.setRelation(vassal, overlord, "Vassal");
}

function reparations(payers: number[], receiver: number, share: number): void {
  let sum = 0;
  for (const id of payers) {
    const nation = nationOf(id);
    if (!nation) continue;
    const paid = Math.max(0, nation.treasury * share);
    nation.treasury -= paid;
    sum += paid;
  }
  const winner = nationOf(receiver);
  if (winner) winner.treasury += sum;
}

/** The loser's rulers take the winner's faith, and a share of its people follow */
function convert(stateId: number, by: number, changes: TickChanges): void {
  const [loser, winner] = [nationOf(stateId), nationOf(by)];
  if (!loser || !winner?.religion) return;
  loser.religion = winner.religion;
  const { cells } = pack;
  for (const cell of cells.i) if (cells.state[cell] === stateId && P(0.3)) cells.religion[cell] = winner.religion;
  changes.religions = true;
}

/** A claimant's house wins a throne: the rebels' realm is one again, or the claimed realm bows to the claimant's */
function takeThrone(war: War, winnerId: number, loserId: number, changes: TickChanges): string {
  const [winner, loser] = [nationOf(winnerId), nationOf(loserId)];
  if (!winner || !loser) return `${stateName(winnerId)} wins`;
  if (war.cb === "claim") {
    const claimant = claimantOn(winner, loser);
    if (claimant) {
      setRuler(loser, claimant, "deposed", changes);
      makeVassal(loserId, winnerId);
      return `${claimant.name} takes the throne of ${stateName(loserId)} under ${stateName(winnerId)}`;
    }
    makeVassal(loserId, winnerId);
    return `${stateName(loserId)} bows to ${stateName(winnerId)}`;
  }
  const leader = rulerOf(winner);
  annex(loserId, winnerId, changes, "reunion");
  if (alive(leader)) setRuler(loser, leader, "deposed", changes);
  return `${leader?.name ?? "The rebels"} takes the throne of ${stateName(loserId)}`;
}

/** Revolutionaries win: the realm is one again under a new government */
function revolution(war: War, rebels: number, realm: number, changes: TickChanges): string {
  const nation = nationOf(realm);
  const leader = rulerOf(nationOf(rebels)!);
  annex(realm, rebels, changes, "reunion");
  const form = war.form ?? "Republic";
  const names = STATE_FORMS[form as keyof typeof STATE_FORMS] ?? STATE_FORMS.Republic;
  States.setForm(realm, ra(names), form);
  if (nation && alive(leader)) setRuler(nation, leader, "deposed", changes);
  if (nation) nation.lastElection = options.map.lore.calendar.year;
  return `${stateName(realm)} becomes a ${form.toLowerCase()}`;
}

/** A living member of one ruling house born of the other's */
function claimantOn(claimer: Nation, claimed: Nation): Person | undefined {
  return membersOf(claimer.house).find(
    p => p.i !== claimer.ruler && [person(p.mother), person(p.father)].some(parent => parent?.house === claimed.house)
  );
}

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
        annex(taker, owner, changes, "conquest");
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

/** One state takes another whole; the fallen is archived, its nobles serve the new masters */
export function annex(ruler: number, annexed: number, changes: TickChanges, how = "conquest"): void {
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
  const reunion = how === "reunion" || how === "reconquest" || how === "union";
  if (!reunion) archive(annexed, stateName(ruler), how);
  else {
    const lineage = sim().lineage[annexed];
    if (lineage) {
      lineage.died = sim().month;
      lineage.end = how;
    }
  }
  const fallenHouse = nationOf(annexed)?.house;
  for (const house of housesOf(annexed).sort((a, b) => b.influence - a.influence)) {
    const kept = house.i === fallenHouse || housesOf(ruler).length < 9;
    house.state = kept ? ruler : 0;
    if (!kept) {
      house.holdings = [];
      houseLog(house.i, "loss", `House ${house.name} loses its place when ${name} falls`);
    }
    if (house.i === fallenHouse && !reunion) house.opinion = -50;
  }
  const allied = sim().alliances.find(alliance => alliance.members.includes(annexed));
  if (allied) allied.members = allied.members.filter(id => id !== annexed);
  States.merge(ruler, [annexed]);
  delete sim().nations[annexed];
  changes.territory = true;
  changes.military = true;
  if (how !== "reunion")
    record(changes, `${name} is absorbed into ${stateName(ruler)}`, "state", [ruler, annexed], true);
}

/** Pick a war worth fighting for a state, or none */
export function considerWar(attacker: number, candidates: number[], changes: TickChanges): void {
  const nation = nationOf(attacker);
  if (!nation) return;
  const own = strength(attacker) + alliesOf(attacker).reduce((sum, id) => sum + strength(id) * 0.4, 0);
  const bully = effect(nation, "bully") > 0;
  const defiant = effect(nation, "defiant") > 0;
  let best: { target: number; value: number; cb: CasusBelli } | null = null;
  for (const target of candidates) {
    const current = relation(attacker, target);
    if (!living(target) || target === attacker || current === "Ally" || current === "Vassal" || current === "Suzerain")
      continue;
    if ((nation.truces[target] ?? 0) > sim().month) continue;
    const theirs =
      strength(target) +
      alliesOf(target).reduce((sum, id) => sum + strength(id) * 0.7, 0) +
      vassalsOf(target).reduce((sum, id) => sum + strength(id), 0);
    const ratio = own / (theirs || 0.01);
    if (ratio < (defiant ? 0.9 : 1.1)) continue;
    const opinion = nation.opinion[target] ?? 0;
    const cb = chooseCasusBelli(attacker, target, ratio);
    if (!cb) continue;
    const preference = cb === "conquest" ? 1 : cb === "raid" ? 0.9 : 1.3;
    const value = Math.min(ratio, 4) * (1 - opinion / 100) * preference * (bully && ratio > 2 ? 1.4 : 1);
    if (!best || value > best.value) best = { target, value, cb };
  }
  if (best && best.value > 1.6) declareWar(attacker, best.target, best.cb, changes);
}

function chooseCasusBelli(attacker: number, target: number, ratio: number): CasusBelli | null {
  const { cells } = pack;
  const culture = pack.states[attacker].culture;
  const nation = nationOf(attacker)!;
  const them = nationOf(target)!;
  const settings = sim().settings;
  const theirVassals = vassalsOf(target);
  if (claimantOn(nation, them) && (!them.heir || P(0.3))) return "claim";
  if (
    theirVassals.some(id => pack.states[id].culture === culture && (nationOf(id)?.opinion[attacker] ?? 0) > 30) &&
    P(0.4)
  )
    return "liberation";
  if (ratio > 4 && (pack.states[target].cells ?? 0) < (pack.states[attacker].cells ?? 0) / 4 && P(0.4))
    return "annexation";
  if (ratio > 2.5 && settings.vassalWars && !vassalsOf(target).length && P(0.3 + attributes(attacker).vassalize * 0.2))
    return "subjugation";
  let kin = 0;
  let foreignFaith = 0;
  for (const cell of cells.i) {
    if (cells.state[cell] !== target) continue;
    if (cells.culture[cell] === culture) kin++;
    if (cells.religion[cell] && cells.religion[cell] !== nation.religion) foreignFaith++;
  }
  if (kin > 3 && P(0.6 + effect(nation, "unify") * 0.3)) return "unification";
  const zeal = effect(nation, "zeal") + (pack.states[attacker].form === "Theocracy" ? 0.4 : 0);
  if (foreignFaith && them.religion !== nation.religion && zeal > 0.2) return P(0.4) ? "conversion" : "holy";
  if ((nation.opinion[target] ?? 0) < -60) return "grudge";
  if (nation.treasury < population(attacker) && P(0.3)) return "raid";
  return "conquest";
}

const population = (stateId: number): number => (pack.states[stateId]?.rural ?? 0) + (pack.states[stateId]?.urban ?? 0);
