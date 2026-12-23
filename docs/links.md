# Links (like Linkwarden)

"Links" in the menu is a bookmark manager like [Linkwarden](https://linkwarden.app):
you save links with a title, description and tags in collections, and Vault-X keeps
archived versions (screenshot, PDF, readable version, full page).

This is the first part. What is still to come is at the bottom.

## What is already there

- **Collections**, nested as deep as you like, with a name, description and colour. You can move a
  collection through "Edit collection" (not into itself or one of its own
  subcollections). Deleting a collection takes its subcollections and their links along,
  just as in Linkwarden; Vault-X first asks for confirmation with the number of links.
- **Links** with URL, title, description, collection (or "No collection") and tags.
  A star pins a link; "Pinned" shows them all.
- **Tags**: click a tag to filter. Under "Tags > manage" you rename or delete
  a tag; renaming to an existing name merges the two.
- **Search** in title, URL, description, tags, your highlights and the text of archived pages (a
  readable copy Vault-X kept itself, the text from a Linkwarden import or from an RSS feed).
  Several words must all occur, each somewhere. In title, URL, description and tags
  part of a word is enough; in a page's text the start of a word (`dedup` finds
  *deduplication*, `plication` does not), with PostgreSQL full-text: even with thousands of saved pages
  that stays fast. If Vault-X finds the word in the text, the link shows **the snippet of text
  around the hit**, with the search word marked. An address in the text stays one word
  (`vaultx.example` finds *vaultx.example.com*), a hyphen does not (`e-mail`). A single letter only searches
  the text as a whole word. Vault-X searches the first 100,000 characters of a page (a long
  article fits easily). Sort by date or name.
- **Quick switcher (Ctrl+O, ⌘O on Mac)**, as in Notes, the Configs vault and the web vault: type
  part of the title (letters in order are enough), the address or a tag and press Enter; the link
  opens in a new tab. `#tag` only searches tags. Without a search term the recently opened
  links come first (per device, also what you clicked in the list), then the pinned ones, then the
  newest. The browser only keeps the ids of the last 30, never titles or addresses. Only
  regular addresses (http, https, ftp, mailto) open. With more than 5000 links the quick switcher picks
  from the newest 5000; the search bar searches everything.
- **Select**, like Linkwarden's bulk actions: **Select** at the top puts a checkbox before
  every link (Shift-click ticks a whole range) and a bar with **Move** to a collection
  (or *No collection*), **Add tag** and **Remove tag** (several tags with commas),
  **Pin**, **Unpin**, **Delete** (a second click confirms) and with the `links-leeslijst` plugin
  also **Read later** and **Read**. *Select all* takes
  the links that are loaded; *Load more* at the bottom adds to them. It is all or nothing: if one link
  is gone in the meantime, nothing changes. The bar says how many links really changed (a link that was already
  in that collection or already had that tag does not count). Every action is one row in the audit log
  (`links.bulk`), when deleting with the hosts of the links, not the full addresses.
- **Archives** from Linkwarden: screenshot (in a dialog), readable version (sanitised,
  without scripts or external images), PDF and full page (in a new
  tab). The full page comes with `Content-Security-Policy: sandbox` and loads
  nothing from outside: scripts and forms in it do nothing.
- **Export** of all collections and links as JSON (without archives, with your highlights and your
  reading list). You can import that export again too, e.g. for another user.

Links are not end-to-end encrypted like the vault and the notes: archiving, searching
the text, RSS and secret share links only work if the server can read the URL and the text.
They belong to your Vault-X account, not to your vault, and are only visible to you
(except a collection you share yourself, see below). Creating, deleting, collections, tags and imports are in the
audit log (`links.*`).

## RSS feeds (plugin `links-rss`)

As in Linkwarden you follow RSS and Atom feeds per collection. The plugin is **off by default**:
on means Vault-X fetches those feeds from the internet itself (*Settings > Plugins* >
*RSS feeds in Links*). Then the **RSS feeds** button is at the bottom of the Links sidebar.

- Paste the address of the feed, or simply of the site: Vault-X then looks for the feed the page points to
  (`<link rel="alternate" type="application/rss+xml">`). Choose the collection and click **Follow**.
- When you follow, the **5 newest items** go into the collection at once, then every hour what is
  new (at most 50 at a time). Every item becomes a regular link with tag `#rss`, with the title, a
  summary as description and the text from the feed to search in.
- A link you delete does not come back. An address you already have as a link is not added
  again.
- Per feed you see when it was fetched and what it gave. If it fails (e.g. *the server answered HTTP
  500*), the reason is shown and Vault-X waits longer for the next attempt: 2, 4, 8 ... hours,
  at most 24. **Fetch now** works every 30 seconds.
- **Unfollow** leaves the links. Deleting a collection also removes its feeds.
- RSS 2.0 (and 0.9x), RSS 1.0 (RDF) and Atom 1.0. At most 100 feeds per user.

Security: Vault-X fetches a feed with the same secured fetch as the website icons. The
address is resolved and checked right before connecting, also after every redirect: only
public addresses or your own apps from NPM and the catalogue. An **administrator** may also follow a feed on the
LAN. At most 2 MB, 10 seconds and 3 redirects; Vault-X refuses XML with custom entities
(no XML bombs), and HTML from a feed becomes plain text (no scripts). A feed address sometimes contains
a personal key: the audit log (`links.feed.*`) and the server log only show the host.

