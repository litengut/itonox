# Shared Nox publishing Worker

One Worker serves all note URLs from one Workers KV namespace (on the free plan, no payment method needed). Workers set up before KV keep their R2 bucket; the Worker supports both. Each deployment stores a self-contained HTML document. Use a dedicated Worker and namespace. Check the names in [wrangler.toml](wrangler.toml) before deploying to avoid replacing an existing service.

## First deployment

Choose **Sign in with Cloudflare** in Nox. The desktop app creates the shared Worker and its KV namespace, then saves the generated publishing key and selected account in encrypted storage. The OAuth token is used only during setup.

## Access levels

- **Public**: the address comes from the note title (`/my-note/`), and the note is listed on the index page at the domain root.
- **Link**: the address comes from the note title, but the note is not listed on the index page.
- **Unlisted**: the Worker picks a random address (`/<uuid>/`). Anyone with the link can view.
- **Password**: random address as for Unlisted, and visitors must enter a password.

Leave `/_publish` and `/_verify/*` reachable by the desktop client. The publishing API checks the bearer key.

## Domains and lifecycle

Add a custom domain to the Worker in the Cloudflare dashboard (Worker → Settings → Domains & Routes), then enter it as the default domain in **Settings → Publishing**. Nox checks an HTTPS challenge before publishing to a domain other than the workers.dev address.

An update writes the new version before changing the active pointer. Earlier versions and reserved URLs remain in storage after unpublishing. KV is eventually consistent, so a change can take up to a minute to show everywhere. The free plan allows 1,000 writes a day and 25 MiB per note. There is no automatic garbage collection. Keep the desktop profile that created the publications. It contains the publication identifiers and revision information required to manage them. Check the Cloudflare request size limits before including large binary assets, which expand when embedded in HTML.

## Desktop distribution

The desktop setup flow bundles this Worker and can create it directly.

Desktop builds use the registered Nox OAuth client with PKCE and the callback `http://127.0.0.1:49173/cloudflare/callback`. The client requests `workers-scripts.edit` and `workers-kv.write`. The OAuth registration must allow the KV scope. Cloudflare restricts the registration to private use until the publisher verifies its website and enables public distribution.

For a separate registration, override `NOX_CF_CLIENT` and `NOX_CF_SCOPES` at build time. Set the client ID to an empty string to disable browser sign-in. Never bundle a client secret.
