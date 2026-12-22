// People and noble houses: births, marriages and deaths, succession, the court's offices, houses' standing and fates
import { OFFICES, type Office, OPPOSITE_TRAITS, PERSON_TRAITS, POLITIES } from "@/data/simulation";
import { Names } from "@/model/society/names/names-generator";
import { P, ra, rand } from "@/utils/probability-utils";
import { remoteProvinces, secede } from "./sim-politics";
import { declareWar } from "./sim-war";
import {
  ageOf,
  alive,
  chronicle,
  type House,
  houseLog,
  houseOf,
  housesOf,
  living,
  membersOf,
  type Nation,
  nationOf,
  nations,
  type Person,
  person,
  polityOf,
  type Reign,
  record,
  rulerName,
  rulerOf,
  sim,
  stateName,
  type TickChanges,
  traitSum,
  year
} from "./sim-world";

const ADULT = 16;
const MAX_MEMBERS = 12; // living, a house stops growing past it
const MAX_HOUSES = 7; // in a state, before branches stop
const FORGET_YEARS = 120; // the dead who ruled nothing leave the records after it

const cultureOf = (stateId: number): number => pack.states[stateId]?.culture ?? 0;
const baseOf = (culture: number): string => pack.cultures[culture]?.base ?? pack.cultures[0]?.base ?? "";

// people

function rollTraits(count: number): string[] {
  const names = Object.keys(PERSON_TRAITS);
  const traits: string[] = [];
  for (let tries = 0; traits.length < count && tries < 12; tries++) {
    const trait = ra(names);
    if (
      traits.includes(trait) ||
      OPPOSITE_TRAITS.some(pair => pair.includes(trait) && traits.some(t => pair.includes(t)))
    )
      continue;
    traits.push(trait);
  }
  return traits;
}

const skill = (): number => Math.max(0, Math.min(20, Math.round(4 + Math.random() * 8 + Math.random() * 6 - 3)));

function newPerson(culture: number, house: number, born: number, female = P(0.5), parents?: [Person, Person]): Person {
  const state = sim();
  const i = state.nextPerson++;
  let traits = rollTraits(P(0.4) ? 2 : 1);
  let skills: Person["skills"] = [skill(), skill(), skill(), skill()];
  if (parents) {
    const inherited = parents.flatMap(parent => parent.traits).filter(() => P(0.25));
    traits = [...new Set([...inherited.slice(0, 1), ...traits])].slice(0, 3);
    skills = skills.map((value, n) =>
      Math.max(0, Math.min(20, Math.round((value + (parents[0].skills[n] + parents[1].skills[n]) / 2) / 2)))
    ) as Person["skills"];
  }
  const p: Person = {
    i,
    name: Names.getPerson(baseOf(culture), female ? 1 : 0),
    female,
    born,
    house,
    children: [],
    traits,
    skills,
    fame: 0,
    reigns: []
  };
  if (parents) {
    const [father, mother] = parents[0].female ? [parents[1], parents[0]] : parents;
    p.father = father.i;
    p.mother = mother.i;
    father.children.push(i);
    mother.children.push(i);
  }
  state.people[i] = p;
  return p;
}

function marry(a: Person, b: Person): void {
  a.spouse = b.i;
  b.spouse = a.i;
}

/** A household: a head, a spouse and children of various ages */
function household(culture: number, house: number, headAge: number): Person {
  const head = newPerson(culture, house, year() - headAge, P(0.2));
  if (headAge > 18 && P(0.85)) {
    const spouse = newPerson(culture, 0, year() - Math.max(16, headAge - rand(-5, 8)), !head.female);
    marry(head, spouse);
    const kids = rand(0, Math.min(4, Math.floor((headAge - 18) / 4)));
    for (let n = 0; n < kids; n++) {
      const age = rand(0, Math.max(0, headAge - 20));
      const child = newPerson(culture, house, year() - age, undefined, [head, spouse]);
      if (age >= 20 && P(0.5)) marry(child, newPerson(culture, 0, year() - age - rand(-3, 3), !child.female));
    }
  }
  return head;
}

// houses

function foundHouse(stateId: number, seat = 0, name?: string, origin = stateId): House {
  const state = sim();
  const i = state.nextHouse++;
  const house: House = {
    i,
    name: name ?? Names.getCulturePerson(cultureOf(stateId)),
    state: stateId,
    seat,
    holdings: [],
    influence: 60,
    opinion: rand(-10, 30),
    founded: year(),
    origin,
    rebellions: 0,
    log: []
  };
  state.houses[i] = house;
  const where = pack.burgs[seat]?.name ?? stateName(stateId);
  houseLog(i, "origin", `House ${house.name} is founded in ${where}`);
  return house;
}

