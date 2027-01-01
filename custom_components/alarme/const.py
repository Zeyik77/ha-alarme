"""Constantes de l'intégration Alarme."""

from homeassistant.components.alarm_control_panel import AlarmControlPanelEntityFeature as Feature
from homeassistant.const import Platform

DOMAIN = "alarme"
VERSION = "1.0.2"
PLATFORMS = [Platform.BINARY_SENSOR, Platform.BUTTON, Platform.SENSOR]

CARD_FILE = "alarme-card.js"
CARD_URL = f"/{DOMAIN}/{CARD_FILE}"

CONF_PANEL = "panel"
CONF_NOTIFY = "notify"
CONF_OPENINGS = "openings"
CONF_IGNORED = "ignored_night"  # ouvertures qui peuvent rester ouvertes en mode Nuit
CONF_MODES = "modes"
CONF_PERSONS = "persons"
CONF_DELAY = "delay"  # minutes après le dernier départ
CONF_NIGHT = "night"  # heure du rappel du soir, vide pour aucun
CONF_MORNING = "morning"  # heure du rappel du matin, vide pour aucun
CONF_EVERY = "every"  # minutes entre deux rappels du soir ou du matin, 0 pour un seul
CONF_CRITICAL = "critical"
CONF_CODE = "panel_code"
CONF_SIREN = "siren"  # autre entité qui signale le déclenchement (SIA), si l'alarme ne le fait pas
SECTION_MORE = "more"

DEFAULTS = {
    CONF_NOTIFY: [], CONF_OPENINGS: [], CONF_IGNORED: [], CONF_MODES: ["away", "night"], CONF_PERSONS: [],
    CONF_DELAY: 5, CONF_NIGHT: "", CONF_MORNING: "", CONF_EVERY: 15, CONF_CRITICAL: True,
    CONF_CODE: "", CONF_SIREN: "",
}

# mode -> (nom, fonction exigée, action de Home Assistant)
MODES = {
    "away": ("Absent", Feature.ARM_AWAY, "alarm_arm_away"),
    "night": ("Nuit", Feature.ARM_NIGHT, "alarm_arm_night"),
    "home": ("Présent", Feature.ARM_HOME, "alarm_arm_home"),
    "vacation": ("Vacances", Feature.ARM_VACATION, "alarm_arm_vacation"),
}

# état du panneau -> état de la carte
STAGES = {
    "disarmed": "desarmee", "armed_away": "absent", "armed_night": "nuit", "armed_home": "present",
    "armed_vacation": "vacances", "armed_custom_bypass": "personnalise", "arming": "armement", "pending": "entree",
    "disarming": "desarmement", "triggered": "declenchee",
}
UNAVAILABLE = "indisponible"
STABLE = {"desarmee", "absent", "nuit", "present", "vacances", "personnalise", "declenchee"}  # ceux de l'historique

EVENT = f"{DOMAIN}_evenement"
ACTION_ARM = "ALARME_ARMER"
ACTION_FORCE = "ALARME_FORCER"
ACTION_DISARM = "ALARME_DESARMER"
ACTION_SEEN = "ALARME_VU"
ACTION_PAUSE = "ALARME_PAUSE"  # arrête les rappels jusqu'au lendemain
CONFIRM_SECONDS = 60  # sans changement d'état dans ce délai, la demande est signalée comme sans réponse
HISTORY = 60
REMIND_MINUTES = 360  # un rappel du soir ou du matin se répète six heures au plus
OFFLINE_SECONDS = 300  # coupure plus courte : pas d'alerte
REPEAT_SECONDS = 60
REPEAT_MAX = 60  # une heure d'alertes au plus
SEEN_SECONDS = 600  # après « J'ai vu », les nouveaux signaux du même incident ne relancent pas l'alerte
TAMPER_CODES = {"TA", "JA"}  # SIA : ouverture d'un boîtier, normale quand on change une pile alarme désarmée
