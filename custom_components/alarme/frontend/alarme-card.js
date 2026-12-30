/* Carte Alarme, servie par l'intégration alarme. */
const VERSION = "1.0.0";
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

/* ---------- dessins ---------- */
const line = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  away: line('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="M9.5 11h5v4h-5zM10.5 11V9.5a1.5 1.5 0 0 1 3 0V11"/>'),
  night: line('<path d="M20 14A8.5 8.5 0 1 1 10 4a7 7 0 0 0 10 10z"/>'),
  home: line('<path d="m4 11 8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>'),
  vacation: line('<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5h6v3M4 13h16"/>'),
};
const DOOR = line('<path d="M4 21h16M6 21V4l9-1.5V21M15 5h3v16"/><path d="M12 12v.01"/>');
const ground = '<rect x="4" y="112" width="152" height="8" rx="4" fill="var(--road)"/>';
const moon = '<path d="M24 14a12 12 0 1 0 12 17 11 11 0 0 1-12-17z" fill="var(--moon)"/>';
const stars = [[56, 14], [80, 24], [140, 14], [150, 44], [12, 58]].map(([x, y], i) => `<circle class="star" style="animation-delay:${i * -0.8}s" cx="${x}" cy="${y}" r="1.8" fill="var(--moon)"/>`).join("");
const cloud = '<g class="cloud"><path d="M8 36a8 8 0 0 1 8-8 11 11 0 0 1 21-1 8 8 0 0 1 3 16H16a8 8 0 0 1-8-7z" fill="var(--cloud)"/></g>';
// Maison ; `lit` allume les fenêtres, `open` en ouvre une.
const house = (lit, open) => {
  const w = lit ? "var(--moon)" : "var(--glass)";
  return `<path d="M34 112V62h76v50z" fill="var(--wall)"/><path d="M24 65 72 28l48 37z" fill="var(--roof)"/><rect x="94" y="34" width="9" height="20" fill="var(--roof)"/>
  <rect x="62" y="80" width="20" height="32" rx="2" fill="var(--steel-d)"/><circle cx="77" cy="97" r="1.8" fill="var(--moon)"/>
  <rect x="88" y="74" width="14" height="14" rx="2" fill="${w}"/>
  ${open ? '<rect x="42" y="74" width="14" height="14" rx="2" fill="var(--char)"/><path class="flap" d="M42 74l-13-4v22l13-4z" fill="var(--glass)" stroke="var(--warn)" stroke-width="2" stroke-linejoin="round"/>' : `<rect x="42" y="74" width="14" height="14" rx="2" fill="${w}"/>`}`;
};
const shield = (inner, color) => `<g class="pop"><path d="M130 62l-17 6v13c0 13 8 20 17 24 9-4 17-11 17-24V68z" fill="${color}" stroke="var(--hero)" stroke-width="3"/>${inner}</g>`;
const LOCK = '<rect x="122" y="80" width="16" height="12" rx="2.5" fill="#fff"/><path d="M125.5 80v-4a4.5 4.5 0 0 1 9 0v4" stroke="#fff" stroke-width="3" fill="none"/>';
const MOON = '<path d="M137.5 87a9 9 0 1 1-9-13 7.5 7.5 0 0 0 9 13z" fill="#fff"/>';
const HOME = '<path d="M130 72l-11 10h3v9h16v-9h3z" fill="#fff"/>';
const ALERT = '<path d="M130 73v11M130 91v.01" stroke="#fff" stroke-width="4" stroke-linecap="round"/>';
const DOTS = [122, 130, 138].map((x, i) => `<circle class="dotp" style="animation-delay:${i * 0.25}s" cx="${x}" cy="83" r="2.6" fill="#fff"/>`).join("");
const siren = `<g class="waves" fill="none" stroke="var(--warn)" stroke-width="3" stroke-linecap="round"><path d="M56 22q-7-8 0-16M46 26q-12-13 0-26"/><path d="M88 22q7-8 0-16M98 26q12-13 0-26"/></g><path class="flash" d="M63 28v-9a9 9 0 0 1 18 0v9z" fill="var(--warn)"/><rect x="59" y="27" width="26" height="5" rx="2" fill="var(--char)"/>`;

function scene(stage, open) {
  const tint = "var(--tint)";
  const day = `${cloud}${ground}`;
  switch (stage) {
    case "absent": return `${day}${house(false, open)}${shield(LOCK, tint)}`;
    case "nuit": return `${moon}${stars}${ground}${house(false, open)}${shield(MOON, tint)}`;
    case "desarmee": return `${day}${house(true, open)}${shield(HOME, tint)}`;
    case "armement": case "desarmement": return `${day}${house(false, open)}${shield(DOTS, tint)}`;
    case "declenchee": return `${ground}${house(true, open)}${siren}${shield(ALERT, tint)}`;
    case "indisponible": return `${ground}<g opacity=".5">${house(false, false)}</g>${shield(ALERT, tint)}`;
    default: return `${day}${house(false, open)}${shield(ALERT, tint)}`;
  }
}