/** Provinces of a state, the capital's first */
function provincesOf(stateId: number): number[] {
  const state = pack.states[stateId];
  const capitalProvince = pack.cells.province[pack.burgs[state.capital]?.cell ?? state.center];
  const list = (state.provinces ?? []).filter(id => pack.provinces[id] && !pack.provinces[id].removed);
  return [capitalProvince, ...list.filter(id => id !== capitalProvince)].filter(Boolean);
}

/** The ruling house and a few noble ones, each with a household and land */
export function populate(stateId: number, rulingHouse?: House): House {
  const state = pack.states[stateId];
  const culture = state.culture;
  const provinces = provincesOf(stateId);
  const ruling = rulingHouse ?? foundHouse(stateId, state.capital);
  ruling.state = stateId;
  ruling.influence = 200;
  ruling.opinion = 60;
  if (!membersOf(ruling.i).length) household(culture, ruling.i, rand(28, 60));
  if (provinces[0] && !ruling.holdings.includes(provinces[0])) ruling.holdings.push(provinces[0]);
  const nobles = Math.max(1, Math.min(4, Math.round(provinces.length / 3)));
  const free = provinces.slice(1).filter(id => !Object.values(sim().houses).some(h => h.holdings.includes(id)));
  for (let n = 0; n < nobles; n++) {
    const province = free[n];
    const burg = province ? pack.provinces[province].burg : 0;
    const house = foundHouse(stateId, burg || state.capital);
    house.influence = rand(60, 160);
    if (province) house.holdings.push(province);
    household(culture, house.i, rand(25, 65));
  }
  for (const [n, province] of free.slice(nobles).entries()) {
    const nobles = housesOf(stateId).filter(h => h !== ruling);
    const holder = nobles[n % Math.max(1, nobles.length)] ?? ruling;
    if (P(0.6)) holder.holdings.push(province);
  }
  return ruling;
}

// reigns

export function setRuler(nation: Nation, next: Person, end: string, changes: TickChanges | null): void {
  const old = rulerOf(nation);
  if (old) closeReign(old, nation.i, end);
  const state = pack.states[nation.i];
  nation.ruler = next.i;
  next.office = undefined;
  next.reigns.push({ s: nation.i, name: state.name, from: year(), cells: state.cells ?? 0, won: 0, lost: 0 });
  const house = houseOf(next);
  if (house && house.i !== nation.house) {
    nation.house = house.i;
    nation.dynasties.push(house.name);
    house.state = nation.i;
    houseLog(house.i, "dynasty", `House ${house.name} takes the throne of ${state.name}`);
  } else if (house) houseLog(house.i, "throne", `${next.name} ascends the throne of ${state.name}`);
  for (const office of Object.keys(nation.offices) as Office[])
    if (nation.offices[office] === next.i) delete nation.offices[office];
  nation.heir = heirOf(nation)?.i ?? 0;
  if (changes && ageOf(next) < ADULT) {
    record(changes, `${rulerName(nation.i, next)}, a child of ${ageOf(next)}, reigns under a regency`, "ruler", [
      nation.i
    ]);
    nation.stability -= 5;
  }
}

function closeReign(p: Person, stateId: number, end: string): void {
  const reign = p.reigns.at(-1);
  if (!reign || reign.to !== undefined) return;
  reign.to = year();
  reign.cellsTo = pack.states[stateId]?.cells ?? 0;
  reign.end = end;
}

/** The ruler's war tally, for the epithet history gives them */
export function reignOf(nation: Nation): Reign | undefined {
  const reign = rulerOf(nation)?.reigns.at(-1);
  return reign && reign.to === undefined ? reign : undefined;
}

function epithet(p: Person): string | undefined {
  const reign = p.reigns.at(-1);
  if (!reign) return undefined;
  const years = (reign.to ?? year()) - reign.from;
  const growth = ((reign.cellsTo ?? reign.cells) - reign.cells) / Math.max(1, reign.cells);
  const age = ageOf(p);
  if (age < 20 && P(0.7)) return "the Young";
  if (reign.end === "coup" || reign.end === "deposed") return P(0.5) ? "the Deposed" : "the Unfortunate";
  if (growth <= -0.4) return P(0.5) ? "the Unready" : "the Lackland";
  if (reign.won >= 3 && growth >= 0.25) return growth > 0.8 ? "the Great" : "the Conqueror";
  if (p.traits.includes("Cruel") && P(0.6)) return "the Cruel";
  if (p.traits.includes("Just") && P(0.6)) return "the Just";
  if (p.traits.includes("Zealous") && P(0.5)) return "the Pious";
  if (p.traits.includes("Genius") || p.traits.includes("Scholar")) return P(0.5) ? "the Wise" : "the Learned";
  if (years >= 40) return "the Old";
  if (years >= 20 && reign.lost === 0 && growth >= -0.1 && P(0.5)) return "the Peaceful";
  if (reign.lost > reign.won + 1) return "the Unlucky";
  if (years >= 25 && P(0.4)) return "the Steadfast";
  return undefined;
}

