# Alarme pour Home Assistant

Intégration avec carte incluse : armer et désarmer, ouvertures restées ouvertes, historique, rappel en partant et alerte critique.

![Ouvertures, alarme armée et historique](images/apercu.png)

Elle se branche sur une alarme **déjà présente** dans Home Assistant (une entité `alarm_control_panel`), quelle que soit la marque. Elle ne remplace pas l'alarme : c'est toujours elle qui surveille et qui sonne.

## Installation avec HACS

[![Ouvrir dans HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Zeyik77&repository=ha-alarme&category=integration)

1. Toucher le bouton, ou dans HACS : menu ⋮ → Dépôts personnalisés, coller `https://github.com/Zeyik77/ha-alarme`, type **Intégration**.
2. Télécharger **Alarme**, puis redémarrer Home Assistant.
3. Paramètres → Appareils et services → Ajouter une intégration → **Alarme**.
4. Sur un tableau de bord : Ajouter une carte → **Alarme**. Recharger la page si elle n'apparaît pas.

Installation manuelle : copier `custom_components/alarme` dans `/config/custom_components/`, redémarrer, puis reprendre à l'étape 3.

```yaml
type: custom:alarme-card
compact: false   # true : en-tête et boutons seulement
```

## Fonctionnement

- **Armer** : si une ouverture surveillée est ouverte, la carte la nomme et propose « Armer quand même ». Certaines ouvertures peuvent être permises en mode Nuit.
- **Couleurs** : rouge en mode Absent, violet en mode Nuit, bleu désarmée, orange pour tout le reste.
- **Ajax** : « Armer quand même » utilise l'action `force_arm` de l'intégration Ajax quand elle existe.
- **Confirmation** : la carte n'affiche « Armée » que lorsque l'alarme l'a confirmé. Sans réponse au bout d'une minute, elle le signale.
- **Désarmer ou changer de mode** une fois l'alarme armée : un simple appui, sans code. Toute personne qui a accès au tableau de bord peut donc désarmer. Si l'alarme exige un code, il s'enregistre dans les réglages ; il est stocké en clair dans la configuration de Home Assistant, comme ses autres mots de passe, et n'est jamais envoyé à la carte.
- **Historique** : les 60 derniers changements, avec leur auteur quand il est connu. Un badge, un clavier ou l'application de la marque ne donnent pas toujours de nom.

## Notifications

- **Oubli en partant** : quand plus personne n'est à la maison et que l'alarme est désarmée, avec un bouton pour armer.
- **Rappel du soir** : facultatif, à l'heure choisie, si l'alarme est désarmée et que la maison n'est pas vide.
- **Rappel du matin** : facultatif, à l'heure choisie, si l'alarme est encore en mode Nuit ou Présent. Désarmer depuis la notification exige de déverrouiller l'iPhone.
- **Répétition** : ces deux rappels reviennent toutes les 15 minutes (réglable, 0 pour un seul), pendant six heures au plus. « Pas ce soir » ou « Pas ce matin » les arrête jusqu'au lendemain.
- **Déclenchement** : alerte critique, qui sonne même en silencieux. Sur iPhone, les alertes critiques doivent être autorisées pour l'application Home Assistant. Désarmer depuis la notification exige de déverrouiller l'iPhone. L'alerte se répète chaque minute, une heure au plus, jusqu'au désarmement ou à « J'ai vu ».
- **Aegis for Ajax sans notifications push (FCM)** : l'alarme n'indique alors pas qu'elle sonne. Ajouter l'intégration SIA de Home Assistant, puis choisir son entité `alarm_control_panel` dans les réglages, sous « Autre entité qui signale le déclenchement ». Un signal d'ouverture de boîtier est ignoré quand l'alarme est désarmée.
- **Connexion perdue** : quand l'alarme ne répond plus à Home Assistant depuis 5 minutes, puis à son retour. Une coupure d'Internet à la maison bloque aussi cette notification.

Ces notifications ont besoin de Home Assistant et d'Internet : garder aussi celles de l'application de l'alarme.

## Entités et actions

| Nom | Contenu |
|---|---|
| `sensor.alarme_etat` | `desarmee`, `absent`, `nuit`, `present`, `vacances`, `personnalise`, `armement`, `entree`, `desarmement`, `declenchee` ou `indisponible` |
| `binary_sensor.alarme_ouvertures` | Au moins une ouverture ouverte ; attribut `noms` |
| `button.alarme_tester_l_alerte` | Envoie l'alerte d'essai |
| action `alarme.arm` | `mode` : `away`, `night`, `home` ou `vacation` ; `force` pour ignorer les ouvertures |
| action `alarme.disarm` | Désarme |
| action `alarme.acknowledge` | Arrête la répétition de l'alerte, sans désarmer |
| action `alarme.test_notification` | Envoie l'alerte d'essai |

L'événement `alarme_evenement` part à chaque changement (`kind`, `by`, `open`).

## Publier une nouvelle version

1. Changer le numéro dans `manifest.json`, `const.py` et `alarme-card.js`, puis compléter `CHANGELOG.md`.
2. Pousser sur `main`. Si les tests passent, la version est publiée toute seule et HACS la propose.

## Licence

MIT
