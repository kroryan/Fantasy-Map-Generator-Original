// The simulation on the map: occupied land hatched in the occupier's colour, fronts and the battles of the last months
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

  group.innerHTML = `<defs>${patterns}</defs>${areas}${battles}`;
}

export function removeSimulationOverlay(): void {
  findEl(overlayId)?.remove();
  lastBattles.length = 0;
}