/** The ruler's line: children and theirs, then siblings, then the house by age */
function lineOf(ruler: Person, femaleToo: boolean): Person[] {
  const order = (ids: number[]) =>
    ids
      .map(id => person(id))
      .filter((p): p is Person => Boolean(p))
      .sort((a, b) => (femaleToo ? 0 : Number(a.female) - Number(b.female)) || a.born - b.born);
  const line: Person[] = [];
  const visit = (p: Person, depth: number) => {
    for (const child of order(p.children)) {
      if (child.house !== ruler.house) continue;
      if (alive(child)) line.push(child);
      if (depth < 2) visit(child, depth + 1);
    }
  };
  visit(ruler, 0);
  const father = person(ruler.father);
  if (father) for (const sibling of order(father.children)) if (sibling !== ruler && alive(sibling)) line.push(sibling);
  if (ruler.house)
    for (const member of order(membersOf(ruler.house).map(p => p.i)))
      if (member !== ruler && !line.includes(member)) line.push(member);
  return line.filter((p, n) => alive(p) && line.indexOf(p) === n);
}

/** Who would rule next: the first of the line, or the favourite of an election */
function heirOf(nation: Nation): Person | undefined {
  const ruler = rulerOf(nation);
  if (!ruler) return undefined;
  if (POLITIES[polityOf(nation.i)].hereditary && polityOf(nation.i) !== "Tribal")
    return lineOf(ruler, sim().settings.femaleInheritance)[0];
  return candidates(nation).filter(p => p !== ruler)[0];
}

/** Adults of the realm's houses who could lead it, the likeliest first */
export function candidates(nation: Nation): Person[] {
  const polity = polityOf(nation.i);
  const list: { p: Person; score: number }[] = [];
  for (const house of housesOf(nation.i)) {
    for (const p of membersOf(house.i)) {
      if (ageOf(p) < 25 || ageOf(p) > 75) continue;
      let score = house.influence / 25 + p.skills[3] + Math.random() * 6;
      if (polity === "Tribal") score += p.skills[1] * 1.5;
      if (polity === "Theocracy") score += (p.traits.includes("Zealous") ? 10 : 0) + p.skills[2];
      if (polity === "Republic" || polity === "Federation") score += p.skills[2] + p.skills[0];
      if (polity === "Federation" && house.i === nation.house) score -= 15; // the office goes round
      list.push({ p, score });
    }
  }
  return list.sort((a, b) => b.score - a.score).map(entry => entry.p);
}

// the year of people

export function peopleTick(changes: TickChanges): void {
  const state = sim();
  const now = year();
  const rulers = new Set(nations().map(nation => nation.ruler));
  const counts = new Map<number, number>();
  for (const p of Object.values(state.people))
    if (alive(p) && p.house) counts.set(p.house, (counts.get(p.house) ?? 0) + 1);

  for (const p of Object.values(state.people)) {
    if (!alive(p) || rulers.has(p.i)) continue; // rulers die month by month
    if (dies(p, 12)) {
      die(p);
      continue;
    }
    const age = ageOf(p);
    const spouse = person(p.spouse);
    if (p.female && alive(spouse) && age >= 17 && age <= 44 && p.children.length < 7) {
      const house = spouse.house || p.house;
      const members = counts.get(house) ?? 0;
      const landed = Boolean(sim().houses[house]?.state);
      if (landed && members < MAX_MEMBERS && P(members > MAX_MEMBERS / 2 ? 0.1 : 0.18)) {
        const culture = cultureOf(houseOf(spouse)?.state || houseOf(p)?.state || 0);
        newPerson(culture, house, now, undefined, [spouse, p]);
        counts.set(house, (counts.get(house) ?? 0) + 1);
      }
    }
  }
  marriages();
  royalMarriages(changes);
  for (const house of Object.values(state.houses)) if (house.extinct === undefined) houseYear(house, changes);
  forget(now);
}

function dies(p: Person, months: number): boolean {
  const years = ageOf(p) - traitSum(p.traits, "lifespan");
  const yearly = Math.min(0.9, 0.0072 * Math.exp((years - 35) / 11) + (ageOf(p) < 5 ? 0.02 : 0));
  return Math.random() < 1 - (1 - yearly) ** (months / 12);
}

