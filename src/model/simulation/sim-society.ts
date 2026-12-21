// Peoples and faiths of the simulation: growth, assimilation, conversion, new cultures and new religions

import type { Culture } from "@/model/society/cultures-generator";
import { Names } from "@/model/society/names/names-generator";
import { Religions } from "@/model/society/religions-generator";
import { getMixedColor } from "@/utils/color-utils";
import { abbreviate } from "@/utils/language-utils";
import { log } from "@/utils/logger";
import { P, ra } from "@/utils/probability-utils";
import {
  chronicle,
  effect,
  living,
  type Nation,
  nationOf,
  nations,
  record,
  sim,
  type TickChanges,
  year
} from "./sim-world";

/** Every cell's population cap, from what it holds when the simulation starts */
export function populationCaps(): number[] {
  const { cells } = pack;
  return Array.from(cells.i, cell =>
    cells.h[cell] < 20 ? 0 : Math.round(Math.max(cells.pop[cell] * 1.8, cells.pop[cell] + 0.5) * 100) / 100
  );
}

export function growthTick(): void {
  const { cells, burgs } = pack;
  const { cap, occupation, settings } = sim();
  const rate = 0.012 * settings.growth;
  for (const cell of cells.i) {
    const limit = cap[cell];
    if (!limit) continue;
    const pop = cells.pop[cell];
    const change = occupation[cell] ? -pop * 0.04 : pop * rate * (1 - pop / limit);
    cells.pop[cell] = Math.max(0, pop + change);
    const burg = cells.burg[cell];
    if (burg && pop > 0 && burgs[burg]?.population) burgs[burg].population! *= cells.pop[cell] / pop;
  }
}

/** Share of a state's land of other peoples and faiths, 0–1 */
export function diversity(nation: Nation): number {
  const { cells } = pack;
  const culture = pack.states[nation.i].culture;
  let land = 0;
  let foreign = 0;
  for (const cell of cells.i) {
    if (cells.state[cell] !== nation.i) continue;
    land++;
    if (cells.culture[cell] !== culture) foreign += 0.5;
    if (cells.religion[cell] !== nation.religion) foreign += 0.5;
  }
  return land ? foreign / land : 0;
}

/** A year of people taking up the ruler's tongue and faith, the nearer the faster */
export function assimilationTick(changes: TickChanges): void {
  const { cells, burgs } = pack;
  const drift = sim().settings.culture;
  const updates: [number, number, number][] = []; // cell, culture, religion
  for (const cell of cells.i) {
    const owner = cells.state[cell];
    if (!owner || cells.h[cell] < 20) continue;
    const nation = nationOf(owner);
    if (!nation) continue;
    const culture = pack.states[owner].culture;
    let nextCulture = cells.culture[cell];
    let nextReligion = cells.religion[cell];
    const around = cells.c[cell];
    if (nextCulture !== culture) {
      const share = around.filter(n => cells.culture[n] === culture).length / around.length;
      if (share && P(0.04 * drift * share * (cells.burg[cell] ? 1.5 : 1))) nextCulture = culture;
    }
    if (nation.religion && nextReligion !== nation.religion) {
      const share = around.filter(n => cells.religion[n] === nation.religion).length / around.length;
      if (share && P(0.05 * drift * share * (1 + effect(nation, "zeal")))) nextReligion = nation.religion;
    }
    if (nextCulture !== cells.culture[cell] || nextReligion !== cells.religion[cell])
      updates.push([cell, nextCulture, nextReligion]);
  }
  for (const [cell, culture, religion] of updates) {
    if (cells.culture[cell] !== culture) changes.cultures = true;
    if (cells.religion[cell] !== religion) changes.religions = true;
    cells.culture[cell] = culture;
    cells.religion[cell] = religion;
    if (cells.burg[cell]) burgs[cells.burg[cell]].culture = culture;
  }
}

