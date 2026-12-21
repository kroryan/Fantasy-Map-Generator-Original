// Inner life of the simulated states: treasury, armies, stability, ambitions, revolts, restorations and new states
import { STATE_TRAITS } from "@/data/simulation";
import { Military } from "@/model/political/military-generator";
import { States } from "@/model/political/states-generator";
import { log } from "@/utils/logger";
import { P, ra } from "@/utils/probability-utils";
import { goodsOf, tradeIncome } from "./sim-diplomacy";
import { seatPeople } from "./sim-people";
import { annex, considerWar, declareWar } from "./sim-war";
import {
  attributes,
  atWar,
  chronicle,
  effect,
  enemiesOf,
  type Fallen,
  type House,
  houseLog,
  living,
  type Nation,
  nationOf,
  nations,
  neighbors,
  officeSkill,
  population,
  record,
  sim,
  stateName,
  strength,
  suzerainOf,
  type TickChanges,
  vassalsOf,
  warsOf,
  year
} from "./sim-world";

const TAX = 0.05; // treasury a population point yields a month
const UPKEEP = 0.9; // treasury an army point costs a month
const TRIBUTE = 0.12;

function rollStateTraits(): string[] {
  const names = Object.keys(STATE_TRAITS);
  return [...new Set([ra(names), ...(P(0.4) ? [ra(names)] : [])])];
}

/** A new nation for a state on the map, with its people; a house given rules it */
export function createNation(stateId: number, house?: House, parent?: number, how = "founded"): Nation {
  const state = pack.states[stateId];
  const capitalCell = pack.burgs[state.capital]?.cell ?? state.center;
  const army = (state.military ?? []).reduce((sum, regiment) => sum + regiment.a, 0);
  const people = population(stateId);
  const month = sim().month;
  const nation: Nation = {
    i: stateId,
    founded: year(),
    treasury: people * 2,
    army: army || people * 0.01,
    armyRef: army,
    ruler: 0,
    heir: 0,
    house: 0,
    dynasties: [],
    religion: pack.cells.religion[capitalCell] ?? 0,
    stability: 60 + Math.random() * 20,
    weariness: 0,
    traits: rollStateTraits(),
    opinion: {},
    truces: {},
    trade: [],
    lastElection: year(),
    income: 0,
    offices: {},
    governors: {},
    goods: goodsOf(stateId),
    last: { war: -99, passive: -99, rebellion: month, family: month, civil: month, mobilized: -999 },
    ...(parent ? { parent } : {})
  };
  sim().nations[stateId] = nation;
  seatPeople(nation, house);
  sim().lineage[stateId] = { name: state.name, color: state.color ?? "#888", born: month, parent, how };
  return nation;
}

/** A state ends: its name and lands are kept for those who would restore it */
export function archive(stateId: number, by: string, how: string): void {
  const state = pack.states[stateId];
  const nation = sim().nations[stateId];
  const lineage = sim().lineage[stateId];
  if (lineage) {
    lineage.died = sim().month;
    lineage.end = how;
  }
  if (!state || !nation) return;
  const fallen: Fallen = {
    i: stateId,
    name: state.name,
    fullName: state.fullName,
    color: state.color ?? "#888",
    coa: state.coa ? structuredClone(state.coa) : undefined,
    culture: state.culture,
    form: state.form,
    formName: state.formName,
    house: nation.house,
    provinces: (state.provinces ?? []).filter(id => pack.provinces[id] && !pack.provinces[id].removed),
    fell: sim().month,
    by,
    restored: 0
  };
  sim().fallen.push(fallen);
  if (sim().fallen.length > 120) sim().fallen.shift();
  const house = sim().houses[nation.house];
  if (house) {
    house.state = 0;
    house.holdings = [];
    houseLog(house.i, "loss", `${state.name} falls to ${by}; House ${house.name} loses its throne`);
  }
}

// economy and armies

export function economyTick(nation: Nation): void {
  const state = pack.states[nation.i];
  const people = population(nation.i);
  const polity = attributes(nation.i);
  const corruption = state.economy?.budget?.corruption ?? 10;
  const steward = 1 + officeSkill(nation, "steward", 0) / 100;
  const taxes = people * TAX * polity.tax * (1 + effect(nation, "stewardship")) * steward * (1 - corruption / 100);
  const income = taxes + tradeIncome(nation);
  const upkeep = nation.army * UPKEEP * polity.upkeep;
  nation.income = income - upkeep;
  nation.treasury += nation.income;
  if (nation.treasury > people * 3) nation.treasury *= 0.98; // a full treasury builds and feasts

  const suzerain = suzerainOf(nation.i);
  if (suzerain && income > 0 && sim().settings.vassalRevolts) {
    const tribute = income * TRIBUTE;
    nation.treasury -= tribute;
    const overlord = nationOf(suzerain);
    if (overlord) overlord.treasury += tribute;
  }

  const wars = warsOf(nation.i).length;
  const alert = state.alert ?? 1;
  const cap = suzerain ? 0.6 : 1;
  const target = people * 0.018 * alert * cap * (wars ? 2.2 : 1) * (1 + effect(nation, "aggression") * 0.2);
  if (nation.treasury > 0 && nation.army < target)
    nation.army += Math.min(target - nation.army, people * (wars ? 0.004 : 0.0015) * polity.recruit);
  else if (nation.treasury < 0 || nation.army > target * 1.3) {
    nation.army *= 0.97;
    if (nation.treasury < 0) nation.stability -= 0.4;
  }
}

