// Static tables of the world simulation: traits, polities, casus belli, goods and offices. See docs/prd/simulation.md

export interface TraitEffect {
  martial?: number; // army efficiency, added to 1
  defense?: number; // holding own land, added to 1
  siege?: number; // taking walled towns, added to 1
  naval?: number; // fleets, added to 1
  diplomacy?: number; // opinion others hold, points
  stewardship?: number; // income, added to 1
  aggression?: number; // war appetite, added to 1
  zeal?: number; // faith spread, added to 1
  lifespan?: number; // years
  reform?: number; // chance to cut corruption, added to 1
  influence?: number; // of the person's house, points
  mobilization?: number; // emergency levies, added to 1; -1 forbids them
  mercy?: number; // how the defeated are treated: above 0 spared, below 0 purged
  loyalty?: number; // stability, points
  unify?: number; // wish to unite one's people, added to 1
  holdout?: number; // losses borne before giving in, added to 1
  bully?: number; // preys on the weak
  defiant?: number; // fears no stronger foe
  hardened?: number; // fighting several foes at once: + fiercer, - wearier
}

/** Traits of people: rulers, heirs, officials and every member of a house */
export const PERSON_TRAITS: Record<string, TraitEffect> = {
  Brave: { martial: 0.1, aggression: 0.2 },
  Craven: { martial: -0.1, aggression: -0.3 },
  Ambitious: { aggression: 0.3, stewardship: 0.05, influence: 20 },
  Content: { aggression: -0.3 },
  Just: { diplomacy: 10, reform: 0.5, loyalty: 3 },
  Cruel: { diplomacy: -15, martial: 0.05, mercy: -1 },
  Merciful: { mercy: 1, diplomacy: 5 },
  Wrathful: { mercy: -0.5, aggression: 0.2 },
  Diligent: { stewardship: 0.1, reform: 0.3 },
  Lazy: { stewardship: -0.1, reform: -0.5 },
  Administrator: { stewardship: 0.12, reform: 0.3 },
  Incompetent: { stewardship: -0.15, martial: -0.1, loyalty: -3 },
  Genius: { stewardship: 0.1, martial: 0.1, reform: 0.5 },
  Dull: { stewardship: -0.05, martial: -0.05 },
  Scholar: { stewardship: 0.05, zeal: -0.1, reform: 0.2 },
  Reformer: { reform: 1 },
  Stubborn: { reform: -0.3, holdout: 0.1 },
  Zealous: { zeal: 0.5, aggression: 0.1 },
  Cynical: { zeal: -0.4, diplomacy: 5 },
  Warlike: { aggression: 0.5, martial: 0.05 },
  Peaceful: { aggression: -0.5, diplomacy: 10 },
  Hawkish: { aggression: 0.3, mobilization: 0.3 },
  Dovish: { aggression: -0.3, mobilization: -1 },
  Patient: { aggression: -0.15, martial: 0.05 },
  Paranoid: { loyalty: -3, reform: -0.2, mercy: -0.5 },
  Greedy: { stewardship: 0.1, reform: -0.5, diplomacy: -5 },
  Generous: { stewardship: -0.05, diplomacy: 10, loyalty: 2 },
  Charismatic: { diplomacy: 15, influence: 20 },
  Diplomatic: { diplomacy: 12 },
  Gregarious: { diplomacy: 15, influence: 15 },
  "Natural Leader": { influence: 50, loyalty: 3 },
  Unconvincing: { influence: -50, loyalty: -3 },
  Strategist: { martial: 0.2 },
  "Battle-Hardened": { hardened: 0.05 },
  "War-Weary": { hardened: -0.05, aggression: -0.2 },
  Unifier: { unify: 1, aggression: 0.1 },
  "Sea Lord": { naval: 0.3 },
  Shipwright: { naval: 0.15 },
  Strong: { martial: 0.05, lifespan: 5 },
  Weak: { martial: -0.05, lifespan: -5 },
  Sickly: { lifespan: -15 },
  Robust: { lifespan: 10 }
};

/** Traits that exclude each other */
export const OPPOSITE_TRAITS: [string, string][] = [
  ["Brave", "Craven"],
  ["Ambitious", "Content"],
  ["Just", "Cruel"],
  ["Merciful", "Cruel"],
  ["Merciful", "Wrathful"],
  ["Diligent", "Lazy"],
  ["Administrator", "Incompetent"],
  ["Genius", "Dull"],
  ["Genius", "Incompetent"],
  ["Zealous", "Cynical"],
  ["Warlike", "Peaceful"],
  ["Hawkish", "Dovish"],
  ["Greedy", "Generous"],
  ["Natural Leader", "Unconvincing"],
  ["Charismatic", "Unconvincing"],
  ["Battle-Hardened", "War-Weary"],
  ["Strong", "Weak"],
  ["Sickly", "Robust"]
];