/** An old state sharing its people with others grows a people of its own */
export function ethnogenesisTick(nation: Nation, changes: TickChanges): void {
  const { cells, burgs } = pack;
  const state = pack.states[nation.i];
  if (year() - nation.founded < 40 || !P(0.012 * sim().settings.culture)) return;
  const parentId = state.culture;
  const parent = pack.cultures[parentId];
  if (!parentId || !parent || parent.removed) return;
  const sharing = nations().filter(other => other.i !== nation.i && pack.states[other.i].culture === parentId);
  const own = Array.from(cells.i).filter(cell => cells.state[cell] === nation.i && cells.culture[cell] === parentId);
  if (!sharing.length || own.length < 12) return;
  if (parent.center !== undefined && cells.state[parent.center] === nation.i) return; // the homeland keeps the old name

  const i = pack.cultures.length;
  const name = Names.getPeople(parent.base);
  const culture: Culture = {
    ...structuredClone(parent),
    i,
    name,
    color: getMixedColor(parent.color ?? "#888888", 0.3, 0.1),
    center: burgs[state.capital]?.cell ?? state.center,
    origins: [parentId],
    code: abbreviate(
      name,
      pack.cultures.map(c => c.code ?? "")
    ),
    lock: false,
    cells: 0,
    area: 0,
    rural: 0,
    urban: 0,
    tags: []
  };
  delete culture.note;
  pack.cultures.push(culture);
  for (const cell of own) {
    cells.culture[cell] = i;
    if (cells.burg[cell]) burgs[cells.burg[cell]].culture = i;
  }
  state.culture = i;
  changes.cultures = true;
  record(
    changes,
    `The ${name} people emerge in ${state.name}, parting from the ${parent.name}`,
    "culture",
    [nation.i],
    true
  );
  chronicle(`Ethnogenesis of the ${name} in ${state.name}`, [nation.i], "culture");
}

/** Unrest in a land of an organised faith breeds a new creed */
export function schismTick(nation: Nation, changes: TickChanges): void {
  const { cells, burgs, religions } = pack;
  const state = pack.states[nation.i];
  const faith = religions[nation.religion];
  if (!faith || faith.removed || !nation.religion || nation.stability > 55) return;
  if (!P(0.006 * sim().settings.culture * (faith.type === "Organized" ? 1.5 : 0.7))) return;
  const seats = burgs.filter(
    burg =>
      burg?.i &&
      !burg.removed &&
      burg.state === nation.i &&
      !burg.capital &&
      cells.religion[burg.cell] === nation.religion
  );
  if (!seats.length) return;
  const seat = ra(seats);
  let religionId: number;
  try {
    religionId = Religions.add(seat.x, seat.y);
  } catch (error) {
    log.warn("Simulation: no new faith", error);
    return;
  }
  const cluster = new Set([seat.cell]);
  const queue = [seat.cell];
  const size = 10 + Math.floor(Math.random() * 30);
  while (queue.length && cluster.size < size) {
    const cell = queue.shift()!;
    for (const n of cells.c[cell]) {
      if (cluster.has(n) || cells.state[n] !== nation.i || cells.religion[n] !== nation.religion || !P(0.7)) continue;
      cluster.add(n);
      queue.push(n);
    }
  }
  for (const cell of cluster) cells.religion[cell] = religionId;
  changes.religions = true;
  const born = religions[religionId];
  record(changes, `A new faith, ${born.name}, arises in ${seat.name} (${state.name})`, "religion", [nation.i], true);
  chronicle(`Rise of ${born.name} in ${state.name}`, [nation.i], "religion");
}

/** A new ruler may take up the faith most of the realm holds */
export function conversionTick(nation: Nation, changes: TickChanges): void {
  if (!P(0.01)) return;
  const { cells } = pack;
  const counts = new Map<number, number>();
  for (const cell of cells.i)
    if (cells.state[cell] === nation.i) counts.set(cells.religion[cell], (counts.get(cells.religion[cell]) ?? 0) + 1);
  const [majority] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0];
  if (!majority || majority === nation.religion || pack.religions[majority]?.removed) return;
  const old = pack.religions[nation.religion]?.name ?? "no faith";
  nation.religion = majority;
  record(
    changes,
    `${pack.states[nation.i].name} adopts ${pack.religions[majority].name}, leaving ${old}`,
    "religion",
    [nation.i],
    true
  );
}

/** Religions and cultures with no land left are kept, but counted out */
export function livingCount(list: { i: number; removed?: boolean }[], field: Iterable<number>): number {
  const used = new Set(field);
  return list.filter(item => item.i && !item.removed && used.has(item.i)).length;
}

export const livingStates = (): number => pack.states.filter(state => living(state.i)).length;