With several nodes one node fetches a feed each time (an atomic claim in the database).

### Taking feeds along: OPML

At the bottom of the **RSS feeds** dialog is *From another reader (OPML)* (backlog 272).

- **Import**: export your feeds as OPML in your current reader (Miniflux, FreshRSS, Feedly,
  NetNewsWire, ...), choose the file and the collection, and click **Import**. With *Keep folders from the
  file* (on by default) every folder becomes a subcollection of that collection; an existing
  subcollection with the same name is reused. Off, everything goes into the chosen collection.
- Vault-X does not fetch the feeds at once: they are ready for the next round, **within 5 minutes**, and
  the first time only the **5 newest items** come in, just as with *Follow*. That way a large
  file does not flood your collections.
- Skipped, with the reason: a feed you already follow in that collection (also twice in
  the same file), an address that is not http(s) and what falls above 100 feeds. For feeds that
  do not fit, Vault-X creates no empty collections.
- **Export my feeds (OPML)** gives all your feeds in one OPML file (2.0), per collection a folder
  with its path (e.g. *News / Tech*), to read into another reader. The file contains the full
  feed addresses, including a personal key if there is one: keep it to yourself.
- At most 800 kB and 2000 lines; Vault-X refuses XML with custom entities. The audit log only has
  counts (`links.feed.import`, `links.feed.export`), never addresses.

## Keeping a readable copy (plugin `links-archief`)

As in Linkwarden you keep a **readable copy** of a link: the page's text without
menus, ads, scripts or images. You read it in Vault-X, even when the site has disappeared or
changed, and the Links search field also finds words from that text. The plugin is **off by
default**: on means Vault-X fetches those pages itself (*Settings > Plugins* > *Readable copy in
Links*).

- A link without a copy has the button **Keep copy**. Vault-X fetches the page at once; then
  the link shows **Readable**. If the link had no title yet, it gets the page's.
- In the readable version you see when it was saved, and you can **Save again** (the page
  changed) or **Delete copy** (the text to search in goes too). You replace a copy from
  a Linkwarden import the same way.
- At the bottom of the sidebar, **Readable copies**: keep new links automatically? *No* (default),
  *Links I add myself* (in Links or through the API) or *Also links from RSS feeds*. An import (Linkwarden, bookmarks, Raindrop.io, Pocket) keeps nothing by itself. Vault-X keeps those links in
  the background, at most 20 per minute; until then they show *Being saved…*. If it fails,
  it tries again after 10 minutes and after an hour; after that the link shows the reason (*Save again*) and
  under Readable copies you can **retry** all failed ones.

What stays: headings, paragraphs, lists, quotes, code, tables, definitions, figure captions and
links (absolute, only http, https and mailto). What goes: scripts, styles, forms, buttons,
iframes, video, images, navigation, sidebars, footers, comments and share buttons, and all
attributes except a link's address. Vault-X finds the article like Firefox's reader view
(Readability, which Linkwarden uses too): every paragraph gives points to the block it is
in, a block with many links loses points, and the block with the most points is the article. The
copy has the same format as the one from Linkwarden and the web interface sanitises it once more when
showing it. A page that only loads its content with JavaScript has no readable text: Vault-X
says so then. Vault-X does not keep a PDF or image (only HTML and text).

Security: the same secured fetch as the RSS feeds and the website icons. Only public
addresses or your own apps from NPM and the catalogue; an **administrator** may also keep a page on the LAN.
If one of your own apps redirects to another host (the Authentik sign-in page), Vault-X
keeps nothing: no cookies or credentials go along, so you would only get the sign-in page.
At most 2 MB per page (a larger one: the start, with a notice), 10 seconds per step, 25 in
total, 3 redirects. The site sees your Vault-X server, not your browser. The audit log
(`links.archive.*`) and the server log only show the host; what is kept in the background is not
in the audit log. With several nodes one node keeps a link each time (an atomic claim).

## Highlights (plugin `links-markeringen`)

Like Linkwarden's *highlights* you mark pieces of text in a **readable copy**, with a colour
and a note. It works with every readable copy: from a Linkwarden import or from the
`links-archief` plugin. The plugin is **on by default** (everything stays in Vault-X); you can turn it off under
*Settings > Plugins* > *Highlights in Links*. Off = no highlights shown or created; what you
highlighted is kept and is back when you turn the plugin on.

- Open the readable version (**Readable** on a link) and **select text**, with the mouse, by
  double-clicking a word or on a phone. A bar appears at the bottom: optionally type a
  **note** and choose a colour (*Yellow*, *Green*, *Blue* or *Pink*). *Cancel* or Escape drops the
  selection. A selection may span several paragraphs; at most 5000 characters.
- Below the copy, **Highlights** lists everything you highlighted in that copy, in the order of the
  text: **Show** jumps to it, **Edit** changes the colour or the note, **Remove** removes
  it (with *Undo*). Clicking a highlight in the text opens it for editing; hovering with the
  mouse shows the note.
- The link shows *Readable · 3 highlights*.
- **Highlights** in the sidebar shows all highlights, newest first. The search field then searches
  the highlighted text, the note and the link's title or address (every word must be somewhere,
  part of a word is enough); filtering by colour works too. The link's name opens the copy at
  that highlight.
