/* Carte Alarme, servie par l'intégration alarme. */
const VERSION = "1.1.0";
const DOMAIN = "alarme";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const join = (l) => (l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const MODES = { away: "Absent", night: "Nuit", home: "Présent", vacation: "Vacances" };
const ARMED = { absent: "Mode Absent", nuit: "Mode Nuit", present: "Mode Présent", vacances: "Mode Vacances", personnalise: "Mode personnalisé" };
// Couleurs de Mushroom : rouge absent, violet nuit, bleu désarmée, orange pour tout le reste.
const [RED, PURPLE, BLUE, ORANGE] = ["#f44336", "#9c27b0", "#2196f3", "#ff9800"];
const TINTS = { desarmee: BLUE, absent: RED, nuit: PURPLE, present: ORANGE, vacances: ORANGE, personnalise: ORANGE, armement: ORANGE, desarmement: ORANGE, entree: ORANGE, declenchee: ORANGE, indisponible: ORANGE };

const clock = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const day = (iso) => {
  const d = new Date(iso); const t = new Date();
  const n = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return n === 0 ? "aujourd'hui" : n === 1 ? "hier" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};

const since = (iso) => {
  const n = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 6e4));
  return n < 1 ? "À l'instant" : n < 60 ? `Depuis ${n} min` : n < 1440 ? `Depuis ${Math.floor(n / 60)} h${n % 60 ? ` ${String(n % 60).padStart(2, "0")}` : ""}` : `Depuis ${Math.floor(n / 1440)} jour${n >= 2880 ? "s" : ""}`;
};

