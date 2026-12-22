// A simulated state's dossier: its government and court, houses, goods, friends and foes, actions and its own news
import { Controllers } from "@/controllers";
import { CASUS_BELLI, GOODS, OFFICES, type Office, PERSON_TRAITS, STATE_TRAITS } from "@/data/simulation";
import { Military } from "@/model/political/military-generator";
import { act, appoint, type StateAction } from "@/model/simulation/sim-commands";
import { candidates } from "@/model/simulation/sim-people";
import {
  ageOf,
  alive,
  allianceOf,
  alliesOf,
  attributes,
  ethosOf,
  housesOf,
  membersOf,
  nationOf,
  nations,
  type Person,
  person,
  polityOf,
  rulerName,
  sim,
  stateName,
  suzerainOf,
  vassalsOf,
  warsOf
} from "@/model/simulation/sim-world";
import { getPeople } from "@/model/units";
import { Dialog } from "@/ui/dialog/dialog";
import { zoomTo } from "@/ui/map/zoom";
import { toast } from "@/ui/toasts";
import { t } from "@/utils/i18n";
import { ensureEl, findEl } from "@/utils/node-utils";
import { si } from "@/utils/number-utils";
import { escapeHtml } from "@/utils/string-utils";
import { explain } from "./messages";
import { crownOf, houseColor, portrait } from "./portrait";

const prefix = "nationDossier";

const STYLE = /* html */ `<style>
  .nationDossier { width: 27em; font-size: 0.9em }
  .nationDossier h4 { margin: 0.5em 0 0.2em; border-bottom: 1px solid #aaa }
  .nationDossier .grid { display: grid; grid-template-columns: 8em 1fr; gap: 0.1em 0.5em }
  .nationDossier .grid span:nth-child(odd) { color: #666 }
  .nationDossier .trait { display: inline-block; padding: 0 0.3em; margin: 0.1em; border: 1px solid #bbb; border-radius: 3px }
  .nationDossier .link { cursor: pointer; text-decoration: underline dotted }
  .nationDossier .news { max-height: 12em; overflow-y: auto }
  .nationDossier .content { max-height: 80vh; overflow-y: auto; padding-right: 0.3em }
  .nationDossier .news div { border-bottom: 1px dotted #ddd }
  .nationDossier .court { display: flex; gap: 0.6em; align-items: flex-start }
  .nationDossier .court .who { flex: 1 }
  .nationDossier .officials { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.3em; margin-top: 0.3em }
  .nationDossier .official { text-align: center; font-size: 0.9em; cursor: pointer }
  .nationDossier .swatch { display: inline-block; width: 0.8em; height: 0.8em; margin-right: 0.2em; vertical-align: middle }
  .nationDossier .actions { display: flex; flex-wrap: wrap; gap: 0.2em; align-items: center }
  .nationDossier .actions select { max-width: 11em }
</style>`;

function open(stateId: number): void {
  const state = pack.states[stateId];
  const nation = nationOf(stateId);
  if (!state || state.removed || !nation) return;
  const id = `${prefix}${stateId}`;
  Dialog.destroy(id);
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    /* html */ `<div id="${id}" class="dialog keep-open nationDossier">${STYLE}<div class="content">${render(stateId)}</div></div>`
  );
  const element = ensureEl(id);
  element.addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const house = target.closest<HTMLElement>("[data-house]");
    if (house)
      return void Controllers.HouseDossier.open(Number(house.dataset.house), Number(house.dataset.person) || 0);
    const link = target.closest<HTMLElement>("[data-state]");
    if (link) return void open(Number(link.dataset.state));
    const action = target.dataset.action;
    if (action === "locate") locate(stateId);
    else if (action === "edit") Controllers.StateEditor.open(stateId);
    else if (action === "appoint") {
      const chosen = Number(ensureEl<HTMLSelectElement>(`${id}Candidate`).value);
      apply(stateId, appoint(stateId, chosen));
    } else if (action) {
      const other = Number(findEl<HTMLSelectElement>(`${id}Target`)?.value ?? 0);
      apply(stateId, act(action as StateAction, stateId, other));
    }
  });
  Dialog.open(id, {
    title: state.fullName || state.name,
    width: "auto",
    position: { my: "right top", at: "right-10 top+10", of: "svg" },
    onClose: () => findEl(id)?.remove()
  });
}

