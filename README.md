# Le Parlement des Diffs

Une démonstration locale : deux agents GitHub Copilot plaident pour et contre une diff, puis répondent à l'argument adverse. Le camp POUR défend l'approche sous réserve de corriger les éventuels défauts bloquants ; le camp CONTRE conteste la diff en l'état. Le public vote depuis son téléphone ; le résultat est consultatif et ne modifie aucune pull request.

## Démarrer

Il faut Node.js 20 ou plus et GitHub Copilot CLI authentifié. Pour charger une PR par URL, GitHub CLI (`gh`) doit également être installé et authentifié. Aucune dépendance n'est à installer.

```sh
git clone https://github.com/octobooth-3/parlement-des-diffs.git
cd parlement-des-diffs
node server.mjs
```

Ouvrir la régie à l'adresse affichée, `http://127.0.0.1:4317/`. Lancer le débat avec la diff de démonstration, importer une diff `.diff` ou `.patch`, ou charger une URL de PR GitHub. Le vote s'ouvre automatiquement après les deux interventions et les deux réponses. La régie peut ensuite le clore ou le rouvrir.

Le QR code ouvre la page de vote sur le réseau local. Les téléphones doivent pouvoir joindre cet ordinateur, par exemple sur le même Wi-Fi ; un réseau isolant les appareils ou un pare-feu peut empêcher la connexion. Le serveur écoute sur les interfaces locales ; la régie reste réservée aux connexions depuis cet ordinateur. `PORT` permet de changer le port ; `PUBLIC_BASE_URL` permet de préciser l'origine du lien de vote si nécessaire.

Pour exécuter les tests :

```sh
node --test server.test.mjs
```

## Limites de la démo

- La diff est envoyée à GitHub Copilot pour produire les arguments, et toute personne ayant le lien de vote peut voir la diff et les interventions. Ne pas utiliser de secrets ni de code confidentiel.
- Les diffs importées sont limitées à 64 Ko ; les URL de PR doivent utiliser `github.com`.
- Chaque débat lance quatre requêtes Copilot : deux interventions puis deux réponses. Les agents n'ont accès à aucun outil.
- Un vote par navigateur est enregistré, modifiable tant que le scrutin est ouvert ; ce n'est pas une garantie d'unicité par personne.
- Les données de séance sont conservées localement dans `.parliament-state.json` avec des permissions privées. Une nouvelle diff ou un nouveau débat efface les votes de la séance précédente.
- `demo.diff` contient volontairement des erreurs évidentes. La clé qui y figure est fictive.
