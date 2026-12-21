// A simulated state's dossier: its ruler and house, strength, standing, friends and foes, and its own news
import { Controllers } from "@/controllers";
import { CASUS_BELLI, RULER_TRAITS, STATE_TRAITS } from "@/data/simulation";
import { Military } from "@/model/political/military-generator";
import {
  alliesOf,
  nationOf,
  type Ruler,
  rulerName,
  sim,
  suzerainOf,
  vassalsOf,
  warsOf,
  year
} from "@/model/simulation/sim-world";
import { getPeople } from "@/model/units";
import { Dialog } from "@/ui/dialog/dialog";
import { zoomTo } from "@/ui/map/zoom";
import { t } from "@/utils/i18n";
import { ensureEl, findEl } from "@/utils/node-utils";
import { si } from "@/utils/number-utils";
import { escapeHtml } from "@/utils/string-utils";

const prefix = "nationDossier";

const STYLE = /* html */ `<style>
  .nationDossier { width: 24em; font-size: 0.9em }
  .nationDossier h4 { margin: 0.5em 0 0.2em; border-bottom: 1px solid #aaa }
  .nationDossier .grid { display: grid; grid-template-columns: 8em 1fr; gap: 0.1em 0.5em }
  .nationDossier .grid span:nth-child(odd) { color: #666 }
  .nationDossier .trait { display: inline-block; padding: 0 0.3em; margin: 0.1em; border: 1px solid #bbb; border-radius: 3px }
  .nationDossier .link { cursor: pointer; text-decoration: underline dotted }
  .nationDossier .news { max-height: 12em; overflow-y: auto }
  .nationDossier .news div { border-bottom: 1px dotted #ddd }
</style>`;

function open(stateId: number): void {
  const state = pack.states[stateId];
  const nation = nationOf(stateId);
  if (!state || state.removed || !nation) return;
  const id = `${prefix}${stateId}`;
  Dialog.destroy(id);
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    /* html */ `<div id="${id}" class="dialog nationDossier">${STYLE}${render(stateId)}</div>`
  );
  const element = ensureEl(id);
  element.addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const link = target.closest<HTMLElement>("[data-state]");
    if (link) open(Number(link.dataset.state));
    if (target.dataset.action === "locate") locate(stateId);
    if (target.dataset.action === "edit") Controllers.StateEditor.open(stateId);
  });
  Dialog.open(id, {
    title: state.fullName || state.name,
    width: "auto",
    position: { my: "right top", at: "right-10 top+10", of: "svg" },
    onClose: () => findEl(id)?.remove()
  });
}

function locate(stateId: number): void {
  const [x, y] = pack.states[stateId].pole ?? pack.cells.p[pack.states[stateId].center];
  zoomTo(x, y, 4, 1500);
}

const stateLink = (id: number): string =>
  `<span class="link" data-state="${id}">${escapeHtml(pack.states[id]?.name ?? "?")}</span>`;
const links = (ids: number[]): string => (ids.length ? ids.map(stateLink).join(", ") : "—");
const traits = (list: string[], table: Record<string, unknown>) =>
  list
    .filter(trait => trait in table)
    .map(trait => `<span class="trait">${escapeHtml(trait)}</span>`)
    .join("") || "—";

function person(stateId: number, ruler: Ruler | null): string {
  if (!ruler) return "—";
  return `${escapeHtml(rulerName(stateId, ruler))}, ${year() - ruler.born} ${t("years")} ${traits(ruler.traits, RULER_TRAITS)}`;
}

function render(stateId: number): string {
  const state = pack.states[stateId];
  const nation = nationOf(stateId)!;
  const culture = pack.cultures[state.culture]?.name ?? "—";
  const religion = pack.religions[nation.religion]?.name ?? "—";
  const capital = pack.burgs[state.capital]?.name ?? "—";
  const suzerain = suzerainOf(stateId);
  const wars = warsOf(stateId)
    .map(war => `${escapeHtml(war.name)} (${CASUS_BELLI[war.cb].name})`)
    .join("<br />");
  const rows: [string, string][] = [
    [t("Form"), escapeHtml(`${state.formName ?? ""} (${state.form ?? ""})`)],
    [t("Capital"), escapeHtml(capital)],
    [t("Culture"), escapeHtml(culture)],
    [t("State religion"), escapeHtml(religion)],
    [t("Founded"), String(nation.founded)],
    [t("Population"), si(getPeople(state.rural, state.urban))],
    [t("Troops"), si(Military.getTroops(nation.army))],
    [t("Treasury"), `${si(nation.treasury)} (${nation.income >= 0 ? "+" : ""}${si(nation.income)}/${t("month")})`],
    [t("Stability"), `${Math.round(nation.stability)}%`],
    [t("Corruption"), `${state.economy?.budget?.corruption ?? 0}%`],
    [t("War weariness"), `${Math.round(nation.weariness)}%`],
    [t("Cells"), String(state.cells ?? 0)]
  ];
  const relations: [string, string][] = [
    [t("Overlord"), suzerain ? stateLink(suzerain) : "—"],
    [t("Vassals"), links(vassalsOf(stateId))],
    [t("Allies"), links(alliesOf(stateId))],
    [t("Trade"), links(nation.trade)],
    [t("Wars"), wars || t("At peace")]
  ];
  const grid = (list: [string, string][]) =>
    `<div class="grid">${list.map(([label, value]) => `<span>${label}</span><span>${value}</span>`).join("")}</div>`;
  const news = sim()
    .log.filter(entry => entry.states.includes(stateId))
    .slice(-40)
    .reverse()
    .map(entry => `<div>${escapeHtml(entry.text)}</div>`)
    .join("");

  return /* html */ `<h4>${t("Ruler")}</h4>
    <div>${person(stateId, nation.ruler)}</div>
    <div>${t("Heir")}: ${person(stateId, nation.heir)}</div>
    <div>${t("Houses")}: ${nation.dynasties.map(escapeHtml).join(" → ")}</div>
    <h4>${t("State")}</h4>${grid(rows)}
    <div>${t("Traits")}: ${traits(nation.traits, STATE_TRAITS)}</div>
    <h4>${t("Diplomacy")}</h4>${grid(relations)}
    <h4>${t("Chronicle")}</h4><div class="news">${news || "—"}</div>
    <p><button data-action="locate">${t("Locate")}</button> <button data-action="edit">${t("Edit state")}</button></p>`;
}

export const NationDossier = { open };
