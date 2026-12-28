// Webkluis: importeren uit een CSV van je browser of van een andere wachtwoordmanager (backlog 256),
// zoals Bitwarden dat kan. Alles gebeurt in de browser: de CSV wordt een export in de indeling van
// Bitwarden (zonder versleuteling, enkel in het geheugen), en die gaat door dezelfde import als een
// .json (planImport en runImport), dus versleuteld met je sleutel voor hij de server bereikt.
//
// Welke CSV het is, volgt uit de kolomnamen (de eerste regel), zoals de importers van Bitwarden ze
// kennen: Edge en Chrome, Firefox, Safari en Wachtwoorden (Apple), Bitwarden, KeePassXC, KeePass 1,
// 1Password, LastPass, Proton Pass, Dashlane, NordPass en RoboForm. Een CSV van een ander programma
// gaat mee als de kolommen herkenbare namen hebben ("generic", backlog 322): een wachtwoord met een
// naam, adres of gebruikersnaam, of een naam met een notitie. Het venster toont dan welke kolom
// waarvoor dient, zodat je het nakijkt voor je importeert.

import { labels, t } from "../i18n";
import type { ItemView } from "./items";
import type { ImportPlan } from "./transfer";

type Json = Record<string, unknown>;
type Row = Record<string, string>;

export const CSV_FORMATS = [
  "chromium",
  "firefox",
  "safari",
  "bitwarden",
  "keepassxc",
  "keepass",
  "onepassword",
  "lastpass",
  "protonpass",
  "dashlane",
  "nordpass",
  "roboform",
  "generic",
] as const;

export type CsvFormat = (typeof CSV_FORMATS)[number];

/** Waar de CSV vandaan komt, in de taal van de gebruiker (bv. "Edge, Chrome of een andere Chromium-browser"). */
export const CSV_LABELS = labels("transfer.csv.labels", CSV_FORMATS) as Record<CsvFormat, string>;

/** Formaten zonder mappen: de items van een browser komen standaard samen in één map. */
export const BROWSER_FORMATS: ReadonlySet<CsvFormat> = new Set(["chromium", "firefox", "safari"]);

/** Naam van de map voor wat zonder eigen map binnenkomt ("Uit Edge of Chrome"), in de taal van de gebruiker. */
export const FOLDER_NAMES = labels("transfer.csv.folders", CSV_FORMATS) as Record<CsvFormat, string>;

/** Grootste CSV die de browser leest (een export van tienduizenden wachtwoorden is een paar MB). */
export const MAX_CSV_BYTES = 50 * 1024 * 1024;
/** Langste adres dat mee gaat (zoals Bitwarden). */
const MAX_URI = 1000;

export class CsvImportError extends Error {}