export function die(p: Person): void {
  p.died = year();
  p.office = undefined;
  const spouse = person(p.spouse);
  if (spouse && spouse.spouse === p.i) spouse.spouse = undefined;
}

/** Unwed adults of a state's houses find partners, sometimes from another house */
function marriages(): void {
  const single = Object.values(sim().people).filter(
    p => alive(p) && !p.spouse && ageOf(p) >= 17 && ageOf(p) <= 40 && p.house && P(0.35)
  );
  for (const p of single) {
    if (p.spouse) continue;
    const home = houseOf(p)?.state ?? 0;
    const match = single.find(
      other =>
        other !== p &&
        !other.spouse &&
        other.female !== p.female &&
        other.house !== p.house &&
        houseOf(other)?.state === home
    );
    const culture = cultureOf(home);
    marry(p, match ?? newPerson(culture, 0, year() - ageOf(p) + rand(-4, 4), !p.female));
    if (match) {
      const [a, b] = [houseOf(p), houseOf(match)];
      if (a && b) {
        a.opinion = Math.min(100, a.opinion + 3);
        b.opinion = Math.min(100, b.opinion + 3);
      }
    }
  }
}

/** Friendly ruling houses wed their children to each other */
function royalMarriages(changes: TickChanges): void {
  for (const nation of nations()) {
    if (!P(0.08)) continue;
    const child = membersOf(nation.house).find(p => !p.spouse && ageOf(p) >= 16 && ageOf(p) <= 30);
    if (!child) continue;
    const friend = Object.entries(nation.opinion)
      .filter(([id, opinion]) => opinion > 30 && living(Number(id)))
      .map(([id]) => nationOf(Number(id)))
      .find(other => other && (other.opinion[nation.i] ?? 0) > 20);
    if (!friend) continue;
    const match = membersOf(friend.house).find(
      p => !p.spouse && p.female !== child.female && Math.abs(ageOf(p) - ageOf(child)) < 10
    );
    if (!match) continue;
    marry(child, match);
    nation.opinion[friend.i] = Math.min(100, (nation.opinion[friend.i] ?? 0) + 15);
    friend.opinion[nation.i] = Math.min(100, (friend.opinion[nation.i] ?? 0) + 15);
    const [a, b] = [houseOf(child)?.name ?? "", houseOf(match)?.name ?? ""];
    record(
      changes,
      `${child.name} of House ${a} weds ${match.name} of House ${b}, binding ${stateName(nation.i)} and ${stateName(friend.i)}`,
      "diplomacy",
      [nation.i, friend.i]
    );
    houseLog(nation.house, "other", `${child.name} weds ${match.name} of ${stateName(friend.i)}`);
  }
}

/** A house's standing follows its land, offices and people; it may die out or branch */
function houseYear(house: House, changes: TickChanges): void {
  const members = membersOf(house.i);
  if (!members.length) {
    house.extinct = year();
    house.holdings = [];
    houseLog(house.i, "loss", `House ${house.name} dies out`);
    const nation = nationOf(house.state);
    if (nation?.house === house.i)
      record(changes, `House ${house.name} of ${stateName(house.state)} dies out`, "house", [house.state]);
    return;
  }
  const nation = nationOf(house.state);
  house.holdings = house.holdings.filter(
    id => pack.provinces[id] && !pack.provinces[id].removed && pack.provinces[id].state === house.state
  );
  const offices = members.filter(p => p.office).length;
  const head = members.sort((a, b) => a.born - b.born)[0];
  const ruling = nation?.house === house.i;
  const target =
    house.holdings.length * 40 +
    offices * 20 +
    members.reduce((sum, p) => sum + p.skills[3], 0) * 1.5 +
    (ruling ? 120 : 0) +
    traitSum(head.traits, "influence");
  house.influence += (Math.max(10, target) - house.influence) * 0.2;
  if (nation && !ruling) {
    const ruler = rulerOf(nation);
    let wish = offices * 12 + (house.holdings.length ? 0 : -10) + nation.stability / 3 - 22;
    wish -= Math.max(0, house.influence - 100) / 6; // the mighty chafe under another's rule
    wish += traitSum(ruler?.traits ?? [], "diplomacy") / 2 + traitSum(ruler?.traits ?? [], "loyalty") * 2;
    wish -= traitSum(head.traits, "aggression") * 15;
    if (members.some(p => person(p.spouse)?.house === nation.house)) wish += 15;
    if (house.fate === "dispossessed" || house.fate === "purged") wish -= 30;
    house.opinion += (wish - house.opinion) * 0.15 + (Math.random() - 0.5) * 10;
    house.opinion = Math.max(-100, Math.min(100, house.opinion));
  }
  if (nation && members.length > 11 && housesOf(nation.i).length < MAX_HOUSES && P(0.03))
    branch(house, members, nation);
  if (nation && housesOf(nation.i).length < 3 && P(0.15)) {
    const burgs = pack.burgs.filter(b => b?.i && !b.removed && b.state === nation.i && !b.capital);
    const risen = foundHouse(nation.i, burgs.length ? ra(burgs).i : pack.states[nation.i].capital);
    household(cultureOf(nation.i), risen.i, rand(25, 50));
    record(changes, `House ${risen.name} rises among the nobles of ${stateName(nation.i)}`, "house", [nation.i]);
  }
}

