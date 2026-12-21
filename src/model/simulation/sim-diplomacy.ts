// Opinions, named alliances, trade agreements and the goods each land yields
import { GOODS } from "@/data/simulation";
import { Biomes } from "@/model/physical/biomes-generator";
import { States } from "@/model/political/states-generator";
import { P, ra } from "@/utils/probability-utils";
import {
  type Alliance,
  allianceOf,
  alliesOf,
  attributes,
  atWar,
  effect,
  living,
  type Nation,
  nationOf,
  neighbors,
  officeSkill,
  population,
  record,
  relation,
  sim,
  stateName,
  strength,
  type TickChanges,
  year
} from "./sim-world";

const MAX_MEMBERS = 6;
const ALLIANCE_COLORS = ["#c0392b", "#2471a3", "#1e8449", "#b9770e", "#7d3c98", "#117a65", "#a04000", "#2e4053"];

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
    if (pack.states[other].form === state.form) target += 5;
    target += effect(them, "diplomacy") + officeSkill(them, "chancellor", 2) / 2;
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

const mutualOpinion = (a: number, b: number): number =>
  Math.min(nationOf(a)?.opinion[b] ?? 0, nationOf(b)?.opinion[a] ?? 0);

function settleRelation(nation: Nation, other: number, changes: TickChanges): void {
  const them = nationOf(other);
  if (!them || other < nation.i) return; // each pair once
  const current = relation(nation.i, other);
  if (["Enemy", "Vassal", "Suzerain"].includes(current) || atWar(nation.i, other)) return;
  const mutual = mutualOpinion(nation.i, other);
  const auto = sim().settings.alliances;
  if (current === "Ally") {
    if (auto && mutual < 10) {
      const leaver = (nation.opinion[other] ?? 0) < (them.opinion[nation.i] ?? 0) ? nation.i : other;
      leaveAlliance(leaver, changes);
    }
    return;
  }
  if (auto && mutual > 50 && P(0.15)) {
    ally(nation.i, other, changes);
    if (relation(nation.i, other) === "Ally") return;
  }
  const next = mutual > 30 ? "Friendly" : mutual < -55 ? "Rival" : mutual < -25 ? "Suspicion" : "Neutral";
  if (next !== current) States.setRelation(nation.i, other, next);
}

// alliances

/** Two states ally: one joins the other's alliance, or they found one */
export function ally(a: number, b: number, changes: TickChanges): boolean {
  const [first, second] = [allianceOf(a), allianceOf(b)];
  if (first && second) return first === second;
  const alliance = first ?? second;
  const joiner = first ? b : a;
  if (alliance) {
    if (alliance.members.length >= MAX_MEMBERS) return false;
    if (alliance.members.some(member => (nationOf(joiner)?.opinion[member] ?? 0) < 0 || atWar(joiner, member)))
      return false;
    alliance.members.push(joiner);
    bind(alliance);
    record(
      changes,
      `${stateName(joiner)} joins the ${alliance.name}`,
      "diplomacy",
      [joiner, ...alliance.members],
      true
    );
    return true;
  }
  const capital = pack.burgs[pack.states[a].capital]?.name ?? stateName(a);
  const name = ra([
    `League of ${capital}`,
    `${capital} Pact`,
    `Alliance of ${stateName(a)} and ${stateName(b)}`,
    `Concord of ${capital}`
  ]);
  const state = sim();
  const founded: Alliance = {
    i: state.nextAlliance++,
    name,
    members: [a, b],
    founded: year(),
    color: ALLIANCE_COLORS[state.nextAlliance % ALLIANCE_COLORS.length]
  };
  state.alliances.push(founded);
  bind(founded);
  record(changes, `${stateName(a)} and ${stateName(b)} found the ${name}`, "diplomacy", [a, b], true);
  return true;
}

function bind(alliance: Alliance): void {
  for (const a of alliance.members)
    for (const b of alliance.members)
      if (a < b && relation(a, b) !== "Ally" && !atWar(a, b)) States.setRelation(a, b, "Ally");
}

export function leaveAlliance(stateId: number, changes: TickChanges): void {
  const alliance = allianceOf(stateId);
  if (!alliance) {
    for (const other of alliesOf(stateId)) States.setRelation(stateId, other, "Neutral");
    return;
  }
  alliance.members = alliance.members.filter(id => id !== stateId);
  for (const other of alliance.members)
    if (living(other) && relation(stateId, other) === "Ally") States.setRelation(stateId, other, "Neutral");
  for (const other of alliesOf(stateId)) States.setRelation(stateId, other, "Neutral");
  if (alliance.members.filter(living).length < 2) dissolve(alliance, changes);
  else
    record(changes, `${stateName(stateId)} leaves the ${alliance.name}`, "diplomacy", [stateId, ...alliance.members]);
}