/** Een bestand als tekst: UTF-8, of Windows-1252 als het geen geldige UTF-8 is (een CSV uit Excel). */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes.length > MAX_CSV_BYTES) throw new CsvImportError(t("transfer.csv.tooLarge"));
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Komma, puntkomma of tab: wat het vaakst buiten aanhalingstekens in de eerste regel staat. */
function delimiterOf(text: string): string {
  const counts = new Map<string, number>([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && counts.has(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best = ",";
  for (const [d, n] of counts) if (n > (counts.get(best) ?? 0)) best = d;
  return best;
}

/**
 * CSV volgens RFC 4180: velden tussen aanhalingstekens mogen het scheidingsteken, een regeleinde en
 * `""` (een aanhalingsteken) bevatten. Lege regels vallen weg.
 */
export function parseCsv(text: string, delim = delimiterOf(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  const endField = () => {
    row.push(field);
    field = "";
    started = false;
  };
  const endRow = () => {
    endField();
    if (row.some((v) => v.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
      continue;
    }
    if (c === '"' && !started) {
      quoted = true;
      started = true;
    } else if (c === delim) endField();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
      started = true;
    }
  }
  if (field !== "" || row.length) endRow();
  return rows;
}

/** Kolomnaam zoals we ze vergelijken: kleine letters, zonder spaties errond. */
const key = (h: string) => h.trim().toLowerCase();

/** Waarvoor een kolom van een onbekende CSV dient. */
export const GENERIC_FIELDS = ["name", "url", "username", "password", "totp", "notes", "folder", "favorite"] as const;
export type GenericField = (typeof GENERIC_FIELDS)[number];

/** Wat een kolom betekent, in de taal van de gebruiker ("gebruikersnaam"). */
export const GENERIC_FIELD_LABELS = labels("transfer.csv.fields", GENERIC_FIELDS) as Record<GenericField, string>;

/**
 * Namen waaronder programma's een kolom exporteren, zonder spaties of leestekens ("User Name",
 * "user_name" en "username" zijn dezelfde). De eerste naam die in het bestand staat, wint.
 */
const SYNONYMS: Record<GenericField, string[]> = {
  name: ["name", "title", "account", "label", "entry", "itemname", "sitename", "nickname", "naam", "titel"],
  url: [
    "url", "uri", "website", "web", "site", "link", "loginurl", "loginuri", "websiteurl", "webaddress", "hostname", "domain",
    "webadres", "webseite", "siteweb", "sitioweb",
  ],
  username: [
    "username", "user", "login", "loginname", "userid", "useridentifier", "gebruikersnaam", "gebruiker", "benutzername",
    "identifiant", "usuario", "email", "emailaddress", "mail",
  ],
  password: ["password", "pwd", "pass", "passwd", "passphrase", "wachtwoord", "passwort", "kennwort", "motdepasse", "contraseña", "senha"],
  totp: ["totp", "otpauth", "otp", "otpurl", "otpsecret", "totpsecret", "totpsecretkey", "twofactorsecret", "twofactauthtoken", "2fa", "tfa", "authenticator", "authenticatorkey"],
  notes: [
    "notes", "note", "comments", "comment", "extra", "memo", "remarks", "remark", "description", "additionalinfo", "notities",
    "notitie", "opmerkingen", "opmerking", "notizen", "notiz", "bemerkungen", "bemerkung", "kommentar", "remarques", "remarque",
    "commentaire", "notas", "nota",
  ],
  folder: ["folder", "foldername", "group", "groupname", "grouping", "category", "vault", "collection", "collections", "map", "ordner", "dossier"],
  favorite: ["favorite", "favourite", "fav", "starred", "favoriet"],
};

const bare = (h: string) => key(h).replace(/[^\p{L}\p{N}]/gu, "");

export interface GenericColumns {
  /** Waarvoor dient welke kolom: de naam zoals ze in het bestand staat. */
  used: { field: GenericField; column: string }[];
  /** Kolommen die niet meegaan. */
  unused: string[];
}

/**
 * De kolommen van een CSV van een onbekend programma, op naam. Null als er te weinig herkenbaar is:
 * nodig zijn een wachtwoord met een naam, adres of gebruikersnaam, of (enkel notities) een naam met
 * een notitie.
 */
export function genericColumns(header: string[]): GenericColumns | null {
  const used: GenericColumns["used"] = [];
  const taken = new Set<number>();
  for (const field of GENERIC_FIELDS) {
    for (const name of SYNONYMS[field]) {
      const at = header.findIndex((h, i) => !taken.has(i) && bare(h) === name);
      if (at === -1) continue;
      taken.add(at);
      used.push({ field, column: header[at].trim() });
      break;
    }
  }
  const has = (f: GenericField) => used.some((u) => u.field === f);
  const logins = has("password") && (has("name") || has("url") || has("username"));
  const notes = has("name") && has("notes");
  if (!logins && !notes) return null;
  return { used, unused: header.map((h) => h.trim()).filter((h, i) => h && !taken.has(i)) };
}

/** Welk programma maakte deze CSV? Null = onbekende kolommen. */
export function detectFormat(header: string[]): CsvFormat | null {
  const h = new Set(header.map(key));
  const has = (...names: string[]) => names.every((n) => h.has(n));
  if (has("login_uri") || has("login_username", "login_password")) return "bitwarden";
  if (has("grouping", "extra")) return "lastpass";
  if (has("vault", "type", "note") && (h.has("createtime") || h.has("email"))) return "protonpass";
  if (has("url", "username", "password") && (h.has("httprealm") || h.has("formactionorigin"))) return "firefox";
  // Dashlane (credentials.csv): tot drie gebruikersnamen en de sleutel van de verificatiecode.
  if (has("title", "password") && (h.has("username2") || h.has("otpsecret") || h.has("otpurl"))) return "dashlane";
  // NordPass: logins, notities, kaarten en identiteiten in één bestand.
  if (has("name") && (h.has("cardnumber") || h.has("cardholdername") || h.has("additional_urls"))) return "nordpass";
  // RoboForm: Login en Pwd (het programma) of Password (de browserextensie), met MatchUrl of RfFieldsV2.
  if (has("name", "login") && (h.has("pwd") || h.has("password")) && (h.has("matchurl") || h.has("rffieldsv2")))
    return "roboform";
  if (has("title", "password") && (h.has("favorite") || h.has("archived") || h.has("tags"))) return "onepassword";
  if (has("title", "password") && (h.has("url") || h.has("otpauth"))) return h.has("group") ? "keepassxc" : "safari";
  if (has("group", "title", "password")) return "keepassxc";
  if (has("account", "login name", "password")) return "keepass";
  if (has("name", "url", "username", "password")) return "chromium";
  return genericColumns(header) ? "generic" : null;
}

/** Adres zoals Bitwarden het opslaat: `nas.lan` wordt `https://nas.lan`; android:// wordt androidapp://. */
export function fixUri(raw: string): string {
  let uri = raw.trim();
  if (uri.startsWith("android://")) {
    // android://<sleutel>@<pakket>/ (Chrome op Android): enkel de naam van de app telt.
    const at = uri.indexOf("@");
    if (at !== -1) {
      const slash = uri.indexOf("/", at + 1);
      uri = `androidapp://${slash === -1 ? uri.slice(at + 1) : uri.slice(at + 1, slash)}`;
    }
  } else if (uri && !uri.includes("://") && uri.includes(".")) uri = `https://${uri}`;
  return uri.slice(0, MAX_URI);
}

/** De hostnaam van een adres zonder `www.`, voor de naam en om dubbels te vinden; "" als er geen is. */
export function hostOf(uri: string): string {
  const u = fixUri(uri);
  if (u.startsWith("androidapp://")) return u.slice("androidapp://".length);
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

const yes = (v: string | undefined) => ["1", "true", "yes", "ja", "y"].includes(key(v ?? ""));

/** `a/b` uit `Root/a/b` (KeePassXC) of `a\b` (LastPass); "" = geen map. */
function folderName(format: CsvFormat, raw: string | undefined): string {
  let name = (raw ?? "").trim();
  if (format === "lastpass") name = name.replace(/\\/g, "/");
  if (format === "keepassxc" && (name === "Root" || name.startsWith("Root/"))) name = name.slice(5);
  if (name === "(none)") return "";
  // Ook "/Bank/Werk" van RoboForm: zonder de schuine streep vooraan.
  return name.replace(/^\/+|\/+$/g, "");
}

/** Eén veld met meerdere adressen (login_uri van Bitwarden): zelf een CSV-regel, met komma's. */
function uriList(raw: string): string[] {
  const [row] = parseCsv(raw, ",");
  return (row ?? []).map((u) => u.trim()).filter(Boolean);
}

/** `naam: waarde` per regel (de eigen velden in een CSV van Bitwarden). */
function fieldsOf(raw: string): Json[] {
  const out: Json[] = [];
  for (const line of raw.split(/\r\n|\r|\n/)) {
    const at = line.lastIndexOf(": ");
    if (!line.trim() || at === -1) continue;
    out.push({ name: line.slice(0, at), value: line.slice(at + 2), type: 0 });
  }
  return out;
}

interface Converted {
  item: Json;
  folder: string;
}

/** `["a","b"]` of `a, b`: de extra adressen van een login in NordPass. */
function listOf(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "");
    } catch {
      // geen JSON: dan een gewone lijst
    }
  }
  return text.split(/[\s,;]+/).filter(Boolean);
}

/**
 * De eigen velden van NordPass: een JSON-lijst met een naam en een waarde per veld. Wat we niet
 * kunnen lezen, gaat als één verborgen veld mee, zodat er niets verloren gaat (en niets open staat).
 */
function nordpassFields(raw: string): Json[] {
  const text = raw.trim();
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) {
      const out: Json[] = [];
      for (const f of parsed as Json[]) {
        if (!f || typeof f !== "object") continue;
        const name = [f.label, f.name, f.title].find((v) => typeof v === "string" && v.trim() !== "") as string | undefined;
        const value = typeof f.value === "string" ? f.value : f.value == null ? "" : String(f.value);
        if (!name && !value) continue;
        out.push({ name: name ?? "", value, type: f.type === "hidden" || f.type === "password" ? 1 : 0 });
      }
      return out;
    }
  } catch {
    // geen JSON
  }
  return [{ name: "custom_fields", value: text, type: 1 }];
}

