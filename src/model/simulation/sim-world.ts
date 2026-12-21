// The simulation's own state, `pack.simulation`, and the helpers its parts share. See docs/prd/simulation.md
import {
  type CasusBelli,
  ETHOS_BY_CULTURE_TYPE,
  ETHOS_EFFECTS,
  type Ethos,
  FORM_TITLES,
  type Office,
  PERSON_TRAITS,
  POLITIES,
  type Polity,
  type PolityTraits,
  RULER_TITLES,
  STATE_TRAITS,
  type TraitEffect
} from "@/data/simulation";
import { Dates } from "@/model/story/dates";
import { Events } from "@/model/story/events";
import type { Emblem } from "@/types/emblems";

export interface Reign {
  s: number; // state id
  name: string; // the state's name then
  from: number; // year
  to?: number;
  cells: number; // the state's cells when it began
  cellsTo?: number;
  won: number; // wars
  lost: number;
  end?: string; // death, coup, deposed, election, conquest
}

export interface Person {
  i: number;
  name: string;
  female: boolean;
  born: number; // year
  died?: number;
  house: number; // 0 for one of no house, married in
  father?: number;
  mother?: number;
  spouse?: number;
  children: number[];
  traits: string[];
  skills: [number, number, number, number]; // stewardship, martial, diplomacy, charisma: 0–20
  fame: number; // battles won as a general
  office?: string;
  epithet?: string;
  reigns: Reign[];
}

interface HouseEntry {
  m: number;
  badge: string; // origin, throne, loss, rebellion, purge, exile, fealty, restore, moved, dynasty, other
  text: string;
}

export interface House {
  i: number;
  name: string;
  state: number; // home state, 0 when landless abroad
  seat: number; // burg
  holdings: number[]; // provinces
  influence: number;
  opinion: number; // of its state's rulers, -100–100
  founded: number; // year
  origin: number; // state it rose in
  extinct?: number; // year
  fate?: string;
  rebellions: number;
  log: HouseEntry[];
}

export interface Nation {
  i: number; // state id
  founded: number; // year
  treasury: number;
  army: number; // in population points, as regiments count them
  armyRef: number; // the army its regiments were scaled to last
  ruler: number; // person
  heir: number; // person, 0 for none
  house: number; // ruling house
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
  offices: Partial<Record<Office, number>>; // person ids
  governors: Record<number, number>; // province → person
  goods: string[];
  last: { war: number; passive: number; rebellion: number; family: number; civil: number; mobilized: number }; // months
  parent?: number; // the state it broke away from
  capitalLost?: number; // month its capital fell, in the current war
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
  sea?: number; // 1 attackers, -1 defenders rule the sea
  target?: number;
  form?: string; // a revolution's wished government
}

export interface Alliance {
  i: number;
  name: string;
  members: number[];
  founded: number; // year
  color: string;
}

/** A state that is gone, kept for those who would restore it */
export interface Fallen {
  i: number; // its old id
  name: string;
  fullName?: string;
  color: string;
  coa?: Emblem;
  culture: number;
  form?: string;
  formName?: string;
  house: number;
  provinces: number[];
  fell: number; // month
  by: string; // who ended it
  restored: number; // times
}

/** Every state the simulation saw, for the tree of polities */
export interface Lineage {
  name: string;
  color: string;
  parent?: number; // the state it broke away from
  born: number; // month, 0 for those on the map at the start
  died?: number;
  how?: string; // how it was born
  end?: string; // how it ended
}

export interface LogEntry {
  m: number; // month
  text: string;
  kind: string; // war, peace, ruler, rebellion, culture, religion, diplomacy, trade, state, house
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
  houses?: number;
  alliances?: number;
}

