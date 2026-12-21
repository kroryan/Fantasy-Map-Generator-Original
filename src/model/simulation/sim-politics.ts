// Inner life and diplomacy of the simulated states: treasury, armies, rulers, stability, relations, revolts
import { Military } from "@/model/political/military-generator";
import { States } from "@/model/political/states-generator";
import { log } from "@/utils/logger";
import { P, ra, rand } from "@/utils/probability-utils";
import { annex, considerWar, declareWar } from "./sim-war";
import {
  alliesOf,
  atWar,
  chronicle,
  createNation,
  effect,
  living,
  type Nation,
  nationOf,
  nations,
  neighbors,
  newDynasty,
  newRuler,
  population,
  type Ruler,
  record,
  relation,
  rulerName,
  sim,
  strength,
  suzerainOf,
  type TickChanges,
  vassalsOf,
  warsOf,
  year
} from "./sim-world";

const TAX = 0.05; // treasury a population point yields a month
const UPKEEP = 0.9; // treasury an army point costs a month
const name = (id: number): string => pack.states[id]?.name ?? "?";

// economy and armies

export function economyTick(nation: Nation): void {
  const state = pack.states[nation.i];
  const people = population(nation.i);
  const corruption = state.economy?.budget?.corruption ?? 10;
  const trade = nation.trade.filter(living).reduce((sum, id) => sum + Math.min(people, population(id)) * 0.004, 0);
  const income = people * TAX * (1 + effect(nation, "stewardship")) * (1 - corruption / 100) + trade;
  const upkeep = nation.army * UPKEEP;
  nation.income = income - upkeep;
  nation.treasury += nation.income;
  if (nation.treasury > people * 3) nation.treasury *= 0.98; // a full treasury builds and feasts

  const suzerain = suzerainOf(nation.i);
  if (suzerain && income > 0) {
    const tribute = income * 0.1;
    nation.treasury -= tribute;
    const overlord = nationOf(suzerain);
    if (overlord) overlord.treasury += tribute;
  }

  const wars = warsOf(nation.i).length;
  const alert = state.alert ?? 1;
  const target = people * 0.018 * alert * (wars ? 2.2 : 1) * (1 + effect(nation, "aggression") * 0.2);
  if (nation.treasury > 0 && nation.army < target)
    nation.army += Math.min(target - nation.army, people * (wars ? 0.004 : 0.0015));
  else if (nation.treasury < 0 || nation.army > target * 1.3) {
    nation.army *= 0.97;
    if (nation.treasury < 0) nation.stability -= 0.4;
  }
}

/** Regiments follow the army's size, and march to the front in war or home in peace */
export function moveArmies(nation: Nation, fronts: Map<number, [number, number][]>): void {
  const regiments = pack.states[nation.i].military ?? [];
  if (!regiments.length) return;
  if (nation.armyRef > 0 && Math.abs(nation.army / nation.armyRef - 1) > 0.04) {
    const factor = nation.army / nation.armyRef;
    for (const regiment of regiments) {
      regiment.a *= factor;
      for (const unit of Object.keys(regiment.u)) regiment.u[unit] *= factor;
    }
    nation.armyRef = nation.army;
  }
  const step = options.map.graph.width / 60;
  const targets = fronts.get(nation.i);
  for (const regiment of regiments) {
    if (regiment.n) continue;
    let [tx, ty] = [regiment.bx, regiment.by];
    if (targets?.length) {
      let best = Infinity;
      for (const [x, y] of targets) {
        const distance = (x - regiment.x) ** 2 + (y - regiment.y) ** 2;
        if (distance < best) [best, tx, ty] = [distance, x, y];
      }
    }
    const dx = tx - regiment.x;
    const dy = ty - regiment.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) continue;
    const move = Math.min(step, distance);
    regiment.x = Math.round((regiment.x + (dx / distance) * move) * 100) / 100;
    regiment.y = Math.round((regiment.y + (dy / distance) * move) * 100) / 100;
  }
}

// rulers

