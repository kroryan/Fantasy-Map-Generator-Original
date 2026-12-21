// The simulation on the map: occupied land hatched in the occupier's colour, sieges, battles and trade on the move
import { forgetTradeWays, tradeWays } from "@/model/simulation/sim-trade";
import { lastBattles } from "@/model/simulation/sim-war";
import { findEl } from "@/utils/node-utils";
import { getIsolines } from "@/utils/path-utils";

const overlayId = "simulationOverlay";
const BATTLE_MONTHS = 3;

function ensureGroup(): SVGGElement | null {
  const existing = findEl<SVGGElement>(overlayId);
  if (existing) return existing;
  const viewbox = findEl("viewbox");
  if (!viewbox) return null;
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  group.id = overlayId;
  group.style.pointerEvents = "none";
  viewbox.insertBefore(group, findEl("burgIcons") ?? null);
  return group;
}

export function drawSimulationOverlay(): void {
  const simulation = pack.simulation;
  const group = ensureGroup();
  if (!group || !simulation) return;
  const { occupation, month } = simulation;
  const occupiers = new Set(Object.values(occupation));
  const isolines = occupiers.size ? getIsolines(pack, cell => occupation[cell] ?? null, { fill: true }) : {};

  const patterns = [...occupiers]
    .map(id => {
      const color = pack.states[id]?.color ?? "#000";
      return /* html */ `<pattern id="simOccupied${id}" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
        <rect width="2.2" height="5" fill="${color}" /></pattern>`;
    })
    .join("");
  const areas = Object.entries(isolines)
    .map(([id, { fill }]) =>
      fill
        ? /* html */ `<path d="${fill}" fill="url(#simOccupied${id})" stroke="${pack.states[+id]?.color ?? "#000"}" stroke-width="0.6" stroke-dasharray="2 1.5" opacity="0.85" />`
        : ""
    )
    .join("");

  while (lastBattles.length && month - lastBattles[0].m > BATTLE_MONTHS) lastBattles.shift();
  const battles = lastBattles
    .map(({ x, y, m, winner }) => {
      const fade = 1 - (month - m) / (BATTLE_MONTHS + 1);
      const color = pack.states[winner]?.color ?? "#000";
      return /* html */ `<g transform="translate(${x} ${y})" opacity="${fade.toFixed(2)}">
        <circle r="4.5" fill="#fff" stroke="${color}" stroke-width="1.2" />
        <text font-size="6" text-anchor="middle" dominant-baseline="central">⚔</text></g>`;
    })
    .join("");

  const sieges = Object.entries(simulation.siege)
    .map(([cell, months]) => {
      const burg = pack.burgs[pack.cells.burg[+cell]];
      if (!burg?.i) return "";
      return /* html */ `<g transform="translate(${burg.x} ${burg.y})"><circle r="5" fill="none" stroke="#b22" stroke-width="1" stroke-dasharray="1.5 1" />
        <text y="-6" font-size="4.5" text-anchor="middle" fill="#b22">${"▮".repeat(Math.min(4, Math.ceil(months)))}</text></g>`;
    })
    .join("");

  group.innerHTML = `<defs>${patterns}</defs>${trade(month)}${areas}${sieges}${battles}`;
}

/** Trade ways as faint lines, a caravan or a ship moving along each */
function trade(month: number): string {
  const { p, h } = pack.cells;
  return tradeWays()
    .map(({ a, b, cells }) => {
      const line = cells.map(cell => `${p[cell][0].toFixed(1)},${p[cell][1].toFixed(1)}`).join(" ");
      const span = cells.length - 1;
      const step = (month * 2 + a * 7 + b * 3) % (span * 2);
      const cell = cells[step <= span ? step : span * 2 - step];
      const [x, y] = p[cell];
      const marker = h[cell] < 20 ? "⛵" : "🐪";
      return /* html */ `<polyline points="${line}" fill="none" stroke="#c9a227" stroke-width="0.7" stroke-dasharray="1 2" opacity="0.7" />
        <text x="${x}" y="${y}" font-size="5" text-anchor="middle" dominant-baseline="central">${marker}</text>`;
    })
    .join("");
}

export function removeSimulationOverlay(): void {
  findEl(overlayId)?.remove();
  forgetTradeWays();
  lastBattles.length = 0;
}
