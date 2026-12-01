# Kei Projects

A static portal with links to Kei BRSTM Hub, Kei Lounge Card and Table Overlay, plus a profile section for Kei.

## Unified site

The portal and its apps share `https://kei-projects.kei-projects.workers.dev`. The Worker serves the portal assets and forwards `/music` and `/lounge` to the existing Vercel apps. Table Overlay and its real-time API use a service binding to the existing Table Worker. BRSTM audio and signed uploads go directly to R2.

From the repository root:

```sh
node --test kei-projects-site/unified/router.test.mjs
npx wrangler deploy --config kei-projects-site/unified/wrangler.jsonc
```

The original Table host still serves its existing OBS source URLs against the same sessions. Editor cookies and local browser settings are stored separately by domain.

## Firebase legacy entry points

1. Use the existing Firebase project `kei-projects-33b53` on the **Spark (no-cost)** plan. Do not attach a billing account.
2. Open a terminal in `kei-projects-site/`.
3. Run:

```sh
npx firebase-tools login
npx firebase-tools deploy --only hosting --project kei-projects-33b53
```

Firebase retains the original entry points and redirects visitors to the unified site. The manual GitHub Actions workflow can also deploy this configuration.

Do not run `firebase init` over the existing `firebase.json` unless you intend to regenerate it.

## Validation

Run `node scripts/check.mjs` from `kei-projects-site/`. It checks Hosting configuration, service links, the profile section, and allowed file types.

The pull request also has a GitHub Actions check. It does **not** deploy anything or require Firebase credentials. A passing static check is not a replacement for a browser smoke test.

## Link the existing service navigation

After the Firebase URL is live, set **public, nonsecret** environment variables on both existing Vercel projects:

- `NEXT_PUBLIC_KEI_PROJECTS_URL=https://kei-projects.kei-projects.workers.dev/` (optional override)

The verified links are enabled by default in BRSTM Hub and Lounge Card. No Vercel variable is required; redeploy only if an override is changed.

## Compatibility and safety

- Firebase Spark Hosting serves static assets; it does not run the existing Next.js API handlers. Keep these endpoints on Vercel for now.
- BRSTM files and data remain on Cloudflare R2 and Supabase.
- Item Counter remains under the Lounge Card origin, uses its existing `/api/item-counter`, and prefers Upstash Redis.
- Existing OBS browser source URLs and Windows hotkey API URLs **must not be changed** during this phase.
- The Item Counter connection key is stored in localStorage under the current domain; changing origins without migration would produce a different key.
- Firebase Spark Hosting restricts uploads of some executable file types, including `.bat`. Keep the hotkey helper download on the existing Vercel site.
- Never put Upstash, R2, or Supabase privileged keys in a public Firebase asset or `NEXT_PUBLIC_*` value.
- Neither a Firebase upgrade nor a paid service is required for this portal.

## Release checklist

- [x] Verify live MKW Course Stats and enable its portal card.
- [ ] Run `node scripts/check.mjs` and confirm GitHub Actions.
- [x] Set a Firebase Hosting `/stats` redirect to the verified Cloudflare Pages destination.
- [x] Review and merge original portal/navigation PRs.
- [x] Create a Spark project with billing **off**.
- [x] Publish the initial static portal.
- [ ] Test `/music`, `/lounge`, `/lounge/item-counter` redirects.
- [ ] Test Lounge Card and Item Counter OBS overlays and Windows hotkeys on their original URLs.
- [x] Enable working portal links in BRSTM Hub and Lounge Card without extra variables.
- [ ] Only after verification consider a separate same-origin migration plan.