- The regular **search bar** of Links also finds a link through the text or note of a highlight (part
  of a word is enough). The link then shows *Highlight:* or *Note on a highlight:* with
  the found piece in the highlight's colour; clicking it opens the copy at that spot. The
  highlights stay findable without a copy too.

Vault-X keeps the highlighted piece itself, with what comes before and after it and roughly where it was.
That way it finds a highlight again when you **save the copy again** and the text shifted. If the
piece is no longer there, the highlight stays in the list, with *No longer found in this copy*. Without a
copy (deleted) the highlights stay too: under Highlights it then says *no readable copy any more*
and the name opens the site itself. Deleting a link removes its highlights too. Two highlights
that overlap are shown one after the other by the copy: the later one starts where the first ends. At most 500
highlights per link.

With the keyboard: turn on *caret browsing* in the browser (F7) to select text; the bar follows
after the copy (Tab). A screen reader hears *Highlighted in green.* after saving.

*Export* takes the highlights along with their link (`highlights`: text, colour, note and the
context to find them again). Importing puts them back, also for another account; the same
highlight (same text in the same place) is not added a second time. If the plugin is off, they
are not in the export and importing skips them, with a notice saying how many. The import from the
Linkwarden database brings your Linkwarden highlights along (see Importing).

## Finding broken links (plugin `links-controle`)

Sites disappear or move. With this plugin Vault-X checks **once a week** whether every link still
answers. The plugin is **off by default**: on means Vault-X visits those sites itself
(*Settings > Plugins* > *Find broken links*).

- The Links sidebar then has **Broken**, with the count. At the top of that list it says how many of
  your links have been checked and how many did not answer last time.
- A broken link shows why and since when (*Broken: HTTP 404, since 9 Dec 2026*), with
  **Check again** (at once; at most once per 30 seconds per link). If the site answers again,
  the link leaves *Broken*.
- **Nothing is deleted automatically.** You delete it or change the address yourself; a new
  address is checked in the next round.

When is a link broken?

| Answer | Result |
|----------|--------|
| HTTP 404 or 410, or the host does not exist (any more) | broken at once |
| HTTP 500 or higher, no answer within 10 seconds (15 in total), no connection, a certificate error, more than 3 redirects | unreachable: try again the next day; **three times in a row** = broken |
| Any other answer, including 401, 403 or 429 (the site exists, but does not want visits from a robot) | fine |
| An address on the LAN (for a regular user) or no http/https | not checked |

If in a round none of at least three links that answered last time answers, it is
Vault-X's own network: that round does not count and Vault-X tries again after an hour,
for at most a day.

Security and privacy: the same secured fetch as the readable copy, the RSS feeds and the
website icons. Only public addresses or your own apps from NPM and the catalogue; an
**administrator** also has links on the LAN checked. Vault-X reads at most 16 kB of the answer and
sends no cookies or credentials. The site sees your Vault-X server's IP address (and the
User-Agent *Vault-X link check*), not your browser. At most 20 links per minute and 2 per site per
round; with several nodes one node checks a link each time. A new link gets its first check within ten
minutes. Checking again by hand is in
the audit log (`links.check`) with only the host and the outcome; the weekly round is not. Turning the plugin
off stops the rounds and hides *Broken*; the state is kept until you turn it on again.

## Sharing a collection (plugin `links-delen`)

Like Linkwarden's public collections, but with a secret link. The plugin is **off by
default**: on means anyone with such a link can read that collection (*Settings > Plugins* >
*Share collections in Links*).

- Open a collection and click **Share** (or **Shared links** at the bottom of the sidebar). Choose how long the
  link is valid (1 day, 7, 30 or 90 days or 1 year; never forever), whether the **subcollections**
  are included (also those added later) and optionally who it is for: only you see that label.
- **Create secret link** shows the link, `https://vaultx.example.com/gedeeld#…`, with **Copy**.
  **You see it once**: Vault-X only keeps a hash (SHA-256) of the secret part. Lost it? Create
  a new one and revoke the old one. The link starts with the address from `VAULTX_PUBLIC_URL`, even if you
  opened Vault-X through the LAN.
- Whoever opens the link sees, without signing in, the collection's name and description and per link
  the title, the address, the description, the tags and the date, with a search field (subcollections each
  under their own heading). Not: readable copies, screenshots or page text, the label or
  who shared. Only regular addresses (http, https, ftp, mailto) are clickable. With more than 2000 links
  the page shows the 2000 newest.
- Under **Shared links** each link shows until when it is valid and how often (and when last) it
  was opened. **Revoke** works at once; you can delete an expired link there.
- Deleting a collection removes its share links too. A deactivated account shares nothing
  any more. Turning the plugin off makes every share link unusable; if you turn it on again, the
  links that have not expired work again.

Privacy and security: the secret part is after the `#`, so the browser never sends it when it
loads the page: not in the access log of NPM or nginx and not in a Referer. The page requests the
content with one `POST /api/v1/gedeeld`, with the token in the body. Search engines do not index the page
(`X-Robots-Tag: noindex` on the answer and `<meta name="robots" content="noindex">` in the
web interface). Creating and revoking are in the audit log (`links.share.create`,
`links.share.revoke`) with the collection's name, never the link. At most 100 share links per
user (expired ones included).

## Sharing collections with people (plugin `links-samenwerken`)

Like Linkwarden's shared collections: share a collection with **users and teams of your
organisations**, without a secret link. Open a collection and click **Share with people**. Search for a user
or a team, choose the role and click **Share**:

