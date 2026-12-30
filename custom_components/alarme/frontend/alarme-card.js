/* Carte Alarme, servie par l'intégration alarme. */
const VERSION = "1.4.0";
const DOMAIN = "alarme";
const HOLD_MS = 1000;
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const join = (l) => (l.length < 2 ? l[0] ?? "" : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const MODES = { away: "Absent", night: "Nuit", home: "Présent", vacation: "Vacances" };
const ORDER = ["home", "night", "away", "vacation"]; // du sélecteur
const CURRENT = { absent: "away", nuit: "night", present: "home", vacances: "vacation" };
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
ICONS.disarm = line('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="M8.5 12 12 9l3.5 3M10 11.5V15h4v-3.5"/>');
ICONS.off = line('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/>');
const DOOR = line('<path d="M4 21h16M6 21V4l9-1.5V21M15 5h3v16"/><path d="M12 12v.01"/>');
const WINDOW = line('<rect x="4" y="3" width="16" height="17" rx="1.5"/><path d="M12 3v17M4 11h16M3 21h18"/>');
const kind = (o) => (o.kind === "window" ? WINDOW : DOOR);
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Emblème de 120 x 64 : un bouclier, et autour un segment par ouverture surveillée.
const SHIELD = "M0-20l-16 6v13c0 13 7 20 16 24 9-4 16-11 16-24v-13z";
const MARKS = {
  home: '<path d="M-7 1l7-7 7 7M-5-1v8H5v-8"/>',
  lock: '<rect x="-6" y="-1" width="12" height="9" rx="2" fill="#fff"/><path d="M-3.5-1v-3a3.5 3.5 0 0 1 7 0v3"/>',
  moon: '<path d="M7 2A7 7 0 1 1-1-7a5.5 5.5 0 0 0 8 9z" fill="#fff"/>',
  alert: '<path d="M0-7v8M0 6.5v.01" stroke-width="3"/>',
  dots: [-6, 0, 6].map((x, i) => `<path class="dotp" style="animation-delay:${i * 0.25}s" d="M${x} 0v.01" stroke-width="4"/>`).join(""),
};
const MARK = { desarmee: "home", absent: "lock", nuit: "moon", armement: "dots", desarmement: "dots" };
const [CX, CY, R] = [73, 32, 21];
const at = (deg) => `${(CX + R * Math.sin(deg * Math.PI / 180)).toFixed(2)} ${(CY - R * Math.cos(deg * Math.PI / 180)).toFixed(2)}`;

function scene(stage, openings) {
  const n = openings.length;
  const gap = Math.min(4, 90 / Math.max(n, 1));
  const segments = n < 2
    ? `<circle class="seg${openings[0]?.open ? " open" : openings[0]?.silent ? " mute" : ""}" cx="${CX}" cy="${CY}" r="${R}"/>`
    : openings.map((o, i) => {
      const [a, b] = [i * 360 / n + gap, (i + 1) * 360 / n - gap];
      return `<path class="seg${o.open ? " open" : o.silent ? " mute" : ""}" style="animation-delay:${(i * 1.6 / n).toFixed(2)}s" d="M${at(a)}A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${at(b)}"/>`;
    }).join("");
  return `<g class="${stage}"><circle class="halo" cx="${CX}" cy="${CY}" r="30"/><circle class="halo far" cx="${CX}" cy="${CY}" r="41"/>${segments}
  <g transform="translate(${CX} ${CY - 0.4}) scale(.656)"><path class="shield" d="${SHIELD}"/></g>
  <g transform="translate(${CX} ${CY + 0.4}) scale(.78)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MARKS[MARK[stage] ?? "alert"]}</g></g>`;
}

const CSS = `
:host{display:block;--warn:#f44336;--moon:#f2b632;
--line:var(--divider-color,#8883);--soft:color-mix(in srgb,var(--primary-text-color,#222) 7%,transparent);--ink:var(--primary-text-color,#222);--mut:var(--secondary-text-color,#666);--card:var(--card-background-color,#fff);--tint:#ff9800}
*{box-sizing:border-box}ha-card{--accent:var(--tint);overflow:hidden;color:var(--ink);font-size:14px;line-height:1.4}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}button:disabled{cursor:default;opacity:.55}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hero{--pale:color-mix(in srgb,var(--tint) 62%,var(--ink));position:relative;display:flex;align-items:center;min-height:64px;padding:8px 112px 8px 16px;overflow:hidden;background:radial-gradient(circle at calc(100% - 47px) 50%,color-mix(in srgb,var(--tint) 50%,var(--card)),color-mix(in srgb,var(--tint) 15%,var(--card)) 75%)}
.hero svg{position:absolute;right:0;top:50%;width:120px;height:64px;margin-top:-32px;overflow:visible}.head{min-width:0}
.halo{fill:none;stroke:var(--ink);stroke-opacity:.12}.far{stroke-opacity:.07}.seg{fill:none;stroke:var(--pale);stroke-width:4}.seg.open{stroke:#ff4b3e;stroke-width:6}.seg.mute{stroke-dasharray:1.5 1.5;stroke-opacity:.5}
.shield{fill:var(--tint);stroke:var(--pale);stroke-width:1.6}.desarmee .shield,.indisponible .shield{fill:color-mix(in srgb,var(--tint) 60%,transparent)}.desarmee .seg:not(.open),.indisponible .seg{stroke-opacity:.45}
.big{font-size:18px;line-height:1.25;font-weight:600;overflow-wrap:break-word}.sub{font-size:13px;color:color-mix(in srgb,var(--ink) 80%,transparent);overflow-wrap:anywhere}
.bar{height:4px;background:var(--tint);overflow:hidden}.bar.run{background:color-mix(in srgb,var(--tint) 35%,var(--card))}.bar.run i{display:block;height:100%;width:35%;background:var(--tint);animation:run 1.6s ease-in-out infinite}
.tabs{display:flex;padding:0 8px;border-bottom:1px solid var(--line)}.tabs button{flex:1;min-height:44px;color:var(--mut);border-bottom:3px solid transparent}
.tabs .gear{flex:0 0 52px;display:grid;place-items:center}.gear svg{width:22px;height:22px}.tabs button[aria-selected=true]{color:var(--ink);font-weight:600;border-color:var(--accent)}
.body{padding:14px 16px 16px;display:grid;gap:14px}
.pick{display:flex;gap:4px;padding:4px;border-radius:16px;background:var(--soft)}
.pick button{--c:#ff9800;--on:#fff;position:relative;flex:1 1 auto;min-width:0;min-height:48px;padding:0 6px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:7px;font-weight:600;color:var(--mut);transition:background .25s,color .25s}
.pick .disarm{--c:#2196f3}.pick .night{--c:#9c27b0}.pick .away{--c:#f44336}.pick .home,.pick .vacation{--on:#1c1c1c}
.pick svg{width:20px;height:20px;flex:none;color:color-mix(in srgb,var(--c) 80%,var(--ink))}.pick button:disabled{opacity:.5}.pick .on,.pick .on:disabled{background:var(--c);color:var(--on);opacity:1;box-shadow:0 2px 8px color-mix(in srgb,var(--c) 45%,transparent)}.pick .on svg{color:inherit}
.pick .wait:disabled{opacity:1;color:var(--ink);background:color-mix(in srgb,var(--c) 30%,transparent);animation:blink 1.2s ease-in-out infinite}
.pick i{position:relative;display:grid;flex:none}.pick em{position:absolute;top:-8px;left:10px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--warn);color:#fff;font-style:normal;font-size:11px;line-height:16px;font-weight:600;text-align:center;box-shadow:0 0 0 2px var(--card)}
.pick.many button{flex-direction:column;gap:2px;min-height:56px;font-size:12px;padding:0 2px}
[data-hold]{overflow:hidden;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}[data-hold]>*{position:relative}[data-hold]::before{content:"";position:absolute;inset:0;background:color-mix(in srgb,var(--c) 60%,transparent);transform:scaleX(0);transform-origin:left;transition:transform .2s}[data-hold].holding{color:var(--ink)}[data-hold].holding::before{transform:none;transition:transform 1s linear}
.tip{text-align:center;margin-top:-6px}
.cta{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:48px;border-radius:14px;font-weight:600;font-size:16px;background:color-mix(in srgb,#2196f3 22%,transparent)}.cta svg{width:22px;height:22px}.cta.now{min-height:56px;background:#ff9800;color:#1c1c1c}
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
@keyframes run{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}@keyframes blink{50%{opacity:.25}}@keyframes breathe{50%{transform:scale(1.07)}}@keyframes wave{0%{transform:scale(.7);stroke-opacity:.7}100%{transform:scale(1.5);stroke-opacity:0}}@keyframes fill{0%,100%{opacity:.25}30%,70%{opacity:1}}
.dotp{animation:blink 1.2s linear infinite}.absent .shield,.nuit .shield,.present .shield,.vacances .shield,.personnalise .shield{animation:breathe 3.6s ease-in-out infinite}.armement .seg,.desarmement .seg,.entree .seg{animation:fill 1.6s linear infinite}.declenchee .seg{animation:blink 1s ease-in-out infinite}
.declenchee .halo{stroke:#ff4b3e;stroke-width:3;transform-origin:73px 32px;animation:wave 1.6s ease-out infinite}.declenchee .far{animation-delay:-.8s}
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
  getCardSize() { return this._config?.compact ? 3 : 5; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  connectedCallback() {
    this._tick = setInterval(() => this._render(), 60000);
    if (this._bound) return;
    this._bound = true;
    const root = this.shadowRoot;
    root.addEventListener("click", (e) => this._click(e));
    root.addEventListener("pointerdown", (e) => this._press(e));
    for (const type of ["pointerup", "pointercancel"]) root.addEventListener(type, () => this._release());
    root.addEventListener("pointerout", (e) => { if (this._hold && !this._hold.button.contains(e.relatedTarget)) this._release(); });
    root.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-hold]")) e.preventDefault(); });
  }

  disconnectedCallback() { clearInterval(this._tick); this._release(); }

  // Une fois l'alarme armée, tout changement demande un appui maintenu, pour éviter un geste involontaire.
  _press(e) {
    this._held = false;
    const button = e.target.closest("[data-hold]");
    if (!button || button.disabled || e.button) return;
    this._release();
    button.classList.add("holding");
    this._hold = { button, timer: setTimeout(() => {
      this._held = true; // le clic qui suit le relâchement ne doit rien faire de plus
      this._release();
      window.dispatchEvent(new CustomEvent("haptic", { detail: "success" }));
      this._act(button.dataset.do, button.dataset.arg);
    }, HOLD_MS) };
  }

  _release() {
    if (!this._hold) return;
    clearTimeout(this._hold.timer);
    this._hold.button.classList.remove("holding");
    this._hold = null;
    this._render();
  }

  // Arme, sauf si une ouverture bloque : la carte demande alors quoi faire.
  _act(act, arg) {
    if (act !== "arm" || !this._blocking(arg).length) return this._send(act, arg);
    this._ask = arg;
    this._render();
  }

  async _send(act, arg) {
    if (this._sending) return;
    this._sending = act === "disarm" ? "disarm" : arg;
    this._ask = null;
    this._tip = false;
    this._render();
    await this._call(act === "disarm" ? "disarm" : "arm", act === "disarm" ? {} : { mode: arg, force: act === "force" });
    this._sending = null;
    this._render();
  }

  set hass(hass) {
    const before = this._state;
    this._hass = hass;
    const known = hass.states["sensor.alarme_etat"];
    this._state = known?.attributes.integration === DOMAIN ? known
      : Object.values(hass.states).find((s) => s.entity_id.startsWith("sensor.") && s.attributes.integration === DOMAIN);
    if (before !== this._state || !this._html.head) this._render();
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
    if (this._held && e.detail) return;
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
    else if (act === "seen") await this._call("acknowledge");
    else if ("hold" in b.dataset && e.detail) { // appui trop court ; au clavier (detail à 0), Entrée suffit
      this._tip = true;
      clearTimeout(this._tipTimer);
      this._tipTimer = setTimeout(() => { this._tip = false; this._render(); }, 2500);
    } else return this._act(act, arg);
    this._render();
  }

  _put(id, html) {
    if (this._html[id] === html) return;
    this._html[id] = html;
    this.shadowRoot.getElementById(id).innerHTML = html;
  }

  _render() {
    if (!this._config || !this._hass || this._hold) return; // ne pas redessiner sous le doigt
    const root = this.shadowRoot;
    if (!root.getElementById("body")) {
      root.innerHTML = `<style>${CSS}</style><ha-card><div class="hero"><div class="head" id="head" role="status"></div><svg viewBox="0 0 120 64" aria-hidden="true" id="scene"></svg></div><div id="bar"></div><div id="tabs"></div><div class="body" id="body"></div></ha-card>`;
      this._html = {};
    }
    const st = this._state;
    if (!st?.attributes.openings) {
      this._put("scene", scene("indisponible", []));
      this._put("head", '<div class="big">Alarme</div>');
      this._put("bar", ""); this._put("tabs", "");
      return this._put("body", `<p class="note">${st ? "L'intégration démarre…" : "Ajoute d'abord l'intégration « Alarme » dans Paramètres → Appareils et services."}</p>`);
    }
    const a = st.attributes;
    const stage = st.state in TINTS ? st.state : "indisponible";
    const open = a.openings.filter((o) => o.open);
    const busy = this._sending || a.waiting;
    if (this._ask && (!(stage === "desarmee" || CURRENT[stage]) || CURRENT[stage] === this._ask || !this._blocking(this._ask).length)) this._ask = null;
    root.querySelector("ha-card").style.setProperty("--tint", TINTS[stage]);
    this._put("scene", scene(stage, a.openings));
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
    const when = last ? `${since(last.at)}${last.by ? `, par ${esc(last.by)}` : ""}` : "";
    const names = (l) => `Ouvert : ${esc(join(l))}`;
    const text = (title, sub) => `<div class="big">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ""}`;
    if (busy) return text(busy === "disarm" ? "Désarmement demandé" : `Mode ${MODES[busy]} demandé`, "En attente de l'alarme");
    switch (stage) {
      case "desarmee": return text("Désarmée", when);
      case "armement": return text("Armement en cours", open.length ? names(open.map((o) => o.name)) : "Tu peux sortir");
      case "desarmement": return text("Désarmement en cours");
      case "entree": return text("Désarme maintenant", "Entrée détectée");
      case "declenchee": return text("Alarme déclenchée", last?.open.length ? names(last.open) : when);
      case "indisponible": return text("L'alarme ne répond pas", "Son état est inconnu");
      default: return text(`Armée, ${ARMED[stage].replace("Mode ", "")}`, when);
    }
  }

  _controls(stage, a, busy) {
    const failed = a.failed ? `<div class="warn">${esc(a.failed)}</div>` : "";
    const code = a.needs_code ? `<div class="warn"><div><b>Ton alarme demande un code</b><br>Ajoute-le dans les réglages de l'intégration.</div>${this._link()}</div>` : "";
    if (stage === "indisponible") return `${failed}<p class="note">Vérifie l'intégration de ton alarme (${esc(a.panel)}).</p>`;
    const seen = a.alert && stage !== "desarmee" ? `<div class="warn"><div><b>Alarme déclenchée à ${clock(a.alert)}</b><br>L'alerte se répète sur les téléphones.</div><button class="ghost" data-do="seen">J'ai vu, arrêter les alertes</button></div>` : "";
    const off = busy ? " disabled" : "";
    if (stage === "declenchee" || stage === "entree") return `${failed}${code}<button class="cta now" data-do="disarm"${off}>${ICONS.off}Désarmer</button>${seen}`;
    if (stage === "armement") return `${failed}${code}<button class="cta" data-do="disarm"${off}>${ICONS.off}Annuler l'armement</button>${seen}`;
    if (this._ask) {
      const names = this._blocking(this._ask).map((o) => o.name);
      return `${code}<div class="warn" role="alert"><div><b>Encore ouvert</b><br>${esc(join(names))}</div><div class="row"><button class="ghost" data-do="cancel">Annuler</button><button class="ghost" data-do="force" data-arg="${this._ask}">Armer quand même</button></div></div>`;
    }
    if (!a.modes.length && stage === "desarmee") return `${failed}${code}<p class="note">Ton alarme n'annonce aucun mode d'armement à Home Assistant.</p>`;
    return `${failed}${code}${this._picker(stage, a, busy)}${this._tip ? '<p class="note tip" role="status">Maintiens le bouton appuyé</p>' : ""}${seen}`;
  }

  // Sélecteur : la position en couleur est l'état confirmé par l'alarme.
  _picker(stage, a, busy) {
    const now = stage === "desarmee" ? "disarm" : CURRENT[stage];
    const modes = ORDER.filter((m) => a.modes.includes(m) || m === now);
    const armed = stage !== "desarmee";
    const button = (key, icon, label, act) => {
      const n = key === now || key === "disarm" ? 0 : this._blocking(key).length;
      const state = key === busy ? " wait" : key === now ? " on" : "";
      const action = key === now ? " disabled" : ` ${act}${armed ? " data-hold" : ""}${busy || stage === "desarmement" ? " disabled" : ""}`;
      return `<button class="${key}${state}" aria-pressed="${key === now}"${action}><i>${icon}${n ? `<em aria-label="${n} ouverture${n > 1 ? "s" : ""}">${n}</em>` : ""}</i><span>${label}</span></button>`;
    };
    return `<div class="pick${modes.length > 2 ? " many" : ""}" role="group" aria-label="Mode de l'alarme">${button("disarm", ICONS.disarm, armed ? "Désarmer" : "Désarmée", 'data-do="disarm"')}${modes.map((m) => button(m, ICONS[m], MODES[m], `data-do="arm" data-arg="${m}"`)).join("")}</div>`;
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