/** `12/27`, `12/2027` of `2027-12`: de maand zonder voorloopnul en het jaar met vier cijfers. */
export function cardExpiry(raw: string): { month: string; year: string } | null {
  const text = raw.trim();
  let m = /^(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/.exec(text);
  let month = m ? Number(m[1]) : 0;
  let year = m ? m[2] : "";
  if (!m) {
    m = /^(\d{4})\s*[/.-]\s*(\d{1,2})$/.exec(text);
    if (!m) return null;
    month = Number(m[2]);
    year = m[1];
  }
  if (month < 1 || month > 12) return null;
  return { month: String(month), year: year.length === 2 ? `20${year}` : year };
}

/** Het merk van een kaart uit het begin van het nummer, met de namen die de kluis kent; "" = onbekend. */
export function cardBrand(number: string): string {
  const n = number.replace(/\D/g, "");
  if (/^3[47]/.test(n)) return "Amex";
  if (/^6703/.test(n)) return "Bancontact";
  if (/^(5018|5020|5038|5893|6304|6759|676[1-3])/.test(n)) return "Maestro";
  if (/^(6011|65|64[4-9])/.test(n)) return "Discover";
  const four = Number(n.slice(0, 4));
  if (/^5[1-5]/.test(n) || (four >= 2221 && four <= 2720)) return "Mastercard";
  if (/^4/.test(n)) return "Visa";
  return "";
}

/** Een tijdstip in milliseconden (Firefox) als ISO-datum; null als het geen redelijk tijdstip is. */
function isoFromMillis(raw: string): string | null {
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms < Date.UTC(2000, 0, 1) || ms > Date.now() + 86_400_000) return null;
  return new Date(ms).toISOString();
}

