# World Simulation

The map can be left to live: a month at a time its states raise taxes and armies, change rulers, make friends
and enemies, fight wars, lose provinces to rebels, and their peoples and faiths spread, split and are born. All of
the generator stays as it is: the simulation only changes the map through the models the editors use
(`States.setCells`, `States.found`, `States.merge`, `States.setRelation`, `Events`, `Religions.add`…), so every
editor, overview, renderer and export keeps working on the simulated map, while it runs and after.

Open it from **Tools → Simulation** or the omnibar ("World Simulation").

## Where it lives

| Part                                                | Holds                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| `src/model/simulation/sim-world.ts`                 | `pack.simulation` (`SimState`) and the helpers the parts share     |
| `src/model/simulation/simulation.ts`                | `Simulation.ensure/tick/reset`: the monthly order of things        |
| `src/model/simulation/sim-politics.ts`              | treasury, armies, rulers and succession, stability, diplomacy      |
| `src/model/simulation/sim-war.ts`                   | declaration, fronts, battles, landings, peace and cession          |
| `src/model/simulation/sim-society.ts`               | population growth, assimilation, conversion, new cultures, schisms |
| `src/data/simulation.ts`                            | ruler and state traits, titles, casus belli                        |
| `src/renderers/overlays/simulation-overlay.ts`      | occupied land hatched in the occupier's colour, recent battles     |
| `src/controllers/simulation/simulation-panel.ts`    | play, pause, speed, news, nations, wars, trends, settings          |
| `src/controllers/simulation/nation-dossier.ts`      | one state's ruler, house, strength, relations and news             |

`pack.simulation` is absent until the panel is first opened. It is saved as `.map` record 57 and is plain JSON.
It keeps per state (`Nation`): treasury, army (population points, as regiments count them), ruler and heir, the
houses that ruled, state faith, stability, war weariness, traits, opinions of other states, truces and trade
partners; the wars under way, the occupied cells, every cell's population cap, the news log (last 600 entries)
and a snapshot of world totals every half year. Settings (speed and the war, unrest, drift and growth multipliers)
travel with it.

## A month

1. The calendar (`options.map.lore.calendar`) moves a month on.
2. Each state collects taxes (population, less corruption, plus trade) and pays its army; vassals pay a tenth as
   tribute. Armies grow toward a size set by population, alert and war, and shrink when the treasury is empty.
3. Rulers age and die; monarchies pass the crown to the heir, or a new house takes it, or a pretender raises a
   third of the realm in a **war of succession**. Republics elect every five years; a very unstable state suffers
   a coup.
4. Stability drifts toward a target set by reign length, corruption, war weariness, the share of other peoples
   and faiths, debt and traits. Low stability makes the most restless province (foreign people, other faith,
   far from the capital, with its like-minded neighbours) **rebel**: it secedes with its provinces as a new state
   and the old one wages a war to take it back; rivals of the old state may back the rebels.
5. A state at peace, stable and solvent may pick a war against a weaker neighbour, with a casus belli of its
   situation: conquest, unification of its people, holy war, subjugation (vassalage), annexation, grudge. Allies
   and vassals are called in. Strong vassals with a low opinion fight for independence.
6. Every war moves its fronts cell by cell toward the enemy capitals, faster for the stronger side; mountains
   hold. Battles cost both sides men and give momentum; with no land front the attacker lands from the sea.
   Peace comes when one side's goal is met, the other's position collapses, or both are exhausted: the winner
   keeps the land it occupies, takes the beaten state as vassal, or annexes it. A capital in ceded land moves.
7. Every quarter opinions drift (shared people and faith, borders, strength, alliances, trade, traits), and
   alliances, trade agreements and relations follow them. Unclaimed land next to a state is settled.
8. Every year people take up the tongue and faith of their state, from its core outward; an old state that shares
   its people with others may become a people of its own (a new culture with the old one as its origin); unrest
   in a land of an organised faith breeds a new religion; corruption creeps up and reforms try to cut it.

Wars, battles, alliances and vassalages are written to `pack.events`, so the **Chronicle** shows them; coups,
new houses, peoples and faiths and peace treaties are written there as custom events.