- **View**: they see the collection and its subcollections (also those added later) in Links under
  **Shared with me**, with the links, their tags, the description and the saved copies (readable copy,
  screenshot, PDF, files), with a search field.
- **Edit**: also add, change, move links to another collection of yours that they may
  edit, and delete them. What they add stays yours (the owner), as do new tags.

What is yours alone they do not see: what you pinned, your reading list, your highlights and the page
text used for searching. You manage the collection itself only yourself (name, subcollections, deleting,
with whom it is shared). If someone gets the same collection through a team and directly, the broadest
role counts. A team follows Authentik: whoever leaves the team no longer sees the collection from the next sign-in
on. A subcollection you move outside the shared collection is no longer shared.

Someone you added directly can **leave** the collection themselves (only the owner can remove
a team). Deleting a collection removes all members too; a deactivated account shares nothing
any more. Sharing, changing a role, unsharing
and leaving are in the audit log (`links.collection.member_add`, `member_role`, `member_remove`,
`member_leave`), with the collection's name and who; adding or deleting links in a shared
collection as usual (`links.link.create`, `links.link.delete`) with `via` = `gedeeld`.

The plugin is **on by default**: nothing goes outside and whoever sees a collection is signed in and
in one of your organisations. You can turn it off under *Settings > Plugins* > *Share collections with
people in Links*; then nobody sees what was shared any more, but the members are kept and are back
when you turn the plugin on again.

## Cards (plugin `links-kaarten`)

At the top of Links you choose **List** or **Cards**, as in Linkwarden; your browser remembers the choice. A
card shows an image at the top, below it the same title, host, collection, tags, copies and buttons
as in the list (*Select* works too). The plugin is **on by default**; off = only the list.

Which image:

1. the **preview image** (`preview`) from a Linkwarden import;
2. or the image the page itself declares for a preview (`og:image` or `twitter:image`), which
   Vault-X keeps along with a **new readable copy** (plugin `links-archief`). With the same secured
   fetch as the copy and the website icons, at most 512 KB and only PNG, JPEG or WebP, checked
   on content (no SVG). If that fails, the copy still succeeds, without an image; a previous
   image then stays. *Save again* replaces it. If `links-kaarten` is off, Vault-X fetches
   no image;
3. otherwise the top of the **screenshot** from Linkwarden;
4. otherwise the site's icon.

The images only load when the card comes into view. The audit log only records with `links.archive.save`
whether an image came along, not its address.

## Keeping files (plugin `links-bestanden`)

A PDF or image you want to keep, such as an invoice, manual or photo of a
rating plate, you keep as a **link without an address**, like the uploaded files in Linkwarden. The plugin
is **on by default** (everything stays in Vault-X); you can turn it off under *Settings > Plugins* >
*Keep files in Links*.

- **Add link** > **File**: choose the file, with a title (empty = the file name without
  extension), description, collection, tags and pinning as with a regular link. Or **drop** a
  file onto Links: that dialog then opens with the file already chosen.
- A **PDF** or an image in **PNG, JPEG, WebP or GIF**, up to **100 MB**. Vault-X looks at the
  content (the first bytes), not at the name or at what the browser says; it refuses anything else.
