# Aan de slag

Voor wie net een account op Vault-X kreeg. De eerste stappen kosten ongeveer tien minuten. Dezelfde
lijst staat bovenaan *Mijn kluis* (**Aan de slag**); ze verdwijnt zodra alles klaar is, of met
**Verbergen** (enkel in die browser).

## 1. Aanmelden

Open het adres van Vault-X dat je beheerder je gaf en meld je aan zoals die het zei: met de knop van
je identity provider (Authentik), of met je e-mailadres en je Vault-X-wachtwoord.

De taal en donker of licht staan onder je naam, onderaan het menu. Beide volgen je account naar elke
browser.

## 2. De kluis activeren

*Mijn kluis* > kies een **master password** > **Kluis activeren**.

- Je browser leidt er je sleutels van af. Vault-X ziet het wachtwoord nooit en kan het dus niet
  herstellen: schrijf het op en bewaar het veilig (of maak een noodkit, stap 6).
- Een lange zin werkt goed. Vault-X legt geen regels op.

## 3. De browserextensie of een app koppelen

Zodat je logins voor je worden ingevuld.

- **Vault-X Invuller**, de browserextensie van Vault-X: *Browserextensies* in het menu biedt de
  download voor jouw browser aan. Zie [Browserextensie](extension.md).
- **De officiële apps, extensies en CLI van Bitwarden** werken ook: kies bij het aanmelden
  **Self-hosted**, vul de server-URL in die bij *Mijn kluis* > *Apps, apparaten en beveiliging* staat
  (bijvoorbeeld `https://vaultx.example.com`) en meld je aan met je e-mailadres en master password.

Elk apparaat verschijnt in de lijst op *Apps, apparaten en beveiliging*, waar je het ook weer kan
afmelden. Een nieuw apparaat zie je ook als beveiligingsmelding bovenaan *Mijn kluis*.

## 4. Tweestapsverificatie aanzetten

*Mijn kluis* > *Apps, apparaten en beveiliging* > **Tweestapsverificatie**: een authenticator-app
(TOTP), een beveiligingssleutel of een passkey (een sleutel of passkey werkt enkel op de domeinnaam,
niet op een IP-adres). Bewaar de herstelcode die je krijgt. Vanaf dan vragen de apps en de webkluis de
tweede stap bij een nieuwe aanmelding.

## 5. Noodtoegang instellen

*Mijn kluis* > *Items* > **Noodtoegang…**: kies een vertrouwd persoon met een eigen kluis op deze
Vault-X, een wachttijd en wat die mag doen (bekijken, of ook overnemen). Vraagt die persoon toegang,
dan krijg je een melding en kan je weigeren tot de wachttijd om is.

## 6. Een noodkit maken (aangeraden)

*Mijn kluis* > *Items* > **Noodkit…**: een versleutelde export voor een USB-stick plus een blad om af
te drukken. Zo verlies je niet alles als de server er ooit niet meer is.

## Je wachtwoorden meenemen

*Mijn kluis* > *Items* > **Importeren…** leest een export van Vault-X of Bitwarden (`.json`, of `.zip`
met bijlagen) en een CSV-bestand met wachtwoorden uit Edge, Chrome, Firefox, Safari, Bitwarden,
KeePassXC, KeePass, 1Password, LastPass, Proton Pass, Dashlane, NordPass of RoboForm. Een CSV uit een
ander programma werkt ook als de eerste regel de kolommen benoemt; het venster zegt dan welke kolom
waarvoor dient. Alles gebeurt in je browser; wat al in je kluis staat, blijft. Verwijder het
CSV-bestand daarna: elk wachtwoord staat er leesbaar in.

## De weg vinden

- **Het menu** staat in groepen: *Persoonlijk* (je kluis, notities, configs, links en de
  browserextensies), *Apps en toegang*, *Mensen* en *Beheer*. Welke pagina's je ziet, hangt af van je
  rol en van de plugins die je beheerder aanzette. Een klik op de naam van een groep klapt ze dicht;
  je browser onthoudt dat.
- **Ga naar**: `Ctrl+G` (`Cmd+G` op een Mac), of **Ga naar…** bovenaan het menu, opent een kiezer voor
  elke pagina en voor je apps. Typ een paar letters en druk op Enter.
- **Mijn apps** toont de apps waar je identity provider je binnenlaat, één klik om te openen. Zoek op
  naam of adres, en klik op de ster van een app om ze vooraan te houden, in elke browser.
- **Gezondheid** (*Mijn kluis* > *Items*) toont zwakke, hergebruikte en gelekte wachtwoorden.
- **Sends** delen een wachtwoord of een bestand met iemand zonder account.

## Meer

- [FAQ](faq.md)
- [Beveiliging](security.md) en [Privacy](privacy.md)