/** Een regel van NordPass: login, notitie, kaart of identiteit; null = overslaan (een map, een lege regel). */
function convertNordpass(get: (...names: string[]) => string): Converted | null {
  const name = get("name");
  const notes = get("note");
  const folder = folderName("nordpass", get("folder", "shared_folder"));
  const declared = key(get("type")).replace(/[^a-z]/g, "");
  const kinds: Record<string, "login" | "note" | "card" | "identity"> = {
    password: "login",
    login: "login",
    note: "note",
    securenote: "note",
    creditcard: "card",
    card: "card",
    identity: "identity",
    personalinfo: "identity",
  };
  const hasLogin = Boolean(get("username") || get("password") || get("url") || get("totp"));
  const hasCard = Boolean(get("cardnumber") || get("cardholdername"));
  const hasIdentity = Boolean(get("full_name") || get("address1") || get("phone_number") || get("city"));
  // Een type dat we niet kennen (of geen kolom type): afleiden uit wat er in de regel staat. Blijft er
  // dan enkel een naam over, dan is het een map (type folder) of een lege regel.
  const kind = kinds[declared] ?? (hasCard ? "card" : hasLogin ? "login" : hasIdentity ? "identity" : notes ? "note" : null);
  if (!kind) return null;
  const item: Json = {
    name: name || t("vault.item.untitled"),
    notes,
    favorite: false,
    reprompt: 0,
    fields: nordpassFields(get("custom_fields")),
  };
  const fields = item.fields as Json[];
  if (kind === "card") {
    const number = get("cardnumber");
    const expiry = cardExpiry(get("expirydate"));
    item.type = 3;
    item.card = {
      cardholderName: get("cardholdername"),
      brand: cardBrand(number),
      number,
      expMonth: expiry?.month ?? "",
      expYear: expiry?.year ?? "",
      code: get("cvc"),
    };
    if (!item.name || item.name === t("vault.item.untitled")) item.name = get("cardholdername") || item.name;
    if (!expiry && get("expirydate")) fields.push({ name: "expirydate", value: get("expirydate"), type: 0 });
    if (get("pin")) fields.push({ name: "PIN", value: get("pin"), type: 1 });
    if (get("zipcode")) fields.push({ name: "zipcode", value: get("zipcode"), type: 0 });
  } else if (kind === "identity") {
    const parts = get("full_name").trim().split(/\s+/).filter(Boolean);
    item.type = 4;
    item.identity = {
      firstName: parts[0] ?? "",
      middleName: parts.slice(1, -1).join(" "),
      lastName: parts.length > 1 ? parts[parts.length - 1] : "",
      email: get("email"),
      phone: get("phone_number"),
      address1: get("address1"),
      address2: get("address2"),
      city: get("city"),
      state: get("state"),
      postalCode: get("zipcode"),
      country: get("country"),
    };
  } else if (kind === "note") {
    item.type = 2;
    item.secureNote = { type: 0 };
  } else {
    const uris = [get("url"), ...listOf(get("additional_urls"))].map(fixUri).filter(Boolean);
    item.type = 1;
    item.login = {
      username: get("username") || get("email"),
      password: get("password"),
      totp: get("totp"),
      uris: [...new Set(uris)].map((uri) => ({ uri, match: null })),
    };
    if (!name) item.name = uris.map(hostOf).find(Boolean) ?? item.name;
  }
  return { item, folder };
}