const CSS = `
:host{display:block;--warn:#f44336;--char:#4d4a48;--steel-d:#66727b;--moon:#f2b632;--road:#8b959c;--wall:#efe3cf;--roof:#b5583f;--glass:#a9cfdf;--cloud:#fffc;
--line:var(--divider-color,#8883);--soft:color-mix(in srgb,var(--primary-text-color,#222) 7%,transparent);--ink:var(--primary-text-color,#222);--mut:var(--secondary-text-color,#666);--card:var(--card-background-color,#fff);--tint:#ff9800}
*{box-sizing:border-box}ha-card{--accent:var(--tint);overflow:hidden;color:var(--ink);font-size:14px;line-height:1.4}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}button:disabled{cursor:default;opacity:.55}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hero{--hero:color-mix(in srgb,var(--tint) 24%,var(--card));display:grid;grid-template-columns:minmax(0,1fr) 160px;align-items:end;gap:8px;padding:16px 12px 0 16px;background:var(--hero)}
.hero svg{display:block;width:160px;height:124px}.head{align-self:center;padding-bottom:12px;min-width:0}
.rec{color:color-mix(in srgb,var(--ink) 75%,transparent);font-size:13px;overflow-wrap:anywhere}.big{font-size:21px;line-height:1.2;font-weight:600;margin:2px 0 4px;text-wrap:balance}
.bar{height:4px;background:var(--tint);overflow:hidden}.bar.run{background:color-mix(in srgb,var(--tint) 35%,var(--card))}.bar.run i{display:block;height:100%;width:35%;background:var(--tint);animation:run 1.6s ease-in-out infinite}
.tabs{display:flex;padding:0 8px;border-bottom:1px solid var(--line)}.tabs button{flex:1;min-height:44px;color:var(--mut);border-bottom:3px solid transparent}
.tabs .gear{flex:0 0 52px;display:grid;place-items:center}.gear svg{width:22px;height:22px}.tabs button[aria-selected=true]{color:var(--ink);font-weight:600;border-color:var(--accent)}
.body{padding:14px 16px 16px;display:grid;gap:14px}
.modes{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.mode{min-height:64px;border-radius:12px;background:var(--soft);display:flex;align-items:center;justify-content:center;gap:10px;font-weight:600;font-size:16px}.mode svg{width:26px;height:26px}
.mode.away{background:#f44336;color:#fff}.mode.night{background:#9c27b0;color:#fff}
.cta{min-height:52px;padding:8px 16px;border-radius:12px;background:var(--soft);font-weight:600;width:100%;font-size:16px}.cta.now{background:var(--tint);color:#1c1c1c}
.ghost{min-height:44px;padding:6px 14px;border-radius:12px;background:var(--soft)}.row{display:flex;gap:8px;flex-wrap:wrap}.row>*{flex:1}
.warn{border-radius:12px;padding:10px 12px;background:color-mix(in srgb,var(--moon) 20%,transparent);display:grid;gap:10px}
.rows{display:grid;margin:-4px 0}.op{display:flex;align-items:center;gap:12px;min-height:48px}.op+.op{border-top:1px solid var(--line)}.op svg{width:26px;height:26px;flex:none;color:var(--mut)}.op.on svg{color:var(--warn)}
.op b{display:block;overflow-wrap:anywhere}.op span,.note{color:var(--mut);font-size:13px}.op span{display:block}.note{margin:0}
ol{list-style:none;margin:0;padding:0}ol li{display:grid;grid-template-columns:48px 18px minmax(0,1fr);gap:0 8px;position:relative;padding-bottom:12px}
ol li:not(:last-child)::before{content:"";position:absolute;left:64px;top:14px;bottom:-6px;width:2px;background:var(--line)}
time{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}.dot{width:14px;height:14px;border-radius:50%;margin:3px 2px;z-index:1}li b{font-weight:600}li p{margin:0;font-size:13px;color:var(--mut);overflow-wrap:anywhere}
h3{margin:0;font-size:13px;font-weight:600;color:var(--mut)}.days{display:grid;gap:8px}
dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px}dt{color:var(--mut)}dd{margin:0;text-align:right;overflow-wrap:anywhere}
.link{min-height:44px;padding:0;text-decoration:underline;text-underline-offset:3px;text-align:left}
@keyframes star{50%{opacity:.25}}@keyframes pop{50%{transform:scale(1.06)}}@keyframes cloud{50%{transform:translateX(12px)}}@keyframes run{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}@keyframes flap{50%{transform:scaleX(.6)}}@keyframes dotp{50%{opacity:.25}}
.star{animation:star 3s ease-in-out infinite}.pop{transform-origin:130px 84px;animation:pop 3.6s ease-in-out infinite}.cloud{animation:cloud 14s ease-in-out infinite}.flash{animation:star 1s ease-in-out infinite}.waves{animation:star 1s ease-in-out infinite}.flap{transform-origin:42px 81px;animation:flap 3s ease-in-out infinite}.dotp{animation:dotp 1.2s linear infinite}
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
    if (!b || b.disabled) return;
    const { do: act, arg } = b.dataset;
    if (act === "tab") this._tab = arg === "reglages" && this._tab === arg ? "alarme" : arg;
    else if (act === "cancel") this._ask = null;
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
      root.innerHTML = `<style>${CSS}</style><ha-card><div class="hero"><div class="head" id="head" role="status"></div><svg viewBox="0 0 160 124" aria-hidden="true" id="scene"></svg></div><div id="bar"></div><div id="tabs"></div><div class="body" id="body"></div></ha-card>`;
      this._html = {};
    }
    const st = this._state;
    if (!st?.attributes.openings) {
      this._put("scene", scene("indisponible", false));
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
    this._put("scene", scene(stage, open.length > 0));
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
    const since = last ? `<div>${cap(day(last.at))} à ${clock(last.at)}</div>${last.by ? `<div class="rec">Par ${esc(last.by)}</div>` : ""}` : "";
    const big = (small, text, rest = "") => `${small ? `<div class="rec">${small}</div>` : ""}<div class="big">${text}</div>${rest}`;
    if (busy) return big("", busy === "disarm" ? "Désarmement demandé" : `Mode ${MODES[busy]} demandé`, "<div>En attente de l'alarme</div>");
    switch (stage) {
      case "desarmee": return big("", "Désarmée", since);
      case "armement": return big("", "Armement en cours", `<div>${open.length ? `Encore ouvert : ${esc(join(open.map((o) => o.name)))}` : "Tu peux sortir"}</div>`);
      case "desarmement": return big("", "Désarmement en cours");
      case "entree": return big("Entrée détectée", "Désarme maintenant");
      case "declenchee": return big("", "Alarme déclenchée", `${since}${last?.open.length ? `<div class="rec">Ouvert : ${esc(join(last.open))}</div>` : ""}`);
      case "indisponible": return big("", "L'alarme ne répond pas", "<div>Son état est inconnu</div>");
      default: return big(ARMED[stage], "Armée", since);
    }
  }

  // Un seul geste possible selon l'état : armer, ou désarmer.
  _controls(stage, a, busy) {
    const failed = a.failed ? `<div class="warn">${esc(a.failed)}</div>` : "";
    const code = a.needs_code ? `<div class="warn"><div><b>Ton alarme demande un code</b><br>Ajoute-le dans les réglages de l'intégration.</div>${this._link()}</div>` : "";
    if (stage === "indisponible") return `${failed}<p class="note">Vérifie l'intégration de ton alarme (${esc(a.panel)}).</p>`;
    if (stage !== "desarmee") return `${failed}${code}<button class="cta${["declenchee", "entree"].includes(stage) ? " now" : ""}" data-do="disarm"${busy ? " disabled" : ""}>${stage === "armement" ? "Annuler l'armement" : "Désarmer"}</button>`;
    if (this._ask) {
      const names = this._blocking(this._ask).map((o) => o.name);
      return `${code}<div class="warn" role="alert"><div><b>Encore ouvert</b><br>${esc(join(names))}</div><div class="row"><button class="ghost" data-do="cancel">Annuler</button><button class="ghost" data-do="force" data-arg="${this._ask}">Armer quand même</button></div></div>`;
    }
    if (!a.modes.length) return `${failed}${code}<p class="note">Ton alarme n'annonce aucun mode d'armement à Home Assistant.</p>`;
    return `${failed}${code}<div class="modes">${a.modes.map((m) => `<button class="mode ${m}" data-do="arm" data-arg="${m}"${busy ? " disabled" : ""}>${ICONS[m]}${MODES[m]}</button>`).join("")}</div>`;
  }

  _openings(a) {
    if (!a.openings.length) return '<p class="note">Aucune ouverture surveillée. Choisis tes portes et fenêtres dans les réglages.</p>';
    const row = (o, text) => `<div class="op${o.open ? " on" : ""}">${DOOR}<div><b>${esc(o.name)}</b><span>${text}</span></div></div>`;
    const open = a.openings.filter((o) => o.open);
    const silent = a.openings.filter((o) => o.silent);
    const closed = a.openings.length - open.length - silent.length;
    const rest = !closed ? "" : `<div class="op">${DOOR}<div><b>${open.length || silent.length ? `${closed} ${closed > 1 ? "autres fermées" : "autre fermée"}` : "Tout est fermé"}</b>${open.length || silent.length ? "" : `<span>${closed} ${closed > 1 ? "ouvertures surveillées" : "ouverture surveillée"}</span>`}</div></div>`;
    return `<div class="rows">${open.map((o) => row(o, o.night_ok ? "Ouvert, permis en mode Nuit" : "Ouvert")).join("")}${silent.map((o) => row(o, "Le capteur ne répond pas")).join("")}${rest}</div>`;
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