/** A realm facing a far stronger foe calls up every able hand, once a decade */
export function mobilizationTick(nation: Nation, changes: TickChanges): void {
  if (!warsOf(nation.i).length || sim().month - nation.last.mobilized < 120 || year() - nation.founded < 5) return;
  const will = effect(nation, "mobilization");
  if (will <= -1) return;
  const foes = enemiesOf(nation.i).reduce((sum, id) => sum + strength(id), 0);
  if (foes < strength(nation.i) * 2 || !P(0.15)) return;
  const people = population(nation.i);
  nation.army += people * 0.008 * (1 + will);
  nation.treasury -= people * 0.4;
  nation.stability -= 4;
  nation.last.mobilized = sim().month;
  record(changes, `${stateName(nation.i)} calls an emergency levy against its foes`, "war", [nation.i]);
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

// stability and corruption

export function stabilityTick(nation: Nation, diversity: number): void {
  const state = pack.states[nation.i];
  const corruption = state.economy?.budget?.corruption ?? 10;
  const reign = Math.min(
    10,
    sim().people[nation.ruler] ? year() - (sim().people[nation.ruler].reigns.at(-1)?.from ?? year()) : 0
  );
  const governors = Object.keys(nation.governors).length;
  const target =
    60 +
    reign +
    attributes(nation.i).loyalty +
    effect(nation, "loyalty") +
    governors -
    Math.max(0, (state.provinces?.length ?? 0) - 8) * 1.5 - // overextension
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
  const steward = officeSkill(nation, "steward", 0);
  const usual =
    (8 + Math.min(45, (state.cells ?? 0) / 25)) * attributes(nation.i).corruption -
    effect(nation, "reform") * 5 -
    steward / 3;
  let corruption = state.economy.budget.corruption;
  corruption += (usual - corruption) * 0.06 + (Math.random() - 0.4) * 2;
  if (corruption > 30 && P(0.08 * (1 + Math.max(0, effect(nation, "reform"))))) {
    const success = Math.random() < 0.45 * (1 + effect(nation, "reform")) + steward / 60;
    const before = Math.round(corruption);
    corruption = success ? corruption * 0.55 : corruption + 6;
    const verdict = success ? "succeeds" : "fails";
    const ruler = sim().people[nation.ruler]?.name ?? "The court";
    record(
      changes,
      `${ruler}'s reform in ${state.name} ${verdict}: corruption ${before}% → ${Math.round(corruption)}%`,
      "state",
      [nation.i]
    );
    nation.stability += success ? 6 : -8;
  }
  States.setCorruption(nation.i, Math.max(0, Math.min(100, corruption)));
}

/** Goods follow the land a state holds */
export function goodsTick(nation: Nation): void {
  nation.goods = goodsOf(nation.i);
}

// ambitions

export function ambitionsTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  if (!settings.diplomacy) return;
  const suzerain = suzerainOf(nation.i);
  if (suzerain) {
    if (!settings.vassalRevolts) return;
    const ratio = strength(nation.i) / (strength(suzerain) || 1);
    const losing = warsOf(suzerain).some(war => (war.attackers.includes(suzerain) ? war.score : -war.score) < -10);
    if (ratio > 0.6 && (nation.opinion[suzerain] ?? 0) < 0 && P(0.01 * settings.rebellions * (losing ? 2 : 1)))
      declareWar(nation.i, suzerain, "independence", changes);
    return;
  }
  if (warsOf(nation.i).length || nation.stability < 30 || nation.treasury < 0) return;
  const month = sim().month;
  if (month - nation.last.war < settings.warGap || month - nation.last.passive < settings.passiveGap) return;
  const appetite = 0.012 * settings.wars * (1 + effect(nation, "aggression")) * (1 - nation.weariness / 100);
  if (!P(appetite)) return;
  const reach = new Set(neighbors(nation.i));
  for (const id of Object.keys(nation.opinion).map(Number))
    if (pack.states[id]?.neighbors?.some(n => reach.has(n))) reach.add(id);
  considerWar(nation.i, [...reach], changes);
}