/** Een regel als item in de indeling van een Bitwarden-export; null = overslaan. */
function convert(format: CsvFormat, r: Row): Converted | null {
  const get = (...names: string[]) => {
    for (const n of names) {
      const v = r[n];
      if (v !== undefined && v.trim() !== "") return v;
    }
    return "";
  };
  if (format === "nordpass") return convertNordpass(get);
  if (format === "firefox" && get("url") === "chrome://FirefoxAccounts") return null;
  const type = key(get("type"));
  let url = get("url", "login_uri", "web site", "website", "hostname");
  if (format === "roboform") url = get("url", "matchurl");
  // Een onbekende CSV: wat in de kolom voor het adres staat en spaties heeft, is een naam ("Mijn bank").
  const loose = format === "generic" && /\s/.test(url.trim()) ? url.trim() : "";
  if (loose) url = "";
  const uris = format === "bitwarden" ? uriList(url) : url ? [url] : [];
  const fixed = uris.map(fixUri).filter(Boolean);
  let username = get("username", "login_username", "login name") || (format === "protonpass" ? get("email") : "");
  if (format === "roboform") username = get("login");
  const password = format === "roboform" ? get("pwd", "password") : get("password", "login_password");
  const totp = format === "dashlane" ? get("otpurl", "otpsecret") : get("otpauth", "totp", "login_totp");
  let notes = format === "lastpass" ? get("extra") : get("notes", "note", "comments");
  let name = get("name", "title", "account") || loose;
  if (loose && name !== loose) notes = [notes, loose].filter(Boolean).join("\n");
  const isNote =
    (format === "bitwarden" && type === "note") ||
    (format === "lastpass" && get("url") === "http://sn") ||
    (format === "protonpass" && type === "note") ||
    // RoboForm (Safenotes) en een onbekende CSV: een regel met enkel een naam en een notitie.
    ((format === "roboform" || format === "generic") && !username && !password && !totp && !fixed.length && notes !== "");
  // Proton Pass: enkel logins en notities (geen aliassen, kaarten of identiteiten).
  if (format === "protonpass" && !isNote && type && type !== "login") return null;
  if (!name) name = fixed.map(hostOf).find(Boolean) ?? "";
  if (!name && !password && !username && !notes && !fixed.length) return null;
  const fields = format === "bitwarden" ? fieldsOf(get("fields")) : [];
  // Dashlane: een tweede en derde gebruikersnaam bij dezelfde login.
  if (format === "dashlane")
    for (const extra of ["username2", "username3"]) if (get(extra)) fields.push({ name: extra, value: get(extra), type: 0 });
  const item: Json = {
    type: isNote ? 2 : 1,
    name: name || t("vault.item.untitled"),
    notes,
    favorite: format === "bitwarden" ? get("favorite") !== "" && get("favorite") !== "0" : yes(get("favorite", "fav")),
    reprompt: format === "bitwarden" && get("reprompt") === "1" ? 1 : 0,
    fields,
  };
  if (isNote) item.secureNote = { type: 0 };
  else {
    const login: Json = { username, password, totp, uris: fixed.map((uri) => ({ uri, match: null })) };
    // Firefox weet wanneer het wachtwoord laatst wijzigde: zo klopt "oud wachtwoord" ook na de import.
    const changed = format === "firefox" ? isoFromMillis(get("timepasswordchanged")) : null;
    if (changed) login.passwordRevisionDate = changed;
    item.login = login;
  }
  if (format === "bitwarden" && get("archiveddate")) item.archivedDate = get("archiveddate");
  if (format === "onepassword" && yes(get("archived"))) item.archivedDate = new Date().toISOString();
  let folder = get("folder", "grouping", "group", "vault");
  if (format === "dashlane") folder = get("category");
  // Een export van een organisatie in Bitwarden heeft collecties in plaats van een map: de eerste.
  if (format === "bitwarden" && !folder) folder = uriList(get("collections"))[0] ?? "";
  return { item, folder: folderName(format, folder) };
}