/** A younger line founds a cadet house of its own */
function branch(house: House, members: Person[], nation: Nation): void {
  const founder = members
    .filter(p => p.i !== nation.ruler && p.i !== nation.heir && ageOf(p) >= 20 && !p.female)
    .at(-1);
  if (!founder) return;
  const cadet = foundHouse(nation.i, house.seat);
  const move = (p: Person) => {
    p.house = cadet.i;
    for (const id of p.children) {
      const child = person(id);
      if (child && child.house === house.i) move(child);
    }
  };
  move(founder);
  const holding = house.holdings.length > 1 ? house.holdings.pop() : undefined;
  if (holding) cadet.holdings.push(holding);
  houseLog(house.i, "other", `${founder.name} founds the cadet House ${cadet.name}`);
  houseLog(cadet.i, "origin", `${founder.name} of House ${house.name} founds the house`);
}

/** The long dead who ruled nothing and left no living children are forgotten */
export function forget(now: number, years = FORGET_YEARS): void {
  const people = sim().people;
  for (const p of Object.values(people)) {
    if (p.died === undefined || now - p.died < years || p.reigns.length) continue;
    if (p.children.some(id => alive(person(id)))) continue;
    delete people[p.i];
  }
  for (const p of Object.values(people)) {
    if (p.spouse && !people[p.spouse]) p.spouse = undefined;
    if (p.father && !people[p.father]) p.father = undefined;
    if (p.mother && !people[p.mother]) p.mother = undefined;
    p.children = p.children.filter(id => people[id]);
  }
}

/** After a month's events: no dead ruler, heir or official and no trade with a fallen state is left standing */
export function mend(nation: Nation, changes: TickChanges): void {
  if (!alive(rulerOf(nation))) rulersTick(nation, changes);
  if (!living(nation.i)) return;
  if (nation.heir && !alive(person(nation.heir))) nation.heir = heirOf(nation)?.i ?? 0;
  if (nation.offices.general && !alive(person(nation.offices.general))) delete nation.offices.general;
  if (Object.values(nation.offices).some(id => !alive(person(id)))) courtTick(nation, false);
  nation.trade = nation.trade.filter(living);
}

// rulers month by month

export function rulersTick(nation: Nation, changes: TickChanges): void {
  const ruler = rulerOf(nation);
  if (!ruler || !alive(ruler)) {
    succeed(nation, "The throne is empty", changes);
    return;
  }
  if (!alive(person(nation.heir))) nation.heir = heirOf(nation)?.i ?? 0;
  if (dies(ruler, 1)) {
    die(ruler);
    succeed(nation, `${rulerName(nation.i, ruler)} dies`, changes, "death");
    return;
  }
  const polity = polityOf(nation.i);
  const term = POLITIES[polity].term;
  if (term && year() - nation.lastElection >= term && options.map.lore.calendar.month === 1) {
    elect(nation, changes);
    return;
  }
  if (
    nation.stability < 22 &&
    sim().settings.civilWars &&
    P(0.002 * sim().settings.rebellions * (1 - traitSum(ruler.traits, "loyalty") / 10))
  )
    coup(nation, changes);
}

