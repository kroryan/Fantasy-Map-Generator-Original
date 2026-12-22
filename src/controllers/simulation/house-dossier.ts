// A noble house's dossier: its standing and lands, its family tree in portraits, a person's details and its chronicle
import { Controllers } from "@/controllers";
import { OFFICES, type Office, PERSON_TRAITS } from "@/data/simulation";
import { appoint, kill, makeHeir } from "@/model/simulation/sim-commands";
import {
  ageOf,
  alive,
  fullName,
  type House,
  nationOf,
  nations,
  type Person,
  person,
  sim,
  stateName
} from "@/model/simulation/sim-world";
import { Dates } from "@/model/story/dates";
import { Dialog } from "@/ui/dialog/dialog";
import { toast } from "@/ui/toasts";
import { t } from "@/utils/i18n";
import { ensureEl, findEl } from "@/utils/node-utils";
import { escapeHtml } from "@/utils/string-utils";
import { explain } from "./messages";
import { headwear, houseColor, portrait } from "./portrait";

const prefix = "houseDossier";
const MAX_TILES = 90;
const BADGES: Record<string, string> = {
  origin: "✦",
  throne: "♛",
  dynasty: "♚",
  loss: "✕",
  rebellion: "⚑",
  purge: "☠",
  exile: "➶",
  fealty: "✓",
  restore: "↺",
  moved: "➜",
  other: "•"
};

const STYLE = /* html */ `<style>
  .houseDossier { width: 34em; font-size: 0.9em }
  .houseDossier h4 { margin: 0.5em 0 0.2em; border-bottom: 1px solid #aaa }
  .houseDossier .grid { display: grid; grid-template-columns: 8em 1fr; gap: 0.1em 0.5em }
  .houseDossier .grid span:nth-child(odd) { color: #666 }
  .houseDossier .content { max-height: 85vh; overflow-y: auto }
  .houseDossier .tree { max-height: 22em; overflow: auto; padding: 0.2em }
  .houseDossier .tree ul { list-style: none; margin: 0; padding-left: 1.4em; border-left: 1px dashed #bbb }
  .houseDossier .tree > ul { padding-left: 0; border: none }
  .houseDossier .tree li { margin: 0.2em 0 }
  .houseDossier .couple { display: inline-flex; gap: 0.2em; align-items: center; padding: 0.1em 0.3em; border-radius: 4px; background: #f4f1ea }
  .houseDossier .tile { display: inline-flex; flex-direction: column; align-items: center; width: 5em; cursor: pointer; font-size: 0.85em; text-align: center; line-height: 1.1 }
  .houseDossier .tile.selected { outline: 2px solid #c9a227; border-radius: 4px }
  .houseDossier .tile.dead { color: #888 }
  .houseDossier .spouse { opacity: 0.85 }
  .houseDossier .trait { display: inline-block; padding: 0 0.3em; margin: 0.1em; border: 1px solid #bbb; border-radius: 3px }
  .houseDossier .card { display: flex; gap: 0.6em; padding: 0.3em; background: #faf8f2; border: 1px solid #ddd; border-radius: 4px }
  .houseDossier .chronicle { max-height: 12em; overflow-y: auto }
  .houseDossier .chronicle div { border-bottom: 1px dotted #ddd }
  .houseDossier .badge { display: inline-block; width: 1.2em; text-align: center }
  .houseDossier .link { cursor: pointer; text-decoration: underline dotted }
</style>`;