export const STATE_TRAITS: Record<string, TraitEffect> = {
  Militarist: { martial: 0.15, aggression: 0.3 },
  Mercantile: { stewardship: 0.15, aggression: -0.2 },
  Expansionist: { aggression: 0.4 },
  Isolationist: { aggression: -0.4, diplomacy: -10 },
  Devout: { zeal: 0.6 },
  Tolerant: { zeal: -0.5, diplomacy: 5 },
  Seafaring: { stewardship: 0.05, naval: 0.25 },
  Fortified: { defense: 0.15, aggression: -0.1 },
  Diehard: { holdout: 0.25 },
  Centralized: { loyalty: 5, reform: 0.2 },
  "Manifest Destiny": { martial: 0.1, aggression: 0.2, loyalty: 3 },
  Predatory: { bully: 1, aggression: 0.1 },
  Defiant: { defiant: 1, holdout: 0.1 },
  "Total War": { mobilization: 0.4, holdout: 0.1 },
  Drilled: { martial: 0.1 },
  "Homeland Guard": { defense: 0.2 },
  "Horse Lords": { martial: 0.12 },
  Conquerors: { aggression: 0.3, martial: 0.05 },
  Siegecraft: { siege: 0.6 },
  "Field Elite": { martial: 0.12, holdout: -0.05 }
};

export type Polity = "Kingdom" | "Empire" | "Federation" | "Republic" | "Tribal" | "Theocracy";

export interface PolityTraits {
  attack: number;
  defense: number;
  tax: number;
  upkeep: number;
  recruit: number;
  vassalize: number; // chance a won war makes a vassal rather than takes land
  loyalty: number; // stability, points
  corruption: number; // growth, multiplier
  weariness: number; // gain, multiplier
  conversion: number; // faith spread, multiplier
  hereditary: boolean;
  term: number; // years between elections or rotations; 0 for life
}

export const POLITIES: Record<Polity, PolityTraits> = {
  Kingdom: {
    attack: 1,
    defense: 1.05,
    tax: 1,
    upkeep: 1,
    recruit: 1,
    vassalize: 0.6,
    loyalty: 3,
    corruption: 1,
    weariness: 1,
    conversion: 1,
    hereditary: true,
    term: 0
  },
  Empire: {
    attack: 1.06,
    defense: 1,
    tax: 1.08,
    upkeep: 1.1,
    recruit: 1.1,
    vassalize: 0.7,
    loyalty: 0,
    corruption: 1.2,
    weariness: 0.9,
    conversion: 1.1,
    hereditary: true,
    term: 0
  },
  Federation: {
    attack: 0.95,
    defense: 1.1,
    tax: 1,
    upkeep: 0.95,
    recruit: 0.95,
    vassalize: 0.4,
    loyalty: 2,
    corruption: 0.9,
    weariness: 1.1,
    conversion: 0.8,
    hereditary: false,
    term: 8
  },
  Republic: {
    attack: 0.95,
    defense: 1.05,
    tax: 1.1,
    upkeep: 0.9,
    recruit: 0.9,
    vassalize: 0.35,
    loyalty: 4,
    corruption: 0.85,
    weariness: 1.25,
    conversion: 0.8,
    hereditary: false,
    term: 5
  },
  Tribal: {
    attack: 1.1,
    defense: 0.95,
    tax: 0.8,
    upkeep: 0.8,
    recruit: 1.2,
    vassalize: 0.55,
    loyalty: -2,
    corruption: 0.8,
    weariness: 0.85,
    conversion: 0.9,
    hereditary: true,
    term: 0
  },
  Theocracy: {
    attack: 1,
    defense: 1.05,
    tax: 1,
    upkeep: 1,
    recruit: 1,
    vassalize: 0.5,
    loyalty: 3,
    corruption: 1.05,
    weariness: 0.95,
    conversion: 1.5,
    hereditary: false,
    term: 0
  }
};

/** How a people lives, from its culture type: what it is good at */
export type Ethos = "Agrarian" | "Commercial" | "Maritime" | "Nomadic" | "Hunters";

export const ETHOS_BY_CULTURE_TYPE: Record<string, Ethos> = {
  Generic: "Agrarian",
  River: "Commercial",
  Lake: "Maritime",
  Naval: "Maritime",
  Nomadic: "Nomadic",
  Hunting: "Hunters",
  Highland: "Hunters"
};

