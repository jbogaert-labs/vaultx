# Browserextensie

**Vault-X Invuller** is de browserextensie van Vault-X. Ze vult je logins in (gebruikersnaam,
wachtwoord en de verificatiecode), biedt aan om nieuwe logins te bewaren en is een volledige kluis
in haar eigen venster, in het Nederlands of het Engels. Eén extensie voor Chrome, Edge, Brave en
andere Chromium-browsers, en voor Firefox.

De officiële browserextensie van Bitwarden werkt ook met Vault-X: kies *Self-hosted* en vul het adres
van Vault-X in.

## Installeren

Open in Vault-X **Browserextensies** in het menu. De pagina ziet welke browser je gebruikt, biedt de
juiste download aan met zijn SHA-256, en toont welke versie er staat en welke van je browsers een
update nodig hebben.

**Chrome, Edge en andere Chromium-browsers**

1. Download de zip en pak hem uit naar een vaste plaats: de browser laadt de extensie daaruit.
2. Open `chrome://extensions` (Edge: `edge://extensions`) en zet **Ontwikkelaarsmodus** aan.
3. Klik **Uitgepakte extensie laden** en kies de map `vaultx-invuller`.
4. Maak Vault-X Invuller vast in de werkbalk en meld je aan met je kluis.

Bijwerken: pak de nieuwe zip uit over dezelfde map en klik op ↻ bij Vault-X Invuller. De extensie
meldt zelf wanneer Vault-X een nieuwere versie aanbiedt.

**Firefox, LibreWolf en Zen** (Firefox 140 of nieuwer)

- Heeft een beheerder een door Mozilla ondertekende versie opgeladen: één klik op **Installeren**
  op de pagina Browserextensies.
- Zonder ondertekende versie: `about:debugging#/runtime/this-firefox` > **Tijdelijke add-on
  laden** (weg na een herstart), of blijvend in LibreWolf, Firefox Developer Edition, Nightly of
  ESR met `xpinstall.signatures.required` op `false` in `about:config`.

## Instellen

Klik op het Vault-X-icoon en vul het adres van Vault-X in (`https://...`; de extensie weigert
`http://`, behalve voor `localhost`), je e-mail en je master password. Heeft je kluis
tweestapsverificatie, dan vraagt ze de code uit je authenticator-app.

## Wat ze doet

- **Invullen**: op een nieuwe site wacht de extensie tot je op het kleine Vault-X-icoon in het
  loginveld klikt, zodat er niets in de pagina staat voor je kiest. Per site kan je overschakelen
  op automatisch invullen.
- **Ontgrendelen met Authentik**: ben je via Authentik (met MFA) bij Vault-X aangemeld, dan gaat de
  kluis open zonder master password. Na een herstart van de browser vraagt ze één keer je master
  password of pincode.
- **Bewaren**: na het aanmelden op een site die ze niet kent, vraagt ze *Opslaan in Vault-X?*.
- **Vergrendelen** na 1 uur zonder activiteit, en een gekopieerd wachtwoord verdwijnt na 30
  seconden van het klembord (allebei aan te passen).
- Je kluis blijft versleuteld in de extensie, dus ontgrendelen lukt ook als Vault-X onbereikbaar is.
- **Zoeken vanuit de adresbalk**: typ `vx`, een spatie en een paar letters van een naam,
  gebruikersnaam of site. Enter opent de site van die login en vult ze in.
- **Naast de pagina blijven staan**: het paneelicoon bovenaan het venster opent de kluis in het
  zijpaneel van de browser, waar ze het tabblad volgt dat je kiest.
- **De verificatiecode klaarzetten**: na een login die je zelf koos staat haar code op het klembord
  om te plakken, voor sites die er in een latere stap om vragen. Het klembord gaat leeg na het
  plakken of na een minuut.
- **Waarschuwen zonder https**: op een `http://`-pagina (niet op je eigen computer) zegt ze voor en
  na het invullen dat het wachtwoord onversleuteld over het netwerk gaat.
- **Enkel melden wat jij toelaat**: het overzicht van wat ze invulde op *Mijn kluis* kan je per
  browser uitzetten (*Instellingen > Inzicht*) en wissen (*Mijn kluis > Inzicht wissen*).

Een beheerder kan de extensie uitzetten met de plugin *Vault-X Invuller* (*Instellingen > Plugins*).
De uitgebreide handleiding staat in de repository: `docs/invuller.md`.
