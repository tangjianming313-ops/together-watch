# Cloudflare Containers deployment checklist

Status: approved direction; not deployed.

## Account and cost gate

Cloudflare Containers require the Workers Paid plan. The current published Workers pricing lists a USD $5/month base plan and included monthly Container allowances:
- 25 GiB-hours of memory
- 375 vCPU-minutes
- 200 GB-hours of disk

Usage beyond the included amounts is billed separately. Container network egress is also billed by destination region. The published pricing currently lists USD $0.04/GB for "Everywhere Else", which is the relevant published category for Singapore unless Cloudflare classifies a route differently. Confirm the account's live billing page before enabling the service.

Do not deploy or activate Containers until the account owner has reviewed the current billing estimate and enabled Workers Paid.

## Current repository constraints

- The existing Worker is named `together-watch`.
- It already has a live Durable Object class `Room`, created by legacy migration `v1`.
- Keep the `Room` class, its binding, and the existing `migrations` history unchanged.
- Do not add an `exports` map while the Worker still uses `migrations`; Cloudflare treats these Durable Object lifecycle declarations as mutually exclusive.
- A new Container-backed Durable Object would need a new class name, a new SQLite migration, a new binding, and a separate Container image. Do not reuse or rename `Room`.
- Deploying a feature branch through the existing production Worker Builds connection is not a safe staging strategy. Use a separate staging Worker/environment or a local authenticated Wrangler deployment after review.

## Service boundary

The Container may host a Node.js service for content metadata and playback resolution only when the service has documented authorization from the content provider or rights holder. The room Worker should proxy only the minimum required API requests and continue to handle room membership, chat, and synchronization.

The Container must not:
- extract or forward personal account cookies, device identifiers, provider credentials, or private signatures;
- decrypt DRM/CENC-protected media or bypass platform access controls;
- redistribute video bytes or expose an unauthorized catalog;
- store provider secrets in room state or broadcast them to room participants.

## Required before deployment

1. Confirm Workers Paid is active and review the current billing page.
2. Obtain documented authorization and API credentials for the intended drama catalog/playback source, or choose a source whose terms explicitly permit this use.
3. Select a staging Worker name and independent Container Durable Object class/namespace.
4. Add a minimal health endpoint and verify that the Container can start, sleep, and recover.
5. Connect the short-drama UI to the authorized API adapter.
6. Connect stable drama/episode IDs to the room playback event contract.
7. Test two separate mobile browsers for join, episode selection, play, pause, seek, reconnect, and chat.
8. Only after staging acceptance, plan a separate production cutover.

## Deployment mechanics

Cloudflare's current Wrangler workflow builds a Dockerfile image and applies Container configuration during `npx wrangler deploy`. The first provisioning can take several minutes. A successful Worker response alone does not prove the Container is ready; call the Container-backed health endpoint and inspect Container logs/status before accepting deployment.

For a repository connected to Workers Builds, use a separate staging Worker or environment for full Container deployments. A non-production branch upload is not equivalent to a fully deployed Container staging environment.

References:
- https://developers.cloudflare.com/containers/configuration/wrangler/
- https://developers.cloudflare.com/containers/guides/deploy/
- https://developers.cloudflare.com/workers/platform/pricing/