export function succeed(nation: Nation, reason: string, changes: TickChanges, end = "death"): void {
  const state = pack.states[nation.i];
  const old = rulerOf(nation);
  if (old) {
    closeReign(old, nation.i, end);
    if (!old.epithet) old.epithet = epithet(old);
  }
  const polity = polityOf(nation.i);
  if (!POLITIES[polity].hereditary) {
    elect(nation, changes, reason);
    return;
  }
  let next: Person | undefined;
  if (polity === "Tribal") next = candidates(nation)[0];
  else next = old ? lineOf(old, sim().settings.femaleInheritance)[0] : undefined;

  if (!next) {
    const rival = housesOf(nation.i)
      .filter(house => house.i !== nation.house && membersOf(house.i).some(p => ageOf(p) >= ADULT))
      .sort((a, b) => b.influence - a.influence);
    if (
      rival.length >= 2 &&
      (state.provinces?.length ?? 0) >= 4 &&
      sim().settings.civilWars &&
      P(0.45 * sim().settings.rebellions)
    ) {
      if (startCivilWar(nation, "succession", rival[0], changes)) return;
    }
    next =
      rival[0] &&
      membersOf(rival[0].i)
        .filter(p => ageOf(p) >= ADULT)
        .sort((a, b) => a.born - b.born)[0];
  }
  if (!next) {
    const house = foundHouse(nation.i, state.capital);
    next = household(state.culture, house.i, rand(25, 50));
  }
  const dynastic = next.house !== nation.house;
  setRuler(nation, next, end, changes);
  if (dynastic) {
    record(
      changes,
      `${reason} without heir; House ${houseOf(next)?.name} takes the throne of ${state.name}`,
      "ruler",
      [nation.i],
      true
    );
    chronicle(`House ${houseOf(next)?.name} takes the throne of ${state.name}`, [nation.i], "dynasty");
    nation.stability -= 8;
  } else {
    record(changes, `${reason}; ${rulerName(nation.i, next)} inherits ${state.name}`, "ruler", [nation.i]);
    nation.stability -= 3;
  }
}

function elect(nation: Nation, changes: TickChanges, reason?: string): void {
  const state = pack.states[nation.i];
  nation.lastElection = year();
  const ruler = rulerOf(nation);
  const list = candidates(nation);
  const keeps = !reason && alive(ruler) && P(0.35) && ageOf(ruler) < 70;
  if (keeps) {
    record(changes, `${rulerName(nation.i, ruler)} is re-elected in ${state.name}`, "ruler", [nation.i]);
    return;
  }
  let next = list.find(p => p !== ruler);
  if (!next) next = household(state.culture, foundHouse(nation.i, state.capital).i, rand(35, 60));
  setRuler(nation, next, reason ? "death" : "election", changes);
  const votes = rand(40, 75);
  const intro = reason ? `${reason}; ` : "";
  const how =
    polityOf(nation.i) === "Theocracy"
      ? "is chosen to lead"
      : `wins the election in ${state.name} with ${votes}% of the votes; leads`;
  record(changes, `${intro}${next.name} of House ${houseOf(next)?.name ?? "—"} ${how} ${state.name}`, "ruler", [
    nation.i
  ]);
}

function coup(nation: Nation, changes: TickChanges): void {
  const state = pack.states[nation.i];
  const plotters = housesOf(nation.i)
    .filter(house => house.i !== nation.house && house.opinion < -20)
    .sort((a, b) => b.influence - a.influence)[0];
  const leader =
    plotters &&
    membersOf(plotters.i)
      .filter(p => ageOf(p) >= 20)
      .sort((a, b) => b.skills[1] - a.skills[1])[0];
  if (!leader) return;
  const fallen = rulerOf(nation);
  const fallenName = rulerName(nation.i, fallen);
  if (fallen) fallen.epithet ??= epithet(fallen);
  setRuler(nation, leader, "coup", changes);
  nation.stability = Math.min(100, nation.stability + 15);
  plotters.opinion = 60;
  record(
    changes,
    `Coup in ${state.name}: ${leader.name} of House ${plotters.name} overthrows ${fallenName}`,
    "ruler",
    [nation.i],
    true
  );
  chronicle(`Coup in ${state.name}: House ${plotters.name} seizes power`, [nation.i], "coup");
}

// the court

/** Fill empty offices and, now and then, replace the worst officials */
export function courtTick(nation: Nation, review: boolean): void {
  const ruler = rulerOf(nation);
  for (const office of ["chancellor", "steward", "marshal"] as Office[]) {
    const holder = person(nation.offices[office]);
    if (alive(holder) && holder.office === office && !(review && P(0.15))) continue;
    if (holder) holder.office = undefined;
    const best = pick(nation, OFFICES[office].skill, ruler);
    if (best) {
      nation.offices[office] = best.i;
      best.office = office;
    } else delete nation.offices[office];
  }
  if (!review) return;
  for (const [province, id] of Object.entries(nation.governors)) {
    const p = person(id);
    if (!alive(p) || pack.provinces[Number(province)]?.state !== nation.i) {
      if (p?.office === "governor") p.office = undefined;
      delete nation.governors[Number(province)];
    }
  }
  const provinces = (pack.states[nation.i].provinces ?? [])
    .filter(id => pack.provinces[id] && !pack.provinces[id].removed && !nation.governors[id])
    .slice(0, Math.max(0, 5 - Object.keys(nation.governors).length));
  for (const province of provinces) {
    const holder = Object.values(sim().houses).find(
      house => house.holdings.includes(province) && house.state === nation.i
    );
    const best =
      (holder &&
        membersOf(holder.i)
          .filter(p => !p.office && p.i !== nation.ruler && ageOf(p) >= 18)
          .sort((a, b) => b.skills[0] - a.skills[0])[0]) ??
      pick(nation, 0, ruler);
    if (!best) continue;
    nation.governors[province] = best.i;
    best.office = "governor";
  }
}

