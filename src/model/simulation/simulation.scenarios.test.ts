// A real map lived through for a century: the world changes and stays whole
import { beforeAll, describe, expect, it, vi } from "vitest";
import { generateMap, newViolations, violations } from "@/model/real-map.testing";
import { Events } from "@/model/story/events";
import { living } from "./sim-world";
import { Simulation } from "./simulation";

beforeAll(() => vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} }));

describe("World simulation", () => {
  it("lives a century of wars, rulers and revolts and keeps the map whole", async () => {
    options.generation.states.limit = 18;
    await generateMap({ seed: "simulation-century", points: 4000 });
    const before = violations();
    const statesBefore = pack.states.map(state => (living(state.i) ? state.cells : 0));
    const state = Simulation.ensure();
    state.settings.wars = 2;
    state.settings.rebellions = 1.5;
    const startYear = options.map.lore.calendar.year;

    for (let month = 0; month < 1200; month++) Simulation.tick();

    expect(options.map.lore.calendar.year).toBe(startYear + 100);
    const { cells, states } = pack;
    for (const cell of cells.i)
      if (cells.h[cell] >= 20) expect(cells.state[cell] === 0 || living(cells.state[cell])).toBe(true);
    for (const [cell, occupier] of Object.entries(state.occupation)) {
      expect(living(occupier)).toBe(true);
      expect(living(cells.state[Number(cell)])).toBe(true);
    }
    for (const stateData of states) if (living(stateData.i)) expect(state.nations[stateData.i]).toBeDefined();
    for (const war of state.wars) expect([...war.attackers, ...war.defenders].every(living)).toBe(true);
    for (const nation of Object.values(state.nations)) {
      const ruler = state.people[nation.ruler];
      expect(ruler?.died).toBeUndefined();
      expect(state.houses[nation.house]?.extinct).toBeUndefined();
    }
    for (const alliance of state.alliances) expect(alliance.members.filter(living).length).toBeGreaterThan(1);
    expect(Object.values(state.houses).some(house => house.log.length > 1)).toBe(true);
    expect(Object.values(state.people).some(p => p.born > startYear)).toBe(true);

    const kinds = new Set(state.log.map(entry => entry.kind));
    expect(kinds.has("war")).toBe(true);
    expect(kinds.has("peace")).toBe(true);
    expect(kinds.has("ruler")).toBe(true);
    expect(Events.list({ type: "battle" }).length).toBeGreaterThan(0);
    const changed = states.some((stateData, i) => (living(i) ? stateData.cells : 0) !== statesBefore[i]);
    expect(changed).toBe(true);
    expect(state.stats.length).toBeGreaterThan(150);

    expect(newViolations(before)).toEqual([]);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  }, 600_000);
});
