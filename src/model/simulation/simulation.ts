// The living world: a month at a time, states trade, fight, rebel, change rulers, peoples and faiths. See docs/prd/simulation.md
import { States } from "@/model/political/states-generator";
import { Dates } from "@/model/story/dates";
import { Events } from "@/model/story/events";
import {
  ambitionsTick,
  colonize,
  corruptionTick,
  diplomacyTick,
  economyTick,
  moveArmies,
  revoltTick,
  rulersTick,
  stabilityTick,
  unionTick
} from "./sim-politics";
import {
  assimilationTick,
  conversionTick,
  diversity,
  ethnogenesisTick,
  growthTick,
  livingCount,
  livingStates,
  populationCaps,
  schismTick
} from "./sim-society";
import { frontLines, warTick } from "./sim-war";
import {
  createNation,
  DEFAULT_SETTINGS,
  living,
  type Nation,
  nations,
  type SimState,
  type Snapshot,
  sim,
  type TickChanges,
  type War
} from "./sim-world";

const OPINIONS: Record<string, number> = {
  Ally: 70,
  Friendly: 35,
  Neutral: 0,
  Suspicion: -30,
  Rival: -55,
  Enemy: -70,
  Vassal: 30,
  Suzerain: 20
};
const diversities = new Map<number, number>(); // by state, refreshed yearly; not saved

function init(): SimState {
  const state: SimState = {
    month: 0,
    nations: {},
    wars: [],
    nextWar: 1,
    occupation: {},
    cap: populationCaps(),
    log: [],
    stats: [],
    settings: { ...DEFAULT_SETTINGS }
  };
  pack.simulation = state;
  for (const stateData of pack.states) {
    if (!living(stateData.i)) continue;
    const nation = createNation(stateData.i);
    stateData.diplomacy?.forEach((relation, other) => {
      if (living(other) && other !== stateData.i) nation.opinion[other] = OPINIONS[relation] ?? 0;
    });
    state.nations[stateData.i] = nation;
  }
  for (const event of Events.list({ type: "war", ongoing: true })) {
    if (event.type !== "war") continue;
    const attackers = event.attackers.filter(living);
    const defenders = event.defenders.filter(living);
    if (!attackers.length || !defenders.length) continue;
    const war: War = {
      i: state.nextWar++,
      event: event.i,
      name: event.name,
      cb: "conquest",
      attackers,
      defenders,
      start: 0,
      score: 0,
      battles: [0, 0],
      losses: [0, 0]
    };
    state.wars.push(war);
  }
  snapshot();
  return state;
}

/** The simulation of the map on screen, begun now if it has not been */
function ensure(): SimState {
  return pack.simulation ?? init();
}

const emptyChanges = (): TickChanges => ({
  territory: false,
  cultures: false,
  religions: false,
  military: false,
  occupation: false,
  log: []
});

function advanceDate(): void {
  const calendar = options.map.lore.calendar;
  calendar.month++;
  if (calendar.month > 12) {
    calendar.month = 1;
    calendar.year++;
  }
  calendar.day = Math.min(calendar.day, Dates.monthDays(calendar.month));
}

/** States born or gone outside the simulation, such as by the editors, are followed */
function syncNations(): void {
  const state = sim();
  for (const id of Object.keys(state.nations).map(Number)) if (!living(id)) delete state.nations[id];
  for (const stateData of pack.states)
    if (living(stateData.i) && !state.nations[stateData.i]) state.nations[stateData.i] = createNation(stateData.i);
}

function tick(): TickChanges {
  const state = ensure();
  const changes = emptyChanges();
  advanceDate();
  state.month++;
  syncNations();
  const { month } = options.map.lore.calendar;
  const newYear = month === 1;
  const quarter = month % 3 === 0;

  if (newYear) diversities.clear();
  for (const nation of nations()) {
    if (!living(nation.i)) continue;
    economyTick(nation);
    rulersTick(nation, changes);
    if (!living(nation.i)) continue;
    stabilityTick(nation, diversityOf(nation));
    ambitionsTick(nation, changes);
    if (living(nation.i)) revoltTick(nation, changes);
    if (quarter && living(nation.i)) diplomacyTick(nation, changes);
  }
  colonize(changes);
  warTick(changes);
  for (const nation of nations()) moveArmies(nation, frontLines);
  changes.military = true;

  if (quarter) growthTick();
  if (newYear) yearly(changes);
  if (month === 6 || month === 12) snapshot();
  if (changes.territory) {
    States.getPoles();
    States.findNeighbors();
  }
  if (changes.territory || quarter) States.collectStatistics();
  return changes;
}

function yearly(changes: TickChanges): void {
  assimilationTick(changes);
  for (const nation of nations()) {
    corruptionTick(nation, changes);
    ethnogenesisTick(nation, changes);
    schismTick(nation, changes);
    conversionTick(nation, changes);
    if (living(nation.i)) unionTick(nation, changes);
  }
}

function diversityOf(nation: Nation): number {
  let value = diversities.get(nation.i);
  if (value === undefined) {
    value = diversity(nation);
    diversities.set(nation.i, value);
  }
  return value;
}

function snapshot(): void {
  const state = sim();
  const list = nations();
  const entry: Snapshot = {
    m: state.month,
    year: options.map.lore.calendar.year + (options.map.lore.calendar.month - 1) / 12,
    states: livingStates(),
    population: Math.round(
      pack.states.reduce((sum, s) => sum + (living(s.i) ? (s.rural ?? 0) + (s.urban ?? 0) : 0), 0)
    ),
    army: Math.round(list.reduce((sum, nation) => sum + nation.army, 0)),
    treasury: Math.round(list.reduce((sum, nation) => sum + nation.treasury, 0)),
    wars: state.wars.length,
    cultures: livingCount(pack.cultures, pack.cells.culture),
    religions: livingCount(pack.religions, pack.cells.religion)
  };
  state.stats.push(entry);
}

/** Forget the simulation: the map keeps what it became */
function reset(): void {
  delete pack.simulation;
  diversities.clear();
}

export const Simulation = { ensure, tick, reset };