function pick(nation: Nation, skillIndex: number, ruler: Person | undefined): Person | undefined {
  const greedy = ruler?.traits.includes("Greedy") || ruler?.traits.includes("Paranoid");
  const just = ruler?.traits.includes("Just");
  let best: { p: Person; score: number } | undefined;
  for (const house of housesOf(nation.i)) {
    for (const p of membersOf(house.i)) {
      if (p.office || p.i === nation.ruler || ageOf(p) < 18 || ageOf(p) > 75) continue;
      let score = p.skills[skillIndex] * (just ? 4 : 3) + house.influence / 50 + Math.random() * 4;
      if (house.i === nation.house) score += greedy ? 8 : 3;
      if (!best || score > best.score) best = { p, score };
    }
  }
  return best?.p;
}

/** The general who leads a state's armies: the marshal, or the best soldier at hand */
export function generalOf(nation: Nation): Person | undefined {
  const general = person(nation.offices.general);
  if (alive(general)) return general;
  const best = pick(nation, 1, rulerOf(nation)) ?? person(nation.offices.marshal);
  if (!best) return undefined;
  nation.offices.general = best.i;
  best.office ??= "general";
  return best;
}

export function dismissGeneral(nation: Nation): void {
  const general = person(nation.offices.general);
  if (general?.office === "general") general.office = undefined;
  delete nation.offices.general;
}

// noble unrest

/** A wronged, powerful house raises its lands in revolt */
export function houseRevoltTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  if (!settings.houseRebellions || sim().month - nation.last.family < settings.houseGap) return;
  for (const house of housesOf(nation.i)) {
    if (house.i === nation.house || !house.holdings.length || house.influence < 110 || house.opinion > -35) continue;
    const chance =
      0.02 *
      settings.rebellions *
      (1 + (-50 - house.opinion) / 50) *
      (polityOf(nation.i) === "Tribal" ? 1.5 : polityOf(nation.i) === "Republic" ? 0.5 : 1);
    if (!P(chance)) continue;
    const provinces = house.holdings.filter(id => pack.provinces[id]?.state === nation.i);
    if (!provinces.length) continue;
    const rebel = secede(nation.i, provinces, changes, house);
    if (!rebel) continue;
    nation.last.family = sim().month;
    house.rebellions++;
    houseLog(house.i, "rebellion", `House ${house.name} rises against ${stateName(nation.i)}`);
    record(
      changes,
      `House ${house.name} rises against ${stateName(nation.i)} and proclaims ${stateName(rebel)}`,
      "rebellion",
      [rebel, nation.i],
      true
    );
    chronicle(`Revolt of House ${house.name} in ${stateName(nation.i)}`, [rebel, nation.i], "rebellion");
    declareWar(nation.i, rebel, "family", changes);
    return;
  }
}

/** A great realm torn by its houses splits in a civil war */
export function civilWarTick(nation: Nation, changes: TickChanges): void {
  const settings = sim().settings;
  const state = pack.states[nation.i];
  if (!settings.civilWars || sim().month - nation.last.civil < settings.civilGap) return;
  if ((state.provinces?.length ?? 0) < 6 || nation.stability > 40) return;
  const opposition = housesOf(nation.i).filter(
    house => house.i !== nation.house && house.opinion < -40 && house.influence >= 100
  );
  if (opposition.length < 2 || !P(0.01 * settings.rebellions * (1 + (40 - nation.stability) / 40))) return;
  const leader = opposition.sort((a, b) => b.influence - a.influence)[0];
  const kind =
    polityOf(nation.i) === "Republic" || polityOf(nation.i) === "Federation"
      ? P(0.5)
        ? "reform"
        : "overthrow"
      : P(0.25)
        ? "reform"
        : "overthrow";
  startCivilWar(nation, kind, leader, changes, opposition);
}