export interface SimSettings {
  speed: number; // months a second
  wars: number; // war appetite multiplier
  rebellions: number;
  culture: number; // culture and faith drift multiplier
  growth: number; // population growth multiplier
  pauseOnMajor: boolean;
  // what the states may do on their own
  diplomacy: boolean; // declare wars and make peace
  alliances: boolean;
  vassalWars: boolean;
  vassalRevolts: boolean; // also stops tribute
  provinceRebellions: boolean;
  civilWars: boolean;
  houseRebellions: boolean;
  assistAllies: boolean; // allies keep the land they took
  abandonIsolated: boolean;
  femaleInheritance: boolean;
  // months that must pass
  rebellionGap: number;
  houseGap: number;
  civilGap: number;
  warGap: number;
  passiveGap: number;
  maxWar: number; // 0 for wars without end
}

export interface SimState {
  version: number;
  month: number; // months simulated
  nations: Record<number, Nation>;
  people: Record<number, Person>;
  houses: Record<number, House>;
  nextPerson: number;
  nextHouse: number;
  wars: War[];
  nextWar: number;
  alliances: Alliance[];
  nextAlliance: number;
  fallen: Fallen[];
  lineage: Record<number, Lineage>;
  occupation: Record<number, number>; // cell → occupying state
  siege: Record<number, number>; // walled cell → months besieged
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

const LOG_LIMIT = 800;
const HOUSE_LOG_LIMIT = 40;

export const DEFAULT_SETTINGS: SimSettings = {
  speed: 4,
  wars: 1,
  rebellions: 1,
  culture: 1,
  growth: 1,
  pauseOnMajor: false,
  diplomacy: true,
  alliances: true,
  vassalWars: true,
  vassalRevolts: true,
  provinceRebellions: true,
  civilWars: true,
  houseRebellions: true,
  assistAllies: true,
  abandonIsolated: false,
  femaleInheritance: false,
  rebellionGap: 12,
  houseGap: 18,
  civilGap: 36,
  warGap: 12,
  passiveGap: 12,
  maxWar: 240
};

export const sim = (): SimState => pack.simulation!;
export const year = (): number => options.map.lore.calendar.year;
export const living = (stateId: number): boolean =>
  Boolean(stateId && pack.states[stateId] && !pack.states[stateId].removed);
export const nationOf = (stateId: number): Nation | undefined => (living(stateId) ? sim().nations[stateId] : undefined);
export const nations = (): Nation[] => Object.values(sim().nations).filter(nation => living(nation.i));
export const stateName = (id: number): string =>
  (living(id) ? pack.states[id].name : sim().lineage[id]?.name) ?? pack.states[id]?.name ?? "?";
export const since = (month: number): number => sim().month - month;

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

export function houseLog(houseId: number, badge: string, text: string): void {
  const house = sim().houses[houseId];
  if (!house) return;
  house.log.push({ m: sim().month, badge, text });
  if (house.log.length > HOUSE_LOG_LIMIT) house.log.splice(0, house.log.length - HOUSE_LOG_LIMIT);
}

// people

export const person = (id: number | undefined): Person | undefined => (id ? sim().people[id] : undefined);
export const alive = (p: Person | undefined): p is Person => Boolean(p && p.died === undefined);
export const ageOf = (p: Person): number => (p.died ?? year()) - p.born;
export const rulerOf = (nation: Nation): Person | undefined => person(nation.ruler);
export const houseOf = (p: Person | undefined): House | undefined => (p?.house ? sim().houses[p.house] : undefined);

export function traitSum(traits: string[], key: keyof TraitEffect): number {
  let sum = 0;
  for (const trait of traits) sum += PERSON_TRAITS[trait]?.[key] ?? 0;
  return sum;
}

/** A trait effect of a state: its ruler's traits and its own */
export function effect(nation: Nation, key: keyof TraitEffect): number {
  let sum = traitSum(rulerOf(nation)?.traits ?? [], key);
  for (const trait of nation.traits) sum += STATE_TRAITS[trait]?.[key] ?? 0;
  return sum;
}

/** A court official's skill, 0 when the office is empty */
export function officeSkill(nation: Nation, office: Office, skill: number): number {
  const holder = person(nation.offices[office]);
  return alive(holder) ? holder.skills[skill] : 0;
}

export function title(stateId: number, ruler: Person): string {
  const state = pack.states[stateId];
  const formName = state?.formName ?? "";
  const byName = RULER_TITLES.find(([pattern]) => pattern.test(formName));
  const [male, female] = byName ? [byName[1], byName[2]] : (FORM_TITLES[state?.form ?? ""] ?? ["Ruler", "Ruler"]);
  return ruler.female ? female : male;
}

export function fullName(p: Person | undefined): string {
  if (!p) return "—";
  const house = houseOf(p);
  const epithet = p.epithet ? ` ${p.epithet}` : "";
  return house ? `${p.name}${epithet} of House ${house.name}` : `${p.name}${epithet}`;
}

export const rulerName = (stateId: number, ruler: Person | undefined): string =>
  ruler ? `${title(stateId, ruler)} ${fullName(ruler)}` : "—";

// polity

export function polityOf(stateId: number): Polity {
  const state = pack.states[stateId];
  const form = state?.form ?? "Monarchy";
  const name = state?.formName ?? "";
  if (form === "Theocracy") return "Theocracy";
  if (form === "Republic") return /tribal/i.test(name) ? "Tribal" : "Republic";
  if (form === "Union") return /hordes|tribes|clans/i.test(name) ? "Tribal" : "Federation";
  if (form === "Anarchy") return "Tribal";
  if (/empire|tsardom|khaganate|caliphate|imperium|shogunate/i.test(name)) return "Empire";
  if (/tribe|chiefdom|horde|ulus|clan/i.test(name)) return "Tribal";
  return "Kingdom";
}

export function ethosOf(stateId: number): Ethos {
  const culture = pack.cultures[pack.states[stateId]?.culture ?? 0];
  return ETHOS_BY_CULTURE_TYPE[culture?.type ?? "Generic"] ?? "Agrarian";
}

type Attributes = PolityTraits & { trade: number };
const NUMERIC: (keyof Attributes)[] = ["attack", "defense", "tax", "upkeep", "recruit", "trade"];

/** A state's government and way of life, combined */
export function attributes(stateId: number): Attributes {
  const base: Attributes = { ...POLITIES[polityOf(stateId)], trade: 1 };
  const ethos = ETHOS_EFFECTS[ethosOf(stateId)];
  for (const key of NUMERIC) {
    const value = ethos[key as keyof typeof ethos];
    if (typeof value === "number") (base[key] as number) *= value;
  }
  base.loyalty += ethos.loyalty ?? 0;
  return base;
}

// geography and standing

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

export const enemiesOf = (stateId: number): number[] => [
  ...new Set(warsOf(stateId).flatMap(war => (war.attackers.includes(stateId) ? war.defenders : war.attackers)))
];

export const population = (stateId: number): number =>
  (pack.states[stateId]?.rural ?? 0) + (pack.states[stateId]?.urban ?? 0);

/** What a state's army is worth in a fight */
export function strength(stateId: number): number {
  const nation = nationOf(stateId);
  if (!nation) return 0;
  const supply = nation.treasury < 0 ? 0.7 : 1;
  const marshal = 1 + officeSkill(nation, "marshal", 1) / 100;
  const goods = 1 + nation.goods.filter(good => good === "iron" || good === "horses").length * 0.04;
  const foes = enemiesOf(stateId).length;
  const hardened = 1 + Math.max(-0.5, Math.min(0.5, effect(nation, "hardened") * foes));
  return (
    nation.army *
    (1 + effect(nation, "martial")) *
    attributes(stateId).attack *
    supply *
    marshal *
    goods *
    hardened *
    (0.6 + nation.stability / 250)
  );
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

export const allianceOf = (stateId: number): Alliance | undefined =>
  sim().alliances.find(alliance => alliance.members.includes(stateId));

export function housesOf(stateId: number): House[] {
  return Object.values(sim().houses).filter(house => house.state === stateId && house.extinct === undefined);
}

export function membersOf(houseId: number): Person[] {
  return Object.values(sim().people).filter(p => p.house === houseId && p.died === undefined);
}
