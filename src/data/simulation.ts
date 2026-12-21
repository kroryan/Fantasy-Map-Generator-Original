// Static tables of the world simulation: traits, titles and casus belli. See docs/prd/simulation.md

export interface TraitEffect {
  martial?: number; // army efficiency, added to 1
  diplomacy?: number; // opinion others hold, points
  stewardship?: number; // income, added to 1
  aggression?: number; // war appetite, added to 1
  zeal?: number; // faith spread, added to 1
  lifespan?: number; // years
  reform?: number; // chance to cut corruption, added to 1
}

export const RULER_TRAITS: Record<string, TraitEffect> = {
  Brave: { martial: 0.1, aggression: 0.2 },
  Craven: { martial: -0.1, aggression: -0.3 },
  Ambitious: { aggression: 0.3, stewardship: 0.05 },
  Content: { aggression: -0.3 },
  Just: { diplomacy: 10, reform: 0.5 },
  Cruel: { diplomacy: -15, martial: 0.05 },
  Diligent: { stewardship: 0.1, reform: 0.3 },
  Lazy: { stewardship: -0.1, reform: -0.5 },
  Genius: { stewardship: 0.1, martial: 0.1, reform: 0.5 },
  Dull: { stewardship: -0.05, martial: -0.05 },
  Zealous: { zeal: 0.5, aggression: 0.1 },
  Cynical: { zeal: -0.4, diplomacy: 5 },
  Warlike: { aggression: 0.5, martial: 0.05 },
  Peaceful: { aggression: -0.5, diplomacy: 10 },
  Greedy: { stewardship: 0.1, reform: -0.5, diplomacy: -5 },
  Generous: { stewardship: -0.05, diplomacy: 10 },
  Charismatic: { diplomacy: 15 },
  Strategist: { martial: 0.2 },
  Sickly: { lifespan: -15 },
  Robust: { lifespan: 10 }
};

export const STATE_TRAITS: Record<string, TraitEffect> = {
  Militarist: { martial: 0.15, aggression: 0.3 },
  Mercantile: { stewardship: 0.15, aggression: -0.2 },
  Expansionist: { aggression: 0.4 },
  Isolationist: { aggression: -0.4, diplomacy: -10 },
  Devout: { zeal: 0.6 },
  Tolerant: { zeal: -0.5, diplomacy: 5 },
  Seafaring: { stewardship: 0.05 },
  Fortified: { martial: 0.1, aggression: -0.1 }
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

/** Why a war is fought and what its winner takes */
export const CASUS_BELLI = {
  conquest: { name: "Conquest", goal: "cede" },
  unification: { name: "War of Unification", goal: "cede" },
  holy: { name: "Holy War", goal: "cede" },
  subjugation: { name: "War of Subjugation", goal: "vassalize" },
  grudge: { name: "War", goal: "cede" },
  annexation: { name: "War of Annexation", goal: "annex" },
  rebellion: { name: "Rebellion", goal: "annex" },
  succession: { name: "War of Succession", goal: "annex" },
  independence: { name: "War of Independence", goal: "independence" }
} as const;

export type CasusBelli = keyof typeof CASUS_BELLI;
