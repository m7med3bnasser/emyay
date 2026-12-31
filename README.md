# امياي · emyay

**كل خدمات القرية في مكان واحد** — a village-services directory, as an installable web app.

**Live:** https://emyay-app.vercel.app
**Install page (for people arriving from Facebook):** https://emyay-app.vercel.app/join.html

The idea is simple: every shop, workshop, clinic, workshop and tradesman in the village in one place, with a phone number you can tap. Instead of asking around in group chats, you open the app, search, and call.

## What it does

- **Directory** — 600+ businesses across 11 categories, browsable and searchable with no account needed
- **Category pages** and a full activity page per business: name, owner, phone, address, opening hours
- **Today's card** — prayer times, USD rate and gold price, refreshed on its own (`prices.json`)
- **News** — village news and announcements, submitted by people and published only after admin approval
- **Submissions** — anyone can add a business or send news; both go to a review queue
- **Emergency numbers** — always on the home screen
- **Installable PWA** — own service worker, offline fallback (`data.js`), install prompt, self-hosted manifest and icons
- **Web push notifications** — Firebase Cloud Messaging, so announcements reach the people who installed it
- **Admin panel** — approve or reject submissions, manage the directory (`admin.html`)

## Stack

| Layer | What it uses |
|---|---|
| Front end | Plain HTML, CSS and JavaScript (ES modules), no framework — Arabic-first and RTL |
| Database | Supabase (PostgreSQL) |
| Auth | Firebase Auth — admin panel only |
| Push | Firebase Cloud Messaging + service worker |
| Analytics | Google Analytics 4 (`js/ga.js`) |
| Hosting | Vercel, deployed from `main` |

## Layout

```
index.html                 home: search, categories, today's card, news
join.html                  install / onboarding page
admin.html                 admin panel (Firebase Auth)
css/                       styles, light + dark theme
js/app.js                  directory, search, business pages
js/cats.js                 the 11 categories
js/supabase.js             database access
js/firebase.js             Firebase init, auth, messaging
js/notify.js               web push subscription and handling
js/ga.js                   Google Analytics 4 events
js/install.js              PWA install prompt
js/theme.js                light/dark theme
sw.js, sw-core.js          service worker and caching
firebase-messaging-sw.js   push handler
data.js                    offline fallback list (not the source of truth)
prices.json                prayer times / currency / gold
```

## Notes

- The database is the source of truth; `data.js` is only the offline fallback shown when the network is gone.
- `js/config.js` holds the public Firebase web config, which is meant to be public.
