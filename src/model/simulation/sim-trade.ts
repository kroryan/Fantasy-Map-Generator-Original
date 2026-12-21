// Ways trade takes between partners' capitals, along the map's roads and sea routes; not saved
import { living, nations } from "./sim-world";

interface TradeWay {
  a: number;
  b: number;
  cells: number[];
}

const cache = new Map<string, number[] | null>();
const MAX_STEPS = 4000;

/** The route cells between two cells, by the fewest hops, or null with no route */
function path(from: number, to: number): number[] | null {
  const routes = pack.cells.routes;
  if (!routes[from] || !routes[to]) return null;
  const previous = new Map<number, number>([[from, from]]);
  const queue = [from];
  for (let n = 0; n < queue.length && n < MAX_STEPS; n++) {
    const cell = queue[n];
    if (cell === to) break;
    for (const next of Object.keys(routes[cell] ?? {}).map(Number))
      if (!previous.has(next)) {
        previous.set(next, cell);
        queue.push(next);
      }
  }
  if (!previous.has(to)) return null;
  const way = [to];
  while (way[0] !== from) way.unshift(previous.get(way[0])!);
  return way;
}

const capitalCell = (stateId: number): number => pack.burgs[pack.states[stateId]?.capital ?? 0]?.cell ?? -1;

/** Every trade agreement's way, found once and kept while the capitals stay */
export function tradeWays(): TradeWay[] {
  const ways: TradeWay[] = [];
  for (const nation of nations())
    for (const partner of nation.trade) {
      if (partner < nation.i || !living(partner)) continue;
      const [from, to] = [capitalCell(nation.i), capitalCell(partner)];
      if (from < 0 || to < 0) continue;
      const key = `${from}-${to}`;
      if (!cache.has(key)) cache.set(key, path(from, to));
      const cells = cache.get(key);
      if (!cells || cells.length < 2) continue;
      ways.push({ a: nation.i, b: partner, cells });
    }
  return ways;
}

export function forgetTradeWays(): void {
  cache.clear();
}
