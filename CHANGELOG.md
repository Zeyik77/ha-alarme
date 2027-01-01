# Versions

## 1.0.2

- Le rappel du soir se répète toutes les 15 minutes tant que l'alarme n'est pas armée (durée réglable).
- Nouveau rappel du matin, facultatif, tant que l'alarme est encore en mode Nuit, avec un bouton pour désarmer.
- Boutons « Pas ce soir » et « Pas ce matin » pour arrêter ces rappels jusqu'au lendemain.

## 1.0.1

- Au-delà d'une heure, la carte indique depuis quand (« Depuis 07:20 ») au lieu d'une durée en « h ».

## 1.0.0

Première version.

- Armer, désarmer et changer de mode avec un sélecteur, autour d'une alarme déjà présente dans Home Assistant.
- Ouvertures qui bloquent l'armement, avec un segment par porte ou fenêtre dans la bannière.
- Historique des 60 derniers changements.
- Rappel quand tout le monde est parti, et rappel du soir facultatif.
- Alerte critique en cas de déclenchement, répétée jusqu'au désarmement ou à « J'ai vu ».
- Notification quand l'alarme ne répond plus, puis à son retour.
- Déclenchement signalé, si besoin, par une autre entité, par exemple celle de l'intégration SIA, avec notification si cette liaison est coupée.
