// The world simulation's control panel: play, pause, speed, the news, nations, wars, trends and settings
import { Controllers } from "@/controllers";
import { TERRITORY } from "@/controllers/assistant/fields";
import { CASUS_BELLI } from "@/data/simulation";
import { Military } from "@/model/political/military-generator";
import { type LogEntry, nations, population, type Snapshot, sim } from "@/model/simulation/sim-world";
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

const id = "simulationPanel";
const SPEEDS = [1, 2, 4, 8, 16, 32];
const REDRAW_MS = { territory: 1500, society: 3000, military: 350 };
const TOAST_MS = 2000;
type Tab = "news" | "nations" | "wars" | "trends" | "settings";

let timer: number | null = null;
let playing = false;
let tab: Tab = "news"; // remembered between openings
let majorOnly = false;
const pending = { territory: false, cultures: false, religions: false };
const lastDrawn = { territory: 0, society: 0, military: 0 };
let lastToast = 0;

const STYLE = /* html */ `<style>
  #simulationPanel { width: 30em; font-size: 0.9em }
  #simulationPanel .simBar { display: flex; gap: 0.3em; align-items: center; flex-wrap: wrap }
  #simulationPanel .simDate { font-weight: bold; font-size: 1.15em; min-width: 9em }
  #simulationPanel .simTotals { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.1em 0.6em; margin: 0.4em 0; color: #444 }
  #simulationPanel .simTabs { display: flex; gap: 0.2em; border-bottom: 1px solid #aaa; margin-bottom: 0.3em }
  #simulationPanel .simTabs button.pressed { font-weight: bold }
  #simulationPanel .simBody { max-height: 22em; overflow-y: auto }
  #simulationPanel .simNews div { padding: 0.1em 0; border-bottom: 1px dotted #ddd }
  #simulationPanel .simNews .major { font-weight: bold }
  #simulationPanel .simNews .when { color: #777; margin-right: 0.3em }
  #simulationPanel table { width: 100%; border-collapse: collapse }
  #simulationPanel td, #simulationPanel th { padding: 0.1em 0.25em; text-align: right; white-space: nowrap }
  #simulationPanel td:first-child, #simulationPanel th:first-child { text-align: left }
  #simulationPanel tr.nation { cursor: pointer }
  #simulationPanel tr.nation:hover { background: #eef }
  #simulationPanel .swatch { display: inline-block; width: 0.8em; height: 0.8em; margin-right: 0.3em; vertical-align: middle }
  #simulationPanel .score { height: 0.6em; background: #c33; position: relative }
  #simulationPanel .score > div { height: 100%; background: #36c }
  #simulationPanel .trend { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4em }
  #simulationPanel .trend svg { width: 100%; height: 4em; background: #f6f6f6 }
  #simulationPanel .setting { display: grid; grid-template-columns: 1fr 8em 2.5em; align-items: center; gap: 0.3em }
</style>`;

function open(): void {
  Simulation.ensure();
  if (Dialog.isOpen(id)) return;
  findEl(id)?.remove();
  ensureEl("dialogs").insertAdjacentHTML(
    "beforeend",
    /* html */ `<div id="${id}" class="dialog">${STYLE}${renderShell()}</div>`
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
      render();
    });
  ensureEl("simBody").addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-state]");
    if (row) Controllers.NationDossier.open(Number(row.dataset.state));
    if (target.id === "simMajorOnly") {
      majorOnly = (target as HTMLInputElement).checked;
      render();
    }
    if (target.id === "simReset") reset();
  });
  ensureEl("simBody").addEventListener("change", event => {
    const input = event.target as HTMLInputElement;
    const key = input.dataset.setting;
    if (!key) return;
    const settings = sim().settings as unknown as Record<string, number | boolean>;
    settings[key] = input.type === "checkbox" ? input.checked : Number(input.value);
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
    step(1);
    schedule();
  }, 1000 / sim().settings.speed);
}

function step(months: number): void {
  try {
    for (let n = 0; n < months; n++) {
      const changes = Simulation.tick();
      pending.territory ||= changes.territory;
      pending.cultures ||= changes.cultures;
      pending.religions ||= changes.religions;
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
      render();
    }
  });
}

// rendering

function render(): void {
  if (!findEl(id)) return;
  const { year, month, era } = options.map.lore.calendar;
  ensureEl("simDate").textContent = `${Dates.monthName(month)} ${year} ${era ?? ""}`.trim();
  ensureEl("simTotals").innerHTML = renderTotals();
  for (const button of ensureEl(id).querySelectorAll<HTMLButtonElement>(".simTabs button"))
    button.classList.toggle("pressed", button.dataset.tab === tab);
  const body = ensureEl("simBody");
  if (tab === "settings" && body.querySelector("[data-setting]")) return; // keep inputs steady while playing
  body.innerHTML =
    tab === "news"
      ? renderNews()
      : tab === "nations"
        ? renderNations()
        : tab === "wars"
          ? renderWars()
          : tab === "trends"
            ? renderTrends()
            : renderSettings();
}

