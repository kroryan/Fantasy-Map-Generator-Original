// Portraits of simulated people, drawn from their id: the same person always looks the same
import { ageOf, alive, houseOf, type Person, sim } from "@/model/simulation/sim-world";

const SKINS = ["#f6d7c3", "#eec1a2", "#e0ac8a", "#c68a65", "#a86f4c", "#8a5638", "#6b4129", "#f1cfa0"];
const HAIRS = ["#1f1a17", "#3b2a20", "#5a3a22", "#7a4b2a", "#a0522d", "#b8873f", "#d9b56b", "#8c2f1b"];
const EYES = ["#3b2a20", "#5a3a22", "#2f5d8a", "#4a7a4a", "#6d6d6d", "#7a5c2e"];

function hash(text: string): number {
  let h = 2166136261;
  for (let n = 0; n < text.length; n++) h = Math.imul(h ^ text.charCodeAt(n), 16777619);
  return h >>> 0;
}

/** A small seeded random stream */
function stream(seed: number): () => number {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A house's colour, from its name */
export const houseColor = (name: string): string => `hsl(${hash(name) % 360} 45% 42%)`;

function grey(color: string, age: number): string {
  if (age < 45) return color;
  const share = Math.min(1, (age - 45) / 30);
  const [r, g, b] = [1, 3, 5].map(n => parseInt(color.slice(n, n + 2), 16));
  const mix = (v: number) => Math.round(v + (200 - v) * share);
  return `rgb(${mix(r)} ${mix(g)} ${mix(b)})`;
}

interface PortraitOptions {
  size?: number; // px
  crown?: "crown" | "circlet" | "laurel" | "mitre";
  culture?: number;
}

/** An SVG portrait: kin share a skin and hair, each face its own features */
export function portrait(p: Person, { size = 48, crown, culture }: PortraitOptions = {}): string {
  const house = houseOf(p);
  const folk = culture ?? (house ? (pack.states[house.state]?.culture ?? 0) : 0);
  const kin = stream(hash(`culture${folk}`));
  const rnd = stream(hash(`person${p.i}`));
  const pickNear = (list: string[], base: number, spread: number) =>
    list[(base + Math.floor(rnd() * spread) + list.length) % list.length];
  const skin = pickNear(SKINS, Math.floor(kin() * SKINS.length), 2);
  const age = ageOf(p);
  const hair = grey(pickNear(HAIRS, Math.floor(kin() * HAIRS.length), 3), age);
  const eye = pickNear(EYES, Math.floor(kin() * EYES.length), 2);
  const robe = house ? houseColor(house.name) : "#6b6b6b";
  const child = age < 14;
  const male = !p.female;

  const faceW = 15 + rnd() * 4 - (child ? 1 : 0);
  const faceH = 19 + rnd() * 4 - (child ? 3 : 0);
  const cy = 38;
  const eyeY = cy - 2 + rnd() * 2;
  const eyeGap = 6 + rnd() * 1.5;
  const eyeR = child ? 1.9 : 1.4 + rnd() * 0.4;
  const browTilt = p.traits.some(t => t === "Cruel" || t === "Wrathful")
    ? 1.4
    : p.traits.includes("Content")
      ? -0.6
      : rnd() - 0.5;
  const smile = p.traits.some(t => t === "Cruel" || t === "Paranoid")
    ? -1.5
    : p.traits.some(t => t === "Charismatic" || t === "Gregarious")
      ? 2
      : rnd() * 2 - 0.5;
  const style = Math.floor(rnd() * 4);
  const beard = male && age >= 18 && rnd() < 0.6 + kin() * 0.3;
  const bald = male && age > 45 && rnd() < 0.35;

  const parts: string[] = [];
  parts.push(`<rect width="64" height="80" rx="6" fill="${robe}" opacity="0.18"/>`);
  if (!male && !bald && style !== 1)
    // long hair behind the shoulders
    parts.push(
      `<path d="M${32 - faceW - 3},${cy - 6} Q32,${cy - faceH - 12} ${32 + faceW + 3},${cy - 6} L${32 + faceW + 5},${cy + 24} L${32 - faceW - 5},${cy + 24} Z" fill="${hair}"/>`
    );
  parts.push(`<path d="M8,80 Q10,${cy + 22} 32,${cy + 20} Q54,${cy + 22} 56,80 Z" fill="${robe}"/>`);
  parts.push(
    `<path d="M24,${cy + 20} L32,${cy + 28} L40,${cy + 20}" fill="none" stroke="#f2e6c8" stroke-width="1.6"/>`
  );
  parts.push(`<rect x="27" y="${cy + 10}" width="10" height="12" fill="${skin}"/>`);
  parts.push(
    `<ellipse cx="${32 - faceW}" cy="${cy}" rx="2.4" ry="3.6" fill="${skin}"/><ellipse cx="${32 + faceW}" cy="${cy}" rx="2.4" ry="3.6" fill="${skin}"/>`
  );
  parts.push(`<ellipse cx="32" cy="${cy}" rx="${faceW}" ry="${faceH}" fill="${skin}"/>`);
  if (age > 50) {
    const lines = Math.min(3, Math.floor((age - 45) / 10));
    for (let n = 0; n < lines; n++)
      parts.push(
        `<path d="M${26 - n},${cy - faceH + 7 + n * 2.5} Q32,${cy - faceH + 6 + n * 2.5} ${38 + n},${cy - faceH + 7 + n * 2.5}" stroke="#00000033" fill="none" stroke-width="0.6"/>`
      );
    parts.push(
      `<path d="M24,${cy + 6} q2,3 4,3 M40,${cy + 6} q-2,3 -4,3" stroke="#00000030" fill="none" stroke-width="0.6"/>`
    );
  }
  for (const side of [-1, 1]) {
    const x = 32 + side * eyeGap;
    parts.push(`<ellipse cx="${x}" cy="${eyeY}" rx="${eyeR + 1.2}" ry="${eyeR + 0.4}" fill="#fff"/>`);
    parts.push(
      `<circle cx="${x}" cy="${eyeY}" r="${eyeR}" fill="${eye}"/><circle cx="${x + 0.4}" cy="${eyeY - 0.4}" r="0.4" fill="#fff"/>`
    );
    parts.push(
      `<path d="M${x - 3},${eyeY - 4} L${x + 3},${eyeY - 4 - side * browTilt}" stroke="${hair}" stroke-width="${male ? 1.3 : 0.9}" stroke-linecap="round"/>`
    );
  }
  const noseLen = 4 + rnd() * 3;
  parts.push(
    `<path d="M32,${eyeY + 1} l-1.6,${noseLen} q1.6,1 3,0" stroke="#00000045" fill="none" stroke-width="0.8"/>`
  );
  const mouthY = cy + faceH * 0.5;
  parts.push(
    `<path d="M28,${mouthY} Q32,${mouthY + smile} 36,${mouthY}" stroke="#7a2e2e" fill="none" stroke-width="1.1" stroke-linecap="round"/>`
  );
  if (!p.female && rnd() < 0.2 && !child)
    parts.push(`<circle cx="${32 + (rnd() > 0.5 ? 9 : -9)}" cy="${cy + 6}" r="0.6" fill="#00000055"/>`);
  if (p.female && rnd() < 0.5)
    parts.push(
      `<ellipse cx="25" cy="${cy + 5}" rx="2.2" ry="1.2" fill="#e88" opacity="0.35"/><ellipse cx="39" cy="${cy + 5}" rx="2.2" ry="1.2" fill="#e88" opacity="0.35"/>`
    );
  if (beard) {
    const full = rnd() < 0.6;
    parts.push(
      full
        ? `<path d="M${32 - faceW + 1},${cy + 2} Q${32 - faceW + 2},${cy + faceH + 6} 32,${cy + faceH + 8} Q${32 + faceW - 2},${cy + faceH + 6} ${32 + faceW - 1},${cy + 2} Q${32 + faceW - 4},${mouthY + 4} 32,${mouthY + 3} Q${32 - faceW + 4},${mouthY + 4} ${32 - faceW + 1},${cy + 2} Z" fill="${hair}"/>`
        : `<path d="M27,${mouthY - 2} Q32,${mouthY - 4} 37,${mouthY - 2} L36,${mouthY - 0.5} Q32,${mouthY - 2} 28,${mouthY - 0.5} Z" fill="${hair}"/>`
    );
  }
  if (!bald) {
    const top = cy - faceH;
    const hairShapes = [
      `M${32 - faceW - 1},${cy - 2} Q${32 - faceW},${top - 5} 32,${top - 5} Q${32 + faceW},${top - 5} ${32 + faceW + 1},${cy - 2} Q${32 + faceW - 3},${top + 4} 32,${top + 5} Q${32 - faceW + 3},${top + 4} ${32 - faceW - 1},${cy - 2} Z`,
      `M${32 - faceW - 1},${cy} Q${32 - faceW - 2},${top - 6} 32,${top - 6} Q${32 + faceW + 2},${top - 6} ${32 + faceW + 1},${cy} L${32 + faceW - 2},${top + 6} Q32,${top + 1} ${32 - faceW + 2},${top + 6} Z`,
      `M${32 - faceW},${cy - 4} Q${30},${top - 7} ${32 + faceW},${cy - 4} Q${36},${top + 3} ${32 - faceW},${cy - 4} Z`,
      `M${32 - faceW - 1},${cy - 1} Q32,${top - 9} ${32 + faceW + 1},${cy - 1} Q${32 + faceW},${top + 2} 32,${top + 3} Q${32 - faceW},${top + 2} ${32 - faceW - 1},${cy - 1} Z`
    ];
    parts.push(`<path d="${hairShapes[style]}" fill="${hair}"/>`);
    if (p.female && style === 1) parts.push(`<circle cx="32" cy="${top - 7}" r="5" fill="${hair}"/>`);
  } else
    parts.push(
      `<path d="M${32 - faceW},${cy - 2} q-1,-6 2,-8 M${32 + faceW},${cy - 2} q1,-6 -2,-8" stroke="${hair}" stroke-width="2.2" fill="none"/>`
    );

  const headTop = cy - faceH - 4;
  if (crown === "crown")
    parts.push(
      `<path d="M20,${headTop + 2} L22,${headTop - 8} L27,${headTop - 2} L32,${headTop - 10} L37,${headTop - 2} L42,${headTop - 8} L44,${headTop + 2} Z" fill="#e0b431" stroke="#8a6a10" stroke-width="0.7"/><circle cx="32" cy="${headTop - 1}" r="1.4" fill="#b3202a"/>`
    );
  if (crown === "circlet")
    parts.push(
      `<path d="M21,${headTop + 3} Q32,${headTop - 1} 43,${headTop + 3}" stroke="#d8c06a" stroke-width="1.8" fill="none"/>`
    );
  if (crown === "laurel")
    parts.push(
      `<path d="M20,${headTop + 4} Q32,${headTop - 3} 44,${headTop + 4}" stroke="#4f7d34" stroke-width="2.4" fill="none" stroke-dasharray="2.5 1.2"/>`
    );
  if (crown === "mitre")
    parts.push(
      `<path d="M23,${headTop + 3} L26,${headTop - 11} L32,${headTop - 15} L38,${headTop - 11} L41,${headTop + 3} Z" fill="#f2ecd8" stroke="#b39a42" stroke-width="0.8"/><path d="M32,${headTop - 13} V${headTop + 2}" stroke="#b39a42" stroke-width="1.2"/>`
    );

  const dead = !alive(p);
  const style2 = dead ? ' style="filter: grayscale(1); opacity: 0.75"' : "";
  return `<svg class="portrait" viewBox="0 0 64 80" width="${size}" height="${size * 1.25}"${style2}>${parts.join("")}</svg>`;
}

/** The headwear a ruler of a state wears */
export function crownOf(stateId: number): PortraitOptions["crown"] {
  const form = pack.states[stateId]?.form;
  if (form === "Theocracy") return "mitre";
  if (form === "Republic" || form === "Union") return "laurel";
  return "crown";
}

/** Whether a person rules or is heir somewhere, for their portrait */
export function headwear(p: Person): PortraitOptions["crown"] {
  for (const nation of Object.values(sim().nations)) {
    if (nation.ruler === p.i && alive(p)) return crownOf(nation.i);
    if (nation.heir === p.i) return "circlet";
  }
  return undefined;
}
