// The simulation's own state, `pack.simulation`, and the helpers its parts share. See docs/prd/simulation.md
import {
  type CasusBelli,
  FORM_TITLES,
  RULER_TITLES,
  RULER_TRAITS,
  STATE_TRAITS,
  type TraitEffect
} from "@/data/simulation";
import { Names } from "@/model/society/names/names-generator";
import { Dates } from "@/model/story/dates";
import { Events } from "@/model/story/events";
import { P, ra } from "@/utils/probability-utils";

export interface Ruler {
  name: string;
  female: boolean;
  born: number; // year
  dynasty: string;
  traits: string[];
  since: number; // year
}

export interface Nation {
  i: number; // state id
  founded: number; // year
  treasury: number;
  army: number; // in population points, as regiments count them
  armyRef: number; // the army its regiments were scaled to last
  ruler: Ruler;
  heir: Ruler | null;
  dynasties: string[]; // every house that ruled it, the current last
  religion: number; // state faith
  stability: number; // 0–100
  weariness: number; // 0–100
  traits: string[];
  opinion: Record<number, number>; // of other states, -100–100
  truces: Record<number, number>; // state id → month the truce ends
  trade: number[]; // partners
  lastElection: number; // year
  income: number; // last month's
  capitalLost?: boolean; // in the current war
}

export interface War {
  i: number;
  event: number; // its event in pack.events
  name: string;
  cb: CasusBelli;
  attackers: number[];
  defenders: number[];
  start: number; // month
  score: number; // -100–100, for the attackers
  battles: [number, number]; // won by the attackers, by the defenders
  losses: [number, number];
  target?: number; // the province a rebellion or succession fights for
}

export interface LogEntry {
  m: number; // month
  text: string;
  kind: string; // war, peace, ruler, rebellion, culture, religion, diplomacy, trade, state
  states: number[];
  major?: true;
}

export interface Snapshot {
  m: number;
  year: number;
  states: number;
  population: number;
  army: number;
  treasury: number;
  wars: number;
  cultures: number;
  religions: number;
}

export interface SimSettings {
  speed: number; // months a second
  wars: number; // war appetite multiplier
  rebellions: number;
  culture: number; // culture and faith drift multiplier
  growth: number; // population growth multiplier
  pauseOnMajor: boolean;
}

export interface SimState {
  month: number; // months simulated
  nations: Record<number, Nation>;
  wars: War[];
  nextWar: number;
  occupation: Record<number, number>; // cell → occupying state
  cap: number[]; // population cap per cell
  log: LogEntry[];
  stats: Snapshot[];
  settings: SimSettings;
}

export interface TickChanges {
  territory: boolean;
  cultures: boolean;
  religions: boolean;
  military: boolean;
  occupation: boolean;
  log: LogEntry[];
}

const LOG_LIMIT = 600;

export const DEFAULT_SETTINGS: SimSettings = {
  speed: 4,
  wars: 1,
  rebellions: 1,
  culture: 1,
  growth: 1,
  pauseOnMajor: false
};

export const sim = (): SimState => pack.simulation!;
export const year = (): number => options.map.lore.calendar.year;
export const living = (stateId: number): boolean =>
  Boolean(stateId && pack.states[stateId] && !pack.states[stateId].removed);
export const nationOf = (stateId: number): Nation | undefined => (living(stateId) ? sim().nations[stateId] : undefined);
export const nations = (): Nation[] => Object.values(sim().nations).filter(nation => living(nation.i));

/** The date of now, as events store it */
export const today = (): string => {
  const { year, month } = options.map.lore.calendar;
  return Dates.write({ year, month });
};

export function record(changes: TickChanges, text: string, kind: string, states: number[], major = false): void {
  const entry: LogEntry = { m: sim().month, text, kind, states, ...(major ? { major: true as const } : {}) };
  const log = sim().log;
  log.push(entry);
  if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  changes.log.push(entry);
}

/** A custom event of the chronicle, dated by month */
export function chronicle(name: string, states: number[], tag: string): void {
  const date = today();
  Events.add({ type: "custom", name, start: date, end: date, states, tags: [tag] });
}

// traits

export function effect(nation: Nation, key: keyof TraitEffect): number {
  let sum = 0;
  for (const trait of nation.ruler.traits) sum += RULER_TRAITS[trait]?.[key] ?? 0;
  for (const trait of nation.traits) sum += STATE_TRAITS[trait]?.[key] ?? 0;
  return sum;
}

