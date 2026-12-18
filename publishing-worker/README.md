# Shared Nox publishing Worker

One Worker serves all note URLs from one private R2 bucket. Each deployment stores a self-contained HTML document. Use a dedicated Worker and bucket. Check the names in [wrangler.toml](wrangler.toml) before deploying to avoid replacing an existing service.

## First deployment

Install workspace dependencies with Bun in the repository root. Enable R2 on the intended Cloudflare account. From this directory, use Wrangler 4 and confirm the account before deploying.

```sh
wrangler login
wrangler whoami
wrangler r2 bucket create nox-notes
wrangler deploy
wrangler secret put PUBLISH_KEY
```

Generate a unique random publishing key with a password manager, at least 32 characters long. Enter it at the secret prompt and in **Settings → Publishing** in Nox. Use the HTTPS workers.dev origin printed by Wrangler. The key grants administrative access to all publications. Keep it out of note content and version control. Leave public bucket access disabled.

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

The desktop setup flow bundles this Worker and can create it directly. The Wrangler instructions above are an alternative for manual deployments.

To enable browser sign-in across a distribution, register Nox once in Cloudflare under Manage Account → OAuth clients. Choose a public client with authorization code, PKCE, token endpoint authentication method `none` and redirect URI `http://127.0.0.1:49173/cloudflare/callback`. Grant Workers Scripts and Workers R2 Storage edit permissions. Set `NOX_CF_CLIENT` to the public client ID and `NOX_CF_SCOPES` to the space-separated scope names from the registration when building the desktop app. Never bundle a client secret. Builds without registration offer one-time token setup.