- In the list it shows with 📄 or 🖼️ and the type and size (*PDF · 1.6 MB*) instead of a host.
  The **title opens the file** in a new tab (your browser's PDF viewer or image);
  **Download** gives it with the title as file name. As a card (plugin `links-kaarten`) an
  image is its own preview; a PDF gets an icon.
- **Edit** works as for a regular link; the address is optional. If you do fill one in,
  it becomes a regular link and the file stays with it.
- **Search** finds a file by title, description and tags (not by the text in the PDF). Ctrl+O
  opens the file.

How uploading works: the browser sends the file in pieces of **768 KB** (a piece that fails because of the
connection is retried twice), and then one request assembles the pieces in
PostgreSQL. That way nginx's default limit (`client_max_body_size 1m`) is enough: **no extra
nginx line** is needed, not in the ClusterForge nginx template either. An aborted upload
(*Abort*, closing the dialog, an error) removes its pieces; whatever is left anyway, Vault-X cleans up
after half a day. One user can have at most 200 MB of pieces lying around at a time.

The file is an archive of the link: a PDF as `pdf`, an image as `screenshot`. So it is
in PostgreSQL and in the nightly backup, but not in **Export** (like the other
archives): the link is there with an empty address, and an import skips it with a notice. A
shared collection (plugin `links-delen`) shows no files; Duplicates and *Broken links* skip them.
The audit log only has `bestand` (`pdf` or `afbeelding`, image) and the size with
`links.link.create`, never the name: that can say a lot.

## Cleaning up duplicate links (plugin `links-dubbels`)

After a few imports (Linkwarden, the bookmarks of two browsers) the same page is often in Links more than
once. **Duplicates** in the sidebar shows the links that end up at the same address, per group with
the collection, the date, the tags, the copies and the highlights of each link. The plugin is **on by
default** (everything stays in Vault-X); you can turn it off under *Settings > Plugins* > *Clean up duplicate links*.

The same address means: equal after cleaning up. Vault-X leaves out:

- tracking codes: everything starting with `utm_`, and `fbclid`, `gclid`, `msclkid`, `mc_cid`, `mc_eid`,
  `igshid`, `yclid`, `_hsenc`, `mkt_tok`, Matomo's campaigns (`pk_campaign`, `mtm_source`, ...)
  and a few more (see `TRACKING` in `backend/app/services/link_duplicates.py`);
- `www.` before the host, the default port (80 or 443) and a `/` at the end of the path;
- the `#` part, except `#/…` and `#!…`: those are a web app's pages.

http and https count as the same address, as do the parameters in another order. Capitals in the
host do not count, in the path they do (`/Docs` and `/docs` can be two pages); another
parameter (`?id=1` and `?id=2`) or another host (`shop.example.com`) is another page.

Per group you choose which link **stays**; Vault-X suggests one: a pinned one, otherwise one in
a collection, otherwise the oldest. **Merge** (two clicks: *Sure?*) keeps that link's
address, collection and date, and adds what the others have:

- their **tags**;
- their **highlights** (the same text in the same place only once);
- their **readable copies and archives**, for every kind the link does not have yet (from the newest
  duplicate first), with the page text for searching;
- a title or description if the link's is empty, and pinned if one of them was;
- the reading state (plugin `links-leeslijst`): what you last did with one of them.

Then the others go. All or nothing. **Merge all** does that for the first 200 groups
with the suggestion; if there are more, Vault-X says how many are left. In the audit log:
`links.merge` with the counts and only the host, never the address.

## Reading list (plugin `links-leeslijst`)

Like Pocket and Wallabag: put a link on **Read later** with the bookmark next to the link (or tick
*Read later* in *Add link*). **Reading list** in the sidebar shows what you saved that way and have not
read yet, most recently added first, with the count next to it; *Oldest first* reverses that. The checkbox
next to the link marks it **Read**: then it leaves the reading list and shows under *Read* (the
button at the top of the reading list), most recently read first.

- A link is also **read automatically** when you read its readable copy to the end: if the end of
  the text comes into view after you scrolled, the dialog says *Read: you read to the end.* If the whole
  copy fits on the screen right away, it does not (opening is not reading yet): for that there is *Mark as read*
  below the copy. If you opened the copy from a highlight, it does not either.
- **Unread** (the checkbox again) puts a link back on the reading list if it was on it. Putting a read
  link on *Read later* again makes it unread again, at the top of the reading list.
- A link that was never on the reading list can also be marked *Read*.
- **Select** then also has *Read later* and *Read*: that way you put a whole series on the
  reading list at once, or "read" them all at once.
- **Export** takes the reading state along (`read_later_at` and `read_at`) and importing puts it back; a
  link that already has a reading state here keeps it. Merging **Duplicates** keeps what you last did
  with one of them.

The plugin is **on by default** (everything stays in Vault-X); you can turn it off under *Settings >
Plugins* > *Reading list in Links*. Then you see no reading list and no buttons, but what was on it
is kept. Putting on or off the reading list and reading do not go into the audit log (reading is not administration);
a bulk action does, like the others (`links.bulk`).

## Bookmarks bar in Links (plugin `links-bladwijzerbalk`, experimental)

With Vault-X Invuller (from 0.9.15) your **browser's bookmarks bar is a collection in Links**, in both
directions. A folder on the bar is a subcollection, a bookmark a link, in the same order.

- **Turning it on**, per browser: click the Vault-X icon > **Settings** > *Bookmarks bar in Links* >
  **Sync the bookmarks bar with a collection in Links**. The extension then asks for permission for your
  bookmarks. The first time Vault-X creates the collection **Bookmarks bar** (*Bladwijzerbalk* in Dutch; you may rename it) and merges what
  was already in Links and on the bar: nothing is lost, duplicates go in once.
- **From the bar to Links**: what you add, rename, move or delete on the bar is in Links within a
  minute (half a minute after the change, and otherwise at every sync every 5 minutes).
- **From Links to the bar**: adding, renaming, moving or deleting a link in the collection (or a
  subfolder) shows up at the next round on the bar of **every** browser where it is on. A link you add in Links
  goes at the end of its folder.
- In Links the collection shows *· Bookmarks bar*, and in that collection the list sorts by
  **Order of the bar** by default (the subfolders in the sidebar too).
- Tags, description, readable copies, highlights and the reading state are not on the bar and stay with the
  link, even if you rename the bookmark or drag it to another folder (Vault-X recognises it by its address).
- **Only in the browser** stays what Links cannot keep: bookmarklets (`javascript:`), separators and
  Firefox smart folders (`place:`), internal pages (`chrome://`, `about:`) and folders without a name. They
  stay where they are; the popup says how many. A file in Links (link without an address) is
  not on the bar.
- **Large deletions** wait for you, as with the Vault-X profile: if a browser would remove at least 20 bookmarks
  and more than half from Links (e.g. a new, empty profile), the popup first asks
  **Apply anyway** or **Restore from Links**.
- **Deleting the collection** in Links removes nothing from the bar: at the next round the browser creates a new
  collection with what is on its bar.
- If two browsers (or you in the web interface) write at the same time, Vault-X refuses the second (409) and it merges
  again: no change is lost.

With the **Vault-X profile** as well: that then syncs the rest (other bookmarks, the Firefox menu, the settings)
and leaves the bar to Links. The difference: the profile is end-to-end encrypted, Links is not. Like the rest
of Links the server can read the addresses and titles of your bar; that is why search, tags and readable
copies work on it. The audit log has one `links.bar.sync` row per round with changes, with counts and hosts,
never addresses.

API, with the extension's vault token: `GET /api/vaultx/links/bar` returns `collection_id`, `revision` and the
tree (`{ "t": title, "c": [...] }` for a folder, `{ "t": title, "u": address }` for a bookmark);
`PUT /api/vaultx/links/bar` with `{ "base_revision", "tree" }` makes the collection equal to that tree (409 if the
revision is no longer the current one). At most 20,000 items and 30 folders deep.

## Importing

Importing again is safe. A collection with the same name in the same place is
reused; a link with the same URL in the same collection is completed (tags,
pinned, description, missing archives) instead of duplicated. So you can
first import the JSON export and later the database with the files.

### Linkwarden still runs: the export

In Linkwarden: Settings > Data > Export Data. In Vault-X: Links > Import >
Linkwarden export. Collections with their nesting, links, tags, pinned links and the
original dates come along. Archived files and highlights are not in that
export; for those there is the database import below. Uploaded files (a PDF or
image as a link, without a URL) are not in it either: the import skips them and reports
them; the database import brings them along. You import a Vault-X export in the same place, with
the highlights included.

### Your browser's bookmarks

Edge: Favourites > ... > Export favourites (Chrome and Firefox have the same
HTML export). Links > Import > Browser bookmarks. Everything goes under the collection
"Imported bookmarks" ("Geïmporteerde bladwijzers" in Dutch), with your folders as subcollections. Tags (Firefox) and
descriptions come along.

### Raindrop.io

In Raindrop.io: Settings > Backups > Export > CSV. In Vault-X: Links > Import >
Raindrop.io (.csv). Everything goes under the collection "Raindrop.io", with your collections as
subcollections (a `/` in the folder becomes a subfolder, as Raindrop.io itself imports). What is in
*Unsorted* goes into "Raindrop.io" itself; what is in the trash Vault-X skips, with a
notice saying how many. Tags, the note (or else the excerpt) as description and the date come
along, and a favourite is pinned. Highlights have no position in the text in that export:
Vault-X puts them in the description under *Highlights from Raindrop.io*. Vault-X does not fetch the image (`cover`):
if you keep a readable copy, the page's preview image comes along
(see *Cards* above).

### Pocket

Pocket e-mailed a zip with `part_000000.csv` (and more parts for a long list). Unpack it and
choose all CSV files at once in Links > Import > Pocket (.csv): Vault-X imports them one after
another and adds everything up. Everything goes into the collection "Pocket", with the tags and the date on which you
saved it. With the *Reading list in Links* plugin on, what was unread goes on the reading list and
what was archived under *Read*. Pocket did not keep when you read something: Vault-X takes the
time of saving. If the reading list is off, the links come along without a reading state and the
import says how many; turn the plugin on and import again, and the reading state is added after all.

Chose the wrong one of the two? Vault-X still reads the file correctly (Pocket has a
`time_added` column) and says so in the notices. At most 100,000 links per file.

### Straight from the Linkwarden database

When Linkwarden no longer runs but the PostgreSQL database is still there. Vault-X only
reads (read-only connection) and brings collections with nesting, links, tags, pinned
links, dates and the saved page text along. With `--files` also the archives and the
**uploaded files** (PDFs and images without a URL): those become a file in Links if the
*Keep files in Links* plugin is on (otherwise the import reports how many were skipped).
Importing again does not duplicate them: a file with the same title and date in the same
collection is already there.

Your **highlights** come along too, with their note: only those of the chosen
Linkwarden user, and only if the *Highlights in Links* plugin is on (otherwise
the import reports how many were skipped). The colour becomes Vault-X's nearest: yellow, green,
blue, and red becomes pink. A Linkwarden without highlights simply gives none.

On the Vault-X server, as root:

```sh
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
export PGPASSWORD='password-of-the-linkwarden-db'
DSN=postgresql://linkwarden@192.168.1.193:5433/linkwarden

# Which Linkwarden users are there?
/opt/vaultx/venv/bin/python -m app.cli import-linkwarden --dsn $DSN --list-users
# Only read and count
/opt/vaultx/venv/bin/python -m app.cli import-linkwarden --dsn $DSN --from alex --dry-run
# Import into your Vault-X account (username or e-mail)
/opt/vaultx/venv/bin/python -m app.cli import-linkwarden --dsn $DSN --from alex --to alex \
  --files /path/to/linkwarden/data
```

- `--from` is the Linkwarden user (id, username or e-mail); you may leave it out if there is
  only one user with collections.
- `--files` is the folder Linkwarden uses as `STORAGE_FOLDER` (`data` by default, in
  Docker usually the volume on `/data/data`). Copy that folder to the Vault-X server first
  (e.g. `rsync -a old-host:/path/linkwarden/data/ /root/linkwarden-data/`). Vault-X looks for
  the files at the path in the database (`archives/<collection>/<link>.pdf`,
  ...) and reports how many are missing. Linkwarden with S3 storage: download the bucket to
  a folder first.
- If you only have a dump: restore it into a temporary database next to Vault-X's first,
  with the Vault-X database user as owner, and point `--dsn` at it:

  ```sh
  sudo -u postgres createdb -O vaultx linkwarden_old
  sudo -u postgres pg_restore --no-owner --role=vaultx -d linkwarden_old linkwarden.dump
  # (a .sql dump: sudo -u postgres psql -d linkwarden_old -f linkwarden.sql)
  /opt/vaultx/venv/bin/python -m app.cli import-linkwarden \
    --dsn "${VAULTX_DATABASE_URL%/*}/linkwarden_old" --from alex --to alex --files ...
  sudo -u postgres dropdb linkwarden_old   # afterwards
  ```
- A JSON export or bookmarks file also works from the command line:
  `--file export.json` or `--file bookmarks.html` instead of `--dsn`.

Archives are in PostgreSQL (table `link_archives`), so also in the nightly backup.
An archive may be at most 100 MB. The import through the web interface may be up to 50 MB
(nginx); if NPM is in front with a smaller `client_max_body_size`, use the
command line.

## What is still to come

Compared with Linkwarden:

2. Vault-X archives further itself: the readable copy is there (plugin `links-archief`);
   screenshot, PDF and full page need a headless Chromium. Searching the text with the
   snippet around the hit is there too, and cards with the page's image (plugin
   `links-kaarten`), and keeping files as a link (plugin `links-bestanden`).
