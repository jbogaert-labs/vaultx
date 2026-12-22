# Configuratie

Bijna alles stel je in Vault-X zelf in, je hoeft zelden bestanden aan te passen:

- **Instellingen > Integraties**: Authentik-API, inloggen via Authentik, meldingen via ntfy, Have I
  Been Pwned, Bitwarden-pushrelay, sync met HomeCloud-X, *Over & updates* (releases-URL, documentatie,
  GitHub Sponsors, Buy me a coffee) en de **standaardtaal**. De waarden staan versleuteld in de
  database en winnen van de omgevingsvariabelen.
- **Instellingen > Plugins**: functies aan- of uitzetten. Een plugin die uit staat, verdwijnt uit
  het menu en doet niets.
- **Je taal**: onder je naam in het menu (English, Nederlands). Wie niets kiest, krijgt de
  standaardtaal van de installatie.
- **Donker of licht**: ook onder je naam. Zonder keuze volgt Vault-X het systeem. De keuze gaat met je
  account mee naar elke browser.
- **Huisstijl** (beheerders): een accentkleur, een achtergrond en een logo voor iedereen. De kleur geldt voor
  knoppen, links en wat geselecteerd is; voor links en randen past Vault-X een te lichte of te donkere kleur
  aan, zodat ze leesbaar blijft in donker en in licht. De achtergrond vult het scherm achter de inhoud, en je
  zet ze uit zonder de afbeelding te verliezen. PNG, JPEG of WebP, een logo tot 1 MB en een achtergrond tot
  5 MB; SVG wordt geweigerd omdat er script in kan zitten. De afbeeldingen staan in de database, dus ze zitten
  in de back-up van de database en zijn gelijk op elke node van een cluster. De loginpagina toont ze ook: wie
  die pagina kan openen, kan ze zien. Zonder huisstijl ziet alles eruit zoals altijd.

## Omgevingsvariabelen (`.env`)

Enkel wat nodig is om te starten:

| Variabele | Betekenis |
|-----------|-----------|
| `VAULTX_PUBLIC_URL` | Adres dat gebruikers openen, bv. `https://vault.example.com` |
| `VAULTX_SECRET_KEY` | Minstens 32 willekeurige tekens; versleutelt de bewaarde instellingen. Bewaar ze. |
| `VAULTX_DATABASE_URL` | PostgreSQL (zet het compose-bestand) |
| `VAULTX_COOKIE_SECURE` | `true` achter HTTPS |
| `VAULTX_DEFAULT_LOCALE` | `en` of `nl` |
| `VAULTX_OIDC_ISSUER`, `VAULTX_OIDC_CLIENT_ID`, `VAULTX_OIDC_CLIENT_SECRET` | Optioneel: inloggen via Authentik |

Kan de server niet naar internet? Zet `VAULTX_VAULT_ICONS=false`. Achter Nginx Proxy Manager: vink
**HTTP/2 Support** aan bij de proxy host.

De volledige lijst met uitleg staat in `deploy/debian/vaultx.env.example` en `docker/env.example`.
