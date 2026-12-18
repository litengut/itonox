# Shared Nox publishing Worker

One Worker serves all note URLs from one private R2 bucket. Each deployment stores a self-contained HTML document. Use a dedicated Worker and bucket. Check the names in [wrangler.toml](wrangler.toml) before deploying to avoid replacing an existing service.

## First deployment

Choose **Sign in with Cloudflare** in Nox. The desktop app creates the shared Worker and private R2 bucket, then saves the generated publishing key and selected account in encrypted storage. The OAuth token is used only during setup.

## Private and restricted notes

Configure a Cloudflare Access self-hosted application for the protected note paths and enable an identity provider. Allow the owner and invited identities in Access. The Worker also checks the verified email against each note's policy. Configure the following Worker variables using Wrangler or the Cloudflare dashboard.

- `ACCESS_ISSUER` is the Access team origin, for example `https://team.cloudflareaccess.com`.
- `ACCESS_AUD` is the application audience tag. Group the protected paths under this application.
- `OWNER_EMAIL` is the signed-in owner's email address.

Leave `/_publish` and `/_verify/*` reachable by the desktop client. The publishing API checks the bearer key. Avoid putting a blanket Access policy over public paths. If a protected path becomes public, update the corresponding Access policy too. The Worker denies identity-based access when it cannot verify the Access assertion.

## Domains and lifecycle

Use an unused hostname in a Cloudflare zone in the same account. **Settings → Publishing → Add custom domain** takes the account ID, zone ID, hostname and a temporary token with permission to read DNS records and attach Worker domains. The token is used for that operation only. Cloudflare routes the entire hostname to this Worker. Nox checks an HTTPS challenge before changing the published address.

An update writes the new version before changing the active pointer. Earlier versions and reserved URLs remain in R2 after unpublishing. There is no automatic garbage collection. Keep the desktop profile that created the publications. It contains the publication identifiers and revision information required to manage them. Check the Cloudflare request size limits before including large binary assets, which expand when embedded in HTML.

## Desktop distribution

The desktop setup flow bundles this Worker and can create it directly.

Desktop builds use the registered Nox OAuth client with PKCE and the callback `http://127.0.0.1:49173/cloudflare/callback`. The client requests `workers-scripts.edit` and `workers-r2.write`. Cloudflare restricts the registration to private use until the publisher verifies its website and enables public distribution.

For a separate registration, override `NOX_CF_CLIENT` and `NOX_CF_SCOPES` at build time. Set the client ID to an empty string to disable browser sign-in. Never bundle a client secret.
