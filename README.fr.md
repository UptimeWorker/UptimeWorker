# UptimeWorker

Une page de statut auto-hébergée pour vos sites et API. Planifiez les contrôles HTTP sur Cloudflare et publiez la disponibilité de vos services et les maintenances prévues en anglais, français ou ukrainien.

[![Cloudflare dashboard](https://img.shields.io/badge/Cloudflare-Pages-orange?logo=cloudflare)](https://dash.cloudflare.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite)](https://vite.dev/)
[![Ask DeepWiki](.github/deepwiki.svg)](https://deepwiki.com/UptimeWorker/UptimeWorker)

[Démarrage](#démarrage) · [Déploiement](#déploiement-sur-cloudflare) · [Personnalisation](./CUSTOMIZATION.fr.md) · [English](./README.md)

<p align="center">
  <img src=".github/uptimeworker-status-preview.gif" width="860" alt="Historique du site et de l’API sur quatre périodes en mode clair et sombre">
</p>

## Démarrage

Utilisez Node.js 22.18+ ou 24 LTS et npm. Le serveur local importe directement les fichiers TypeScript.

```bash
git clone https://github.com/UptimeWorker/UptimeWorker.git
cd UptimeWorker
npm ci
```

Modifiez le fichier versionné `monitors.json` avant le démarrage. Utilisez un identifiant unique et stable pour chaque service. Consultez [l’exemple complet](./monitors.json.example) pour les options supplémentaires.

```json
[
  {
    "id": "mon-site",
    "name": "Mon Site",
    "url": "https://example.com",
    "method": "GET",
    "acceptedStatusCodes": ["200-299"],
    "degradedCountsAsDown": true,
    "followRedirect": true,
    "linkable": true
  }
]
```

> [!IMPORTANT]
> Les URL des sondes, les textes de maintenance et les variables `VITE_*` sont publics. Le navigateur reçoit la configuration des sondes. N’y placez aucun identifiant confidentiel, endpoint privé ou lien signé.

Lancez `npm run dev:full` puis ouvrez [localhost:4000](http://localhost:4000). L’API utilise le port 4001 par défaut. Les contrôles démarrent immédiatement et persistent dans `local-kv.json`. Utilisez un dossier de travail distinct pour un historique vierge.

## Lire la frise

Chaque service possède son propre filtre. Les données récentes sont à droite. Dépliez un service pour consulter son dernier contrôle, son temps de réponse et les événements récents.

| Filtre | Signification des 60 barres |
| --- | --- |
| 1h | Une minute par barre |
| 24h | 24 minutes par barre |
| 7d / 30d | Bilans sur 7 ou 30 dates UTC, journée en cours comprise |

Un contrôle peut couvrir plusieurs barres jusqu’au contrôle suivant prévu. Le gris indique une absence de données. Le pourcentage de disponibilité repose sur les contrôles enregistrés. Une journée avec une panne peut apparaître en rouge même si la plupart des contrôles ont réussi.

- Les sondes utilisent `GET` ou `HEAD`. Réglez les codes et plages acceptés dans `acceptedStatusCodes`.
- Une réponse lente (4 secondes ou plus) ou un challenge Cloudflare peut être classé comme dégradé. Activez `acceptCloudflareChallenge` uniquement si ce challenge vaut une réponse réussie pour le service concerné.
- Un contrôle dégradé réduit la disponibilité par défaut. Utilisez `degradedCountsAsDown: false` pour le compter comme disponible.
- La maintenance planifiée modifie le statut affiché. Les contrôles continuent et alimentent l’historique.

## Déploiement sur Cloudflare

Un Worker planifié appelle une fonction protégée de Pages. Pages contrôle les services, enregistre les résultats dans Workers KV et sert la page React.

1. Créez un espace de noms KV et associez-le à Pages sous le nom `KV_STATUS_PAGE`. Connectez votre dépôt à Pages, lancez `npm run build` et publiez `dist`.
2. Générez un secret aléatoire robuste `CRON_SECRET`. Enregistrez le même secret dans Pages et le Worker. Gardez-le hors de Git et des variables du navigateur.
3. Déployez [worker-cron/worker.js](./worker-cron/worker.js) dans un Worker distinct. Affectez à `SITE_URL` l’origine HTTPS de votre site Pages sans barre oblique finale. La variable `CRON_USER_AGENT` est facultative.
4. Faites correspondre le déclencheur du Worker à la variable Pages `CRON_CHECK_INTERVAL`. Elle accepte des minutes entières de 1 à 1440. Elle ne programme pas le Worker.

| Intervalle | Déclencheur cron | Valeur Pages | Écritures KV par jour |
| --- | --- | --- | --- |
| 1 min | `* * * * *` | `1` | 2880 |
| 5 min | `*/5 * * * *` | `5` | 576 |
| 10 min | `*/10 * * * *` | `10` | 288 |
| 60 min | `0 * * * *` | `60` | 48 |

La fréquence par défaut est d’une minute. Chaque cycle réussi écrit deux clés KV. **Commencez par cinq minutes sur le forfait gratuit** et vérifiez les [limites du compte](https://developers.cloudflare.com/kv/platform/limits/). Après deux cycles, vérifiez que l’heure du dernier contrôle avance.

## Maintenance planifiée

Utilisez [maintenances.json.example](./maintenances.json.example) comme modèle pour `maintenances.json`. Renseignez les identifiants des sondes dans `affectedServices`. Seules les fenêtres actives affichent une bannière. Utilisez les dates (`YYYY-MM-DD`) et heures (`HH:mm`) UTC, ou des horodatages ISO dans `startTime` et `endTime`.

```json
[
  {
    "id": "maintenance-website",
    "title": {
      "en": "Website maintenance in progress",
      "fr": "Maintenance du site en cours",
      "uk": "Технічні роботи сайту тривають"
    },
    "message": {
      "en": "Planned maintenance is in progress. Some services may be temporarily unavailable.",
      "fr": "Une maintenance planifiée est en cours. Certains services peuvent être temporairement indisponibles.",
      "uk": "Технічні роботи тривають. Деякі сервіси можуть бути тимчасово недоступні."
    },
    "startDate": "2026-03-01",
    "startHour": "02:00",
    "endDate": "2026-03-01",
    "endHour": "04:00",
    "affectedServices": ["mon-site"]
  }
]
```

## Personnalisation et langues

Configurez la marque et les liens dans `src/config/branding.ts`, placez les logos dans `public/` et consultez [le guide de personnalisation](./CUSTOMIZATION.fr.md) pour les variables publiques. L’anglais et le français sont actifs par défaut. Ajoutez l’ukrainien avec `VITE_ALLOWED_LANGS=en,fr,uk`. Pour une autre langue, traduisez `src/i18n/locales/en.ts`, enregistrez la langue dans `src/i18n/translations.ts` puis activez son code.

## Développement

Lancez `npm test` dans une copie de travail jetable. Le test d’intégration KV remplace temporairement les données locales de surveillance. Lancez `npm run typecheck:functions`, `npx tsc --noEmit` et `npm run build` avant de proposer des changements.

[Contribuer](./CONTRIBUTING.fr.md) · [Signaler un problème](https://github.com/UptimeWorker/UptimeWorker/issues) · [Licence Apache 2.0](./LICENSE)