/** The opposition takes its lands and others far from the capital, and marches on it */
export function startCivilWar(
  nation: Nation,
  kind: "succession" | "overthrow" | "reform",
  leader: House,
  changes: TickChanges,
  allies: House[] = [leader]
): boolean {
  const state = pack.states[nation.i];
  const own = provincesOf(nation.i);
  const capitalProvince = own[0];
  const held = new Set(
    allies
      .flatMap(house => house.holdings)
      .filter(id => id !== capitalProvince && pack.provinces[id]?.state === nation.i)
  );
  const wanted = Math.ceil(own.length / 3);
  for (const id of remoteProvinces(nation.i)) {
    if (held.size >= wanted) break;
    if (id !== capitalProvince) held.add(id);
  }
  if (!held.size) return false;
  const rebel = secede(nation.i, [...held], changes, leader);
  if (!rebel) return false;
  nation.last.civil = sim().month;
  for (const house of allies) if (house !== leader) house.state = rebel;
  const rebelNation = nationOf(rebel);
  const form = state.form === "Monarchy" ? "Republic" : "Monarchy";
  const what =
    kind === "succession"
      ? `House ${leader.name} claims the throne of ${state.name}`
      : kind === "reform"
        ? `Revolution in ${state.name}: ${stateName(rebel)} fights for a ${form.toLowerCase()}`
        : `Civil war in ${state.name}: House ${leader.name} rises to overthrow ${rulerName(nation.i, rulerOf(nation))}`;
  record(changes, what, "rebellion", [nation.i, rebel], true);
  chronicle(what, [nation.i, rebel], "civil-war");
  houseLog(leader.i, "rebellion", what);
  const war = declareWar(rebel, nation.i, kind, changes);
  if (war && kind === "reform") war.form = form;
  if (rebelNation) rebelNation.parent = nation.i;
  return true;
}

/** What befalls a house whose revolt failed: the ruler's mercy decides */
export function houseFate(winner: Nation, house: House, changes: TickChanges): void {
  const ruler = rulerOf(winner);
  const mercy = traitSum(ruler?.traits ?? [], "mercy");
  const weights: [string, number][] = [
    ["fealty", 3 + mercy * 3],
    ["partial", 2 + mercy],
    ["dispossessed", 3],
    ["purged", Math.max(0.2, 1.5 - mercy * 2)],
    ["exile", 2]
  ];
  const total = weights.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
  let roll = Math.random() * total;
  let fate = "fealty";
  for (const [name, weight] of weights) {
    roll -= Math.max(0, weight);
    if (roll <= 0) {
      fate = name;
      break;
    }
  }
  house.fate = fate;
  house.state = winner.i;
  const name = stateName(winner.i);
  if (fate === "fealty") {
    house.opinion = 0;
    house.influence *= 0.6;
    houseLog(house.i, "fealty", `House ${house.name} swears fealty to ${name} again`);
  } else if (fate === "partial") {
    house.holdings = house.holdings.slice(0, Math.ceil(house.holdings.length / 2));
    house.opinion = -20;
    house.influence *= 0.5;
    houseLog(house.i, "restore", `House ${house.name} keeps part of its lands`);
  } else if (fate === "dispossessed") {
    house.holdings = [];
    house.opinion = -60;
    house.influence *= 0.3;
    houseLog(house.i, "loss", `House ${house.name} loses all its lands`);
  } else if (fate === "purged") {
    for (const p of membersOf(house.i)) if (ageOf(p) >= ADULT || P(0.5)) die(p);
    house.holdings = [];
    houseLog(house.i, "purge", `${rulerName(winner.i, ruler)} purges House ${house.name}`);
  } else {
    const refuge =
      Object.keys(winner.opinion)
        .map(Number)
        .find(id => living(id) && (winner.opinion[id] ?? 0) < 0) ?? 0;
    house.holdings = [];
    house.state = refuge;
    house.opinion = 0;
    houseLog(
      house.i,
      "exile",
      refuge
        ? `House ${house.name} flees into exile in ${stateName(refuge)}`
        : `House ${house.name} is scattered into exile`
    );
  }
  const verdict = {
    fealty: "swears fealty again",
    partial: "keeps part of its lands",
    dispossessed: "is stripped of its lands",
    purged: "is purged",
    exile: "is driven into exile"
  }[fate];
  record(changes, `House ${house.name} ${verdict} after its defeat`, "house", [winner.i], fate === "purged");
}

/** Every state starts with people; returns the nation's ruling house */
export function seatPeople(nation: Nation, house?: House): void {
  const ruling = populate(nation.i, house);
  const members = membersOf(ruling.i)
    .filter(p => ageOf(p) >= ADULT)
    .sort((a, b) => a.born - b.born);
  const ruler = members[0] ?? household(cultureOf(nation.i), ruling.i, rand(25, 55));
  nation.house = ruling.i;
  nation.dynasties = [ruling.name];
  nation.ruler = 0;
  setRuler(nation, ruler, "death", null);
  courtTick(nation, true);
}