// revolts

export function revoltTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  if (!settings.provinceRebellions || sim().month - nation.last.rebellion < settings.rebellionGap) return;
  if (sim().month - nation.last.civil < 24) return;
  const size = 1 + Math.max(0, (pack.states[nation.i].provinces?.length ?? 0) - 8) / 12;
  if (nation.stability > 35 || !P(((35 - nation.stability) / 35) * 0.015 * settings.rebellions * size)) return;
  const provinceIds = restlessProvinces(nation);
  if (!provinceIds.length) return;
  nation.last.rebellion = sim().month;
  const old = sim().fallen.find(
    fallen => fallen.provinces.includes(provinceIds[0]) && sim().month - fallen.fell > 20 && fallen.restored < 15
  );
  if (old && P(0.5)) {
    restore(nation, old, changes);
    return;
  }
  const rebel = secede(nation.i, provinceIds, changes, undefined, "rebellion");
  if (!rebel) return;
  const reason = pack.states[rebel].culture !== pack.states[nation.i].culture ? " seeking its own nation" : "";
  record(
    changes,
    `${stateName(rebel)} rises in rebellion against ${stateName(nation.i)}${reason}`,
    "rebellion",
    [rebel, nation.i],
    true
  );
  chronicle(`${stateName(rebel)} rebels against ${stateName(nation.i)}`, [rebel, nation.i], "rebellion");
  nation.stability += 10; // the restless have left
  declareWar(nation.i, rebel, "rebellion", changes);
}

/** A fallen state rises again in its old provinces, under its old name and, if it lives, its old house */
function restore(nation: Nation, fallen: Fallen, changes: TickChanges): void {
  const provinces = fallen.provinces.filter(
    id => pack.provinces[id]?.state === nation.i && !pack.provinces[id].removed
  );
  const house = sim().houses[fallen.house];
  const heir = house && house.extinct === undefined ? house : undefined;
  const rebel = secede(nation.i, provinces.slice(0, 6), changes, heir, "restored");
  if (!rebel) return;
  fallen.restored++;
  States.rename(rebel, fallen.name);
  States.recolor(rebel, fallen.color);
  if (fallen.formName) States.setForm(rebel, fallen.formName, fallen.form);
  if (fallen.coa) pack.states[rebel].coa = structuredClone(fallen.coa);
  sim().lineage[rebel].name = fallen.name;
  sim().lineage[rebel].color = fallen.color;
  if (heir) houseLog(heir.i, "restore", `House ${heir.name} returns to restore ${fallen.name}`);
  record(changes, `${fallen.name} rises again from ${stateName(nation.i)}`, "rebellion", [rebel, nation.i], true);
  chronicle(`Restoration of ${fallen.name}`, [rebel, nation.i], "restoration");
  declareWar(rebel, nation.i, "restoration", changes);
}