export const ETHOS_EFFECTS: Record<Ethos, Partial<PolityTraits> & { trade?: number }> = {
  Agrarian: { tax: 1.05, loyalty: 2 },
  Commercial: { tax: 1.08, trade: 1.2 },
  Maritime: { trade: 1.25 },
  Nomadic: { attack: 1.1, recruit: 1.15, upkeep: 0.9 },
  Hunters: { attack: 1.05, defense: 1.05 }
};

/** Why a war is fought and what its winner takes */
export type WarGoal =
  | "cede" // occupied land
  | "vassalize"
  | "annex"
  | "independence" // the attackers leave the defenders
  | "reparations" // gold only
  | "convert" // the loser takes the winner's faith
  | "throne" // the attacker's house takes the defender's throne
  | "reform" // the defender's government changes
  | "liberate"; // the defender frees its vassals

export const CASUS_BELLI = {
  conquest: { name: "Conquest", goal: "cede" },
  unification: { name: "War of Unification", goal: "cede" },
  holy: { name: "Holy War", goal: "cede" },
  conversion: { name: "War of Conversion", goal: "convert" },
  raid: { name: "Raid", goal: "reparations" },
  subjugation: { name: "War of Subjugation", goal: "vassalize" },
  grudge: { name: "War", goal: "cede" },
  annexation: { name: "War of Annexation", goal: "annex" },
  liberation: { name: "War of Liberation", goal: "liberate" },
  claim: { name: "War of the Throne", goal: "throne" },
  rebellion: { name: "Rebellion", goal: "annex" },
  restoration: { name: "War of Restoration", goal: "independence" },
  family: { name: "Revolt", goal: "annex" },
  succession: { name: "War of Succession", goal: "throne" },
  overthrow: { name: "Civil War", goal: "throne" },
  reform: { name: "Revolution", goal: "reform" },
  secession: { name: "War of Secession", goal: "independence" },
  independence: { name: "War of Independence", goal: "independence" }
} as const satisfies Record<string, { name: string; goal: WarGoal }>;

export type CasusBelli = keyof typeof CASUS_BELLI;

/** Wars inside one realm: its rebels attack, and lose by being taken back */
export const CIVIL_WARS: CasusBelli[] = ["succession", "overthrow", "reform", "secession"];

type GoodCategory = "military" | "livelihood" | "luxury";

export const GOODS: Record<string, GoodCategory> = {
  iron: "military",
  horses: "military",
  grain: "livelihood",
  livestock: "livelihood",
  fish: "livelihood",
  salt: "livelihood",
  gems: "luxury",
  silk: "luxury",
  furs: "luxury"
};

export type Office = "chancellor" | "steward" | "marshal" | "general";

/** Offices of a court: the skill each needs, by index in a person's skills */
export const OFFICES: Record<Office, { skill: number; title: string }> = {
  chancellor: { skill: 2, title: "Chancellor" },
  steward: { skill: 0, title: "Steward" },
  marshal: { skill: 1, title: "Marshal" },
  general: { skill: 1, title: "General" }
};

/** Titles of a head of state by the state's form name, then by its form: male and female */
export const RULER_TITLES: [RegExp, string, string][] = [
  [/empire|imperium/i, "Emperor", "Empress"],
  [/kingdom|realm|monarchy/i, "King", "Queen"],
  [/grand duchy|duchy|dukedom/i, "Duke", "Duchess"],
  [/principality/i, "Prince", "Princess"],
  [/sultanate|emirate/i, "Sultan", "Sultana"],
  [/khaganate|khanate|horde/i, "Khan", "Khatun"],
  [/tsardom/i, "Tsar", "Tsaritsa"],
  [/shogunate/i, "Shogun", "Shogun"],
  [/caliphate/i, "Caliph", "Caliph"],
  [/marches|march|county|earldom/i, "Count", "Countess"],
  [/tribe|tribes|chiefdom|clan|band/i, "Chief", "Chieftess"],
  [/republic|federation|confederation|commonwealth|union|league/i, "Consul", "Consul"],
  [/theocracy|diocese|church|see|holy|bishopric|eparchy|exarchate/i, "High Priest", "High Priestess"]
];

export const FORM_TITLES: Record<string, [string, string]> = {
  Monarchy: ["King", "Queen"],
  Republic: ["Consul", "Consul"],
  Theocracy: ["High Priest", "High Priestess"],
  Union: ["Chancellor", "Chancellor"],
  Anarchy: ["Warlord", "Warlord"]
};