function age(ruler: Ruler): number {
  return year() - ruler.born;
}

function dies(ruler: Ruler): boolean {
  const lifespan = ruler.traits.reduce(
    (sum, trait) => sum + (trait === "Sickly" ? -15 : trait === "Robust" ? 10 : 0),
    0
  );
  const years = age(ruler) - lifespan;
  return Math.random() < 0.0006 * Math.exp((years - 35) / 11);
}

export function rulersTick(nation: Nation, changes: TickChanges): void {
  const state = pack.states[nation.i];
  if (nation.heir && dies(nation.heir)) nation.heir = null;
  if (!nation.heir && state.form === "Monarchy" && age(nation.ruler) > 20 && P(0.01))
    nation.heir = newRuler(state.culture, nation.ruler.dynasty, 0);

  if (dies(nation.ruler)) succeed(nation, `${rulerName(nation.i, nation.ruler)} dies`, changes);
  else if (state.form === "Republic" && year() - nation.lastElection >= 5 && options.map.lore.calendar.month === 1)
    elect(nation, changes);
  else if (nation.stability < 22 && P(0.004 * sim().settings.rebellions)) coup(nation, changes);
}

function succeed(nation: Nation, reason: string, changes: TickChanges): void {
  const state = pack.states[nation.i];
  const old = nation.ruler;
  if (state.form === "Monarchy" && nation.heir) {
    nation.ruler = { ...nation.heir, since: year() };
    nation.heir = P(0.6) ? newRuler(state.culture, nation.ruler.dynasty, 0) : null;
    record(changes, `${reason}; ${rulerName(nation.i, nation.ruler)} inherits ${state.name}`, "ruler", [nation.i]);
    nation.stability -= 3;
    return;
  }
  if (state.form === "Monarchy" && (state.provinces?.length ?? 0) >= 4 && P(0.45 * sim().settings.rebellions)) {
    if (successionWar(nation, old, changes)) return;
  }
  if (state.form === "Republic" || state.form === "Union") {
    elect(nation, changes, reason);
    return;
  }
  const dynasty = state.form === "Monarchy" ? newDynasty(state.culture) : old.dynasty;
  nation.ruler = newRuler(state.culture, state.form === "Monarchy" ? dynasty : newDynasty(state.culture), rand(25, 55));
  if (state.form === "Monarchy") {
    nation.dynasties.push(dynasty);
    record(
      changes,
      `${reason} without heir; House ${dynasty} takes the throne of ${state.name}`,
      "ruler",
      [nation.i],
      true
    );
    chronicle(`House ${dynasty} takes the throne of ${state.name}`, [nation.i], "dynasty");
  } else record(changes, `${reason}; ${rulerName(nation.i, nation.ruler)} leads ${state.name}`, "ruler", [nation.i]);
  nation.stability -= 8;
}

function elect(nation: Nation, changes: TickChanges, reason?: string): void {
  const state = pack.states[nation.i];
  const keeps = !reason && P(0.35);
  nation.lastElection = year();
  if (keeps) {
    record(changes, `${rulerName(nation.i, nation.ruler)} is re-elected in ${state.name}`, "ruler", [nation.i]);
    return;
  }
  const family = P(0.3) ? ra(nation.dynasties) : newDynasty(state.culture);
  if (!nation.dynasties.includes(family)) nation.dynasties.push(family);
  nation.ruler = newRuler(state.culture, family, rand(35, 65));
  const votes = rand(40, 75);
  const intro = reason ? `${reason}; ` : "";
  record(
    changes,
    `${intro}${nation.ruler.name} of ${family} wins the election in ${state.name} with ${votes}% of the votes`,
    "ruler",
    [nation.i]
  );
}