function renderTotals(): string {
  const list = nations();
  const people = list.reduce(
    (sum, nation) => sum + getPeople(pack.states[nation.i].rural, pack.states[nation.i].urban),
    0
  );
  const army = list.reduce((sum, nation) => sum + Military.getTroops(nation.army), 0);
  const cells = [
    [t("States"), list.length],
    [t("Wars"), sim().wars.length],
    [t("Population"), si(people)],
    [t("Troops"), si(army)],
    [t("Months"), sim().month],
    [t("Alliances"), countAlliances()]
  ];
  return cells.map(([label, value]) => `<span>${label}: <b>${value}</b></span>`).join("");
}

function countAlliances(): number {
  let count = 0;
  for (const nation of nations())
    pack.states[nation.i].diplomacy?.forEach((relation, other) => {
      if (relation === "Ally" && other > nation.i) count++;
    });
  return count;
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
  const filter = /* html */ `<label><input id="simMajorOnly" type="checkbox" ${majorOnly ? "checked" : ""} /> ${t("Major events only")}</label>`;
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
    .map(nation => ({ nation, power: population(nation.i) }))
    .sort((a, b) => b.power - a.power)
    .map(({ nation }) => {
      const state = pack.states[nation.i];
      const people = getPeople(state.rural, state.urban);
      return /* html */ `<tr class="nation" data-state="${nation.i}">
        <td><span class="swatch" style="background:${state.color}"></span>${escapeHtml(state.name)}</td>
        <td>${si(people)}</td><td>${si(Military.getTroops(nation.army))}</td><td>${si(nation.treasury)}</td>
        <td>${Math.round(nation.stability)}%</td><td>${state.cells ?? 0}</td></tr>`;
    })
    .join("");
  const header = [t("State"), t("People"), t("Troops"), t("Treasury"), t("Stability"), t("Cells")]
    .map(label => `<th>${label}</th>`)
    .join("");
  return `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`;
}

function renderWars(): string {
  const wars = sim().wars;
  if (!wars.length) return `<p>${t("The world is at peace")}</p>`;
  return wars
    .map(war => {
      const months = sim().month - war.start;
      const share = Math.max(0, Math.min(100, 50 + war.score));
      const sides = (ids: number[]) =>
        ids.map(i => `<span data-state="${i}">${escapeHtml(pack.states[i]?.name ?? "?")}</span>`).join(", ");
      return /* html */ `<div style="margin-bottom: 0.5em">
        <b>${escapeHtml(war.name)}</b> · ${CASUS_BELLI[war.cb].name} · ${months} ${t("months")}<br />
        ${sides(war.attackers)} ⚔ ${sides(war.defenders)}<br />
        ${t("Battles won")}: ${war.battles[0]} / ${war.battles[1]} · ${t("Losses")}: ${si(Military.getTroops(war.losses[0]))} / ${si(Military.getTroops(war.losses[1]))}
        <div class="score" data-tip="${t("Momentum of the attackers")}"><div style="width:${share}%"></div></div></div>`;
    })
    .join("");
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
    ["religions", t("Religions")]
  ];
  return `<div class="trend">${charts.map(([key, label]) => chart(stats, key, label)).join("")}</div>`;
}

function chart(stats: Snapshot[], key: keyof Snapshot, label: string): string {
  const values = stats.map(entry => entry[key]);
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
  const slider = (key: string, label: string, tip: string) => {
    const value = (settings as unknown as Record<string, number>)[key];
    return /* html */ `<div class="setting" data-tip="${tip}"><span>${label}</span>
      <input type="range" min="0" max="3" step="0.1" value="${value}" data-setting="${key}" /><output>${value}</output></div>`;
  };
  return /* html */ `${slider("wars", t("War appetite"), t("How eagerly states go to war"))}
    ${slider("rebellions", t("Unrest"), t("How often provinces rebel, pretenders rise and coups happen"))}
    ${slider("culture", t("Cultural drift"), t("How fast peoples and faiths spread, split and are born"))}
    ${slider("growth", t("Population growth"), t("How fast populations grow toward the land's capacity"))}
    <label><input type="checkbox" data-setting="pauseOnMajor" ${settings.pauseOnMajor ? "checked" : ""} /> ${t("Pause on major events")}</label>
    <p><button id="simReset">${t("Reset simulation")}</button></p>`;
}

window.addEventListener("map:generated", () => {
  if (!findEl(id)) return;
  pause();
  Dialog.close(id);
});

export const SimulationPanel = { open, pause };