3. Sharing with other Vault-X users and teams is there (plugin `links-samenwerken`), and a public
   read-only page through a secret link (plugin `links-delen`).
4. Highlights in the readable version are there (plugin `links-markeringen`), also in *Export*,
   importing and the import from the Linkwarden database.

## Saving from the browser

**Vault-X Invuller** (Vault-X's browser extension, from 0.9.5) replaces Linkwarden's
browser extension: right-click > *Vault-X* > *Save page in Links…* (or *Save link in Links…* on a
link), or in the popup *Tab* > *Save in Links*. With collection, tags and the selected
text as description; if the address is already there, the Invuller says so and you update that link. See
[invuller.md](invuller.md#saving-in-links-095-plugin-links).

### With the Linkwarden extension (plugin `links-linkwarden`)

If you prefer Linkwarden's official browser extension (Chrome, Edge, Firefox, Safari), it
also saves into Vault-X. The plugin is **off by default** (on = a new way to write into Links with a
key); turn it on under *Settings > Plugins*. Then the Links sidebar has
**Linkwarden extension**:

1. Install the extension ([Chrome Web Store](https://chromewebstore.google.com/detail/linkwarden/pnidmkljnhbjfffciajlcpeldoljnidn),
   [Firefox](https://addons.mozilla.org/firefox/addon/linkwarden/)).
2. In the extension's settings choose the method **API Key** and fill in your Vault-X as address,
   followed by `/api/linkwarden` (e.g. `https://vaultx.example.com/api/linkwarden`; the dialog
   shows the right address to copy).
3. Create a **key** in the dialog (`vxl_…`, valid for 30 days to a year) and paste it into the
   *API Key* field. You see it once; Vault-X only keeps a hash.

What works: saving a page with name, description, collection and tags (choose existing tags or
type new ones), the context menu (*Add link to Linkwarden*, *Save all tabs to Linkwarden*), the
badge on the button when a page is already in Links, and *Upload image from browser* (a screenshot of
the page, PNG, up to 10 MB; goes with the link as a screenshot). The default collection *Unorganized*
saves without a collection; another name saves into your top-level collection with that name,
which Vault-X creates if it does not exist yet (like Linkwarden).

What does not work: signing in with username and password (the extension then says *Invalid
credentials*); the key is the only way, and it only works for these routes, never for your
vault, notes or `/api/v1`. Signing out in the extension leaves the key valid: you revoke it in
Vault-X, in the same dialog.

The **Linkwarden phone app** is experimental and is marked as such in the *Linkwarden extension* dialog:
it uses much more of the Linkwarden API (signing in with a password, the overview, reading,
archives) and does not work with Vault-X yet. Saving from your phone goes through Vault-X as an app (below).

Linkwarden counts with numbers, Vault-X with UUIDs: the number of a collection, tag or link in the
extension is the first 6 bytes of the UUID. In the audit log a link that came in this way shows as
*Add link: …, through the Linkwarden extension*, and a screenshot as *Upload a screenshot for a link*.
On the nodes nginx lets 12 MB through for that upload (`deploy/debian/nginx-vaultx.conf`,
route `/api/linkwarden/api/v1/archives/<n>`); without that rule a screenshot above 1 MB gives an
error, but the link itself is saved.

## Saving from your phone

Install Vault-X as an app (plugin `app-installeren`, see [app.md](app.md)); on Android Vault-X
then appears under **Share**. Sharing a page opens *Add link* with address and title already filled in (the first
`http(s)://` address from what the app shared). You save it yourself with *Add*; without an address in what
you shared, the dialog says so. The browser opens `/links/delen?title=…&text=…&url=…` for this.

## API

Everything under `/api/v1/links` (session or Authentik token, like the rest of the API):
`GET/POST /collections`, `PATCH/DELETE /collections/{id}`, `GET /tags`,
`PATCH/DELETE /tags/{id}`, `GET /` (search: `q`, `collection_id`, `unsorted`, `tag`,
`pinned`, `reading`, `sort`, `limit`, `offset`; with `q` every link found in the text gets `snippet`:
pieces `{text, hit}`, plain text), `POST /`, `GET/PATCH/DELETE /{id}`,
`GET /{id}/archives/{screenshot|pdf|readable|page|preview}` (`download=true`: as a file), `POST
/import`, `GET /export`, `GET /quick` (all your links compactly for the quick switcher: title, address, tags,
collection, pinned, and `file` = `pdf` or `screenshot` for a file), `POST /bulk` (`ids` up to 1000, `action` = `move`, `tag`, `untag`, `pin`,
`unpin`, `delete`, or with the `links-leeslijst` plugin `later` and `read`, with `collection_id` or `tags`;
returns `changed`), with the `links-leeslijst` plugin: `GET /reading` (`later` = on the reading list, `read` =
read), `PUT /{id}/reading` (`later` and/or `read`, `true` or `false`; returns the link) and `reading` =
`later` or `read` on `GET /` (Newest first = most recently added or read); a link then has
`read_later_at` and `read_at`, and `POST /` takes `read_later`. With the `links-dubbels` plugin:
`GET /duplicates` (groups with `key`, `keep` = the suggestion and `links`; at most 200, with
`total_groups`, `total_links` and `truncated`), `POST /duplicates/merge` (`keep` and `remove`, up to 100
links; anything other than the same address = 422) and `POST /duplicates/merge-all` (returns `remaining`), with the
`links-bestanden` plugin: `PUT /bestanden/{upload_id}/{n}` (piece `n` from 0, at most 768 KB, as
`application/octet-stream`; `upload_id` = a UUID you choose yourself; sending again replaces the
piece), `POST /bestanden/{upload_id}` (`parts`, `size`, `file_name`, `name`, `description`,
`collection_id`, `tags`, `pinned`; returns the new link with an empty address, 413 too large, 422 not
complete or not a PDF or image) and `DELETE /bestanden/{upload_id}` (abort), with the `links-rss` plugin: `GET/POST /feeds`, `GET/POST /feeds/opml` (export and import OPML), `PATCH/DELETE /feeds/{id}`
and `POST /feeds/{id}/refresh`, and with the `links-archief` plugin: `POST /archief/{id}` (keep or
refresh the readable copy), `DELETE /archief/{id}`, `GET/PUT /archief/instellingen` (`auto`: `uit`,
`zelf` or `alles`) and `POST /archief/opnieuw`. A link then also has `archive_status` (`wachtrij` or
`mislukt`) and `archive_error`. With the `links-controle` plugin: `GET /controle` (`kapot`,
`onbereikbaar`, `overgeslagen`, `nagekeken`, `links`), `POST /controle/{id}` (check at once; 429
within 30 seconds) and `broken=true` on `GET /`; a broken link has `check_status` (`kapot`),
`check_reason` and `check_since`. With the `links-delen` plugin: `GET /shares` (optionally
`collection_id`), `POST /shares` (`collection_id`, `label`, `days` = 1, 7, 30, 90 or 365,
`include_subcollections`; returns `share` and only then `url`) and `DELETE /shares/{id}`; without login
`POST /api/v1/gedeeld` with `{"token": …}` (404 = unknown or revoked, 410 = expired). With the
`links-samenwerken` plugin: `GET /sharing` (per own collection the number of members, and `shared_with_me`),
`GET/POST /collections/{id}/members` (`user_id` or `team_id`, `role` = `view` or `edit`; 409 = already a member),
`GET /collections/{id}/members/candidates` (`q`), `PATCH /collections/{id}/members/{member_id}` (`role`)
and `DELETE /collections/{id}/members/{member_id}` (the owner, or yourself); for what is shared with you
`GET /shared` (the collections with `role`, `owner` and `member_id`), `GET/POST /shared/{collection_id}/links`
(`q`, `limit`, `offset`; also returns your `role`), `PATCH/DELETE /shared/links/{id}` and
`GET /shared/links/{id}/archives/{kind}`. With the `links-markeringen` plugin: `GET /markeringen` (search: `q`, `color` = `geel`, `groen`, `blauw` or
`roze` (yellow, green, blue, pink), `limit`, `offset`; every highlight with `link_name`, `link_url` and `link_has_copy`),
`GET/POST /markeringen/link/{id}` (`text`, `prefix`, `suffix`, `start`, `color`, `note`),
`PATCH /markeringen/{id}` (`color`, `note`) and `DELETE /markeringen/{id}`; a link then has
`highlight_count`, and with a search term (`GET /links?q=`) that occurs in a highlight `highlight_match`
(`id`, `color`, `in_note` and `parts` as with `snippet`). See `/api/docs` (administrators, with `VAULTX_API_DOCS=true`).

With the `links-linkwarden` plugin: `GET/POST /linkwarden/keys` (`name`, `expires_in_days`; returns `key`
and only then `token`) and `DELETE /linkwarden/keys/{id}`; with such a key (`Authorization: Bearer
vxl_…`) under `/api/linkwarden/api/v1`: `GET /collections`, `GET /tags`, `GET /search`
(`searchQueryString`, also `url:<address>`), `POST /links`, `PUT/DELETE /links/{n}`, `POST
/archives/{n}?format=0|1|2` (multipart `file`), `GET /users/me`, `GET /config`, in Linkwarden's
shape (`{"response": …}`, also on an error).

For Vault-X Invuller (with the extension's vault token, not the session): `POST
/api/vaultx/links/lookup` (`url`; returns the links with that address, at most 5, with `exact`, plus your
collections and the most used tags), `POST /api/vaultx/links` and `PATCH /api/vaultx/links/{id}`.