function coup(nation: Nation, changes: TickChanges): void {
  const state = pack.states[nation.i];
  const fallen = rulerName(nation.i, nation.ruler);
  const dynasty = newDynasty(state.culture);
  nation.ruler = newRuler(state.culture, dynasty, rand(30, 50));
  nation.heir = null;
  nation.dynasties.push(dynasty);
  nation.stability = Math.min(100, nation.stability + 15);
  record(
    changes,
    `Coup in ${state.name}: ${nation.ruler.name} of House ${dynasty} overthrows ${fallen}`,
    "ruler",
    [nation.i],
    true
  );
  chronicle(`Coup in ${state.name}: House ${dynasty} seizes power`, [nation.i], "coup");
}

// stability and corruption

export function stabilityTick(nation: Nation, diversity: number): void {
  const state = pack.states[nation.i];
  const corruption = state.economy?.budget?.corruption ?? 10;
  const reign = Math.min(10, year() - nation.ruler.since);
  const target =
    62 +
    reign -
    corruption * 0.4 -
    nation.weariness * 0.3 -
    diversity * 30 -
    (nation.treasury < 0 ? 12 : 0) +
    effect(nation, "diplomacy") * 0.3;
  nation.stability += (target - nation.stability) * 0.05 + (Math.random() - 0.5) * 2;
  nation.stability = Math.max(0, Math.min(100, nation.stability));
  if (!warsOf(nation.i).length) nation.weariness = Math.max(0, nation.weariness - 1.5);
}

export function corruptionTick(nation: Nation, changes: TickChanges): void {
  const state = pack.states[nation.i];
  if (!state.economy?.budget) return;
  const usual = 8 + Math.min(45, (state.cells ?? 0) / 25) - effect(nation, "reform") * 5; // big realms breed officials
  let corruption = state.economy.budget.corruption;
  corruption += (usual - corruption) * 0.06 + (Math.random() - 0.4) * 2;
  if (corruption > 30 && P(0.08)) {
    const success = Math.random() < 0.45 * (1 + effect(nation, "reform"));
    const before = Math.round(corruption);
    corruption = success ? corruption * 0.55 : corruption + 6;
    const verdict = success ? "succeeds" : "fails";
    record(
      changes,
      `${rulerName(nation.i, nation.ruler)}'s reform ${verdict}: corruption ${before}% → ${Math.round(corruption)}%`,
      "state",
      [nation.i]
    );
    nation.stability += success ? 6 : -8;
  }
  States.setCorruption(nation.i, Math.max(0, Math.min(100, corruption)));
}

// diplomacy

/** Whom a state cares about: its neighbours, partners, allies and those it remembers */
function contacts(nation: Nation): number[] {
  const ids = new Set([
    ...neighbors(nation.i),
    ...nation.trade,
    ...alliesOf(nation.i),
    ...Object.keys(nation.opinion).map(Number)
  ]);
  return [...ids].filter(id => id !== nation.i && living(id));
}

export function diplomacyTick(nation: Nation, changes: TickChanges): void {
  const state = pack.states[nation.i];
  const borders = new Set(neighbors(nation.i));
  for (const other of contacts(nation)) {
    const them = nationOf(other);
    if (!them) continue;
    const otherState = pack.states[other];
    const current = relation(nation.i, other);
    let target = 0;
    if (otherState.culture === state.culture) target += 20;
    target += them.religion === nation.religion ? 15 : -10;
    if (current === "Ally") target += 30;
    if (current === "Vassal" || current === "Suzerain") target += 10;
    if (nation.trade.includes(other)) target += 12;
    if (borders.has(other)) target -= 8;
    if (strength(other) > strength(nation.i) * 2 && borders.has(other)) target -= 12;
    target += effect(them, "diplomacy");
    const opinion = nation.opinion[other] ?? 0;
    nation.opinion[other] = Math.max(
      -100,
      Math.min(100, opinion + (target - opinion) * 0.08 + (Math.random() - 0.5) * 6)
    );
    if (
      !borders.has(other) &&
      !nation.trade.includes(other) &&
      current !== "Ally" &&
      Math.abs(nation.opinion[other]) < 5
    )
      delete nation.opinion[other];
  }
  for (const other of [...borders, ...alliesOf(nation.i)]) settleRelation(nation, other, changes);
  trade(nation, changes);
}