export interface CsvImport {
  format: CsvFormat;
  /** Een export in de indeling van Bitwarden (zonder versleuteling), voor planImport. */
  json: Json;
  /** Regels zonder iets bruikbaars (of de Firefox-account), niet meegenomen. */
  skipped: number;
  /** Een onbekende CSV: welke kolom waarvoor dient, en welke niet meegaan. */
  columns: GenericColumns | null;
}

/** Een CSV lezen en omzetten. `folder`: één map voor alles zonder eigen map (bv. "Uit Edge"). */
export function readCsv(text: string, folder = ""): CsvImport {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new CsvImportError(t("transfer.csv.empty"));
  const [header, ...data] = rows;
  const format = detectFormat(header);
  if (!format)
    throw new CsvImportError(t("transfer.csv.unknownColumns", { columns: header.slice(0, 6).join(", ") }));
  const columns = format === "generic" ? genericColumns(header) : null;
  // Een onbekende CSV: elke herkende kolom onder de naam die convert() kent.
  const canonical = new Map((columns?.used ?? []).map((u) => [key(u.column), u.field as string]));
  const names = header.map((h) => (columns ? (canonical.get(key(h)) ?? "") : key(h)));
  const folders = new Map<string, string>();
  const folderId = (name: string) => {
    if (!name) return null;
    let id = folders.get(name);
    if (!id) {
      id = `csv-${folders.size + 1}`;
      folders.set(name, id);
    }
    return id;
  };
  const items: Json[] = [];
  let skipped = 0;
  for (const cells of data) {
    const r: Row = {};
    names.forEach((n, i) => {
      if (n && r[n] === undefined) r[n] = cells[i] ?? "";
    });
    const c = convert(format, r);
    if (!c) {
      skipped++;
      continue;
    }
    items.push({ ...c.item, folderId: folderId(c.folder || folder.trim()) });
  }
  return {
    format,
    json: { encrypted: false, folders: [...folders].map(([name, id]) => ({ id, name })), items },
    skipped,
    columns,
  };
}

/** Sleutel om dubbels te vinden: site, gebruikersnaam en wachtwoord van een login; null = niet vergelijken. */
export function duplicateKey(v: ItemView): string | null {
  if (v.type !== 1) return null;
  const { username, password, uris } = v.login;
  if (!password && !username) return null;
  const hosts = uris.map((u) => hostOf(u.uri)).filter(Boolean);
  return `${hosts[0] ?? ""}\n${username}\n${password}`;
}

/** Hoeveel items van een import al in de kluis staan, of eerder in hetzelfde bestand (en dus overbodig zijn). */
export function duplicateEntries(plan: ImportPlan, existing: ItemView[]): Set<number> {
  const seen = new Set<string>();
  for (const v of existing) {
    if (v.deletedDate) continue;
    const k = duplicateKey(v);
    if (k) seen.add(k);
  }
  const out = new Set<number>();
  plan.entries.forEach((e, i) => {
    // Een item met bijlagen telt nooit als dubbel: zonder het item zouden de bijlagen niet meekomen.
    const k = e.files.length ? null : duplicateKey(e.view);
    if (!k) return;
    if (seen.has(k)) out.add(i);
    else seen.add(k);
  });
  return out;
}

/** Het plan zonder de dubbels; mappen die dan leeg zijn, vallen ook weg. */
export function withoutDuplicates(plan: ImportPlan, dupes: Set<number>): ImportPlan {
  const entries = plan.entries.filter((_, i) => !dupes.has(i));
  const used = new Set(entries.map((e) => e.folder));
  return { ...plan, entries, folders: plan.folders.filter((f) => used.has(f.id)) };
}