function open(houseId: number, personId = 0): void {
  const house = sim().houses[houseId];
  if (!house) return;
  const id = `${prefix}${houseId}`;
  Dialog.destroy(id);
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    /* html */ `<div id="${id}" class="dialog keep-open houseDossier">${STYLE}<div class="content">${render(house, personId)}</div></div>`
  );
  const element = ensureEl(id);
  let selected = personId;
  element.addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const state = target.closest<HTMLElement>("[data-state]");
    if (state) return void Controllers.NationDossier.open(Number(state.dataset.state));
    const tile = target.closest<HTMLElement>("[data-person]");
    if (tile) {
      const p = person(Number(tile.dataset.person));
      if (p?.house && p.house !== houseId) return void open(p.house, p.i);
      selected = Number(tile.dataset.person);
      redraw(house, selected);
      return;
    }
    const action = target.dataset.action;
    if (!action || !selected) return;
    const stateId = Number(target.dataset.stateId);
    const result =
      action === "kill" ? kill(selected) : action === "heir" ? makeHeir(stateId, selected) : appoint(stateId, selected);
    if (result.error) toast(explain(result.error), "warn");
    else toast(t("Done"), "success");
    Controllers.SimulationPanel.refresh(result.changes);
    redraw(house, selected);
  });
  Dialog.open(id, {
    title: `${t("House")} ${house.name}`,
    width: "auto",
    position: { my: "center", at: "center", of: "svg" },
    onClose: () => findEl(id)?.remove()
  });
}

function redraw(house: House, selected: number): void {
  const element = findEl(`${prefix}${house.i}`)?.querySelector(".content");
  if (element) element.innerHTML = render(house, selected);
}

const when = (m: number): string => {
  const { year, month } = options.map.lore.calendar;
  const total = year * 12 + month - 1 - (sim().month - m);
  return `${Dates.monthName((total % 12) + 1, undefined, true)} ${Math.floor(total / 12)}`;
};

const lifespan = (p: Person): string => `${p.born}–${p.died ?? ""}`;

function tile(p: Person, selected: number, spouse = false): string {
  const classes = ["tile", alive(p) ? "" : "dead", p.i === selected ? "selected" : "", spouse ? "spouse" : ""].join(
    " "
  );
  const tip = escapeHtml(`${fullName(p)} · ${p.traits.join(", ")}`);
  const office = p.office ? `<br /><i>${escapeHtml(OFFICES[p.office as Office]?.title ?? "Governor")}</i>` : "";
  return `<div class="${classes}" data-person="${p.i}" data-tip="${tip}">${portrait(p, { size: 34, crown: headwear(p) })}${escapeHtml(p.name)}<small>${lifespan(p)}</small>${office}</div>`;
}

/** The house's people as a tree: each born into it under their parent, with their spouse beside them */
function tree(house: House, selected: number): string {
  const people = Object.values(sim().people).filter(p => p.house === house.i);
  const inHouse = new Set(people.map(p => p.i));
  const roots = people
    .filter(p => !inHouse.has(p.father ?? 0) && !inHouse.has(p.mother ?? 0))
    .sort((a, b) => a.born - b.born);
  let tiles = 0;
  const node = (p: Person): string => {
    if (tiles++ > MAX_TILES) return "";
    const spouse = person(p.spouse);
    const children = p.children
      .map(id => person(id))
      .filter((child): child is Person => Boolean(child && child.house === house.i))
      .sort((a, b) => a.born - b.born);
    const kids = children.map(node).join("");
    return `<li><span class="couple">${tile(p, selected)}${spouse ? `♥${tile(spouse, selected, true)}` : ""}</span>${kids ? `<ul>${kids}</ul>` : ""}</li>`;
  };
  return `<ul>${roots.map(node).join("")}</ul>${tiles > MAX_TILES ? `<p>…</p>` : ""}`;
}