function settleRelation(nation: Nation, other: number, changes: TickChanges): void {
  const them = nationOf(other);
  if (!them || other < nation.i) return; // each pair once
  const current = relation(nation.i, other);
  if (["Enemy", "Vassal", "Suzerain"].includes(current) || atWar(nation.i, other)) return;
  const mutual = Math.min(nation.opinion[other] ?? 0, them.opinion[nation.i] ?? 0);
  if (current === "Ally") {
    if (mutual < 10) {
      States.setRelation(nation.i, other, "Neutral");
      record(changes, `The alliance of ${name(nation.i)} and ${name(other)} breaks`, "diplomacy", [nation.i, other]);
    }
    return;
  }
  if (mutual > 50 && alliesOf(nation.i).length < 3 && alliesOf(other).length < 3 && P(0.15)) {
    States.setRelation(nation.i, other, "Ally");
    record(changes, `${name(nation.i)} and ${name(other)} form an alliance`, "diplomacy", [nation.i, other], true);
    return;
  }
  const next = mutual > 30 ? "Friendly" : mutual < -55 ? "Rival" : mutual < -25 ? "Suspicion" : "Neutral";
  if (next !== current) States.setRelation(nation.i, other, next);
}

function trade(nation: Nation, changes: TickChanges): void {
  nation.trade = nation.trade.filter(id => living(id) && !atWar(nation.i, id) && (nation.opinion[id] ?? 0) > -15);
  if (nation.trade.length >= 4 || !P(0.15)) return;
  const candidates = neighbors(nation.i).filter(id => !nation.trade.includes(id) && (nation.opinion[id] ?? 0) > 15);
  const partner = candidates.find(
    id => (nationOf(id)?.opinion[nation.i] ?? 0) > 15 && (nationOf(id)?.trade.length ?? 4) < 4
  );
  if (!partner) return;
  nation.trade.push(partner);
  nationOf(partner)!.trade.push(nation.i);
  record(changes, `${name(nation.i)} and ${name(partner)} sign a trade agreement`, "trade", [nation.i, partner]);
}

// wars and revolts

export function ambitionsTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  const suzerain = suzerainOf(nation.i);
  if (suzerain) {
    const ratio = strength(nation.i) / (strength(suzerain) || 1);
    if (ratio > 0.7 && (nation.opinion[suzerain] ?? 0) < 0 && P(0.01 * settings.rebellions))
      declareWar(nation.i, suzerain, "independence", changes);
    return;
  }
  if (warsOf(nation.i).length || nation.stability < 30 || nation.treasury < 0) return;
  const appetite = 0.012 * settings.wars * (1 + effect(nation, "aggression")) * (1 - nation.weariness / 100);
  if (!P(appetite)) return;
  considerWar(nation.i, neighbors(nation.i), changes);
}

export function revoltTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  if (nation.stability > 38 || !P(((38 - nation.stability) / 38) * 0.03 * settings.rebellions)) return;
  const provinceIds = restlessProvinces(nation.i);
  if (!provinceIds.length) return;
  const rebel = secede(nation.i, provinceIds, changes);
  if (!rebel) return;
  const reason = pack.states[rebel].culture !== pack.states[nation.i].culture ? " seeking its own nation" : "";
  record(
    changes,
    `${name(rebel)} rises in rebellion against ${name(nation.i)}${reason}`,
    "rebellion",
    [rebel, nation.i],
    true
  );
  chronicle(`${name(rebel)} rebels against ${name(nation.i)}`, [rebel, nation.i], "rebellion");
  nation.stability += 10; // the restless have left
  declareWar(nation.i, rebel, "rebellion", changes);
}