export function dissolve(alliance: Alliance, changes: TickChanges): void {
  for (const a of alliance.members)
    for (const b of alliance.members)
      if (a < b && living(a) && living(b) && relation(a, b) === "Ally") States.setRelation(a, b, "Neutral");
  sim().alliances = sim().alliances.filter(other => other !== alliance);
  record(changes, `The ${alliance.name} is dissolved`, "diplomacy", alliance.members.filter(living), true);
}

/** Members gone or estranged leave; empty alliances end */
export function alliancesTick(changes: TickChanges): void {
  for (const alliance of [...sim().alliances]) {
    alliance.members = alliance.members.filter(living);
    if (alliance.members.length < 2) {
      dissolve(alliance, changes);
      continue;
    }
    if (!sim().settings.alliances) continue;
    for (const member of alliance.members) {
      const others = alliance.members.filter(id => id !== member);
      const average = others.reduce((sum, id) => sum + (nationOf(member)?.opinion[id] ?? 0), 0) / others.length;
      if (average < 0 || others.some(id => atWar(member, id))) {
        leaveAlliance(member, changes);
        break;
      }
    }
  }
}

// trade

function trade(nation: Nation, changes: TickChanges): void {
  nation.trade = nation.trade.filter(id => living(id) && !atWar(nation.i, id) && (nation.opinion[id] ?? 0) > -15);
  if (nation.trade.length >= 4 || !P(0.15)) return;
  const candidates = neighbors(nation.i)
    .filter(id => !nation.trade.includes(id) && (nation.opinion[id] ?? 0) > 15)
    .sort((a, b) => complement(nation.i, b) - complement(nation.i, a));
  const partner = candidates.find(
    id => (nationOf(id)?.opinion[nation.i] ?? 0) > 15 && (nationOf(id)?.trade.length ?? 4) < 4
  );
  if (partner) signTrade(nation.i, partner, changes);
}

export function signTrade(a: number, b: number, changes: TickChanges): void {
  const [first, second] = [nationOf(a), nationOf(b)];
  if (!first || !second || first.trade.includes(b)) return;
  first.trade.push(b);
  second.trade.push(a);
  const goods = second.goods.filter(good => !first.goods.includes(good)).slice(0, 3);
  const what = goods.length ? ` (${goods.join(", ")})` : "";
  record(changes, `${stateName(a)} and ${stateName(b)} sign a trade agreement${what}`, "trade", [a, b]);
}

export function cancelTrade(a: number, b: number): void {
  const [first, second] = [nationOf(a), nationOf(b)];
  if (first) first.trade = first.trade.filter(id => id !== b);
  if (second) second.trade = second.trade.filter(id => id !== a);
}

/** Goods one state has that the other lacks, both ways */
function complement(a: number, b: number): number {
  const [first, second] = [nationOf(a)?.goods ?? [], nationOf(b)?.goods ?? []];
  return first.filter(good => !second.includes(good)).length + second.filter(good => !first.includes(good)).length;
}

/** Treasury a month of trade brings a state */
export function tradeIncome(nation: Nation): number {
  const people = population(nation.i);
  const factor = attributes(nation.i).trade * (1 + officeSkill(nation, "steward", 0) / 100);
  let income = 0;
  for (const id of nation.trade) {
    if (!living(id)) continue;
    income += Math.min(people, population(id)) * 0.003 * (1 + complement(nation.i, id) * 0.15);
  }
  const luxuries = new Set([...nation.goods, ...nation.trade.flatMap(id => nationOf(id)?.goods ?? [])]);
  const luxury = [...luxuries].filter(good => GOODS[good] === "luxury").length;
  return (income + people * 0.002 * luxury) * factor;
}

/** What a state's land yields, from its terrain, climate and coasts */
export function goodsOf(stateId: number): string[] {
  const { cells } = pack;
  const temp = grid.cells.temp;
  const counts: Record<string, number> = {};
  let land = 0;
  const add = (good: string) => {
    counts[good] = (counts[good] ?? 0) + 1;
  };
  for (const cell of cells.i) {
    if (cells.state[cell] !== stateId || cells.h[cell] < 20) continue;
    land++;
    const biome = cells.biome[cell];
    const t = temp[cells.g[cell]] ?? 10;
    if (cells.h[cell] >= 60) add(cell % 4 ? "iron" : "gems");
    if (cells.t[cell] === 1 && cells.haven[cell]) add(Biomes.is(biome, "desert") ? "salt" : "fish");
    if (Biomes.is(biome, "desert")) add("salt");
    else if (Biomes.is(biome, "nomadic")) add(cell % 2 ? "horses" : "livestock");
    else if (Biomes.is(biome, "forest")) add(t < 4 ? "furs" : t > 20 ? "silk" : "livestock");
    else if (Biomes.is(biome, "ice")) add("furs");
    else if (!Biomes.is(biome, "wetland")) add("grain");
  }
  const threshold = Math.max(3, land * 0.04);
  return Object.keys(GOODS).filter(good => (counts[good] ?? 0) >= threshold);
}