function apply(stateId: number, { changes, error }: ReturnType<typeof act>): void {
  if (error) toast(explain(error), "warn");
  else toast(t("Done"), "success");
  Controllers.SimulationPanel.refresh(changes);
  const element = findEl(`${prefix}${stateId}`)?.querySelector(".content");
  if (element && nationOf(stateId)) element.innerHTML = render(stateId);
  else Dialog.close(`${prefix}${stateId}`);
}

function locate(stateId: number): void {
  const [x, y] = pack.states[stateId].pole ?? pack.cells.p[pack.states[stateId].center];
  zoomTo(x, y, 4, 1500);
}

const stateLink = (id: number): string => `<span class="link" data-state="${id}">${escapeHtml(stateName(id))}</span>`;
const links = (ids: number[]): string => (ids.length ? ids.map(stateLink).join(", ") : "—");
const chips = (list: string[], table?: Record<string, unknown>) =>
  list
    .filter(trait => !table || trait in table)
    .map(trait => `<span class="trait">${escapeHtml(trait)}</span>`)
    .join("") || "—";
const grid = (list: [string, string][]) =>
  `<div class="grid">${list.map(([label, value]) => `<span>${label}</span><span>${value}</span>`).join("")}</div>`;

function who(p: Person | undefined, stateId: number): string {
  if (!p) return "—";
  return `<span class="link" data-house="${p.house}" data-person="${p.i}">${escapeHtml(rulerName(stateId, p))}</span>, ${ageOf(p)} ${t("years")} ${chips(p.traits, PERSON_TRAITS)}`;
}

function official(stateId: number, office: Office): string {
  const nation = nationOf(stateId)!;
  const p = person(nation.offices[office]);
  if (!alive(p)) return `<div class="official">${OFFICES[office].title}<br />—</div>`;
  const skill = p.skills[OFFICES[office].skill];
  return `<div class="official" data-house="${p.house}" data-person="${p.i}">${portrait(p, { size: 36 })}<br />${OFFICES[office].title}<br />${escapeHtml(p.name)} (${skill})</div>`;
}

