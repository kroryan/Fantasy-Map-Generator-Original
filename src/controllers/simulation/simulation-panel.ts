// The world simulation's control panel: play, pause, speed, and tabs on the news, nations, wars, houses and history
import { Controllers } from "@/controllers";
import { TERRITORY } from "@/controllers/assistant/fields";
import { CASUS_BELLI } from "@/data/simulation";
import { Military } from "@/model/political/military-generator";
import { clearHistory, dissolveAlliances, endAllWars } from "@/model/simulation/sim-commands";
import {
  alive,
  type LogEntry,
  membersOf,
  nationOf,
  nations,
  person,
  polityOf,
  population,
  type SimSettings,
  type Snapshot,
  sim,
  stateName,
  type TickChanges
} from "@/model/simulation/sim-world";
import { Simulation } from "@/model/simulation/simulation";
import { Dates } from "@/model/story/dates";
import { getPeople } from "@/model/units";
import { Layers } from "@/renderers/layers";
import { drawSimulationOverlay, removeSimulationOverlay } from "@/renderers/overlays/simulation-overlay";
import { Dialog } from "@/ui/dialog/dialog";
import { toast } from "@/ui/toasts";
import { t } from "@/utils/i18n";
import { log } from "@/utils/logger";
import { ensureEl, findEl } from "@/utils/node-utils";
import { si } from "@/utils/number-utils";
import { escapeHtml } from "@/utils/string-utils";
import { explain } from "./messages";
import { houseColor, portrait } from "./portrait";

const id = "simulationPanel";
const SPEEDS = [1, 2, 4, 8, 16, 32];
const REDRAW_MS = { territory: 1500, society: 3000, military: 350 };
const TOAST_MS = 2000;
type Tab = "news" | "nations" | "wars" | "alliances" | "houses" | "history" | "trends" | "settings";

let timer: number | null = null;
let playing = false;
let tab: Tab = "news"; // remembered between openings
let majorOnly = false;
const pending = { territory: false, cultures: false, religions: false };
const lastDrawn = { territory: 0, society: 0, military: 0 };
let lastToast = 0;

const STYLE = /* html */ `<style>
  #simulationPanel { width: 32em; font-size: 0.9em }
  #simulationPanel .simBar { display: flex; gap: 0.3em; align-items: center; flex-wrap: wrap }
  #simulationPanel .simDate { font-weight: bold; font-size: 1.15em; min-width: 9em }
  #simulationPanel .simTotals { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.1em 0.6em; margin: 0.4em 0; color: #444 }
  #simulationPanel .simTabs { display: flex; flex-wrap: wrap; gap: 0.2em; border-bottom: 1px solid #aaa; margin-bottom: 0.3em }
  #simulationPanel .simTabs button.pressed { font-weight: bold }
  #simulationPanel .simBody { width: 37em; max-height: 26em; overflow: auto; white-space: normal }
  #simulationPanel .simNews div { padding: 0.1em 0; border-bottom: 1px dotted #ddd; cursor: pointer }
  #simulationPanel .simNews .major { font-weight: bold }
  #simulationPanel .simNews .when { color: #777; margin-right: 0.3em }
  #simulationPanel table { width: 100%; border-collapse: collapse }
  #simulationPanel td, #simulationPanel th { padding: 0.1em 0.25em; text-align: right; white-space: nowrap }
  #simulationPanel td:first-child, #simulationPanel th:first-child { text-align: left }
  #simulationPanel tr[data-state], #simulationPanel tr[data-house] { cursor: pointer }
  #simulationPanel tr[data-state]:hover, #simulationPanel tr[data-house]:hover { background: #eef }
  #simulationPanel .link { cursor: pointer; text-decoration: underline dotted }
  #simulationPanel .swatch { display: inline-block; width: 0.8em; height: 0.8em; margin-right: 0.3em; vertical-align: middle }
  #simulationPanel .score { height: 0.6em; background: #c33; position: relative }
  #simulationPanel .score > div { height: 100%; background: #36c }
  #simulationPanel .trend { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4em }
  #simulationPanel .trend svg { width: 100%; height: 4em; background: #f6f6f6 }
  #simulationPanel .setting { display: grid; grid-template-columns: 1fr 8em 2.5em; align-items: center; gap: 0.3em }
  #simulationPanel .toggles { display: grid; grid-template-columns: 1fr 1fr; gap: 0.1em 0.6em; margin: 0.4em 0 }
  #simulationPanel .params { display: grid; grid-template-columns: 1fr 4.5em; gap: 0.1em 0.6em; align-items: center }
  #simulationPanel .params input { width: 4em }
  #simulationPanel h4 { margin: 0.5em 0 0.2em; border-bottom: 1px solid #aaa }
  #simulationPanel .portrait { vertical-align: middle; margin-right: 0.3em }
  #simulationPanel ul.lineage { margin: 0; padding-left: 1.1em }
  #simulationPanel ul.lineage li { margin: 0.1em 0 }
  #simulationPanel .dead { color: #888 }
</style>`;