/** One person: their face, traits, skills, office and reigns, and what can be done with them */
function card(p: Person): string {
  const names = [t("Stewardship"), t("Martial"), t("Diplomacy"), t("Charisma")];
  const skills = p.skills.map((value, n) => `${names[n]} ${value}`).join(" · ");
  const traits = p.traits
    .map(
      trait =>
        `<span class="trait" data-tip="${escapeHtml(JSON.stringify(PERSON_TRAITS[trait] ?? {}))}">${escapeHtml(trait)}</span>`
    )
    .join("");
  const parents = [person(p.father), person(p.mother)].filter((parent): parent is Person => Boolean(parent));
  const spouse = person(p.spouse);
  const reigns = p.reigns
    .map(reign => `${escapeHtml(reign.name)} ${reign.from}–${reign.to ?? ""} (${reign.won}/${reign.lost})`)
    .join("; ");
  const rules = nations().find(nation => nation.ruler === p.i);
  const home = sim().houses[p.house]?.state ?? 0;
  const canAct = alive(p) && home && nationOf(home);
  const actions = canAct
    ? `<p><button data-action="appoint" data-state-id="${home}">${t("Appoint ruler")}</button>
       <button data-action="heir" data-state-id="${home}">${t("Make heir")}</button>
       <button data-action="kill">${t("Kill")}</button></p>`
    : "";
  return /* html */ `<div class="card">${portrait(p, { size: 72, crown: headwear(p) })}<div>
    <b>${escapeHtml(fullName(p))}</b>${rules ? ` · ${escapeHtml(stateName(rules.i))}` : ""}<br />
    ${alive(p) ? `${ageOf(p)} ${t("years")}` : `${lifespan(p)} (${ageOf(p)})`} · ${p.female ? "♀" : "♂"}${p.office ? ` · ${escapeHtml(p.office)}` : ""}${p.fame ? ` · ${t("Victories")} ${p.fame}` : ""}<br />
    ${traits}<br /><small>${skills}</small><br />
    ${parents.length ? `${t("Parents")}: ${parents.map(parent => `<span class="link" data-person="${parent.i}">${escapeHtml(parent.name)}</span>`).join(", ")}<br />` : ""}
    ${spouse ? `${t("Spouse")}: <span class="link" data-person="${spouse.i}">${escapeHtml(fullName(spouse))}</span><br />` : ""}
    ${reigns ? `${t("Reigns")}: ${reigns}` : ""}${actions}</div></div>`;
}

function render(house: House, selected: number): string {
  const people = Object.values(sim().people).filter(p => p.house === house.i);
  const living = people.filter(p => alive(p));
  const ruling = nations().filter(nation => nation.house === house.i);
  const notable = people
    .filter(p => p.reigns.length || p.fame >= 3 || p.epithet)
    .sort((a, b) => b.reigns.length - a.reigns.length || b.fame - a.fame)
    .slice(0, 8)
    .map(p => `<span class="link" data-person="${p.i}">${escapeHtml(fullName(p))}</span>`)
    .join(", ");
  const rows: [string, string][] = [
    [
      t("State"),
      house.state ? `<span class="link" data-state="${house.state}">${escapeHtml(stateName(house.state))}</span>` : "—"
    ],
    [t("Seat"), escapeHtml(pack.burgs[house.seat]?.name ?? "—")],
    [t("Rules"), ruling.map(nation => escapeHtml(stateName(nation.i))).join(", ") || "—"],
    [t("Founded"), String(house.founded)],
    [t("Influence"), String(Math.round(house.influence))],
    [t("Opinion"), String(Math.round(house.opinion))],
    [t("Lands"), house.holdings.map(id => escapeHtml(pack.provinces[id]?.name ?? "?")).join(", ") || "—"],
    [t("Members"), `${living.length} / ${people.length}`],
    [t("Fate"), escapeHtml(house.fate ?? "—") + (house.extinct ? ` · ${t("extinct")} ${house.extinct}` : "")]
  ];
  const grid = `<div class="grid">${rows.map(([label, value]) => `<span>${label}</span><span>${value}</span>`).join("")}</div>`;
  const log = [...house.log]
    .reverse()
    .map(
      entry =>
        `<div><span class="badge">${BADGES[entry.badge] ?? "•"}</span>${when(entry.m)} · ${escapeHtml(entry.text)}</div>`
    )
    .join("");
  const chosen = person(selected) ?? living.sort((a, b) => a.born - b.born)[0];
  return /* html */ `<div style="display:flex; gap:0.5em; align-items:center"><span style="display:inline-block; width:1.2em; height:1.6em; background:${houseColor(house.name)}; border-radius:0 0 0.6em 0.6em"></span><b style="font-size:1.2em">${t("House")} ${escapeHtml(house.name)}</b></div>
    ${grid}
    ${notable ? `<div>${t("Notable members")}: ${notable}</div>` : ""}
    ${chosen ? `<h4>${t("Person")}</h4>${card(chosen)}` : ""}
    <h4>${t("Family tree")}</h4><div class="tree">${tree(house, chosen?.i ?? 0)}</div>
    <h4>${t("Chronicle")}</h4><div class="chronicle">${log || "—"}</div>`;
}

export const HouseDossier = { open };
