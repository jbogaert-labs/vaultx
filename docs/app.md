# Installing Vault-X as an app (plugin `app-installeren`)

Vault-X can go on your phone, tablet or PC as an app: its own window without an address bar and an
icon on your home screen, desktop or taskbar. It is the same web interface with the same login (also
through Authentik); nothing is added on the server. On Android Vault-X then also appears under
**Share**: sharing a page opens *Add link* in Links with the address and title filled in.

The plugin is **on by default**. Turn it off under *Settings > Plugins* > *Install as an app*: the
browser then no longer offers Vault-X as an app. An app that is already installed stays a window on
the web interface; you remove it on the device itself.

## Install

Log in first: the browser only sees that Vault-X is an app after you log in.

| Where | How |
|------|-----|
| Android (Chrome, Edge, Samsung Internet) | menu ⋮ > *Install app* (or *Add to home screen* > *Install*) |
| PC (Chrome) | the install icon on the right of the address bar, or menu ⋮ > *Save and share* (or *Cast, save and share*) > *Install Vault-X…* |
| PC (Edge) | menu … > *Apps* > *Install this site as an app* |
| iPhone and iPad (Safari) | share button > *Add to Home Screen* |

The app opens on the dashboard. Firefox on the PC does not install web apps; on Android it can, via
menu > *Add to home screen*.

## Share to Links (Android)

With Links on (plugin `links`): in Chrome, YouTube, a news app, ... > **Share** > **Vault-X**. Links
opens with *Add link*:

- **address**: the first `http(s)://` address in what the app shared (most apps send the address
  along in the text, sometimes with text around it); punctuation after it is dropped;
- **title**: the title the app gave (for Chrome the page title), otherwise the text without the
  address;
- **description**: the text without the address, if there was a title too.

**Nothing is saved by itself**: you choose a collection and tags if you like and click *Add*. If what
you shared had no address, the window says so and you fill it in yourself. If you are not logged in,
you log in first and *Add link* opens afterwards. A very long shared text (more than about 1000
characters) does not survive the login: share again.

On iPhone and iPad a web app cannot appear under *Share*; use the share button > *Copy* there and
paste the address in *Add link*. On the PC you save pages with
[Vault-X Invuller](invuller.md#saving-in-links-095-plugin-links).

## No offline mode

Vault-X installs no *service worker*: the app keeps nothing offline and loads the new version after
every update, just like the browser. Without a connection the app shows the browser's error page.
Installing through the menu does not need a service worker (Chrome 108 and later on Android, 112 and
later on the PC); the install suggestion some browsers show by themselves therefore doesn't always
appear: use the menu then.

## Behind NPM or ClusterForge

Nothing to set: the manifest and the icons are files of the web interface (`/manifest.webmanifest`,
`/app-192.png`, `/app-512.png`, `/app-maskable-512.png`, `/app-180.png`) and go through the same nginx
as the rest. Vault-X's Content-Security-Policy (`default-src 'self'`) allows them. A new logo: change
`frontend/public/favicon.svg` and `frontend/scripts/app-icons.mjs` and recreate the icons with
`node scripts/app-icons.mjs` (in `frontend/`).