function rollTraits(table: Record<string, TraitEffect>, count: number): string[] {
  const names = Object.keys(table);
  const traits = new Set<string>();
  for (let n = 0; n < count; n++) traits.add(ra(names));
  return [...traits];
}

// rulers

export function newRuler(culture: number, dynasty: string, age: number): Ruler {
  const female = P(0.3);
  const base = pack.cultures[culture]?.base ?? pack.cultures[0].base;
  const name = Names.getPerson(base, female ? 1 : 0);
  return { name, female, born: year() - age, dynasty, traits: rollTraits(RULER_TRAITS, P(0.5) ? 2 : 1), since: year() };
}

export function newDynasty(culture: number): string {
  return Names.getCulturePerson(culture || 0);
}

export function title(stateId: number, ruler: Ruler): string {
  const state = pack.states[stateId];
  const formName = state.formName ?? "";
  const byName = RULER_TITLES.find(([pattern]) => pattern.test(formName));
  const [male, female] = byName ? [byName[1], byName[2]] : (FORM_TITLES[state.form ?? ""] ?? ["Ruler", "Ruler"]);
  return ruler.female ? female : male;
}

export const rulerName = (stateId: number, ruler: Ruler): string =>
  `${title(stateId, ruler)} ${ruler.name} of House ${ruler.dynasty}`;

// nations

export function createNation(stateId: number, dynasty?: string): Nation {
  const state = pack.states[stateId];
  const house = dynasty ?? newDynasty(state.culture);
  const capitalCell = pack.burgs[state.capital]?.cell ?? state.center;
  const army = (state.military ?? []).reduce((sum, regiment) => sum + regiment.a, 0);
  const people = (state.rural ?? 0) + (state.urban ?? 0);
  const nation: Nation = {
    i: stateId,
    founded: year(),
    treasury: people * 2,
    army: army || people * 0.01,
    armyRef: army,
    ruler: newRuler(state.culture, house, 20 + Math.floor(Math.random() * 35)),
    heir: null,
    dynasties: [house],
    religion: pack.cells.religion[capitalCell] ?? 0,
    stability: 60 + Math.random() * 20,
    weariness: 0,
    traits: rollTraits(STATE_TRAITS, P(0.4) ? 2 : 1),
    opinion: {},
    truces: {},
    trade: [],
    lastElection: year(),
    income: 0
  };
  if (P(0.7)) nation.heir = newRuler(state.culture, house, Math.floor(Math.random() * 25));
  return nation;
}

/** States a state borders by land */
export const neighbors = (stateId: number): number[] => (pack.states[stateId]?.neighbors ?? []).filter(living);

export function relation(a: number, b: number): string {
  return pack.states[a]?.diplomacy?.[b] ?? "Neutral";
}

export function atWar(a: number, b: number): War | undefined {
  return sim().wars.find(
    war =>
      (war.attackers.includes(a) && war.defenders.includes(b)) ||
      (war.attackers.includes(b) && war.defenders.includes(a))
  );
}

export const warsOf = (stateId: number): War[] =>
  sim().wars.filter(war => war.attackers.includes(stateId) || war.defenders.includes(stateId));

export const population = (stateId: number): number =>
  (pack.states[stateId]?.rural ?? 0) + (pack.states[stateId]?.urban ?? 0);

/** What a state's army is worth in a fight */
export function strength(stateId: number): number {
  const nation = nationOf(stateId);
  if (!nation) return 0;
  const supply = nation.treasury < 0 ? 0.7 : 1;
  return nation.army * (1 + effect(nation, "martial")) * supply * (0.6 + nation.stability / 250);
}

export function suzerainOf(stateId: number): number {
  const diplomacy = pack.states[stateId]?.diplomacy ?? [];
  const index = diplomacy.indexOf("Vassal");
  return index > 0 && living(index) ? index : 0;
}

export function vassalsOf(stateId: number): number[] {
  const diplomacy = pack.states[stateId]?.diplomacy ?? [];
  return diplomacy.flatMap((relation, id) => (relation === "Suzerain" && living(id) ? [id] : []));
}

export function alliesOf(stateId: number): number[] {
  const diplomacy = pack.states[stateId]?.diplomacy ?? [];
  return diplomacy.flatMap((relation, id) => (relation === "Ally" && living(id) ? [id] : []));
}