function render(stateId: number): string {
  const state = pack.states[stateId];
  const nation = nationOf(stateId)!;
  const ruler = person(nation.ruler);
  const heir = person(nation.heir);
  const culture = pack.cultures[state.culture]?.name ?? "—";
  const religion = pack.religions[nation.religion]?.name ?? "—";
  const capital = pack.burgs[state.capital]?.name ?? "—";
  const suzerain = suzerainOf(stateId);
  const polity = attributes(stateId);
  const wars = warsOf(stateId)
    .map(war => `${escapeHtml(war.name)} (${CASUS_BELLI[war.cb].name})`)
    .join("<br />");
  const alliance = allianceOf(stateId);
  const rows: [string, string][] = [
    [t("Form"), escapeHtml(`${state.formName ?? ""} (${state.form ?? ""})`)],
    [t("Government"), `${polityOf(stateId)} · ${ethosOf(stateId)}`],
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
  const modifiers = [
    `${t("Attack")} ×${polity.attack.toFixed(2)}`,
    `${t("Defense")} ×${polity.defense.toFixed(2)}`,
    `${t("Taxes")} ×${polity.tax.toFixed(2)}`,
    `${t("Trade")} ×${polity.trade.toFixed(2)}`
  ];
  const relations: [string, string][] = [
    [t("Overlord"), suzerain ? stateLink(suzerain) : "—"],
    [t("Vassals"), links(vassalsOf(stateId))],
    [t("Alliance"), alliance ? escapeHtml(alliance.name) : "—"],
    [t("Allies"), links(alliesOf(stateId))],
    [t("Trade"), links(nation.trade)],
    [t("Wars"), wars || t("At peace")]
  ];
  const houses = housesOf(stateId)
    .sort((a, b) => b.influence - a.influence)
    .map(house => {
      const crown = house.i === nation.house ? "♛ " : "";
      return `<div class="link" data-house="${house.i}"><span class="swatch" style="background:${houseColor(house.name)}"></span>${crown}${escapeHtml(house.name)} · ${t("Influence")} ${Math.round(house.influence)} · ${t("Opinion")} ${Math.round(house.opinion)} · ${membersOf(house.i).length}</div>`;
    })
    .join("");
  const goods =
    nation.goods.map(good => `<span class="trait" data-tip="${GOODS[good]}">${good}</span>`).join("") || "—";
  const news = sim()
    .log.filter(entry => entry.states.includes(stateId))
    .slice(-40)
    .reverse()
    .map(entry => `<div>${escapeHtml(entry.text)}</div>`)
    .join("");
  const others = nations()
    .filter(other => other.i !== stateId)
    .sort((a, b) => stateName(a.i).localeCompare(stateName(b.i)))
    .map(other => `<option value="${other.i}">${escapeHtml(stateName(other.i))}</option>`)
    .join("");
  const pretenders = candidates(nation)
    .slice(0, 12)
    .map(
      p => `<option value="${p.i}">${escapeHtml(p.name)} (${escapeHtml(sim().houses[p.house]?.name ?? "—")})</option>`
    )
    .join("");
  const id = `${prefix}${stateId}`;
  const button = (action: string, label: string) => `<button data-action="${action}">${label}</button>`;

  return /* html */ `<h4>${t("Court")}</h4>
    <div class="court">${ruler ? portrait(ruler, { size: 64, crown: crownOf(stateId) }) : ""}
      <div class="who"><div><b>${t("Ruler")}</b>: ${who(ruler, stateId)}</div>
      <div>${t("Heir")}: ${who(heir, stateId)}</div>
      <div>${t("Houses")}: ${nation.dynasties.map(escapeHtml).join(" → ")}</div>
      <div>${t("Governors")}: ${Object.keys(nation.governors).length}</div></div></div>
    <div class="officials">${(["chancellor", "steward", "marshal"] as Office[]).map(office => official(stateId, office)).join("")}</div>
    <h4>${t("State")}</h4>${grid(rows)}
    <div>${chips(modifiers)}</div>
    <div>${t("Traits")}: ${chips(nation.traits, STATE_TRAITS)}</div>
    <div>${t("Goods")}: ${goods}</div>
    <h4>${t("Noble houses")}</h4>${houses || "—"}
    <h4>${t("Diplomacy")}</h4>${grid(relations)}
    <h4>${t("Actions")}</h4>
    <div class="actions"><select id="${id}Target">${others}</select>
      ${button("war", t("Declare war"))}${button("peace", t("Make peace"))}${button("ally", t("Ally"))}
      ${button("vassalize", t("Vassalize"))}${button("release", t("Release vassal"))}${button("annex", t("Annex"))}
      ${button("trade", t("Trade agreement"))}${button("untrade", t("Cancel trade"))}</div>
    <div class="actions">${button("leave", t("Leave alliance"))}${button("independence", t("Declare independence"))}
      ${button("rebellion", t("Incite rebellion"))}${button("civil", t("Start civil war"))}</div>
    <div class="actions"><select id="${id}Candidate">${pretenders}</select>${button("appoint", t("Appoint ruler"))}</div>
    <h4>${t("Chronicle")}</h4><div class="news">${news || "—"}</div>
    <p><button data-action="locate">${t("Locate")}</button> <button data-action="edit">${t("Edit state")}</button></p>`;
}

export const NationDossier = { open };
