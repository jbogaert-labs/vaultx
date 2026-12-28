import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAll, setLocale } from "../i18n";
import {
  CSV_LABELS,
  CsvImportError,
  FOLDER_NAMES,
  cardBrand,
  cardExpiry,
  decodeCsv,
  detectFormat,
  duplicateEntries,
  fixUri,
  genericColumns,
  hostOf,
  parseCsv,
  readCsv,
  withoutDuplicates,
} from "./csvImport";
import { emptyItem, type ItemView } from "./items";
import { planImport } from "./transfer";

beforeAll(async () => {
  await loadAll();
  setLocale("nl");
});
afterAll(() => setLocale("en"));

type Json = Record<string, unknown>;

const items = (text: string, folder = "") => readCsv(text, folder).json.items as Json[];
const login = (item: Json) => item.login as { username: string; password: string; totp: string; uris: { uri: string }[] };

function existing(uri: string, username: string, password: string): ItemView {
  const v = emptyItem(1);
  v.name = "Bestaand";
  v.login.uris = [{ uri, match: null }];
  v.login.username = username;
  v.login.password = password;
  return v;
}

describe("CSV lezen (backlog 256)", () => {
  it("volgt RFC 4180: aanhalingstekens, komma's en regeleinden in een veld, CRLF en lege regels", () => {
    const text = 'a,b,c\r\n"x, y","met ""quote""","twee\nregels"\r\n\r\n1,,3\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'met "quote"', "twee\nregels"],
      ["1", "", "3"],
    ]);
    // Puntkomma (Excel in het Nederlands) en tab herkent het aan de eerste regel.
    expect(parseCsv("name;url\nA;https://a.example\n")).toEqual([
      ["name", "url"],
      ["A", "https://a.example"],
    ]);
    expect(parseCsv("name\turl\nA\tb\n")[1]).toEqual(["A", "b"]);
    // Laatste regel zonder regeleinde, en een aanhalingsteken midden in een veld blijft gewoon staan.
    expect(parseCsv('a,b\n1,2"3')).toEqual([
      ["a", "b"],
      ["1", '2"3'],
    ]);
  });

  it("leest UTF-8 met BOM, en Windows-1252 als het geen UTF-8 is", () => {
    const utf8 = new TextEncoder().encode("﻿name,url\nCafé,x");
    expect(decodeCsv(utf8)).toBe("name,url\nCafé,x");
    const cp1252 = new Uint8Array([0x43, 0x61, 0x66, 0xe9]); // "Café" uit Excel
    expect(decodeCsv(cp1252)).toBe("Café");
  });

  it("herkent het programma aan de kolommen", () => {
    expect(detectFormat(["name", "url", "username", "password", "note"])).toBe("chromium");
    expect(detectFormat(["name", "url", "username", "password"])).toBe("chromium");
    expect(
      detectFormat(["url", "username", "password", "httpRealm", "formActionOrigin", "guid", "timeCreated"]),
    ).toBe("firefox");
    expect(detectFormat(["Title", "URL", "Username", "Password", "Notes", "OTPAuth"])).toBe("safari");
    expect(
      detectFormat(["folder", "favorite", "type", "name", "notes", "fields", "reprompt", "login_uri", "login_username", "login_password", "login_totp"]),
    ).toBe("bitwarden");
    expect(detectFormat(["Group", "Title", "Username", "Password", "URL", "Notes", "TOTP", "Icon"])).toBe("keepassxc");
    expect(detectFormat(["Account", "Login Name", "Password", "Web Site", "Comments"])).toBe("keepass");
    expect(
      detectFormat(["Title", "Url", "Username", "Password", "OTPAuth", "Favorite", "Archived", "Tags", "Notes"]),
    ).toBe("onepassword");
    expect(detectFormat(["url", "username", "password", "totp", "extra", "name", "grouping", "fav"])).toBe("lastpass");
    expect(
      detectFormat(["type", "name", "url", "email", "username", "password", "note", "totp", "createTime", "modifyTime", "vault"]),
    ).toBe("protonpass");
    // Backlog 322: Dashlane, NordPass en RoboForm, en een onbekend programma op kolomnaam.
    expect(
      detectFormat(["username", "username2", "username3", "title", "password", "note", "url", "category", "otpSecret"]),
    ).toBe("dashlane");
    expect(
      detectFormat(["username", "username2", "username3", "title", "password", "note", "url", "category", "otpUrl"]),
    ).toBe("dashlane");
    expect(
      detectFormat(
        "name,url,username,password,note,cardholdername,cardnumber,cvc,expirydate,zipcode,folder,full_name,phone_number,email,address1,address2,city,country,state,totp,shared_folder".split(
          ",",
        ),
      ),
    ).toBe("nordpass");
    expect(detectFormat(["name", "url", "additional_urls", "username", "password", "note", "folder", "type"])).toBe("nordpass");
    expect(detectFormat(["Name", "Url", "MatchUrl", "Login", "Pwd", "Note", "Folder", "RfFieldsV2"])).toBe("roboform");
    expect(detectFormat(["Name", "URL", "MatchUrl", "Login", "Password", "Note", "Folder", "RfFieldsV2"])).toBe("roboform");
    expect(detectFormat(["name", "website", "username", "secondary_username", "password", "notes"])).toBe("generic");
    expect(detectFormat(["Site", "Login", "Pwd"])).toBe("generic");
    expect(detectFormat(["title", "note"])).toBe("generic");
    // Een wachtwoord zonder naam, adres of gebruikersnaam, of geen wachtwoord: niet te gebruiken.
    expect(detectFormat(["password", "created"])).toBeNull();
    expect(detectFormat(["name", "url", "username"])).toBeNull();
    expect(detectFormat(["iets", "anders"])).toBeNull();
    expect(() => readCsv("iets,anders\n1,2")).toThrow(CsvImportError);
    expect(() => readCsv("\n\n")).toThrow("leeg");
  });

  it("maakt adressen zoals Bitwarden en haalt er een naam uit", () => {
    expect(fixUri(" nas.lan ")).toBe("https://nas.lan");
    expect(fixUri("android://Zm9v@com.example.app/")).toBe("androidapp://com.example.app");
    expect(fixUri("localhost")).toBe("localhost");
    expect(hostOf("https://www.Example.com/login")).toBe("example.com");
    expect(hostOf("androidapp://com.example.app")).toBe("com.example.app");
    expect(hostOf("geen adres")).toBe("");
  });

  it("Edge en Chrome: naam, adres, notitie; android-apps; desgewenst in één map", () => {
    const text = [
      "name,url,username,password,note",
      'Router,https://router.example/login,beheer,"ge,heim""1","twee\nregels"',
      ",android://abc@com.example.app/,app-user,app-ww,",
      ",,,,",
    ].join("\n");
    const read = readCsv(text);
    expect(read.format).toBe("chromium");
    // Een lege regel telt niet eens als overgeslagen.
    expect(read.skipped).toBe(0);
    expect(read.json.items).toHaveLength(2);
    const [router, app] = read.json.items as Json[];
    expect(router.name).toBe("Router");
    expect(router.notes).toBe("twee\nregels");
    expect(login(router)).toEqual({
      username: "beheer",
      password: 'ge,heim"1',
      totp: "",
      uris: [{ uri: "https://router.example/login", match: null }],
    });
    expect(app.name).toBe("com.example.app");
    expect(login(app).uris[0].uri).toBe("androidapp://com.example.app");
    expect(router.folderId).toBeNull();

    const inFolder = readCsv(text, "Uit Edge of Chrome");
    expect(inFolder.json.folders).toEqual([{ id: "csv-1", name: "Uit Edge of Chrome" }]);
    expect((inFolder.json.items as Json[]).every((i) => i.folderId === "csv-1")).toBe(true);
  });

  it("Firefox: naam uit de host, zonder de Firefox-account", () => {
    const read = readCsv(
      [
        '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated"',
        '"https://www.example.com","jan","pw1",,"https://www.example.com","{1}","1700000000000"',
        '"chrome://FirefoxAccounts","x","y",,,"{2}","1"',
      ].join("\r\n"),
    );
    expect(read.format).toBe("firefox");
    expect(read.skipped).toBe(1);
    const [item] = read.json.items as Json[];
    expect(item.name).toBe("example.com");
    expect(login(item).username).toBe("jan");
    // Firefox weet wanneer het wachtwoord laatst wijzigde (milliseconden): dat gaat mee.
    const [dated, undated] = items(
      [
        "url,username,password,httpRealm,formActionOrigin,guid,timeCreated,timeLastUsed,timePasswordChanged",
        "https://a.example,jan,pw,,,{1},1600000000000,1700000000000,1650000000000",
        "https://b.example,jan,pw,,,{2},1600000000000,1700000000000,0",
      ].join("\n"),
    );
    expect((dated.login as Json).passwordRevisionDate).toBe("2022-04-15T05:20:00.000Z");
    expect((undated.login as Json).passwordRevisionDate).toBeUndefined();
    expect(planImport({ items: [dated] }, null).entries[0].view.login.passwordRevisionDate).toBe("2022-04-15T05:20:00.000Z");
  });

  it("Safari, 1Password en KeePassXC: verificatiecode, favoriet, archief en mappen", () => {
    const [safari] = items("Title,URL,Username,Password,Notes,OTPAuth\nMail,mail.example,ik,pw,notitje,otpauth://totp/x?secret=ABC");
    expect(login(safari).totp).toBe("otpauth://totp/x?secret=ABC");
    expect(login(safari).uris[0].uri).toBe("https://mail.example");
    expect(safari.notes).toBe("notitje");

    const [op, archived] = items(
      [
        "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes",
        "Bank,https://bank.example,ik,pw,,true,false,geld,",
        "Oud,https://oud.example,ik,pw,,false,true,,",
      ].join("\n"),
    );
    expect(op.favorite).toBe(true);
    expect(op.archivedDate).toBeUndefined();
    expect(typeof archived.archivedDate).toBe("string");

    const read = readCsv(
      [
        '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
        '"Root/Internet/Mail","Mail","ik","pw","https://mail.example","","otpauth://totp/m?secret=X","0","",""',
        '"Root","Thuis","ik","pw2","","","","0","",""',
      ].join("\n"),
    );
    expect(read.format).toBe("keepassxc");
    expect(read.json.folders).toEqual([{ id: "csv-1", name: "Internet/Mail" }]);
    const [mail, thuis] = read.json.items as Json[];
    expect(mail.folderId).toBe("csv-1");
    expect(thuis.folderId).toBeNull();
    expect(login(mail).totp).toBe("otpauth://totp/m?secret=X");

    const [kp] = items('"Account","Login Name","Password","Web Site","Comments"\n"NAS","root","pw","nas.lan","oud"');
    expect(kp.name).toBe("NAS");
    expect(login(kp)).toMatchObject({ username: "root", password: "pw" });
    expect(kp.notes).toBe("oud");
  });

  it("Bitwarden: map, favoriet, opnieuw vragen, eigen velden, notities en meerdere adressen", () => {
    const read = readCsv(
      [
        "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp",
        'Werk,1,login,Portaal,,"PIN: 1234\nKlant: a: b",1,"https://a.example,https://b.example",jan,pw,JBSWY3DP',
        ",,note,Notitie,geheime tekst,,0,,,,",
      ].join("\n"),
    );
    expect(read.format).toBe("bitwarden");
    const [portaal, note] = read.json.items as Json[];
    expect(portaal).toMatchObject({ type: 1, favorite: true, reprompt: 1, folderId: "csv-1" });
    expect(portaal.fields).toEqual([
      { name: "PIN", value: "1234", type: 0 },
      { name: "Klant: a", value: "b", type: 0 },
    ]);
    expect(login(portaal).uris.map((u) => u.uri)).toEqual(["https://a.example", "https://b.example"]);
    expect(login(portaal).totp).toBe("JBSWY3DP");
    expect(note).toMatchObject({ type: 2, name: "Notitie", notes: "geheime tekst", secureNote: { type: 0 } });
    expect(note.login).toBeUndefined();
    // Een export van een organisatie heeft collecties in plaats van een map: de eerste wordt de map.
    const org = readCsv(
      [
        "collections,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp",
        '"Servers,Netwerk",login,Switch,,,0,https://switch.example,admin,pw,',
        ",login,Los,,,0,https://los.example,ik,pw,",
      ].join("\n"),
    );
    expect(org.format).toBe("bitwarden");
    expect(org.json.folders).toEqual([{ id: "csv-1", name: "Servers" }]);
    expect((org.json.items as Json[]).map((i) => i.folderId)).toEqual(["csv-1", null]);
  });

  it("Dashlane: de sleutel van de verificatiecode, de categorie als map en extra gebruikersnamen", () => {
    const read = readCsv(
      [
        "username,username2,username3,title,password,note,url,category,otpSecret",
        "jan@example.com,jan2,,Bank,pw1,let op,https://bank.example,Geld,JBSWY3DPEHPK3PXP",
        "piet,,,,pw2,,shop.example,,",
      ].join("\n"),
    );
    expect(read.format).toBe("dashlane");
    const [bank, shop] = read.json.items as Json[];
    expect(bank).toMatchObject({ type: 1, name: "Bank", notes: "let op", folderId: "csv-1" });
    expect(login(bank)).toMatchObject({ username: "jan@example.com", password: "pw1", totp: "JBSWY3DPEHPK3PXP" });
    expect(bank.fields).toEqual([{ name: "username2", value: "jan2", type: 0 }]);
    expect(read.json.folders).toEqual([{ id: "csv-1", name: "Geld" }]);
    expect(shop).toMatchObject({ name: "shop.example", folderId: null, fields: [] });
    expect(login(shop).uris).toEqual([{ uri: "https://shop.example", match: null }]);
    // Nieuwere exports noemen de kolom otpUrl en zetten er een otpauth-adres in.
    const [newer] = items("username,username2,username3,title,password,note,url,category,otpUrl\nik,,,Mail,pw,,mail.example,,otpauth://totp/x?secret=ABC");
    expect(login(newer).totp).toBe("otpauth://totp/x?secret=ABC");
  });

  it("NordPass: logins met extra adressen, notities, kaarten en identiteiten; een map is geen item", () => {
    const header =
      "name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields,totp";
    const read = readCsv(
      [
        header,
        'NAS,https://nas.example,"[""https://nas.example:5001"",""http://192.0.2.10""]",admin,pw1,thuis,,,,,,,Thuis,,,,,,,,,password,"[{""label"":""Serienummer"",""type"":""text"",""value"":""SN-1""},{""label"":""Herstelcode"",""type"":""hidden"",""value"":""abc""}]",JBSWY3DP',
        "Wifi,,,,,het wachtwoord hangt op de koelkast,,,,,,,,,,,,,,,,note,,",
        "Visa werk,,,,,,Jan Peeters,4111 1111 1111 1111,123,4321,09/27,9000,,,,,,,,,,credit_card,,",
        "Ik,,,,,,,,,,,9000,,Jan Maria Peeters,+32 9 000 00 00,jan@example.com,Dorpsstraat 1,bus 2,Gent,BE,Oost-Vlaanderen,identity,,",
        "Thuis,,,,,,,,,,,,,,,,,,,,,folder,,",
      ].join("\n"),
    );
    expect(read.format).toBe("nordpass");
    expect(read.skipped).toBe(1);
    const [nas, wifi, card, me] = read.json.items as Json[];
    expect(nas).toMatchObject({ type: 1, name: "NAS", notes: "thuis", folderId: "csv-1" });
    expect(login(nas)).toMatchObject({ username: "admin", password: "pw1", totp: "JBSWY3DP" });
    expect(login(nas).uris.map((u) => u.uri)).toEqual(["https://nas.example", "https://nas.example:5001", "http://192.0.2.10"]);
    expect(nas.fields).toEqual([
      { name: "Serienummer", value: "SN-1", type: 0 },
      { name: "Herstelcode", value: "abc", type: 1 },
    ]);
    expect(wifi).toMatchObject({ type: 2, name: "Wifi", notes: "het wachtwoord hangt op de koelkast", secureNote: { type: 0 } });
    expect(card).toMatchObject({
      type: 3,
      name: "Visa werk",
      card: { cardholderName: "Jan Peeters", brand: "Visa", number: "4111 1111 1111 1111", expMonth: "9", expYear: "2027", code: "123" },
    });
    expect(card.fields).toEqual([
      { name: "PIN", value: "4321", type: 1 },
      { name: "zipcode", value: "9000", type: 0 },
    ]);
    expect(me).toMatchObject({
      type: 4,
      name: "Ik",
      identity: {
        firstName: "Jan",
        middleName: "Maria",
        lastName: "Peeters",
        email: "jan@example.com",
        phone: "+32 9 000 00 00",
        address1: "Dorpsstraat 1",
        address2: "bus 2",
        city: "Gent",
        state: "Oost-Vlaanderen",
        postalCode: "9000",
        country: "BE",
      },
    });
    // Zo komen ze ook in de kluis: de import kent kaarten en identiteiten.
    const plan = planImport(read.json, null);
    expect(plan.entries.map((e) => e.view.type)).toEqual([1, 2, 3, 4]);
    expect(plan.entries[2].view.card.expYear).toBe("2027");
    expect(plan.entries[3].view.identity.postalCode).toBe("9000");
    // Zonder kolom type (het sjabloon van NordPass zelf): afgeleid uit wat er in de regel staat.
    const [l, n, c] = items(
      [
        "name,url,username,password,note,cardholdername,cardnumber,cvc,expirydate,zipcode,folder,full_name,phone_number,email,address1,address2,city,country,state,totp,shared_folder",
        "Site,site.example,ik,pw,,,,,,,,,,,,,,,,,",
        "Los briefje,,,,tekst,,,,,,,,,,,,,,,,",
        ",,,,,Jan Peeters,5500000000000004,999,2028-3,,,,,,,,,,,,Gedeeld",
      ].join("\n"),
    );
    expect([l.type, n.type, c.type]).toEqual([1, 2, 3]);
    expect(c).toMatchObject({ name: "Jan Peeters", card: { brand: "Mastercard", expMonth: "3", expYear: "2028" }, folderId: "csv-1" });
  });

  it("leest de vervaldatum en het merk van een kaart", () => {
    expect(cardExpiry("09/27")).toEqual({ month: "9", year: "2027" });
    expect(cardExpiry("12/2030")).toEqual({ month: "12", year: "2030" });
    expect(cardExpiry("2031-01")).toEqual({ month: "1", year: "2031" });
    expect(cardExpiry("13/27")).toBeNull();
    expect(cardExpiry("volgend jaar")).toBeNull();
    expect(cardBrand("4111 1111 1111 1111")).toBe("Visa");
    expect(cardBrand("5500-0000-0000-0004")).toBe("Mastercard");
    expect(cardBrand("2221000000000009")).toBe("Mastercard");
    expect(cardBrand("340000000000009")).toBe("Amex");
    expect(cardBrand("6703000000000000003")).toBe("Bancontact");
    expect(cardBrand("6759649826438453")).toBe("Maestro");
    expect(cardBrand("6011000000000004")).toBe("Discover");
    expect(cardBrand("9999")).toBe("");
  });

  it("RoboForm: Login en Pwd, MatchUrl als er geen Url is, mappen zonder schuine streep, Safenotes als notitie", () => {
    const read = readCsv(
      [
        "Name,Url,MatchUrl,Login,Pwd,Note,Folder,RfFieldsV2",
        'Router,https://router.example/login,https://router.example,admin,pw1,achter de kast,/Thuis/Netwerk,"User$,,,txt,admin"',
        "Oud,,old.example,ik,pw2,,/,",
        "Alarmcode,,,,,1234 en dan hekje,/Thuis,",
      ].join("\n"),
    );
    expect(read.format).toBe("roboform");
    const [router, old, note] = read.json.items as Json[];
    expect(router).toMatchObject({ type: 1, name: "Router", notes: "achter de kast", fields: [] });
    expect(login(router)).toMatchObject({ username: "admin", password: "pw1" });
    expect(login(router).uris).toEqual([{ uri: "https://router.example/login", match: null }]);
    expect(login(old).uris).toEqual([{ uri: "https://old.example", match: null }]);
    expect(old.folderId).toBeNull();
    expect(note).toMatchObject({ type: 2, name: "Alarmcode", notes: "1234 en dan hekje" });
    expect(read.json.folders).toEqual([
      { id: "csv-1", name: "Thuis/Netwerk" },
      { id: "csv-2", name: "Thuis" },
    ]);
    // De browserextensie van RoboForm schrijft URL en Password.
    const [ext] = items("Name,URL,MatchUrl,Login,Password,Note,Folder,RfFieldsV2\nShop,https://shop.example,,ik,pw3,,,");
    expect(login(ext)).toMatchObject({ username: "ik", password: "pw3" });
  });

  it("een ander programma: kolommen op naam, met wat gebruikt wordt en wat niet", () => {
    // Spaties, hoofdletters en streepjes in een kolomnaam tellen niet mee.
    expect(genericColumns(["NAME", "Web Site", "user_name", "Pass-Word"])?.used.map((u) => u.field)).toEqual(["name", "url", "username", "password"]);
    // Enkelvoud en andere talen: een opmerking is een notitie, een webadres een adres.
    expect(genericColumns(["Title", "Webadres", "Password", "Remark"])?.unused).toEqual([]);
    expect(genericColumns(["Titel", "Webseite", "Benutzername", "Passwort", "Bemerkung"])?.unused).toEqual([]);
    const read = readCsv(
      [
        "Label;Website;User Name;Pwd;TOTP Secret;Remarks;Category;Starred;Created",
        "Forum;forum.example;jan;pw1;JBSWY3DP;oud account;Hobby;yes;2020",
        "Mijn bank;Bank van Jan;jan;pw2;;;;;",
        "Doosje;;;;;de sleutel ligt in de lade;Thuis;;",
        ";;;;;;;;",
      ].join("\n"),
    );
    expect(read.format).toBe("generic");
    expect(read.columns).toEqual({
      used: [
        { field: "name", column: "Label" },
        { field: "url", column: "Website" },
        { field: "username", column: "User Name" },
        { field: "password", column: "Pwd" },
        { field: "totp", column: "TOTP Secret" },
        { field: "notes", column: "Remarks" },
        { field: "folder", column: "Category" },
        { field: "favorite", column: "Starred" },
      ],
      unused: ["Created"],
    });
    const [forum, bank, note] = read.json.items as Json[];
    expect(forum).toMatchObject({ type: 1, name: "Forum", notes: "oud account", favorite: true, folderId: "csv-1" });
    expect(login(forum)).toMatchObject({ username: "jan", password: "pw1", totp: "JBSWY3DP" });
    expect(login(forum).uris).toEqual([{ uri: "https://forum.example", match: null }]);
    // Wat in de kolom voor het adres staat en spaties heeft, is geen adres: het blijft als notitie bewaard.
    expect(bank).toMatchObject({ name: "Mijn bank", notes: "Bank van Jan" });
    expect(login(bank).uris).toEqual([]);
    expect(note).toMatchObject({ type: 2, name: "Doosje", notes: "de sleutel ligt in de lade", folderId: "csv-2" });
    expect(read.skipped).toBe(0); // de lege regel valt al weg bij het lezen
    // Geen kolom voor de naam: de host, of wat in de kolom voor het adres staat.
    const [a, b] = items("site,login,password\nhttps://www.voorbeeld.example/aanmelden,ik,pw\nMijn werk,ik,pw");
    expect([a.name, b.name]).toEqual(["voorbeeld.example", "Mijn werk"]);
    // Enkel notities (zoals securenotes.csv van Dashlane): elke regel een notitie.
    const notes = readCsv("title,note\nEen,eerste\nTwee,tweede");
    expect(notes.format).toBe("generic");
    expect((notes.json.items as Json[]).map((i) => [i.type, i.name, i.notes])).toEqual([
      [2, "Een", "eerste"],
      [2, "Twee", "tweede"],
    ]);
    // Elke kolom dient hoogstens één keer, en een bekend programma heeft geen lijst met kolommen.
    expect(genericColumns(["name", "title", "password"])?.unused).toEqual(["title"]);
    expect(readCsv("name,url,username,password\nA,a.example,ik,pw").columns).toBeNull();
  });

  it("LastPass en Proton Pass: groepen, notities, favorieten; enkel logins en notities", () => {
    const lp = readCsv(
      [
        "url,username,password,totp,extra,name,grouping,fav",
        "https://shop.example,ik,pw,,nota,Shop,Persoonlijk\\Winkels,1",
        'http://sn,,,,"NoteType:Generic\ntekst",Brief,(none),0',
      ].join("\n"),
    );
    expect(lp.format).toBe("lastpass");
    expect(lp.json.folders).toEqual([{ id: "csv-1", name: "Persoonlijk/Winkels" }]);
    const [shop, brief] = lp.json.items as Json[];
    expect(shop).toMatchObject({ type: 1, favorite: true, notes: "nota", folderId: "csv-1" });
    expect(brief).toMatchObject({ type: 2, name: "Brief", folderId: null });

    const pp = readCsv(
      [
        "type,name,url,email,username,password,note,totp,createTime,modifyTime,vault",
        "login,Forum,https://forum.example,ik@example.com,,pw,,,1,2,Personal",
        "alias,Alias,,alias@example.com,,,,,1,2,Personal",
        "note,Idee,,,,,iets,,1,2,Werk",
      ].join("\n"),
    );
    expect(pp.format).toBe("protonpass");
    expect(pp.skipped).toBe(1);
    const [forum, idee] = pp.json.items as Json[];
    expect(login(forum).username).toBe("ik@example.com");
    expect(idee).toMatchObject({ type: 2, notes: "iets" });
    expect(pp.json.folders).toEqual([
      { id: "csv-1", name: "Personal" },
      { id: "csv-2", name: "Werk" },
    ]);
  });

  it("slaat over wat al in de kluis staat of twee keer in het bestand, en houdt enkel gebruikte mappen", () => {
    const read = readCsv(
      [
        "name,url,username,password",
        "NAS,https://nas.lan/,root,nas-geheim",
        "Router,https://router.example,beheer,pw",
        "Router (kopie),http://www.router.example/login,beheer,pw",
        "Router,https://router.example,beheer,ander-pw",
      ].join("\n"),
      "Uit Edge of Chrome",
    );
    const plan = planImport(read.json, null);
    const dupes = duplicateEntries(plan, [existing("nas.lan", "root", "nas-geheim")]);
    expect([...dupes]).toEqual([0, 2]);
    const kept = withoutDuplicates(plan, dupes);
    expect(kept.entries.map((e) => e.view.name)).toEqual(["Router", "Router"]);
    expect(kept.folders).toHaveLength(1);
    // Alles dubbel: de map valt mee weg.
    expect(withoutDuplicates(plan, new Set([0, 1, 2, 3])).folders).toEqual([]);
    // Een item in de prullenbak telt niet.
    const trashed = existing("nas.lan", "root", "nas-geheim");
    trashed.deletedDate = "2026-12-01T00:00:00Z";
    expect([...duplicateEntries(plan, [trashed])]).toEqual([2]);
  });
});

describe("CSV in het Engels", () => {
  beforeAll(() => setLocale("en"));
  afterAll(() => setLocale("nl"));

  it("geeft de bron, de map en de fouten in het Engels", () => {
    expect(CSV_LABELS.chromium).toBe("Edge, Chrome or another Chromium browser");
    expect(CSV_LABELS.safari).toBe("Safari or Passwords (Apple)");
    expect(FOLDER_NAMES.firefox).toBe("From Firefox");
    expect(Object.keys(FOLDER_NAMES)).toHaveLength(13);
    expect(CSV_LABELS.generic).toBe("another program (columns recognised by their names)");
    expect(() => readCsv("\n\n")).toThrow("This CSV is empty.");
    expect(() => readCsv("a,b\n1,2")).toThrow("Vault-X does not recognise the columns of this CSV (a, b).");
  });
});