/* ---------- dessins ---------- */
const line = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  away: line('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="M9.5 11h5v4h-5zM10.5 11V9.5a1.5 1.5 0 0 1 3 0V11"/>'),
  night: line('<path d="M20 14A8.5 8.5 0 1 1 10 4a7 7 0 0 0 10 10z"/>'),
  home: line('<path d="m4 11 8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>'),
  vacation: line('<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5h6v3M4 13h16"/>'),
};
ICONS.off = line('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/>');
const DOOR = line('<path d="M4 21h16M6 21V4l9-1.5V21M15 5h3v16"/><path d="M12 12v.01"/>');
const WINDOW = line('<rect x="4" y="3" width="16" height="17" rx="1.5"/><path d="M12 3v17M4 11h16M3 21h18"/>');
const kind = (o) => (o.kind === "window" ? WINDOW : DOOR);
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Paysage de 366 x 176, calé à droite ; le sol déborde à gauche pour remplir les cartes larges.
const night = '<path d="M212 18a13 13 0 1 0 13 19 12 12 0 0 1-13-19z" fill="var(--moon)"/>' + [[172, 60], [240, 18], [322, 16], [344, 40], [356, 74], [186, 88]].map(([x, y], i) => `<circle class="star" style="animation-delay:${i * -0.7}s" cx="${x}" cy="${y}" r="1.6" fill="var(--moon)"/>`).join("");
const cloud = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path class="cloud" d="M0 16a8 8 0 0 1 8-8 11 11 0 0 1 21-1 8 8 0 0 1 3 17H8a8 8 0 0 1-8-8z" fill="var(--cloud)"/></g>`;
const sun = `<circle cx="212" cy="32" r="13" fill="var(--moon)"/>${cloud(200, 36, 0.9)}${cloud(328, 14, 0.8)}`;
const tree = (x, k) => `<g transform="translate(${x} 150) scale(${k})"><path d="M-2 0v-24h4V0z" fill="var(--trunk)"/><circle cx="0" cy="-34" r="15" fill="var(--leaf)"/><circle cx="-9" cy="-25" r="10" fill="var(--leaf)"/><circle cx="9" cy="-25" r="10" fill="var(--leaf)"/></g>`;
const land = '<path d="M-900 180V128C-600 104-300 150 0 138S250 118 366 126V180z" fill="var(--hill)"/>';
const lawn = '<path d="M-900 180V150Q-300 144 366 149V180z" fill="var(--lawn)"/>';
const car = '<g class="car"><path d="M146 146v-7q0-4 5-5l7-1 6-8q2-2 5-2h13q3 0 5 3l5 8q6 1 6 6v6z" fill="var(--carc)"/><path d="M164 133l5-6h6v6zM178 127h4q2 0 3 2l2 4h-9z" fill="var(--glass)"/><circle cx="158" cy="147" r="5.5" fill="var(--char)"/><circle cx="158" cy="147" r="2" fill="#d6dde1"/><circle cx="187" cy="147" r="5.5" fill="var(--char)"/><circle cx="187" cy="147" r="2" fill="#d6dde1"/></g>';

// Fenêtre : allumée, éteinte, volets fermés ou ouverte.
const pane = (x, y, look) => {
  if (look === "shut") return `<rect x="${x - 1}" y="${y - 1}" width="18" height="18" rx="1.5" fill="var(--shut)"/><path d="M${x + 8} ${y - 1}v18M${x + 1} ${y + 3}h5M${x + 1} ${y + 7}h5M${x + 1} ${y + 11}h5M${x + 10} ${y + 3}h5M${x + 10} ${y + 7}h5M${x + 10} ${y + 11}h5" stroke="#0004" stroke-width="1.3"/>`;
  if (look === "open") return `<rect x="${x - 1}" y="${y - 1}" width="18" height="18" rx="1.5" fill="#2b2b2b"/><path class="flap" style="transform-origin:${x - 1}px ${y + 8}px" d="M${x - 1} ${y - 1}l-13-4v25l13-3z" fill="var(--glass)" stroke="var(--warn)" stroke-width="2.2" stroke-linejoin="round"/>`;
  return `<rect x="${x - 1}" y="${y - 1}" width="18" height="18" rx="1.5" fill="#fff"/><rect x="${x + 1}" y="${y + 1}" width="14" height="14" fill="${look === "lit" ? "var(--lit)" : "var(--dark)"}"/><path d="M${x + 8} ${y}v16M${x} ${y + 8}h16" stroke="#fff" stroke-width="1.6"/><rect x="${x - 3}" y="${y + 17}" width="22" height="3" rx="1" fill="var(--sill)"/>`;
};
const house = (look, { open = false, smoke = false, lamp = false, door = false } = {}) => `
  ${smoke ? [0, 1, 2].map((i) => `<circle class="smoke" style="animation-delay:${i * -1.3}s" cx="306" cy="52" r="5" fill="var(--cloud)"/>`).join("") : ""}
  <rect x="299" y="56" width="13" height="28" fill="var(--roof-d)"/><rect x="297" y="53" width="17" height="5" rx="1" fill="var(--roof)"/>
  <path d="M320 114h34v37h-34z" fill="var(--wall-d)"/><path d="M316 116l4-13h30l8 13z" fill="var(--roof-d)"/><rect x="326" y="125" width="23" height="26" rx="1" fill="var(--sill)"/><path d="M326 131h23M326 137h23M326 143h23" stroke="#0003" stroke-width="1.3"/>
  <path d="M230 151V96l46-36 46 36v55z" fill="var(--wall)"/><path d="M276 60l46 36v55h-14V86z" fill="#0000000d"/>
  <path d="M220 101l56-45 56 45" fill="none" stroke="var(--roof)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="276" cy="84" r="7.5" fill="#fff"/><circle cx="276" cy="84" r="5.5" fill="${look === "lit" ? "var(--lit)" : "var(--dark)"}"/><path d="M276 78v12M270 84h12" stroke="#fff" stroke-width="1.4"/>
  ${pane(296, 110, look)}${pane(240, 110, open ? "open" : look)}
  <rect x="264" y="113" width="24" height="38" rx="2" fill="#fff"/>${door ? '<path d="M266 115h20v36h-20z" fill="var(--lit)"/><path d="M266 115l-9 4v35l9-3z" fill="var(--doorc)"/><path d="M266 151h20l18 14h-58z" fill="var(--lit)" opacity=".45"/>' : '<rect x="266" y="115" width="20" height="36" rx="1" fill="var(--doorc)"/><rect x="270" y="119" width="12" height="9" rx="1" fill="#ffffff55"/><circle cx="282" cy="135" r="1.6" fill="var(--moon)"/>'}
  <rect x="261" y="150" width="30" height="4" rx="1" fill="var(--sill)"/>
  ${lamp ? '<circle class="glow" cx="292" cy="112" r="10" fill="var(--lit)"/><rect x="290" y="109" width="4" height="6" rx="1" fill="var(--lit)"/>' : ""}
  <circle cx="236" cy="149" r="7" fill="var(--leaf)"/><circle cx="246" cy="150" r="5" fill="var(--leaf)"/><circle cx="314" cy="149" r="6" fill="var(--leaf)"/>`;
const dome = (cls = "") => `<path class="dome ${cls}" d="M200 153C200 74 236 34 283 34S366 74 366 153" pathLength="100"/>`;
const badge = (inner) => `<g class="pop"><path d="M283 14l-16 6v12c0 12 7 19 16 23 9-4 16-11 16-23V20z" fill="var(--tint)" stroke="var(--sky)" stroke-width="3"/>${inner}</g>`;
const MARKS = {
  lock: '<rect x="275.5" y="32" width="15" height="11" rx="2.5" fill="#fff"/><path d="M279 32v-3.5a4 4 0 0 1 8 0V32" stroke="#fff" stroke-width="2.8" fill="none"/>',
  moon: '<path d="M290 38.5a8.5 8.5 0 1 1-8.5-12.5 7 7 0 0 0 8.5 12.5z" fill="#fff"/>',
  alert: '<path d="M283 24v11M283 42v.01" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
  dots: [276, 283, 290].map((x, i) => `<circle class="dotp" style="animation-delay:${i * 0.25}s" cx="${x}" cy="33" r="2.4" fill="#fff"/>`).join(""),
};
const beam = '<defs><radialGradient id="beam" gradientUnits="userSpaceOnUse" cx="276" cy="44" r="150"><stop offset="0" stop-color="#f44336" stop-opacity=".9"/><stop offset="1" stop-color="#f44336" stop-opacity="0"/></radialGradient></defs><g class="beams" fill="url(#beam)"><path d="M276 44L120-10V70z"/><path d="M276 44L432-10V70z"/></g>';
const siren = '<path d="M265 52V41a11 11 0 0 1 22 0v11z" fill="var(--warn)"/><path d="M270 42a6 6 0 0 1 5-6" stroke="#fff9" stroke-width="2.5" fill="none" stroke-linecap="round"/><rect x="261" y="50" width="30" height="6" rx="2" fill="var(--char)"/>';

function scene(stage, open, dark) {
  const back = `${dark || stage === "nuit" ? night : sun}${land}${tree(210, 0.95)}${tree(348, 0.8)}${lawn}`;
  const windows = dark ? "lit" : "off";
  switch (stage) {
    case "desarmee": return `${back}${house(windows, { open, smoke: true, lamp: dark })}${car}`;
    case "present": return `${back}${dome()}${house(windows, { open, smoke: true, lamp: dark })}${car}${badge(MARKS.alert)}`;
    case "nuit": return `${back}${dome()}${house("off", { open, lamp: true })}${car}${badge(MARKS.moon)}`;
    case "armement": return `${back}${dome("draw")}${house("off", { open })}<g class="leave">${car}</g>${badge(MARKS.dots)}`;
    case "desarmement": return `${back}${dome("draw")}${house(windows, { open })}${car}${badge(MARKS.dots)}`;
    case "entree": return `${back}${dome("draw")}${house("off", { open, door: true })}${car}${badge(MARKS.alert)}`;
    case "declenchee": return `${back}${beam}${house("lit", { open, lamp: true })}${siren}`;
    case "indisponible": return `${back}<g style="filter:grayscale(1) brightness(.7)">${house("off")}</g>${dome("lost")}${badge(MARKS.alert)}`;
    case "absent": return `${back}${dome()}${house("shut", { open })}${badge(MARKS.lock)}`;
    default: return `${back}${dome()}${house("shut", { open })}${badge(MARKS.alert)}`;
  }
}

const CSS = `
:host{display:block;--warn:#f44336;--char:#4d4a48;--moon:#f2b632;--wall:#f3e8d6;--wall-d:#e2d3bb;--roof:#b5583f;--roof-d:#94452f;--glass:#a9cfdf;--cloud:#fffc;--lit:#ffd166;--dark:#51738a;--shut:#7f9aa8;--sill:#9aa5ad;--doorc:#3f6f8f;--carc:#5f8fa3;--trunk:#8a6b52;
--line:var(--divider-color,#8883);--soft:color-mix(in srgb,var(--primary-text-color,#222) 7%,transparent);--ink:var(--primary-text-color,#222);--mut:var(--secondary-text-color,#666);--card:var(--card-background-color,#fff);--tint:#ff9800}
*{box-sizing:border-box}ha-card{--accent:var(--tint);overflow:hidden;color:var(--ink);font-size:14px;line-height:1.4}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}button:disabled{cursor:default;opacity:.55}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hero{--sky:color-mix(in srgb,var(--tint) 26%,var(--card));--hill:color-mix(in srgb,var(--tint) 38%,var(--card));--lawn:color-mix(in srgb,var(--tint) 52%,var(--card));--leaf:color-mix(in srgb,var(--tint) 45%,#4f7a5a);position:relative;height:176px;overflow:hidden;background:linear-gradient(color-mix(in srgb,var(--tint) 34%,var(--card)),color-mix(in srgb,var(--tint) 14%,var(--card)));transition:background .6s}
.hero svg{position:absolute;right:0;bottom:0;width:366px;height:176px;overflow:visible}.head{position:absolute;z-index:1;left:16px;top:16px;width:calc(100% - 200px);min-width:126px}
.dome{fill:color-mix(in srgb,var(--tint) 16%,transparent);stroke:var(--tint);stroke-width:2.5;animation:dome 3.6s ease-in-out infinite}.dome.draw{stroke-dasharray:4 3;animation:dash 1.6s linear infinite}.dome.lost{fill:none;stroke-dasharray:3 5;animation:none}
.rec{color:color-mix(in srgb,var(--ink) 75%,transparent);font-size:13px;overflow-wrap:anywhere}.big{font-size:21px;line-height:1.2;font-weight:600;margin:2px 0 4px;text-wrap:balance}
.bar{height:4px;background:var(--tint);overflow:hidden}.bar.run{background:color-mix(in srgb,var(--tint) 35%,var(--card))}.bar.run i{display:block;height:100%;width:35%;background:var(--tint);animation:run 1.6s ease-in-out infinite}
.tabs{display:flex;padding:0 8px;border-bottom:1px solid var(--line)}.tabs button{flex:1;min-height:44px;color:var(--mut);border-bottom:3px solid transparent}
.tabs .gear{flex:0 0 52px;display:grid;place-items:center}.gear svg{width:22px;height:22px}.tabs button[aria-selected=true]{color:var(--ink);font-weight:600;border-color:var(--accent)}
.body{padding:14px 16px 16px;display:grid;gap:14px}
.modes{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
.mode{--c:#ff9800;min-height:68px;padding:10px 8px;border-radius:16px;background:color-mix(in srgb,var(--c) 15%,transparent);display:flex;align-items:center;gap:9px;text-align:left;transition:transform .12s}.mode:active{transform:scale(.97)}
.mode i{width:42px;height:42px;border-radius:50%;background:var(--c);color:#fff;display:grid;place-items:center;flex:none}.mode svg{width:24px;height:24px}.mode b{display:block;font-size:16px;font-weight:600}.mode span span{display:block;white-space:nowrap;font-size:13px;color:var(--mut)}
.mode.away{--c:#f44336}.mode.night{--c:#9c27b0}.mode.off{--c:#2196f3}.mode.now{--c:#ff9800;background:var(--c);color:#1c1c1c}.mode.now i{background:#fff;color:#1c1c1c}.mode.now span span{color:#1c1c1c}
.ghost{min-height:44px;padding:6px 14px;border-radius:12px;background:var(--soft)}.row{display:flex;gap:8px;flex-wrap:wrap}.row>*{flex:1}
.warn{border-radius:12px;padding:10px 12px;background:color-mix(in srgb,var(--moon) 20%,transparent);display:grid;gap:10px}
.sum{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;text-align:left}.sum b{flex:1;font-weight:600}.sum>svg{width:22px;height:22px;flex:none;color:var(--mut)}.sum.on>svg:first-child{color:var(--warn)}[aria-expanded=true]>.chev{transform:rotate(180deg)}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chip{display:flex;align-items:center;gap:6px;min-height:34px;padding:5px 12px 5px 8px;border-radius:999px;background:var(--soft);font-size:13px;overflow-wrap:anywhere}.chip svg{width:18px;height:18px;flex:none;color:var(--mut)}.chip.on{background:color-mix(in srgb,var(--warn) 18%,transparent);font-weight:600}.chip.on svg{color:var(--warn)}.chip.mute{border:1px dashed var(--mut);background:none}
.ops{display:grid;gap:8px;border-top:1px solid var(--line);padding-top:6px;margin-bottom:-6px}.note{color:var(--mut);font-size:13px;margin:0}
ol{list-style:none;margin:0;padding:0}ol li{display:grid;grid-template-columns:48px 18px minmax(0,1fr);gap:0 8px;position:relative;padding-bottom:12px}
ol li:not(:last-child)::before{content:"";position:absolute;left:64px;top:14px;bottom:-6px;width:2px;background:var(--line)}
time{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}.dot{width:14px;height:14px;border-radius:50%;margin:3px 2px;z-index:1}li b{font-weight:600}li p{margin:0;font-size:13px;color:var(--mut);overflow-wrap:anywhere}
h3{margin:0;font-size:13px;font-weight:600;color:var(--mut)}.days{display:grid;gap:8px}
dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px}dt{color:var(--mut)}dd{margin:0;text-align:right;overflow-wrap:anywhere}
.link{min-height:44px;padding:0;text-decoration:underline;text-underline-offset:3px;text-align:left}
@keyframes star{50%{opacity:.25}}@keyframes pop{50%{transform:scale(1.07)}}@keyframes cloud{50%{transform:translateX(14px)}}@keyframes run{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}@keyframes flap{50%{transform:scaleX(.55)}}@keyframes dotp{50%{opacity:.25}}@keyframes dome{50%{fill-opacity:.35;stroke-opacity:.55}}@keyframes dash{to{stroke-dashoffset:-14}}@keyframes smoke{0%{transform:translate(0,0) scale(.4);opacity:0}25%{opacity:.8}100%{transform:translate(16px,-40px) scale(1.5);opacity:0}}@keyframes leave{0%{transform:translateX(0)}70%,100%{transform:translateX(-420px)}}@keyframes beams{50%{transform:rotate(14deg);opacity:.25}}
.star{animation:star 3s ease-in-out infinite}.pop{transform-origin:283px 34px;animation:pop 3.6s ease-in-out infinite}.cloud{animation:cloud 14s ease-in-out infinite}.smoke{transform-origin:306px 52px;opacity:.6;animation:smoke 4s linear infinite}.flap{animation:flap 3s ease-in-out infinite}.dotp{animation:dotp 1.2s linear infinite}.glow{opacity:.35;animation:star 5s ease-in-out infinite}.leave{animation:leave 6s ease-in infinite}.beams{opacity:.8;transform-origin:276px 46px;animation:beams 1.4s ease-in-out infinite}
@media(prefers-reduced-motion:reduce){*{animation:none!important}.bar.run i{width:100%}}
`;

const TOOTH = "M10.6 2h2.8l.5 2.6 1.9.8 2.2-1.5 2 2-1.5 2.2.8 1.9 2.7.5v2.8l-2.7.5-.8 1.9 1.5 2.2-2 2-2.2-1.5-1.9.8-.5 2.8h-2.8l-.5-2.7-1.9-.8-2.2 1.5-2-2 1.5-2.2-.8-1.9L2 13.4v-2.8l2.7-.5.8-1.9L4 6l2-2 2.2 1.5 1.9-.8z";
const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TOOTH}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;

class AlarmeCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._tab = "alarme";
    this._html = {};
  }

  static getStubConfig() { return {}; }

  static getConfigForm() {
    return {
      schema: [{ name: "compact", selector: { boolean: {} } }],
      computeLabel: () => "Version compacte (en-tête et boutons seuls)",
    };
  }

  setConfig(config) { this._config = config; this._html = {}; if (this._hass) this._render(); }
  getCardSize() { return this._config?.compact ? 4 : 7; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  connectedCallback() {
    this._tick = setInterval(() => this._render(), 60000);
    if (this._bound) return;
    this._bound = true;
    this.shadowRoot.addEventListener("click", (e) => this._click(e));
  }

  disconnectedCallback() { clearInterval(this._tick); }

  set hass(hass) {
    const before = this._state;
    this._hass = hass;
    const known = hass.states["sensor.alarme_etat"];
    this._state = known?.attributes.integration === DOMAIN ? known
      : Object.values(hass.states).find((s) => s.entity_id.startsWith("sensor.") && s.attributes.integration === DOMAIN);
    const dark = hass.states["sun.sun"]?.state === "below_horizon";
    const turned = dark !== this._dark;
    this._dark = dark;
    if (before !== this._state || turned || !this._html.head) this._render();
  }

  _toast(message) { this.dispatchEvent(new CustomEvent("hass-notification", { bubbles: true, composed: true, detail: { message } })); }

  async _call(service, data = {}) {
    try {
      await this._hass.callService(DOMAIN, service, data, undefined, false); // l'erreur est affichée ici
      return true;
    } catch (err) {
      this._toast((err?.message || "Action refusée").replace(/^Validation error: /, ""));
      return false;
    }
  }

  // Ouvertures qui empêchent d'armer dans ce mode.
  _blocking(mode) { return this._state.attributes.openings.filter((o) => o.open && !(mode === "night" && o.night_ok)); }

  async _click(e) {
    const b = e.target.closest("[data-do]");
    if (!b || b.disabled) return;
    const { do: act, arg } = b.dataset;
    if (act === "tab") this._tab = arg === "reglages" && this._tab === arg ? "alarme" : arg;
    else if (act === "cancel") this._ask = null;
    else if (act === "all") this._all = !this._all;
    else if (act === "settings") {
      history.pushState(null, "", "/config/integrations/integration/alarme");
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      return;
    } else if (act === "test") { if (await this._call("test_notification")) this._toast("Alerte de test envoyée"); }
    else if (act === "arm" && this._blocking(arg).length) this._ask = arg;
    else if (!this._sending) {
      this._sending = act === "disarm" ? "disarm" : arg;
      this._ask = null;
      this._render();
      await this._call(act === "disarm" ? "disarm" : "arm", act === "disarm" ? {} : { mode: arg, force: act === "force" });
      this._sending = null;
    }
    this._render();
  }

  _put(id, html) {
    if (this._html[id] === html) return;
    this._html[id] = html;
    this.shadowRoot.getElementById(id).innerHTML = html;
  }

  _render() {
    if (!this._config || !this._hass) return;
    const root = this.shadowRoot;
    if (!root.getElementById("body")) {
      root.innerHTML = `<style>${CSS}</style><ha-card><div class="hero"><div class="head" id="head" role="status"></div><svg viewBox="0 0 366 176" aria-hidden="true" id="scene"></svg></div><div id="bar"></div><div id="tabs"></div><div class="body" id="body"></div></ha-card>`;
      this._html = {};
    }
    const st = this._state;
    if (!st?.attributes.openings) {
      this._put("scene", scene("indisponible", false, this._dark));
      this._put("head", '<div class="big">Alarme</div>');
      this._put("bar", ""); this._put("tabs", "");
      return this._put("body", `<p class="note">${st ? "L'intégration démarre…" : "Ajoute d'abord l'intégration « Alarme » dans Paramètres → Appareils et services."}</p>`);
    }
    const a = st.attributes;
    const stage = st.state in TINTS ? st.state : "indisponible";
    const open = a.openings.filter((o) => o.open);
    const busy = this._sending || a.waiting;
    if (stage !== "desarmee" || (this._ask && !this._blocking(this._ask).length)) this._ask = null;
    root.querySelector("ha-card").style.setProperty("--tint", TINTS[stage]);
    this._put("scene", scene(stage, open.length > 0, this._dark));
    this._put("head", this._head(stage, a, open, busy));
    this._put("bar", `<div class="bar${busy || ["armement", "desarmement", "entree"].includes(stage) ? " run" : ""}"><i></i></div>`);
    if (this._config.compact) {
      this._put("tabs", "");
      return this._put("body", this._controls(stage, a, busy));
    }
    this._put("tabs", `<div class="tabs" role="tablist">${[["alarme", "Alarme"], ["historique", "Historique"]].map(([k, l]) => `<button role="tab" data-do="tab" data-arg="${k}" aria-selected="${this._tab === k}">${l}</button>`).join("")}<button role="tab" class="gear" data-do="tab" data-arg="reglages" aria-label="Réglages" aria-selected="${this._tab === "reglages"}">${GEAR}</button></div>`);
    this._put("body", this._tab === "alarme" ? this._controls(stage, a, busy) + this._openings(a) : this[`_${this._tab}`](a));
  }

  _head(stage, a, open, busy) {
    const last = a.history[0]?.kind === stage ? a.history[0] : null;
    const when = last ? `<div>${since(last.at)}</div>${last.by ? `<div class="rec">Par ${esc(last.by)}</div>` : ""}` : "";
    const big = (small, text, rest = "") => `${small ? `<div class="rec">${small}</div>` : ""}<div class="big">${text}</div>${rest}`;
    if (busy) return big("", busy === "disarm" ? "Désarmement demandé" : `Mode ${MODES[busy]} demandé`, "<div>En attente de l'alarme</div>");
    switch (stage) {
      case "desarmee": return big("", "Désarmée", when);
      case "armement": return big("", "Armement en cours", `<div>${open.length ? `Encore ouvert : ${esc(join(open.map((o) => o.name)))}` : "Tu peux sortir"}</div>`);
      case "desarmement": return big("", "Désarmement en cours");
      case "entree": return big("Entrée détectée", "Désarme maintenant");
      case "declenchee": return big("", "Alarme déclenchée", `${when}${last?.open.length ? `<div class="rec">Ouvert : ${esc(join(last.open))}</div>` : ""}`);
      case "indisponible": return big("", "L'alarme ne répond pas", "<div>Son état est inconnu</div>");
      default: return big(ARMED[stage], "Armée", when);
    }
  }

  // Un seul geste possible selon l'état : armer, ou désarmer.
  _controls(stage, a, busy) {
    const failed = a.failed ? `<div class="warn">${esc(a.failed)}</div>` : "";
    const code = a.needs_code ? `<div class="warn"><div><b>Ton alarme demande un code</b><br>Ajoute-le dans les réglages de l'intégration.</div>${this._link()}</div>` : "";
    if (stage === "indisponible") return `${failed}<p class="note">Vérifie l'intégration de ton alarme (${esc(a.panel)}).</p>`;
    const tile = (cls, icon, title, sub, data) => `<button class="mode ${cls}" ${data}${busy ? " disabled" : ""}><i>${icon}</i><span><b>${title}</b><span>${sub}</span></span></button>`;
    if (stage !== "desarmee") {
      const urgent = ["declenchee", "entree"].includes(stage);
      return `${failed}${code}<div class="modes">${tile(urgent ? "now" : "off", ICONS.off, stage === "armement" ? "Annuler l'armement" : "Désarmer", stage === "declenchee" ? "Arrêter l'alarme" : stage === "entree" ? "Avant que l'alarme sonne" : stage === "armement" ? "L'alarme restera désarmée" : "Un appui suffit", 'data-do="disarm"')}</div>`;
    }
    if (this._ask) {
      const names = this._blocking(this._ask).map((o) => o.name);
      return `${code}<div class="warn" role="alert"><div><b>Encore ouvert</b><br>${esc(join(names))}</div><div class="row"><button class="ghost" data-do="cancel">Annuler</button><button class="ghost" data-do="force" data-arg="${this._ask}">Armer quand même</button></div></div>`;
    }
    if (!a.modes.length) return `${failed}${code}<p class="note">Ton alarme n'annonce aucun mode d'armement à Home Assistant.</p>`;
    return `${failed}${code}<div class="modes">${a.modes.map((m) => {
      const n = this._blocking(m).length;
      return tile(m, ICONS[m], MODES[m], n ? `${n} ouverte${n > 1 ? "s" : ""}` : "Prêt", `data-do="arm" data-arg="${m}"`);
    }).join("")}</div>`;
  }

  _openings(a) {
    if (!a.openings.length) return '<p class="note">Aucune ouverture surveillée. Choisis tes portes et fenêtres dans les réglages.</p>';
    const open = a.openings.filter((o) => o.open);
    const silent = a.openings.filter((o) => o.silent);
    const closed = a.openings.filter((o) => !o.open && !o.silent);
    const chip = (o) => `<span class="chip${o.open ? " on" : o.silent ? " mute" : ""}">${kind(o)}${esc(o.name)}${o.silent ? " : ne répond pas" : ""}</span>`;
    const title = open.length ? `${open.length} ouverture${open.length > 1 ? "s" : ""} sur ${a.openings.length}` : silent.length ? `${closed.length} fermées sur ${a.openings.length}` : "Tout est fermé";
    const shown = [...open, ...silent, ...(this._all ? closed : [])];
    return `<div class="ops"><button class="sum${open.length ? " on" : ""}" data-do="all" aria-expanded="${!!this._all}">${open.length ? WINDOW : DOOR}<b>${title}</b>${CHEVRON}</button>${shown.length ? `<div class="chips">${shown.map(chip).join("")}</div>` : ""}</div>`;
  }

  _historique(a) {
    if (!a.history.length) return '<p class="note">Rien pour le moment. Les prochains changements apparaîtront ici.</p>';
    const groups = [];
    for (const h of a.history) {
      const d = day(h.at);
      if (groups.at(-1)?.d !== d) groups.push({ d, l: [] });
      groups.at(-1).l.push(h);
    }
    return groups.map(({ d, l }) => `<div class="days"><h3>${cap(d)}</h3><ol>${l.map((h) => {
      const text = h.kind === "desarmee" ? "Désarmée" : h.kind === "declenchee" ? "Déclenchée" : `Armée, ${ARMED[h.kind].replace("Mode ", "")}`;
      const by = h.by || (h.kind === "declenchee" ? "" : "Badge, clavier ou application de l'alarme");
      return `<li><time datetime="${h.at}">${clock(h.at)}</time><span class="dot" style="background:${TINTS[h.kind]}"></span><div><b>${text}</b>${by ? `<p>${esc(by)}</p>` : ""}${h.open.length ? `<p>Ouvert : ${esc(join(h.open))}</p>` : ""}</div></li>`;
    }).join("")}</ol></div>`).join("");
  }

  _link() { return this._hass.user?.is_admin === false ? "" : '<button class="link" data-do="settings">Ouvrir les réglages</button>'; }

  _reglages(a) {
    const rows = [
      ["Téléphones prévenus", a.phones || "Aucun"],
      ["Oubli en partant", a.persons && a.phones ? `Après ${a.delay} min` : "Non"],
      ["Rappel du soir", a.night && a.phones ? a.night.replace(":", " h ") : "Non"],
      ["Alerte critique", a.critical && a.phones ? "Oui" : "Non"],
      ["Ouvertures surveillées", a.openings.length || "Aucune"],
    ];
    return `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      ${a.missing.length ? `<div class="warn">Ton alarme ne propose pas ${a.missing.length > 1 ? "les modes" : "le mode"} ${join(a.missing.map((m) => MODES[m]))} dans Home Assistant.</div>` : ""}
      ${a.phones ? `<button class="ghost" data-do="test">Tester l'alerte${a.critical ? " (sonne fort)" : ""}</button>` : ""}${this._link()}`;
  }
}

if (!customElements.get("alarme-card")) {
  customElements.define("alarme-card", AlarmeCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "alarme-card", name: "Alarme", description: "Armer, désarmer, ouvertures et historique", preview: true });
  console.info(`alarme-card ${VERSION}`);
}
