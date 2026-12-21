// What the user may make the simulated states do, and commands over the whole world
import { States } from "@/model/political/states-generator";
import { cancelTrade, dissolve, leaveAlliance, ally as makeAlliance, signTrade } from "./sim-diplomacy";
import { die, setRuler, startCivilWar, succeed } from "./sim-people";
import { remoteProvinces, secede } from "./sim-politics";
import { annex, declareWar, endWar } from "./sim-war";
import {
  alive,
  atWar,
  living,
  nationOf,
  housesOf as noble,
  person,
  record,
  relation,
  rulerName,
  sim,
  stateName,
  suzerainOf,
  type TickChanges
} from "./sim-world";

export const emptyChanges = (): TickChanges => ({
  territory: false,
  cultures: false,
  religions: false,
  military: false,
  occupation: false,
  log: []
});

type Result = { changes: TickChanges; error?: string };
const fail = (error: string): Result => ({ changes: emptyChanges(), error });

function run(action: (changes: TickChanges) => string | undefined): Result {
  const changes = emptyChanges();
  const error = action(changes);
  return { changes, error };
}

export type StateAction =
  | "war"
  | "peace"
  | "ally"
  | "leave"
  | "vassalize"
  | "release"
  | "annex"
  | "trade"
  | "untrade"
  | "rebellion"
  | "civil"
  | "independence";

/** One state acts toward another, or on its own */
export function act(action: StateAction, stateId: number, targetId = 0): Result {
  if (!nationOf(stateId)) return fail("This state is not simulated");
  if (targetId && (!living(targetId) || targetId === stateId)) return fail("Invalid target state");
  return run(changes => {
    if (action === "war") {
      if (atWar(stateId, targetId)) return "The two states are already at war";
      declareWar(stateId, targetId, "conquest", changes);
    } else if (action === "peace") {
      const war = atWar(stateId, targetId);
      if (!war) return "The two states are not at war";
      endWar(war, null, changes, "a ceasefire is agreed");
    } else if (action === "ally") {
      if (atWar(stateId, targetId)) return "The two states are at war";
      if (!makeAlliance(stateId, targetId, changes)) return "The alliance is refused";
    } else if (action === "leave") leaveAlliance(stateId, changes);
    else if (action === "vassalize") {
      if (suzerainOf(targetId)) return "The target is already a vassal";
      const war = atWar(stateId, targetId);
      if (war) endWar(war, null, changes, `${stateName(targetId)} submits`);
      States.setRelation(targetId, stateId, "Vassal");
      record(
        changes,
        `${stateName(targetId)} becomes a vassal of ${stateName(stateId)}`,
        "diplomacy",
        [stateId, targetId],
        true
      );
    } else if (action === "release") {
      if (relation(targetId, stateId) !== "Vassal") return "That state is not a vassal of this realm";
      States.setRelation(targetId, stateId, "Neutral");
      record(changes, `${stateName(stateId)} releases ${stateName(targetId)}`, "diplomacy", [stateId, targetId], true);
    } else if (action === "independence") {
      const overlord = suzerainOf(stateId);
      if (!overlord) return "This state is no vassal";
      declareWar(stateId, overlord, "independence", changes);
    } else if (action === "annex") {
      annex(stateId, targetId, changes, "annexation");
    } else if (action === "trade") signTrade(stateId, targetId, changes);
    else if (action === "untrade") cancelTrade(stateId, targetId);
    else if (action === "rebellion") {
      const provinces = remoteProvinces(stateId).slice(0, 2);
      const rebel = provinces.length ? secede(stateId, provinces, changes, undefined, "rebellion") : 0;
      if (!rebel) return "The rebellion did not break out";
      record(
        changes,
        `${stateName(rebel)} rises in rebellion against ${stateName(stateId)}`,
        "rebellion",
        [rebel, stateId],
        true
      );
      declareWar(stateId, rebel, "rebellion", changes);
    } else if (action === "civil") {
      const nation = nationOf(stateId)!;
      const rival = noble(stateId)
        .filter(house => house.i !== nation.house)
        .sort((a, b) => b.influence - a.influence)[0];
      if (!rival) return "No house can lead a civil war";
      if (!startCivilWar(nation, "overthrow", rival, changes)) return "The civil war did not break out";
    }
    return undefined;
  });
}

/** Put a living person on a state's throne */
export function appoint(stateId: number, personId: number): Result {
  const nation = nationOf(stateId);
  const p = person(personId);
  if (!nation || !alive(p)) return fail("This person cannot be appointed");
  if (nation.ruler === personId) return fail("This person is already the leader");
  return run(changes => {
    setRuler(nation, p, "deposed", changes);
    record(changes, `${rulerName(stateId, p)} is set on the throne of ${stateName(stateId)}`, "ruler", [stateId], true);
    return undefined;
  });
}

export function makeHeir(stateId: number, personId: number): Result {
  const nation = nationOf(stateId);
  if (!nation || !alive(person(personId)) || nation.ruler === personId) return fail("This person cannot be heir");
  nation.heir = personId;
  return { changes: emptyChanges() };
}

/** A person dies by the user's hand; a ruler's death brings succession */
export function kill(personId: number): Result {
  const p = person(personId);
  if (!alive(p)) return fail("This person is already dead");
  return run(changes => {
    const nation = Object.values(sim().nations).find(n => n.ruler === personId && living(n.i));
    die(p);
    if (nation) succeed(nation, `${rulerName(nation.i, p)} is killed`, changes, "death");
    return undefined;
  });
}

// the whole world

export function endAllWars(): Result {
  return run(changes => {
    const wars = [...sim().wars];
    if (!wars.length) return "No active wars";
    for (const war of wars) endWar(war, null, changes, "the war is called off");
    return undefined;
  });
}

export function dissolveAlliances(): Result {
  return run(changes => {
    const alliances = [...sim().alliances];
    if (!alliances.length) return "No alliances can be dissolved";
    for (const alliance of alliances) dissolve(alliance, changes);
    return undefined;
  });
}

/** Forget the news, trends and house chronicles; people, houses, wars and borders stay */
export function clearHistory(): Result {
  const state = sim();
  state.log = [];
  state.stats = [];
  for (const house of Object.values(state.houses)) house.log = [];
  for (const p of Object.values(state.people)) if (p.died !== undefined && !p.reigns.length) delete state.people[p.i];
  return { changes: emptyChanges() };
}