/** The province most eager to leave and its like-minded neighbours; governors calm theirs */
function restlessProvinces(nation: Nation): number[] {
  const { cells, provinces, burgs } = pack;
  const state = pack.states[nation.i];
  const capitalProvince = cells.province[burgs[state.capital]?.cell ?? state.center];
  const stats = new Map<number, { cells: number; foreign: number; heretic: number }>();
  for (const cell of cells.i) {
    if (cells.state[cell] !== nation.i || !cells.province[cell]) continue;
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
    const governor = sim().people[nation.governors[id]];
    const calm = governor ? governor.skills[0] / 20 : 0;
    const score =
      (entry.foreign / entry.cells) * 2 + entry.heretic / entry.cells + remote * 3 + Math.random() * 0.5 - calm;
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

/** A state's provinces with a town, the farthest from its capital first */
export function remoteProvinces(stateId: number): number[] {
  const { cells, provinces, burgs } = pack;
  const state = pack.states[stateId];
  const capital = burgs[state.capital];
  if (!capital) return [];
  const capitalProvince = cells.province[capital.cell];
  const own = (state.provinces ?? []).filter(
    id =>
      id !== capitalProvince &&
      provinces[id] &&
      !provinces[id].removed &&
      provinces[id].burg &&
      !burgs[provinces[id].burg]?.capital
  );
  const distance = (id: number) =>
    Math.hypot(cells.p[provinces[id].center][0] - capital.x, cells.p[provinces[id].center][1] - capital.y);
  const sorted = own.sort((a, b) => distance(b) - distance(a));
  if (!sorted.length) return [];
  const group = [sorted[0]];
  for (const id of sorted.slice(1)) if (adjacent(id, group)) group.push(id);
  return [...group, ...sorted.filter(id => !group.includes(id))];
}

/** Provinces leave their state as a new one, keeping their provinces; returns its id */
export function secede(
  parentId: number,
  provinceIds: number[],
  changes: TickChanges,
  house?: House,
  how = "secession"
): number {
  const { cells, provinces, burgs } = pack;
  const parent = pack.states[parentId];
  const set = new Set(
    provinceIds.filter(id => provinces[id] && !provinces[id].removed && provinces[id].state === parentId)
  );
  const firstId = [...set].find(id => {
    const burg = burgs[provinces[id].burg];
    return burg?.i && !burg.removed && !burg.capital && burg.state === parentId;
  });
  if (!firstId) return 0;
  const first = provinces[firstId];
  const capital = burgs[first.burg];
  const stateCells = Array.from(cells.i).filter(
    cell => cells.state[cell] === parentId && set.has(cells.province[cell])
  );
  if (!stateCells.length || stateCells.some(cell => cell === parent.center)) return 0;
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
  if (house) {
    house.state = stateId;
    house.holdings = [...set];
    houseLog(house.i, "moved", `House ${house.name} rules ${pack.states[stateId].name}`);
  }
  const nation = createNation(stateId, house, parentId, how);
  const share = population(stateId) / (people || 1);
  const parentNation = nationOf(parentId);
  if (parentNation) {
    nation.army = parentNation.army * Math.min(0.6, share * 1.6); // deserters and levies join the cause
    parentNation.army *= 1 - Math.min(0.5, share);
    nation.treasury = Math.max(0, parentNation.treasury * share * 0.5);
    nation.opinion[parentId] = -70;
    parentNation.opinion[stateId] = -70;
    for (const [province, id] of Object.entries(parentNation.governors))
      if (set.has(Number(province))) {
        if (sim().people[id]) sim().people[id].office = undefined;
        delete parentNation.governors[Number(province)];
      }
  }
  nation.armyRef = (pack.states[stateId].military ?? []).reduce((sum, regiment) => sum + regiment.a, 0);
  changes.territory = true;
  changes.military = true;
  return stateId;
}

/** Weak states of one culture under a strong neighbour join it in peace */
export function unionTick(nation: Nation, changes: TickChanges): void {
  for (const vassal of vassalsOf(nation.i)) {
    const them = nationOf(vassal);
    if (!them || (them.opinion[nation.i] ?? 0) < 60 || pack.states[vassal].culture !== pack.states[nation.i].culture)
      continue;
    if (!P(0.02)) continue;
    record(
      changes,
      `${stateName(vassal)} joins ${stateName(nation.i)} in a peaceful union`,
      "state",
      [nation.i, vassal],
      true
    );
    chronicle(`Union of ${stateName(vassal)} with ${stateName(nation.i)}`, [nation.i, vassal], "union");
    annex(nation.i, vassal, changes, "union");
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

/** Small pieces of a realm cut off from its capital go to a friendly neighbour */
export function isolationTick(changes: TickChanges): void {
  if (!sim().settings.abandonIsolated) return;
  const { cells, burgs } = pack;
  for (const nation of nations()) {
    const state = pack.states[nation.i];
    const start = burgs[state.capital]?.cell ?? state.center;
    const reached = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const cell = queue.pop()!;
      for (const n of cells.c[cell])
        if (!reached.has(n) && cells.state[n] === nation.i && cells.h[n] >= 20) {
          reached.add(n);
          queue.push(n);
        }
    }
    const seen = new Set<number>();
    for (const cell of cells.i) {
      if (cells.state[cell] !== nation.i || cells.h[cell] < 20 || reached.has(cell) || seen.has(cell)) continue;
      const piece = [cell];
      seen.add(cell);
      for (let n = 0; n < piece.length; n++)
        for (const next of cells.c[piece[n]])
          if (!seen.has(next) && cells.state[next] === nation.i && cells.h[next] >= 20) {
            seen.add(next);
            piece.push(next);
          }
      if (piece.length > 25 || piece.some(c => burgs[cells.burg[c]]?.capital)) continue;
      const counts = new Map<number, number>();
      for (const c of piece)
        for (const n of cells.c[c]) {
          const owner = cells.state[n];
          if (owner && owner !== nation.i && living(owner) && !atWar(owner, nation.i))
            counts.set(owner, (counts.get(owner) ?? 0) + 1);
        }
      const [heir] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0];
      if (!heir) continue;
      States.setCells(heir, piece);
      changes.territory = true;
      record(
        changes,
        `${stateName(nation.i)} hands its cut-off lands near ${pack.burgs[cells.burg[piece.find(c => cells.burg[c]) ?? 0]]?.name ?? "the border"} to ${stateName(heir)}`,
        "state",
        [nation.i, heir]
      );
    }
  }
}
