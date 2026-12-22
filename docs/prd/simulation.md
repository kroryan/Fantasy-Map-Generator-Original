# World Simulation

The map can be left to live: a month at a time its states raise taxes and armies, its noble houses are born,
marry, scheme and die out, rulers are crowned, elected and overthrown, alliances form and break, merchants trade,
wars are fought on land and sea, provinces rebel, fallen states come back, and peoples and faiths spread, split and
are born. All of the generator stays as it is: the simulation only changes the map through the models the editors
use (`States.setCells`, `States.found`, `States.merge`, `States.setForm`, `States.setRelation`, `Events`,
`Religions.add`…), so every editor, overview, renderer and export keeps working on the simulated map, while it
runs and after.

Open it from **Tools → Show → Simulation** or the omnibar ("World Simulation").

The panel and the dossiers are `keep-open` dialogs: opening an editor or clicking the map leaves them open and the
world running. Only what rebuilds the map closes them (`Dialog.closeAll(…, { all: true })`: a new map, loading,
the heightmap editor, wrapping). While an edit mode is on the world holds still, and open editors are refreshed
when borders change.

## Where it lives

| Part                                             | Holds                                                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/model/simulation/sim-world.ts`              | `pack.simulation` (`SimState`), its types and the helpers the parts share                |
| `src/model/simulation/simulation.ts`             | `Simulation.ensure/tick/reset`, the monthly order of things, save upgrade                |
| `src/model/simulation/sim-people.ts`             | people and houses: births, marriages, deaths, succession, court, noble unrest            |
| `src/model/simulation/sim-politics.ts`           | treasury, armies, levies, stability, ambitions, rebellions, restoration                  |
| `src/model/simulation/sim-diplomacy.ts`          | opinions, named alliances, trade agreements, goods                                       |
| `src/model/simulation/sim-war.ts`                | declaration, fronts, sieges, battles, sea control, landings, peace terms                 |
| `src/model/simulation/sim-society.ts`            | population growth, assimilation, conversion, new cultures, schisms                       |
| `src/model/simulation/sim-commands.ts`           | what the user may order: wars, peace, alliances, vassals, rulers, global resets          |
| `src/model/simulation/sim-trade.ts`              | the road and sea ways between trading partners, for the overlay                          |
| `src/data/simulation.ts`                         | person and state traits, polities, ethos, casus belli, goods, offices, titles            |
| `src/renderers/overlays/simulation-overlay.ts`   | occupation, sieges, battles, caravans and ships along trade ways                         |
| `src/controllers/simulation/simulation-panel.ts` | play, speed, and tabs: news, nations, wars, alliances, houses, history, trends, settings |
| `src/controllers/simulation/nation-dossier.ts`   | one state's government, court, houses, goods, relations, actions and news                |
| `src/controllers/simulation/house-dossier.ts`    | one house's lands, family tree, a person's details and actions, chronicle                |
| `src/controllers/simulation/portrait.ts`         | a person's face drawn as SVG from a seed, their culture, age, traits and house           |

`pack.simulation` is absent until the panel is first opened. It is saved as `.map` record 57 and is plain JSON
(`version: 2`); a version 1 save, whose rulers were not people, is upgraded on load: each ruler becomes the head of
a house. It keeps:

- per state (`Nation`): treasury and income, army (population points, as regiments count them), ruler and heir
  (person ids), ruling house and the houses that ruled, state faith, stability, war weariness, traits, opinions,
  truces, trade partners, goods, offices and governors, and when it last went to war or saw unrest;
- every person (`Person`) with parents, spouse, children, traits, four skills (stewardship, martial, diplomacy,
  charisma), fame, office, reigns and epithet; every house (`House`) with seat, holdings, influence, opinion of its
  ruler, fate and its own chronicle;
- the wars under way, named alliances, occupied and besieged cells, every cell's population cap, the fallen states
  (archive) and the lineage of every state that ever was, the news log (last 800 entries) and a snapshot of world
  totals every half year;
- the settings below.

## Settings

Four multipliers (war appetite, unrest, cultural drift, growth) and the speed; ten switches for what states may do
on their own (declare wars, form and leave alliances, wars of subjugation, vassal revolts and tribute, province
rebellions, civil wars and coups, revolts of noble houses, allies keeping what they take, giving up cut-off lands,
daughters inheriting equally); six waits in months (between province rebellions, house revolts and civil wars,
before another war, after being drawn into one, and the longest war). Global commands end all wars, dissolve all
alliances or clear the news, trends and house chronicles.

## A month

1. The calendar (`options.map.lore.calendar`) moves a month on.
2. Each state collects taxes (population, less corruption, scaled by its polity and steward, plus trade income
   from complementary goods and luxuries) and pays its army; vassals pay tribute. Armies grow toward a size set by
   population, alert and war, and shrink when the treasury is empty. A state facing far stronger foes may call an
   emergency levy.
3. Rulers age and die. Hereditary polities pass the crown along the line of the ruling house; a tribe follows its
   strongest; republics and federations elect from the great houses every term. A disputed succession may start a
   civil war; a very unstable state may suffer a coup. The court fills its offices (chancellor, steward, marshal,
   general) and sends governors to the largest provinces from the houses' people.
4. Stability drifts toward a target set by polity, reign, corruption, war weariness, foreign peoples and faiths,
   debt, overextension, governors and traits. Low stability makes the most restless province rebel; a long-fallen
   state may rise again where its people still live. A great house that hates its ruler may revolt for its lands,
   and several such houses may start a civil war (succession, overthrow, reform or secession). When rebels are
   crushed their house meets a fate: fealty, partial restoration, dispossession, purge or exile.
5. A state at peace, stable and solvent may pick a war with a casus belli of its situation: conquest, unification,
   holy war, conversion, subjugation, annexation, liberation, a claim on the throne, grudge or raid. Each casus
   belli has a goal (cede land, vassalize, annex, convert, take the throne, reform, liberate, reparations,
   independence). Allies, alliance members and vassals are called in.
6. Every war moves its fronts cell by cell; walled and citadel towns are besieged; generals lead and win fame or
   die; fleets fight for the sea, and the side that holds it may land. A small state whose capital falls may
   collapse; a larger one moves its court. Peace comes when a goal is met, a side collapses, both are exhausted or
   the longest war is reached, and the winner gets the terms of its goal.
7. Every quarter opinions drift (people, faith, borders, strength, alliances, trade, traits, chancellors), and
   alliances, trade agreements and relations follow them. Unclaimed land next to a state is settled.
8. Every year people are born, marry (royal marriages tie states) and die; houses gain and lose influence, branch
   and die out; people take up the tongue and faith of their state; new peoples and faiths are born; corruption
   creeps up; goods are reckoned; cut-off lands may be given up.

Wars, battles, alliances and vassalages are written to `pack.events`, so the **Chronicle** shows them; coups,
new houses, peoples and faiths and peace treaties are written there as custom events.
