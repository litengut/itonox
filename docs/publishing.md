# Cloudflare publishing

Nox builds websites on your device. A shared Worker in your Cloudflare account stores and serves them, so published sites stay online while Nox is closed. For the steps in the app, see [Export or publish a website](interactive-notes.md#export-or-publish-a-website).

There are two independent updates:

| | Website update | Worker update |
| --- | --- | --- |
| Changes | One note's HTML | The code of the shared Worker |
| Started by | **Update website**, or saving with **Update automatically** on | **Update Worker** in **Settings → Publishing** |
| Authorized by | The saved publishing key | A Cloudflare sign-in each time |
| Sent to | `POST <worker>/_publish` | The Cloudflare API |

## Infrastructure

```mermaid
flowchart LR
  subgraph device["Your device: Nox"]
    library["Note library<br/>notes and assets"]
    ui["Renderer<br/>builds the HTML"]
    local["localStorage<br/>site ID and revision"]
    main["Main process<br/>talks to Cloudflare"]
    key["Secure storage<br/>publishing key"]
  end
  subgraph cloudflare["Cloudflare"]
    api["Sign-in and API"]
    worker["Worker<br/>serves all sites"]
    kv["Workers KV<br/>older setups: R2"]
  end
  visitor["Visitor's browser"]

  library -->|1 build| ui
  ui <--> local
  ui -->|2 hand over| main
  main <--> key
  main -->|3 sign in| api
  api -->|4 install or replace| worker
  main -->|5 publish| worker
  worker <-->|6 store and load| kv
  visitor <-->|7 open site| worker
```

1. The renderer turns the note and the selected data into one self-contained HTML file.
2. The main process handles all Cloudflare requests. It reads the publishing key from the macOS Keychain, or from an encrypted file on other systems.
3. Setup and Worker updates need a Cloudflare sign-in. The OAuth token is not saved.
4. The API installs the Worker code. During setup it also creates the KV namespace.
5. Each website update goes directly to the Worker and is authorized by the publishing key.
6. The Worker keeps versions, addresses and access rules in storage.
7. The Worker looks up the address, checks the password if there is one, and serves the active version.

All sites depend on this one Worker. If it is deleted, they all go offline. A custom domain points to the same Worker.

## Website update

This diagram assumes a published site, an approved note and a valid publishing key.

```mermaid
sequenceDiagram
  actor User
  participant UI as Renderer
  participant Main as Main process
  participant Worker
  participant Storage as KV or R2

  User->>UI: Save note
  alt Update automatically is on
    UI->>UI: Wait 900 ms
  else Update automatically is off
    UI-->>User: Changes pending
    User->>UI: Update website
  end
  UI->>Main: Load assets
  Main-->>UI: Asset data
  UI->>UI: Build HTML
  opt Manual update
    User->>UI: Confirm
  end
  UI->>Main: auto or publish
  Main->>Worker: POST /_publish
  Worker->>Worker: Check key
  Worker->>Storage: Read sites/id
  Storage-->>Worker: Current state
  alt Revision is outdated
    Worker-->>Main: 409
    Main-->>UI: Error
    UI-->>User: Error message
  else Revision is current
    opt HTML changed
      Worker->>Storage: Write versions/id/version
    end
    Worker->>Storage: Write sites/id
    Worker-->>Main: Revision and URL
    Main-->>UI: Revision and URL
    UI-->>User: Published
  end
```

- Saving again within 900 ms restarts the wait.
- An automatic update changes only the HTML. A manual update also sends the title, address and access level.
- The Worker compares SHA-256 hashes and adds a version only when the HTML changed.
- The new version is written before the site switches to it. If that write fails, the old version stays online.
- If an automatic update fails, the site shows **Review required**. Nox tries again the next time you save the note.
- Changing only an included Markdown note does not start an update. The change is included the next time the interactive note is published.

## Worker update

```mermaid
sequenceDiagram
  actor User
  participant UI as Renderer
  participant Main as Main process
  participant Login as Cloudflare sign-in
  participant API as Cloudflare API

  User->>UI: Update Worker
  UI->>Main: update-worker
  Main->>Login: Open browser
  User->>Login: Sign in and approve
  Login-->>Main: Code
  Main->>Login: Code and PKCE verifier
  Login-->>Main: OAuth token
  Main->>API: GET Worker settings
  API-->>Main: Storage binding (KV or R2)
  Main->>Main: Read bundled Worker code
  Main->>API: PUT code, binding and key
  API-->>Main: Success
  Main-->>UI: Worker updated.
  UI-->>User: Show status
```

The address, publishing key, sites and versions stay the same. The Worker code comes from the installed app, so update Nox first to get newer code. Nox does not check whether the deployed Worker is outdated. It suggests an update only when the Worker answers a publishing request with an HTML error page.

## Stored data

| Key | Content |
| --- | --- |
| `sites/<id>` | Active version, access level and history |
| `versions/<id>/<version>` | HTML of one version |
| `routes/<url>` | The site that owns an address |
| `public/<id>` | Entry on the index page, for Public sites only |

The site ID and its latest revision are kept only in the `localStorage` of the Nox profile that published the site. Without them, Nox cannot manage that site.

For storage limits, propagation delay and domains, see the [Worker README](../extensions/publishing/worker/README.md).

## Source

- [`Publish.tsx`](../extensions/publishing/src/ui/Publish.tsx): dialog, settings, automatic updates and HTML build
- [`websites.ts`](../extensions/publishing/src/main/websites.ts): main process actions
- [`setupPublishing.ts`](../extensions/publishing/src/main/setupPublishing.ts): setup and Worker update
- [`worker.js`](../extensions/publishing/worker/worker.js): publishing API and site delivery