/** The province most eager to leave and its like-minded neighbours */
function restlessProvinces(stateId: number): number[] {
  const { cells, provinces, burgs } = pack;
  const state = pack.states[stateId];
  const nation = nationOf(stateId)!;
  const capitalProvince = cells.province[burgs[state.capital]?.cell ?? state.center];
  const stats = new Map<number, { cells: number; foreign: number; heretic: number }>();
  for (const cell of cells.i) {
    if (cells.state[cell] !== stateId || !cells.province[cell]) continue;
    const entry = stats.get(cells.province[cell]) ?? { cells: 0, foreign: 0, heretic: 0 };
    entry.cells++;
    if (cells.culture[cell] !== state.culture) entry.foreign++;
    if (cells.religion[cell] !== nation.religion) entry.heretic++;
    stats.set(cells.province[cell], entry);
  }
  const [cx, cy] = burgs[state.capital] ? [burgs[state.capital].x, burgs[state.capital].y] : cells.p[state.center];
  const width = options.map.graph.width;
  let best: { id: number; score: number } | null = null;
  for (const [id, entry] of stats) {
    const province = provinces[id];
    if (id === capitalProvince || !province?.burg || burgs[province.burg]?.removed || burgs[province.burg]?.capital)
      continue;
    const [x, y] = cells.p[province.center];
    const remote = Math.hypot(x - cx, y - cy) / width;
    const score = (entry.foreign / entry.cells) * 2 + entry.heretic / entry.cells + remote * 3 + Math.random() * 0.5;
    if (!best || score > best.score) best = { id, score };
  }
  if (!best) return [];
  const culture = cells.culture[provinces[best.id].center];
  const group = [best.id];
  if (culture !== state.culture) {
    for (const [id] of stats) {
      if (group.length >= 4 || id === capitalProvince || group.includes(id)) continue;
      if (cells.culture[provinces[id]?.center] === culture && adjacent(id, group)) group.push(id);
    }
  }
  return group;
}

function adjacent(provinceId: number, group: number[]): boolean {
  const { cells } = pack;
  const set = new Set(group);
  for (const cell of cells.i)
    if (cells.province[cell] === provinceId && cells.c[cell].some(n => set.has(cells.province[n]))) return true;
  return false;
}

/** Provinces leave their state as a new one, keeping their provinces; returns its id */
export function secede(parentId: number, provinceIds: number[], changes: TickChanges, dynasty?: string): number {
  const { cells, provinces, burgs } = pack;
  const parent = pack.states[parentId];
  const set = new Set(
    provinceIds.filter(id => provinces[id] && !provinces[id].removed && provinces[id].state === parentId)
  );
  const first = provinces[[...set][0]];
  if (!first) return 0;
  const capital = burgs[first.burg];
  if (!capital?.i || capital.removed || capital.capital || capital.state !== parentId) return 0;
  const stateCells = Array.from(cells.i).filter(
    cell => cells.state[cell] === parentId && set.has(cells.province[cell])
  );
  if (stateCells.some(cell => cell === parent.center)) return 0;
  const provinceOf = new Map(stateCells.map(cell => [cell, cells.province[cell]]));
  const people = population(parentId);

  const stateId = States.found(first.name, capital.i, structuredClone(first.coa), stateCells);
  for (const [cell, province] of provinceOf) cells.province[cell] = province;
  parent.provinces = (parent.provinces ?? []).filter(id => !set.has(id));
  pack.states[stateId].provinces = [...set];
  for (const id of set) provinces[id].state = stateId;
  for (const key of Object.keys(sim().occupation))
    if (provinceOf.has(Number(key))) delete sim().occupation[Number(key)];

  try {
    Military.regenerate([stateId]);
  } catch (error) {
    log.warn("Simulation: no regiments for a new state", error);
  }
  const nation = createNation(stateId, dynasty);
  const share = population(stateId) / (people || 1);
  const parentNation = nationOf(parentId);
  if (parentNation) {
    nation.army = parentNation.army * Math.min(0.6, share * 1.6); // deserters and levies join the cause
    parentNation.army *= 1 - Math.min(0.5, share);
    nation.treasury = Math.max(0, parentNation.treasury * share * 0.5);
    nation.opinion[parentId] = -70;
    parentNation.opinion[stateId] = -70;
  }
  nation.armyRef = (pack.states[stateId].military ?? []).reduce((sum, regiment) => sum + regiment.a, 0);
  sim().nations[stateId] = nation;
  changes.territory = true;
  changes.military = true;
  return stateId;
}