function open(): void {
  Simulation.ensure();
  if (Dialog.isOpen(id)) return;
  findEl(id)?.remove();
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    /* html */ `<div id="${id}" class="dialog keep-open">${STYLE}${renderShell()}</div>`
  );
  addListeners();
  render();
  drawSimulationOverlay();
  Dialog.open(id, {
    title: t("World Simulation"),
    width: "auto",
    position: { my: "left top", at: "left+10 top+10", of: "svg" },
    onClose: close
  });
}

function close(): void {
  pause();
  removeSimulationOverlay();
  findEl(id)?.remove();
}

function renderShell(): string {
  const speeds = SPEEDS.map(speed => `<option value="${speed}">${speed}×</option>`).join("");
  const tabs: [Tab, string][] = [
    ["news", t("News")],
    ["nations", t("Nations")],
    ["wars", t("Wars")],
    ["alliances", t("Alliances")],
    ["houses", t("Houses")],
    ["history", t("History")],
    ["trends", t("Trends")],
    ["settings", t("Settings")]
  ];
  return /* html */ `<div class="simBar">
      <span class="simDate" id="simDate"></span>
      <button id="simPlay" data-tip="${t("Play or pause the simulation")}">▶</button>
      <button id="simMonth" data-tip="${t("Simulate one month")}">+1 ${t("month")}</button>
      <button id="simYear" data-tip="${t("Simulate one year")}">+1 ${t("year")}</button>
      <select id="simSpeed" data-tip="${t("Months simulated each second")}">${speeds}</select>
    </div>
    <div class="simTotals" id="simTotals"></div>
    <div class="simTabs">${tabs.map(([key, label]) => `<button data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="simBody" id="simBody"></div>`;
}

function addListeners(): void {
  ensureEl("simPlay").addEventListener("click", () => (playing ? pause() : play()));
  ensureEl("simMonth").addEventListener("click", () => step(1));
  ensureEl("simYear").addEventListener("click", () => step(12));
  const speed = ensureEl<HTMLSelectElement>("simSpeed");
  speed.value = String(sim().settings.speed);
  speed.addEventListener("change", () => {
    sim().settings.speed = Number(speed.value);
  });
  for (const button of ensureEl(id).querySelectorAll<HTMLButtonElement>(".simTabs button"))
    button.addEventListener("click", () => {
      tab = button.dataset.tab as Tab;
      render(true);
    });
  ensureEl("simBody").addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const house = target.closest<HTMLElement>("[data-house]");
    if (house) {
      Controllers.HouseDossier.open(Number(house.dataset.house));
      return;
    }
    const row = target.closest<HTMLElement>("[data-state]");
    if (row && nationOf(Number(row.dataset.state))) Controllers.NationDossier.open(Number(row.dataset.state));
    if (target.id === "simMajorOnly") {
      majorOnly = (target as HTMLInputElement).checked;
      render();
    }
    const command = target.dataset.command;
    if (command) runCommand(command);
  });
  ensureEl("simBody").addEventListener("change", event => {
    const input = event.target as HTMLInputElement;
    const key = input.dataset.setting as keyof SimSettings | undefined;
    if (!key) return;
    const settings = sim().settings as unknown as Record<string, number | boolean>;
    settings[key] = input.type === "checkbox" ? input.checked : Math.max(0, Number(input.value) || 0);
    const output = input.parentElement?.querySelector("output");
    if (output) output.textContent = input.value;
  });
}

// running

function play(): void {
  if (playing) return;
  playing = true;
  Layers.show("states", "borders", "military");
  ensureEl("simPlay").textContent = "❚❚";
  schedule();
}

function pause(): void {
  playing = false;
  if (timer) clearTimeout(timer);
  timer = null;
  findEl("simPlay")?.replaceChildren("▶");
  flush(true);
}

function schedule(): void {
  if (!playing) return;
  timer = window.setTimeout(() => {
    if (!pack.simulation) return pause();
    if (!options.app.mode) step(1); // an edit mode holds the world still until it ends
    schedule();
  }, 1000 / sim().settings.speed);
}

function step(months: number): void {
  try {
    for (let n = 0; n < months; n++) {
      const changes = Simulation.tick();
      note(changes);
      for (const entry of changes.log) if (entry.major) announce(entry);
    }
  } catch (error) {
    log.error("Simulation error", error);
    toast(t("Simulation error, paused"), "error");
    pause();
  }
  flush(months > 1 || !playing);
  render();
}

function note(changes: TickChanges): void {
  pending.territory ||= changes.territory;
  pending.cultures ||= changes.cultures;
  pending.religions ||= changes.religions;
}

/** After a change made by hand: redraw the map and the panel */
function refresh(changes: TickChanges): void {
  if (!pack.simulation) return;
  note(changes);
  pending.territory = true;
  flush(true);
  render(true);
}

function announce(entry: LogEntry): void {
  const now = performance.now();
  if (now - lastToast > TOAST_MS) {
    toast(entry.text, "info");
    lastToast = now;
  }
  if (sim().settings.pauseOnMajor && playing) pause();
}

/** Redraw what changed, no oftener than each layer can bear */
function flush(force: boolean): void {
  if (!pack.simulation) return;
  const now = performance.now();
  if (pending.territory && (force || now - lastDrawn.territory > REDRAW_MS.territory)) {
    Layers.draw(...TERRITORY);
    pending.territory = false;
    lastDrawn.territory = lastDrawn.military = now;
    refreshEditors();
  }
  if ((pending.cultures || pending.religions) && (force || now - lastDrawn.society > REDRAW_MS.society)) {
    if (pending.cultures) Layers.draw("cultures");
    if (pending.religions) Layers.draw("religions");
    pending.cultures = pending.religions = false;
    lastDrawn.society = now;
  }
  if (force || now - lastDrawn.military > REDRAW_MS.military) {
    Layers.draw("military");
    lastDrawn.military = now;
  }
  drawSimulationOverlay();
}

/** Open editors show the world as it is now; the one being typed in is left alone */
function refreshEditors(): void {
  for (const element of document.querySelectorAll<HTMLElement>(".dialog[id]:not(.keep-open)")) {
    if (!Dialog.isOpen(element.id) || element.contains(document.activeElement)) continue;
    try {
      Dialog.refresh(element.id);
    } catch (error) {
      log.warn(`Cannot refresh ${element.id}`, error);
    }
  }
}

function runCommand(command: string): void {
  if (command === "reset") {
    reset();
    return;
  }
  const actions: Record<string, [string, () => ReturnType<typeof endAllWars>]> = {
    endWars: [t("End all wars, including rebellions and civil wars? Current borders are kept."), endAllWars],
    dissolve: [t("Dissolve every alliance?"), dissolveAlliances],
    clearHistory: [
      t("Clear the news, trends and house chronicles? People, houses, wars and borders are kept."),
      clearHistory
    ]
  };
  const [message, action] = actions[command] ?? [];
  if (!action || !message) return;
  Dialog.confirm({
    title: t("Global commands"),
    message,
    confirm: t("Confirm"),
    onConfirm: () => {
      const { changes, error } = action();
      if (error) toast(explain(error), "warn");
      refresh(changes);
    }
  });
}

function reset(): void {
  Dialog.confirm({
    title: t("Reset simulation"),
    message: t(
      "Forget the simulated history of nations, rulers and wars? The map keeps its current borders, peoples and faiths."
    ),
    confirm: t("Reset"),
    onConfirm: () => {
      pause();
      Simulation.reset();
      Simulation.ensure();
      drawSimulationOverlay();
      render(true);
    }
  });
}

// rendering

function render(force = false): void {
  if (!findEl(id)) return;
  const { year, month, era } = options.map.lore.calendar;
  ensureEl("simDate").textContent = `${Dates.monthName(month)} ${year} ${era ?? ""}`.trim();
  ensureEl("simTotals").innerHTML = renderTotals();
  for (const button of ensureEl(id).querySelectorAll<HTMLButtonElement>(".simTabs button"))
    button.classList.toggle("pressed", button.dataset.tab === tab);
  const body = ensureEl("simBody");
  if (!force && tab === "settings" && body.querySelector("[data-setting]")) return; // keep inputs steady while playing
  if (!force && (tab === "houses" || tab === "history") && body.childElementCount && sim().month % 6) return; // heavy views refresh twice a year
  const scroll = body.scrollTop;
  const views: Record<Tab, () => string> = {
    news: renderNews,
    nations: renderNations,
    wars: renderWars,
    alliances: renderAlliances,
    houses: renderHouses,
    history: renderHistory,
    trends: renderTrends,
    settings: renderSettings
  };
  body.innerHTML = views[tab]();
  body.scrollTop = scroll;
}

function renderTotals(): string {
  const list = nations();
  const people = list.reduce(
    (sum, nation) => sum + getPeople(pack.states[nation.i].rural, pack.states[nation.i].urban),
    0
  );
  const army = list.reduce((sum, nation) => sum + Military.getTroops(nation.army), 0);
  const houses = Object.values(sim().houses).filter(house => house.extinct === undefined && house.state).length;
  const cells = [
    [t("States"), list.length],
    [t("Wars"), sim().wars.length],
    [t("Population"), si(people)],
    [t("Troops"), si(army)],
    [t("Months"), sim().month],
    [t("Alliances"), sim().alliances.length],
    [t("Houses"), houses],
    [t("Fallen"), sim().fallen.length]
  ];
  return cells.map(([label, value]) => `<span>${label}: <b>${value}</b></span>`).join("");
}

const when = (m: number): string => {
  const { year, month } = options.map.lore.calendar;
  const total = year * 12 + month - 1 - (sim().month - m);
  return `${Dates.monthName((total % 12) + 1, undefined, true)} ${Math.floor(total / 12)}`;
};

function renderNews(): string {
  const entries = sim()
    .log.filter(entry => !majorOnly || entry.major)
    .slice(-150)
    .reverse();
  const filter = /* html */ `<label><input id="simMajorOnly" type="checkbox" class="native" ${majorOnly ? "checked" : ""} /> ${t("Major events only")}</label>`;
  if (!entries.length) return `${filter}<p>${t("Press play to let history unfold")}</p>`;
  const rows = entries
    .map(
      entry =>
        `<div class="${entry.major ? "major" : ""}" data-state="${entry.states[0] ?? ""}"><span class="when">${when(entry.m)}</span>${escapeHtml(entry.text)}</div>`
    )
    .join("");
  return `${filter}<div class="simNews">${rows}</div>`;
}

function renderNations(): string {
  const rows = nations()
    .sort((a, b) => population(b.i) - population(a.i))
    .map(nation => {
      const state = pack.states[nation.i];
      const ruler = person(nation.ruler);
      const face = ruler ? portrait(ruler, { size: 18 }) : "";
      return /* html */ `<tr data-state="${nation.i}">
        <td><span class="swatch" style="background:${state.color}"></span>${escapeHtml(state.name)}</td>
        <td>${face}</td><td>${polityOf(nation.i)}</td>
        <td>${si(getPeople(state.rural, state.urban))}</td><td>${si(Military.getTroops(nation.army))}</td><td>${si(nation.treasury)}</td>
        <td>${Math.round(nation.stability)}%</td><td>${state.cells ?? 0}</td></tr>`;
    })
    .join("");
  const header = [
    t("State"),
    t("Ruler"),
    t("Government"),
    t("People"),
    t("Troops"),
    t("Treasury"),
    t("Stability"),
    t("Cells")
  ]
    .map(label => `<th>${label}</th>`)
    .join("");
  return `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`;
}

const stateLink = (i: number): string => `<span class="link" data-state="${i}">${escapeHtml(stateName(i))}</span>`;

function renderWars(): string {
  const wars = sim().wars;
  if (!wars.length) return `<p>${t("The world is at peace")}</p>`;
  return wars
    .map(war => {
      const months = sim().month - war.start;
      const share = Math.max(0, Math.min(100, 50 + war.score));
      const sides = (ids: number[]) => ids.map(stateLink).join(", ");
      const general = (stateId: number) => {
        const nation = nationOf(stateId);
        const p = nation && person(nation.offices.general);
        return alive(p) ? `${portrait(p, { size: 16 })}${escapeHtml(p.name)} (${p.fame})` : "—";
      };
      const sea = war.sea ? ` · ${t("Sea")}: ${stateName(war.sea > 0 ? war.attackers[0] : war.defenders[0])}` : "";
      return /* html */ `<div style="margin-bottom: 0.6em">
        <b>${escapeHtml(war.name)}</b> · ${CASUS_BELLI[war.cb].name} · ${months} ${t("months")}${sea}<br />
        ${sides(war.attackers)} ⚔ ${sides(war.defenders)}<br />
        ${t("Generals")}: ${general(war.attackers[0])} ⚔ ${general(war.defenders[0])}<br />
        ${t("Battles won")}: ${war.battles[0]} / ${war.battles[1]} · ${t("Losses")}: ${si(Military.getTroops(war.losses[0]))} / ${si(Military.getTroops(war.losses[1]))}
        <div class="score" data-tip="${t("Momentum of the attackers")}"><div style="width:${share}%"></div></div></div>`;
    })
    .join("");
}

function renderAlliances(): string {
  const alliances = sim().alliances;
  if (!alliances.length) return `<p>${t("No alliances")}</p>`;
  return alliances
    .map(
      alliance => /* html */ `<div style="margin-bottom: 0.5em"><span class="swatch" style="background:${alliance.color}"></span><b>${escapeHtml(alliance.name)}</b>
        · ${t("Founded")} ${alliance.founded}<br />${alliance.members.map(stateLink).join(", ")}</div>`
    )
    .join("");
}

function renderHouses(): string {
  const houses = Object.values(sim().houses)
    .filter(house => house.extinct === undefined)
    .sort((a, b) => b.influence - a.influence)
    .slice(0, 80);
  const rulers = new Set(nations().map(nation => nation.house));
  const rows = houses
    .map(house => {
      const members = membersOf(house.i);
      const head = members.sort((a, b) => a.born - b.born)[0];
      return /* html */ `<tr data-house="${house.i}">
        <td><span class="swatch" style="background:${houseColor(house.name)}"></span>${rulers.has(house.i) ? "♛ " : ""}${escapeHtml(house.name)}</td>
        <td>${head ? portrait(head, { size: 18 }) : ""}</td>
        <td>${house.state ? escapeHtml(stateName(house.state)) : "—"}</td>
        <td>${Math.round(house.influence)}</td><td>${Math.round(house.opinion)}</td><td>${members.length}</td></tr>`;
    })
    .join("");
  const header = [t("House"), t("Head"), t("State"), t("Influence"), t("Opinion"), t("Members")]
    .map(label => `<th>${label}</th>`)
    .join("");
  return `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** Fallen states and the tree of polities: which broke away from which */
function renderHistory(): string {
  const { lineage, fallen } = sim();
  const children = new Map<number, number[]>();
  const roots: number[] = [];
  for (const [key, entry] of Object.entries(lineage)) {
    const i = Number(key);
    if (entry.parent && lineage[entry.parent]) children.set(entry.parent, [...(children.get(entry.parent) ?? []), i]);
    else roots.push(i);
  }
  const node = (i: number, depth: number): string => {
    const entry = lineage[i];
    const gone = entry.died !== undefined;
    const from = entry.born ? when(entry.born) : "";
    const years = from || gone ? `${from} – ${gone ? when(entry.died!) : ""}` : "";
    const name = gone
      ? `<span class="dead">${escapeHtml(entry.name)}</span>`
      : `<span class="link" data-state="${i}">${escapeHtml(entry.name)}</span>`;
    const notes = [years, entry.how, entry.end].filter(Boolean).join(" · ");
    const kids = depth < 8 ? (children.get(i) ?? []).map(child => node(child, depth + 1)).join("") : "";
    return `<li><span class="swatch" style="background:${entry.color}"></span>${name} <small>${escapeHtml(notes)}</small>${kids ? `<ul class="lineage">${kids}</ul>` : ""}</li>`;
  };
  const tree = roots.map(i => node(i, 0)).join("");
  const graves = [...fallen]
    .reverse()
    .slice(0, 40)
    .map(
      entry =>
        `<div><span class="swatch" style="background:${entry.color}"></span><b>${escapeHtml(entry.name)}</b> · ${when(entry.fell)} · ${escapeHtml(entry.by)}${entry.restored ? ` · ${t("restored")} ×${entry.restored}` : ""}</div>`
    )
    .join("");
  return `<h4>${t("Lineage of states")}</h4><ul class="lineage">${tree}</ul><h4>${t("Fallen states")}</h4>${graves || "—"}`;
}

function renderTrends(): string {
  const stats = sim().stats;
  if (stats.length < 2) return `<p>${t("Trends appear after a year of simulation")}</p>`;
  const charts: [keyof Snapshot, string][] = [
    ["population", t("Population")],
    ["army", t("Troops")],
    ["states", t("States")],
    ["wars", t("Wars")],
    ["cultures", t("Cultures")],
    ["religions", t("Religions")],
    ["houses", t("Houses")],
    ["alliances", t("Alliances")]
  ];
  return `<div class="trend">${charts.map(([key, label]) => chart(stats, key, label)).join("")}</div>`;
}

function chart(stats: Snapshot[], key: keyof Snapshot, label: string): string {
  const values = stats.map(entry => Number(entry[key] ?? 0));
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const range = max - min || 1;
  const points = values
    .map((value, n) => `${(n / (values.length - 1)) * 100},${38 - ((value - min) / range) * 34}`)
    .join(" ");
  const last = values.at(-1) ?? 0;
  const shown = key === "population" ? si(getPeople(last)) : key === "army" ? si(Military.getTroops(last)) : last;
  return /* html */ `<div><div>${label}: <b>${shown}</b></div>
    <svg viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${points}" fill="none" stroke="#36c" stroke-width="1.2" vector-effect="non-scaling-stroke" /></svg></div>`;
}

function renderSettings(): string {
  const { settings } = sim();
  const values = settings as unknown as Record<string, number | boolean>;
  const slider = (
    key: keyof SimSettings,
    label: string,
    tip: string
  ) => /* html */ `<div class="setting" data-tip="${tip}"><span>${label}</span>
      <input type="range" min="0" max="3" step="0.1" value="${values[key]}" data-setting="${key}" /><output>${values[key]}</output></div>`;
  const toggle = (key: keyof SimSettings, label: string) =>
    `<label><input type="checkbox" class="native" data-setting="${key}" ${values[key] ? "checked" : ""} /> ${label}</label>`;
  const months = (key: keyof SimSettings, label: string) =>
    `<span>${label}</span><input type="number" min="0" max="480" step="1" value="${values[key]}" data-setting="${key}" />`;
  return /* html */ `${slider("wars", t("War appetite"), t("How eagerly states go to war"))}
    ${slider("rebellions", t("Unrest"), t("How often provinces rebel, pretenders rise and coups happen"))}
    ${slider("culture", t("Cultural drift"), t("How fast peoples and faiths spread, split and are born"))}
    ${slider("growth", t("Population growth"), t("How fast populations grow toward the land's capacity"))}
    <h4>${t("What states may do on their own")}</h4>
    <div class="toggles">
      ${toggle("diplomacy", t("Declare wars"))}
      ${toggle("alliances", t("Form and leave alliances"))}
      ${toggle("vassalWars", t("Wars of subjugation"))}
      ${toggle("vassalRevolts", t("Vassal revolts and tribute"))}
      ${toggle("provinceRebellions", t("Province rebellions"))}
      ${toggle("civilWars", t("Civil wars and coups"))}
      ${toggle("houseRebellions", t("Revolts of noble houses"))}
      ${toggle("assistAllies", t("Allies keep the land they take"))}
      ${toggle("abandonIsolated", t("Give up cut-off lands"))}
      ${toggle("femaleInheritance", t("Daughters inherit equally"))}
    </div>
    <h4>${t("Months that must pass")}</h4>
    <div class="params">
      ${months("rebellionGap", t("Between province rebellions"))}
      ${months("houseGap", t("Between revolts of houses"))}
      ${months("civilGap", t("Between civil wars"))}
      ${months("warGap", t("Before declaring another war"))}
      ${months("passiveGap", t("After being drawn into a war"))}
      ${months("maxWar", t("Longest war, 0 for no limit"))}
    </div>
    <h4>${t("Global commands")}</h4>
    <p><label><input type="checkbox" class="native" data-setting="pauseOnMajor" ${settings.pauseOnMajor ? "checked" : ""} /> ${t("Pause on major events")}</label></p>
    <p><button data-command="endWars">${t("End all wars")}</button> <button data-command="dissolve">${t("Dissolve alliances")}</button>
      <button data-command="clearHistory">${t("Clear history")}</button> <button data-command="reset">${t("Reset simulation")}</button></p>`;
}

window.addEventListener("map:generated", () => {
  if (!findEl(id)) return;
  pause();
  Dialog.close(id);
});

export const SimulationPanel = { open, pause, refresh };
