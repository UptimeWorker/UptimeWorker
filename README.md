# UptimeWorker

A self-hosted status page for websites and APIs. Run scheduled HTTP checks on Cloudflare, publish uptime history and show planned maintenance in English, French or Ukrainian.

[![Cloudflare dashboard](https://img.shields.io/badge/Cloudflare-Pages-orange?logo=cloudflare)](https://dash.cloudflare.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite)](https://vite.dev/)
[![Ask DeepWiki](.github/deepwiki.svg)](https://deepwiki.com/UptimeWorker/UptimeWorker)

[Quick start](#quick-start) · [Deploy](#deploy-on-cloudflare) · [Customization](./CUSTOMIZATION.md) · [Français](./README.fr.md)

<p align="center">
  <img src=".github/uptimeworker-status-preview.gif" width="860" alt="Website and API history across four periods in light and dark modes">
</p>

## Quick start

Use Node.js 22.18+ or 24 LTS and npm. The local server imports TypeScript directly.

```bash
git clone https://github.com/UptimeWorker/UptimeWorker.git
cd UptimeWorker
npm ci
```

Edit the tracked `monitors.json` before starting. Use a unique, stable ID for each service. See [the full example](./monitors.json.example) for additional options.

```json
[
  {
    "id": "my-website",
    "name": "My Website",
    "url": "https://example.com",
    "method": "GET",
    "acceptedStatusCodes": ["200-299"],
    "followRedirect": true,
    "linkable": true
  }
]
```

> [!IMPORTANT]
> Treat monitor URLs, maintenance text and all `VITE_*` values as public. The frontend bundles the monitor configuration. Keep credentials, private endpoints and signed URLs out of these files.

Run `npm run dev:full` and open [localhost:4000](http://localhost:4000). The API uses port 4001 by default. Local checks start immediately and persist in `local-kv.json`. Use a separate working directory for a fresh test history.

## Reading the timeline

Each service has its own filter. The newest period is on the right. Expand a service to see its latest check, response time and recent events.

| Filter | What 60 bars represent |
| --- | --- |
| 1h | One minute per bar |
| 24h | 24 minutes per bar |
| 7d / 30d | Daily summaries over 7 or 30 UTC dates, including today |

A check can cover several bars until the next expected check. Grey means no data. Availability is the percentage of recorded checks that were available. A day with one outage can appear red even when most checks succeeded.

- Checks use `GET` or `HEAD`. Configure accepted codes and ranges in `acceptedStatusCodes`.
- Slow responses (4 seconds or more) and detected Cloudflare challenges can appear as degraded. Set `acceptCloudflareChallenge` to `true` only if a challenge counts as a successful response for your service.
- By default degraded checks reduce availability. Set `degradedCountsAsDown` to `false` per service to count them as available.
- Planned maintenance changes the displayed status. Checks continue and contribute to historical availability.

## Deploy on Cloudflare

A scheduled Worker calls a protected Pages Function. Pages runs the checks, stores the results in Workers KV and serves the React status page.

1. Create a KV namespace and bind it to Pages as `KV_STATUS_PAGE`. Connect your repository to Pages, build with `npm run build` and publish `dist`.
2. Generate a strong random `CRON_SECRET`. Store the same secret in Pages and the Worker. Keep it out of Git and browser variables.
3. Deploy [worker-cron/worker.js](./worker-cron/worker.js) as a separate Worker. Set `SITE_URL` to the HTTPS origin of your Pages site without a trailing slash. Optionally set `CRON_USER_AGENT`.
4. Match the Worker trigger to the Pages variable `CRON_CHECK_INTERVAL`. The variable accepts whole minutes from 1 to 1440. It does not schedule the Worker.

| Interval | Cron trigger | Pages value | KV writes per day |
| --- | --- | --- | --- |
| 1 min | `* * * * *` | `1` | 2880 |
| 5 min | `*/5 * * * *` | `5` | 576 |
| 10 min | `*/10 * * * *` | `10` | 288 |
| 60 min | `0 * * * *` | `60` | 48 |

The default is one minute. Each successful run writes two KV keys. **Start with five minutes on the Free plan** and check your [account limits](https://developers.cloudflare.com/kv/platform/limits/). After two scheduled runs, verify that the last check advances on your page.

## Planned maintenance

Use [maintenances.json.example](./maintenances.json.example) as a template for `maintenances.json`. Match `affectedServices` to monitor IDs. Only active windows show a banner. Use UTC dates (`YYYY-MM-DD`) and times (`HH:mm`) or ISO timestamps in `startTime` and `endTime`.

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
    "affectedServices": ["my-website"]
  }
]
```

## Customization and languages

Set the brand and links in `src/config/branding.ts`, place logos in `public/` and see [the customization guide](./CUSTOMIZATION.md) for public build variables. English and French are enabled by default. Set `VITE_ALLOWED_LANGS=en,fr,uk` to include Ukrainian. To add a locale, translate `src/i18n/locales/en.ts`, register it in `src/i18n/translations.ts` and enable its code.

## Development

Run `npm test` in a disposable checkout. The KV integration test temporarily replaces local monitoring data. Run `npm run typecheck:functions`, `npx tsc --noEmit` and `npm run build` before submitting changes.

[Contributing](./CONTRIBUTING.md) · [Issues](https://github.com/UptimeWorker/UptimeWorker/issues) · [Apache 2.0 license](./LICENSE)