/** A pretender of another house raises a third of the realm, far from the capital */
function successionWar(nation: Nation, old: Ruler, changes: TickChanges): boolean {
  const { cells, provinces, burgs } = pack;
  const state = pack.states[nation.i];
  const capital = burgs[state.capital];
  if (!capital) return false;
  const own = (state.provinces ?? []).filter(id => provinces[id] && !provinces[id].removed && provinces[id].burg);
  const capitalProvince = cells.province[capital.cell];
  const remote = own
    .filter(id => id !== capitalProvince && !burgs[provinces[id].burg].capital)
    .sort((a, b) => distanceTo(provinces[b].center, capital) - distanceTo(provinces[a].center, capital));
  if (!remote.length) return false;
  const group = [remote[0]];
  for (const id of remote.slice(1)) if (group.length < Math.ceil(own.length / 3) && adjacent(id, group)) group.push(id);
  const pretender = newDynasty(state.culture);
  const rival = secede(nation.i, group, changes, pretender);
  if (!rival) return false;
  const heirs = newDynasty(state.culture);
  nation.ruler = newRuler(state.culture, heirs, rand(20, 50));
  nation.dynasties.push(heirs);
  record(
    changes,
    `${rulerName(nation.i, old)} dies without heir: House ${pretender} claims ${state.name} from ${name(rival)}`,
    "rebellion",
    [nation.i, rival],
    true
  );
  chronicle(
    `Succession crisis in ${state.name}: House ${pretender} claims the throne`,
    [nation.i, rival],
    "succession"
  );
  declareWar(rival, nation.i, "succession", changes);
  return true;
}

function distanceTo(cell: number, burg: { x: number; y: number }): number {
  const [x, y] = pack.cells.p[cell];
  return Math.hypot(x - burg.x, y - burg.y);
}

/** Weak states of one culture under a strong neighbour join it in peace */
export function unionTick(nation: Nation, changes: TickChanges): void {
  for (const vassal of vassalsOf(nation.i)) {
    const them = nationOf(vassal);
    if (!them || (them.opinion[nation.i] ?? 0) < 60 || pack.states[vassal].culture !== pack.states[nation.i].culture)
      continue;
    if (!P(0.02)) continue;
    record(changes, `${name(vassal)} joins ${name(nation.i)} in a peaceful union`, "state", [nation.i, vassal], true);
    chronicle(`Union of ${name(vassal)} with ${name(nation.i)}`, [nation.i, vassal], "union");
    annex(nation.i, vassal, changes);
  }
}

/** Unclaimed land next to a state is settled */
export function colonize(changes: TickChanges): void {
  const { cells, burgs } = pack;
  const claims = new Map<number, number>();
  for (const nation of nations()) {
    const rate = (pack.states[nation.i].expansionism ?? 1) * 0.6;
    if (!P(Math.min(0.9, rate))) continue;
    claims.set(nation.i, 0);
  }
  if (!claims.size) return;
  const taken: number[] = [];
  for (const cell of cells.i) {
    if (cells.state[cell] || cells.h[cell] < 20 || !P(0.25)) continue;
    const owner = cells.c[cell].map(n => cells.state[n]).find(id => claims.has(id) && (claims.get(id) ?? 0) < 3);
    if (!owner) continue;
    claims.set(owner, (claims.get(owner) ?? 0) + 1);
    cells.state[cell] = owner;
    const province = cells.c[cell].map(n => (cells.state[n] === owner ? cells.province[n] : 0)).find(Boolean);
    if (province) cells.province[cell] = province;
    if (cells.burg[cell]) burgs[cells.burg[cell]].state = owner;
    taken.push(cell);
  }
  if (!taken.length) return;
  States.findNeighbors();
  changes.territory = true;
}
