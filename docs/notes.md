# Notes (like Obsidian)

"Notes" in the menu is a Markdown knowledge base in your personal vault, with
the features you know from Obsidian. Everything is end-to-end encrypted with
your vault key.

## Encryption

- Your vault must be activated (My vault). Opening Notes asks for your master
  password; the browser derives your master key from it, proves the password to
  Vault-X with the same derived hash as a Bitwarden app
  (`POST /api/v1/me/vault/unlock`) and then gets the encrypted user key back,
  which it unwraps itself. Failed attempts count together with those of the apps: after 10
  failures the vault is locked for 15 minutes (`VAULTX_VAULT_MAX_FAILED_LOGINS`,
  `VAULTX_VAULT_LOCKOUT_MINUTES`). Every attempt is in the audit log
  (`vault.unlock`).
- The user key only stays in the tab's memory, as a non-exportable
  WebCrypto key. Reloading, "Lock" or 15 minutes of inactivity throws it
  away.
- Per note the browser encrypts title, folder, text and bookmark together
  (EncString type 2: AES-256-CBC with HMAC-SHA256, the same format as the
  Bitwarden items). The server only stores that blob, a revision number and
  timestamps. Links, tags, search and the graph are computed by the browser.
- The browser chooses the id of a new note itself and encrypts it along. If
  the server returns the content of another note for an id, the browser refuses
  it ("could not be decrypted"). Notes from before this check
  get the id at their next change. A malicious server can still restore an older version of the same
  note.
- The browser encrypts attachments with the same key, in the format
  Bitwarden uses for attachments (one byte type 2, IV, MAC, ciphertext); the
  file name is a separate EncString. The server only knows the size.
- Bitwarden apps do not see the notes; they are not vault items.
- Deleting the vault (My vault) also deletes all notes and attachments.

## What you can do

| Feature | How |
| --- | --- |
| Links | `[[Title]]`, `[[Folder/Title]]`, `[[Title#Heading]]`, `[[Title\|own text]]`. A link to a note that does not exist yet creates it on a click. `[[` in the editor gives suggestions. |
| Embedded note | `![[Title]]` or `![[Title#Heading]]` (two levels deep) |
| Block reference | Put ` ^id` after a paragraph or list item (or `^id` on its own line after a table or quote), as in Obsidian. `[[Title#^id]]` jumps to it, `![[Title#^id]]` embeds only that block. You do not see the ID itself in the view. |
| Attachments | Paste (Ctrl+V) or drop an image or file into the editor, or use "Attachment" in the toolbar. That puts `![[name.png]]` in the text. Images are shown, other files become a 📎 link that decrypts and downloads. `![[photo.png\|300]]` sets the width, `![](photo.png)` works too. The "Attachments" tab on the left shows everything with usage and storage; *Clean up…* shows what no note uses ([Cleaning up attachments](#cleaning-up-attachments)). |
| Canvas | Menu ⋯ → "New canvas": an infinite board with text cards (Markdown), notes, attachments, web links and groups. Double-click creates a card, drag from a dot on the edge to connect (double-click an arrow for a label), colours, Ctrl+Z, Ctrl+scroll zooms. The format is Obsidian's JSON Canvas: importing and exporting `.canvas` files just works. Notes on a canvas get the canvas as a backlink. |
| Catalogue app | `[[app:Grafana]]` links to the app in the Vault-X catalogue |
| Backlinks | On the right: who links to this note, with the surrounding line, and unlinked mentions with "Create link" |
| Renaming | Changing a title updates `[[links]]` in other notes automatically |
| Tags | `#tag`, nested tags `#infra/proxmox`, or `tags: [a, b]` in the properties. Click a tag to search. |
| Properties | YAML frontmatter between `---` lines, with a field per property (see [Properties](#properties)); `aliases` counts for links |
| Formatting | GitHub Markdown (tables, ~~strikethrough~~, tasks), `==highlight==`, `%%comment%%`, callouts `> [!note]`, `> [!warning]-` (collapsed), footnotes `[^1]`, maths `$E=mc^2$` and `$$…$$` (KaTeX, as MathML), Mermaid diagrams in a ` ```mermaid ` block, code colours with a copy button. Inline footnotes `text^[explanation]`. A single line break stays a line break, as in Obsidian. |
| Tasks | `- [ ] task`; you can tick it off in the reading view. Dates, priority and recurrence like the Obsidian plugin Tasks, see [Tasks](#tasks). States `[/]` (in progress) and `[-]` (cancelled) are shown; ticking off only works for `[ ]` and `[x]`. |
| Secret | `\|\|pin code\|\|` stays blurred until you click it (handy when sharing your screen) |
| Search | Top left: words, `"exact phrase"`, `#tag`, `map:Runbooks` (folder), `-exclude` |
| Quick switcher | Ctrl+O or Ctrl+K: open or create a note. Without a search term the recently opened notes come first (per device, newest first, not the open note: Ctrl+O and Enter jumps back to the previous one), then the rest. The browser only keeps the ids of the last 30 for this, never titles or content. Arrow keys choose, Enter opens; a screen reader reads out the chosen note (combobox with list). |
| Command palette | Ctrl+P (or ⋯ > *Command palette*), like Obsidian's core plugin *Command palette*: all actions in one list, searchable by name (all words count, in any order). New note, canvas or board, Today, switch view, bookmark, history, publish, find and replace, insert a template, copy link, import, export, lock, ... Only what is possible now is listed. Recently used commands come first; the browser only keeps their ids for this (such as `note:new`), never titles. |
| Find and replace | In the editor Ctrl+F (find) or Ctrl+H (replace), as in Obsidian. All hits are highlighted, the current one in another colour; Enter and Shift+Enter (or F3) jump forward and back, Escape closes and puts the cursor on the hit. **Aa** matches case, **W** whole words only, **.\*** makes it a regular expression (JavaScript, with `$1` and `$<name>` in the replacement). *Replace* does the current hit, *Replace all* (or Ctrl+Enter) everything at once. *Undo* in the panel reverts the last replacement as long as you changed nothing else (Ctrl+Z in the editor does not know it). |
| Selection to new note | Select text in the editor and choose *Selection to new note* in the command palette, like *Note composer* in Obsidian: Vault-X suggests the first heading (or line) as title, creates the note in the same folder and puts `[[Title]]` in place of the selection. |
| Random note | ⋯ > *Open random note* or in the command palette, like the core plugin *Random note*: never the note that is open. |
| Graph | All notes and links, optionally tags and non-existent notes, or only around the current note. On the right also a local graph. |
| Daily note | "Today" opens or creates today's note, like *Daily notes* in Obsidian: folder, format and template of your choice. "Calendar" shows a month with a dot on every day with a daily note, like the plugin *Calendar* (plugin `dagnotitie`, see [Daily note](#daily-note)) |
| Templates | Notes in the `Sjablonen` (templates) folder; insert through the toolbar. `{{title}}`, `{{date}}`, `{{time}}` are filled in. |
| Bookmarks | ☆ next to the title |
| Folders | Path at the top of the note, or drag a note onto a folder in the tree |
| Versions | "History": Vault-X keeps a version when you change a note again after at least 10 minutes (max. 50 per note), also encrypted. Per version: *Changes in this version* (compared with the previous one), *Difference with now*, *Compare with…* (any two versions, always from old to new, also a different title) and *Full text*; then *Restore this version*. Your browser computes the difference; the server only sees encrypted text |
| Trash | Deleting moves to the trash (menu ⋯), restore or delete permanently |
| Import | Menu ⋯: single `.md` files or a whole Obsidian vault (folder). Other files (images, PDFs) become attachments with their path as name; `.obsidian` and hidden folders are skipped. |
| Export | Menu ⋯: zip with one `.md` file per note in the folder structure, plus the attachments. **Not encrypted.** The audit log gets `vault.note.export` with only the counts. |
| Shortcuts | Ctrl+P command palette, Ctrl+O quick switcher, Ctrl+F find and Ctrl+H replace in the note, Ctrl+S save, Ctrl+E read/edit, Ctrl+B/I bold/italic, Tab/Shift+Tab indent, Enter continues lists |

The editor saves automatically (after a second of silence). If you change the same note
in two tabs, you get to choose which version stays.

External images are not loaded: Vault-X's Content-Security-Policy
does not allow it, so a note leaks nothing outside. Your own attachments do load.
Mermaid is only loaded when a note contains a diagram and draws it as an
image (an SVG in an `<img>` cannot run scripts or load anything).

By default attachments may be 25 MB per file and 1 GB together per user
(`VAULTX_VAULT_NOTE_FILE_MAX_MB`, `VAULTX_VAULT_NOTE_STORAGE_MB`). They are stored
encrypted in PostgreSQL. The bundled nginx configuration allows uploads up to 30 MB for
`/api/v1/me/notes` (the rest of the API stays at 1 MB);
if you raise the limit, also change `client_max_body_size` there. If you update an
existing installation, use `deploy/debian/update.sh` (see
[debian-ct.md](debian-ct.md#updating)): it also copies the new nginx configuration,
otherwise large notes and attachments get a 413.

## Tasks

Like the Obsidian plugin **Tasks**: tasks stay plain Markdown lines in your notes
(so they are readable in an export or in Obsidian itself too), with the Tasks symbols:

```markdown
- [ ] Test the backup ⏫ 🔁 every month 🛫 2026-12-01 ⏳ 2026-12-03 📅 2026-12-05 #homelab
- [x] Renew the certificate ✅ 2026-11-30
```

| Symbol | Meaning |
| --- | --- |
| `📅` | due |
| `⏳` | scheduled |
| `🛫` | start (until then the task is under "Later") |
| `✅` | done on (Vault-X sets it when ticking off) |
| `🔺 ⏫ 🔼 🔽 ⏬` | priority highest, high, medium, low, lowest |
| `🔁` | recurrence: `every day`, `every 2 weeks`, `every month`, `every year`, `every weekday`, with `when done` to count from the completion date. Dutch works too: `elke week`, `elke 3 dagen`, `elke maand na afronden`. |

- **Overview:** the *Tasks* button on the left shows all open tasks from all notes: overdue, today,
  next 7 days, later, without a date and what you ticked off in the last week. Filter on text,
  `#tag` or note. *Add* puts a task at the bottom of the note `Taken` (tasks), which is created if
  it does not exist.
- **Ticking off** (in the overview, in the reading view or in a query block) writes into the note
  itself: `[x]` and `✅` with the date. A recurring task gets a new line above it with the
  next dates, just as in Tasks.
- **Query block:** a ` ```tasks ` block in a note shows tasks from all notes. Every line
  is a filter (all of them must match):

  ```tasks
  not done
  due before next week
  tag includes #homelab
  sort by priority
  group by folder
  limit 20
  ```

  Filters: `not done`, `done`, `due|scheduled|starts|happens|done|created [before|after|on|on or before|on or after] <date>`
  (date: `today`, `tomorrow`, `yesterday`, `next week`, `in 3 days`, `2026-12-05`, also in
  Dutch), `has/no due date`, `is recurring`, `priority is [above|below|not] high`,
  `tag|path|folder|filename|description includes|does not include <text>`. Further
  `sort by due|scheduled|start|done|priority|path|description|status|happens [reverse]`,
  `group by due|scheduled|start|happens|priority|path|folder|filename|tags` and `limit N`.
  `hide …`/`show …` are ignored; an unknown line is shown in red above the result. No
  `AND`/`OR` combinations.

Everything happens in the browser: the server only sees the tasks encrypted too.

## Dataview-lite

With the *Dataview-lite* plugin (*Settings > Plugins*, on by default) Vault-X shows
Obsidian's ```` ```dataview ```` blocks, read-only:

```
TABLE status AS "State", priority
FROM "Infra" and -#archive
WHERE status != "done" and contains(file.tags, "#server")
SORT priority DESC
LIMIT 20
```

- `LIST [field]` or `TABLE [WITHOUT ID] field [AS "name"], …`
- `FROM`: `#tag` (also nested tags), `"folder"`, `[[note]]` (notes that link to it),
  combined with `and`/`or`, with `-` or `!` in front to exclude
- `WHERE`: `=`, `!=`, `<`, `>`, `<=`, `>=`, `contains(field, "x")`, a field on its own (filled in),
  `!` in front, `and`/`or`, parentheses; values `"text"`, numbers, `true`/`false`, `date(2026-12-06)`
- `SORT field [ASC|DESC], …` and `LIMIT n`
- fields: the properties (frontmatter) and `file.name`, `file.folder`, `file.path`,
  `file.ctime`, `file.mtime`, `file.cday`, `file.mday`, `file.tags`, and inline fields as in
  Dataview: `key:: value` on its own line (also in a list or bold) or `[key:: value]`
  in a sentence; if a field occurs more than once, it is a list
- the open note counts as you see it now: fields, inline fields and tags from the draft, even if
  you have not saved yet (like Obsidian). Links from the draft only count after saving
  (`FROM [[note]]`)

`TASK` shows the tasks of the chosen notes, grouped per note. A checkbox in the result
ticks off the task in the note where it is, just as in a ```` ```tasks ```` block (with ✅ and the
date; a recurring task gets a new line). Vault-X remembers per checkbox the line and the text
of that line: if the task has moved in the meantime (lines added or removed, also unsaved in the open
note), it ticks off that line; if the task itself changed, it ticks off nothing and says so.
That also works in an embedded note (`![[…]]`) or a canvas card. In `WHERE` and `SORT` the task fields
`completed`, `checked`, `status` (`" "`, `x`, `/`, `-`), `text`, `due`, `scheduled`, `start`,
`completion`, `created`, `priority` and `tags` apply; other fields come from the note. For example
`TASK FROM #work WHERE !completed SORT due`. DataviewJS is not supported.
If the plugin is off, you see the block's source, as in Obsidian without Dataview.

## Obsidian Bases

With the *Obsidian Bases* plugin (*Settings > Plugins*, on by default) Vault-X shows
[Bases](https://help.obsidian.md/bases) from Obsidian as a table, read-only:

- a ```` ```base ```` block in a note (the same YAML as a `.base` file)
- an embedded `.base` file: `![[Books.base]]`, or one view with `![[Books.base#Read]]`.
  A `.base` from Obsidian arrives through Vault-X Sync or the import as an **attachment** (not a note);
  the browser only decrypts it when a note embeds it. The Bases engine itself also only loads then.

```yaml
filters:
  and:
    - file.hasTag("book")
    - 'status != "read"'
formulas:
  price: 'if(price, price.toFixed(2) + " euro")'
properties:
  formula.price:
    displayName: Price
views:
  - type: table
    name: To read
    order: [file.name, author, formula.price]
    sort:
      - property: rating
        direction: DESC
    groupBy:
      property: genre
    summaries:
      formula.price: Sum
    limit: 50
```

What works:

- `filters` for the whole base and per view, with `and`, `or` and `not` (also nested) and
  expressions with `==` `!=` `>` `<` `>=` `<=` `&&` `||` `!` `+` `-` `*` `/` `%` and parentheses
- properties such as `status` or `note.status`, `file.name`, `file.basename`, `file.path`,
  `file.folder`, `file.ext`, `file.size`, `file.ctime`, `file.mtime`, `file.tags`, `file.links`,
  `file.embeds`, `file.backlinks`, `file.properties`, `formula.name` and `this` (the note in which the
  base is). Text like `"[[Note]]"` is a link and `2026-12-08` a date, as in Obsidian
- functions `if`, `date`, `now`, `today`, `number`, `list`, `link`, `file`, `max`, `min`, `duration`,
  and methods such as `file.hasTag()` (also nested tags), `file.inFolder()`, `file.hasLink()`,
  `file.hasProperty()`, `.contains()`, `.startsWith()`, `.lower()`, `.replace()`, `.split()`,
  `.join()`, `.filter()`, `.map()`, `.reduce()`, `.sort()`, `.unique()`, `.toFixed()`, `.round()`,
  `.format("D MMMM YYYY")` and `.relative()` for dates; date minus date gives milliseconds and
  date plus `"1 week"` (or `"3d"`, `"1M"`, `"1y"`) a new date
- per view `order` (columns), `sort` (several columns, empty values last), `groupBy`,
  `groupOrder`, `limit` and the fixed summaries (`Sum`, `Average`, `Min`, `Max`, `Range`,
  `Median`, `Stddev`, `Earliest`, `Latest`, `Checked`, `Unchecked`, `Empty`, `Filled`, `Unique`)
- `displayName` from `properties` as column name; the name column links to the note
- the open note counts as you see it now (properties and tags from the draft), just as with
  Dataview-lite

What Vault-X does differently: a view as cards, list or map is shown as a table; custom
summaries (`summaries` at the top), `html()`, `image()`, `icon()`, regular expressions and
unknown functions do not count. That is always stated below the table, with the reason; the rest of the base
just works. Rows are your notes and canvases, not attachments. You edit a base in Obsidian (or
as text in the block); Vault-X writes nothing back. If the plugin is off, you see the block's source and
a link to the attachment, as in Obsidian without Bases.

## Obsidian Kanban

With the *Obsidian Kanban* plugin (*Settings > Plugins*, on by default) Vault-X shows a board of
Obsidian's [Kanban plugin](https://github.com/mgmeyers/obsidian-kanban) as a board. Such a note
has `kanban-plugin: board` (or `basic`) in its properties; the columns are headings and the cards
the list under each heading. You create a new board with ⋯ > *New Kanban board*.

```markdown
---

kanban-plugin: board

---

## To do

- [ ] Test the backup
- [ ] Renew the certificate @{2026-12-24}
	with a second line on the same card


## Done

**Complete**
- [x] Cleaned up NPM
```

What works:

- At the top you choose *Board*, *Edit*, *Side by side* or *Read*. A board opens as a board; if you choose
  another view, it stays for that note until you choose *Board* again.
- Drag cards, between columns and within a column (mouse or pen). With the keyboard the
  arrow keys choose a card, Alt+arrows move it, Enter edits the text and space ticks it off. Through ⋯
  on a card: edit, up or down, to another column, archive, show in the Markdown and
  delete. On a phone or tablet you move cards through ⋯ (dragging with a finger scrolls).
- A column with `**Complete**` under the heading ticks off the cards that come in; a card that leaves such a
  column is open again. That is how the plugin does it too. The checkbox on a card is always there, even
  when *Show checkboxes* is off in Obsidian.
- `In progress (3)` is a column of at most three cards: the maximum is shown next to the count and turns
  red when there are more cards in it.
- New cards go at the bottom, or at the top if the board is set up that way
  (`new-card-insertion-method`). Shift+Enter gives a card several lines.
- Archiving puts the card under `***` and `## Archive`, like the plugin (the section is created if it is
  not there yet), with the date if `archive-with-date` is on. At the bottom of the board you expand the
  archive.
- On a card links, tags, attachments, secrets and tasks work as in a note; `@{2026-12-24}`
  and `@@{09:30}` show as 📅 and 🕓. Cards are regular tasks, so they also show up in *Tasks*.
- **Columns** are managed in a column's header (⋯) and with *+ Add column* on the right, as in the
  plugin: add (with a name and optionally a maximum), rename and change the maximum (also with
  a double-click on the name), move left or right, *Tick off cards here* (`**Complete**` on or off;
  cards already there stay as they are) and delete (with the cards in it; if the column has
  cards, Vault-X asks first, and the note's *History* keeps them). A column cannot be
  called `Archive`: that is the archive's name. Whether a column is collapsed in Obsidian
  (`list-collapse` in the settings) moves along with the column.
- `lane-width` and `hide-card-count` from the board's settings count.

Vault-X only changes the lines of the card you move or change (ticking off is one character), or
of the column you add, rename, move or delete. The rest of the file stays byte
for byte the same; `%% kanban:settings` only if `list-collapse` has to change, and then Vault-X writes the
JSON on one line like the plugin. Obsidian opens the board as it was, and through Vault-X Sync the
change just goes along.

Not in Vault-X yet (do it in Obsidian or in the Markdown): dragging columns with the mouse (moving
left or right through ⋯ does work), the plugin's table and list view (Vault-X always shows the board), searching on the
board, picking a date and changing the board's settings. If the plugin is off, you see the
Markdown, as in Obsidian without Kanban.

## Obsidian Excalidraw

With the *Obsidian Excalidraw* plugin (*Settings > Plugins*, on by default) Vault-X shows the
drawings of Obsidian's [Excalidraw plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin),
**read-only**. Drawing and changing happens in Obsidian; the drawing comes along through Vault-X Sync.

- **Opening a drawing.** `Sketch.excalidraw.md` is called *Sketch.excalidraw* in Vault-X and shows the
  drawing, with the text you wrote above the drawing yourself below it. The plugin's data
  (*Excalidraw Data*, *Text Elements*, the compressed scene) is not in the view and not in
  *Contents*; *Edit* shows the file as it is.
- **Embedded.** `![[Sketch.excalidraw]]` in a note (with `|300` for the width) and a drawing
  on a canvas show the drawing, with a link to the note. The older format, a file
  `Sketch.excalidraw` with only JSON, comes along through Vault-X Sync as an attachment and works too.
- **The real drawing.** If you turn on **Auto-export SVG** (or *PNG*) in Obsidian Excalidraw under *Embedding Excalidraw into your Notes and
  Exporting* > *Auto-export Settings*, the plugin keeps an image
  next to every drawing: `Sketch.excalidraw.svg` (or `.png`, `.light.svg`, `.dark.svg`)
  next to `Sketch.excalidraw.md`, and `Sketch.svg` next to an older `Sketch.excalidraw`. That image
  comes along through Vault-X Sync and Vault-X shows it, with the hand-drawn font and all.
  It also works per drawing, with `excalidraw-autoexport: svg` in the properties.
- **Without an export** Vault-X draws a simple version itself: rectangles, ellipses, diamonds, lines,
  arrows with their points, freehand lines, text, frames, hatching, rotation and transparency, and
  images from *Embedded Files* (attachments in your notes). Crisp instead of hand-drawn, with
  your device's font. What it does not show (embedded web pages, images that are not in
  your notes, unknown elements) is listed below the drawing. Under *Text in the drawing*
  are all texts, also for a screen reader.

The drawing is drawn in your browser and shown as an image: whatever is in it, no
code runs and nothing loads from outside. The drawing module only loads when a note shows a drawing. If
the plugin is off, you see the Markdown, as in Obsidian without Excalidraw.

## Daily note

Plugin `dagnotitie` (on). **Today** opens today's note or creates it, like Obsidian's
core plugin *Daily notes*. Set it up through menu ⋯ > **Set up daily note…**:

| Setting | Meaning |
|---|---|
| Folder | Where new daily notes go; empty = the root folder |
| Format | The name, in Obsidian's format (moment.js): `YYYY-MM-DD` (default), `DD-MM-YYYY`, `YYYY/MM/YYYY-MM-DD` (a `/` creates subfolders), `dddd D MMMM YYYY`, `GGGG-[W]WW` (week number); text between `[ ]` stays as is |
| Language | Day and month names in English (like Obsidian by default) or Dutch (Obsidian in Dutch) |
| Template | A note, e.g. `Sjablonen/Dagnotitie`. Filled in like Obsidian: `{{date}}` and `{{title}}` (the name), `{{time}}`, `{{date:dddd D MMMM}}`, `{{date+1d:YYYY-MM-DD}}` (also `-1w`, `+1M`, ...), `{{yesterday}}` and `{{tomorrow}}` |
| Open on start-up | The daily note opens when you open Notes (without another note in the address bar) |

Vault-X keeps these settings in **the same file as Obsidian**, `.obsidian/daily-notes.json`,
encrypted like every attachment (the server only sees a blob). If you turn on *Sync settings and
plugins* in Vault-X Sync (or `vaultx-notes --config`), Obsidian and Vault-X use the same
folder, name and template, and so create the same note. Importing an Obsidian vault (menu ⋯) brings the file along if Vault-X does not have one
yet; exporting puts it in the zip.

Without that file Vault-X does what it always did: `Dagboek/YYYY-MM-DD`, with the template
`Sjablonen/Dagnotitie` if it exists. If the template from the settings does not exist, Vault-X creates
an empty daily note and says so. If the plugin is off, there is no Today button and no calendar.

### Calendar

**Calendar** (next to Today) shows a month above the search bar, like Obsidian's community plugin *Calendar*:
a dot on every day with a daily note, today in colour and the day that is open
highlighted. Which note belongs to a day, Vault-X works out with the same folder and the same format as
Today, so daily notes created by Obsidian or Vault-X Sync also get a dot.

- A day with a daily note opens it at once.
- A day without one first asks *Create?* (as Calendar does by default) and then creates it with the template
  of Today: `{{date}}`, `{{title}}`, `{{yesterday}}` and `{{tomorrow}}` belong to that day, `{{time}}`
  is the current time.
- With the keyboard like a date picker: arrow keys per day and per week, Home and End to the start and
  end of the week, Page Up and Page Down a month back or forward, Enter opens, Escape cancels the question.
  A screen reader reads out the full date for every day and whether there is a daily note.
- The week starts on Monday. Your browser remembers whether the calendar is open (like the view).

## Properties

Plugin `eigenschappen` (on), like *Properties* in Obsidian. Above the view (*Side by side* and
*Read*) there is a field per property from the frontmatter, by its type:

| Type | Field | In the frontmatter |
|---|---|---|
| Text | text field (text area for text over several lines) | `source: https://example.com` |
| List, tags, aliases | a label per value; Enter or a comma adds, × removes (a `#` before a tag is dropped) | `tags:` with `  - homelab` per line |
| Number | number field | `price: 79.5` |
| Checkbox | checkbox | `done: true` |
| Date, date and time | date picker | `date: 2026-12-13`, `scheduled: 2026-12-14T09:30` |

The type comes from **`.obsidian/types.json`**, the file in which Obsidian keeps the types of your vault
(`tags`, `aliases` and `cssclasses` Obsidian knows itself). If a property is not in it, Vault-X derives
the type from the value, like Obsidian. If a value does not fit its type (e.g. text for a number) or
it is nested (a property with properties below it), the field shows that and you change it in the
text.

**Add property** asks for a name (with the names from your other notes as suggestions) and a type;
a name with a type in `types.json` gets that type. A new number, a new date or date and time
without a value Vault-X puts in `types.json`, because otherwise Obsidian would read it as text (what is already in it
stays). **×** removes a property; if it is the last one, the whole frontmatter goes.

Every change rewrites **only the lines of that property**: the other properties, comments
(`#`), the order, Windows line endings and everything below the frontmatter stay as they were. Values
get quotes if YAML would otherwise read them as something else (`"42"`, `"true"`, `"a: b"`). If the
frontmatter is not valid YAML, Vault-X says where it goes wrong and you edit it in the text. Editing in
the text itself always stays possible; the fields follow. If you turn on *Sync settings and plugins*
in Vault-X Sync, Obsidian and Vault-X share `types.json`; importing and exporting bring it along.
If the plugin is off, Vault-X only shows the properties.

## Cleaning up attachments

*Attachments* (left) > **Clean up…** shows the attachments no note mentions, to tick them
and delete them in one go. Like the plugins *Clear Unused Images* and *Find orphaned files* in
Obsidian, but more careful: better to leave one attachment too many than to suggest one too many.

- **Used** counts every mention of the file name in a note: `![[photo.png]]`,
  `[[diagram.pdf|...]]`, `[text](folder/photo%20sea.jpg)`, `<img src="photo.png">`, an
  `obsidian://open?...file=...` link, the frontmatter (`banner: photo.png`, `cover: "[[photo.png]]"`), an inline
  field (`photo:: photo.png`), a Canvas (card with a file, background of a group) and the
  *Embedded Files* of a drawing. Notes in the trash count too: restoring a note
  then breaks nothing. The same file in two folders counts together (Obsidian itself picks which one a link
  means).
- The **export of a drawing** (Obsidian Excalidraw's auto-export: `X.excalidraw.svg`, `.png`,
  `.dark.svg`, … and `X.svg` next to an older drawing `X.excalidraw`) stays as long as the drawing exists.
- Only **images, audio, video, PDFs, documents** (Word, Excel, PowerPoint, OpenDocument, RTF)
  **and archives** can go. Other files (`.base`, `.css`, `.json`, scripts, text) and everything in a
  hidden folder (`.obsidian/`, `.trash/`) are never listed: Obsidian or a plugin sometimes uses those
  without a link.
- Images, audio and video are **ticked** (usually pasted into a note); a PDF,
  document or archive you sometimes keep separately in your vault, so you tick those yourself.
- **Delete…** asks once for everything (with the count and the size) and then deletes them one
  by one, like *Delete* on an attachment: permanently, with an audit log row per attachment.
  With Vault-X Sync they go to the trash in Obsidian.
- If a note **could not be decrypted**, *Clean up…* is not possible: then it is not certain what is
  unused.
- What it does **not** see: a reference from another attachment (a `.base`, an HTML file) or from
  an older version of a note. So check the list before you delete.
- Everything happens in the browser: the server sees no names, only which attachments must go.

## Publishing

Plugin `notities-publiceren`, **off by default** (on = whoever has a link reads that note without
signing in). Like Obsidian Publish, but with a secret link: **Publish** above a note turns it into
a read-only page, `<public URL>/gepubliceerd#<token>`.

- **What goes on the page**: what you see in *Read*, made by your browser: the formatted text,
  images (large photos scaled down), Mermaid diagrams, maths, Dataview and Bases tables.
  A note you embed with `![[…]]` comes along; the dialog says so beforehand, with a preview.
- **What does not go on it**: links to other notes and tags become plain text, attachments that are not
  images (only their name stays), `||secret||` parts (*[hidden]*), properties,
  `%%comments%%` and ids. The page never shows images from another site. At most 781 kB per
  page: what does not fit, the browser leaves out (largest image first).
- **What the server sees**: only that readable version (title and HTML). The note itself, its versions and
  attachments stay end-to-end encrypted. The public page sanitises the HTML again (DOMPurify) and
  loads nothing from elsewhere.
- **The link** is shown once: Vault-X only keeps a hash. Lost it? *New link* (the old one then stops
  working). Every link expires (a day to a year); **Update** puts the current version on the
  page, with the same link and a new expiry date. **Stop publishing** removes the page.
- **Overview**: ⋯ > *Published notes* shows everything you published, with how often it was
  opened. A note in the trash is not visible (restoring makes it visible again); deleting it permanently
  removes the page too, as does turning the plugin off (the publications are then kept).
- Search engines do not index the page (`noindex`, also in the API). The audit log never gets the title,
  the text or the link: only which note, how long and how big.

## Obsidian

If you want to edit your notes in Obsidian itself, with all your community plugins, use the
Obsidian plugin Vault-X Sync: see [obsidian.md](obsidian.md).

## Not yet

- Sharing notes with a team or organisation (needs organisation keys, see
  "Shared vaults")
- Notes in the Bitwarden apps (offline on your phone works through Obsidian and Vault-X Sync)

## API

Everything under `/api/v1/me/notes`, with the Vault-X session (cookie + CSRF header):

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/me/notes` | all notes (encrypted), also in the trash; with `ETag` (send it in `If-None-Match`: 304 if nothing changed) |
| GET | `/api/v1/me/notes/changes?since=<cursor>` | only what changed since the previous request, plus the ids of what is permanently gone (`{cursor, full, notes, deleted}`); without `since` or after more than 90 days the full list with `full: true`. A note can come along twice: compare the revision |
| POST | `/api/v1/me/notes` | `{content}` |
| POST | `/api/v1/me/notes/import` | `{notes: [{content}]}`, max. 200 at a time |
| PUT | `/api/v1/me/notes/{id}` | `{content, base_revision}`; 409 with `current` if someone else saved in the meantime |
| POST | `/api/v1/me/notes/{id}/trash` and `/restore` | trash |
| DELETE | `/api/v1/me/notes/{id}` | permanently |
| GET | `/api/v1/me/notes/{id}/versions` | earlier versions (encrypted) |
| GET | `/api/v1/me/notes/files` | attachments (encrypted names, sizes, storage and limits); with `ETag` and 304 like the list |
| POST | `/api/v1/me/notes/files` | body: the encrypted bytes (`application/octet-stream`), header `X-VaultX-File-Name`: encrypted name |
| GET | `/api/v1/me/notes/files/{id}` | encrypted bytes |
| DELETE | `/api/v1/me/notes/files/{id}` | delete attachment |
| GET | `/api/v1/me/notes/publications` | published notes (plugin `notities-publiceren`) |
| POST | `/api/v1/me/notes/publications` | `{note_id, title, html, days}`: publish; the link is only in this answer |
| PUT | `/api/v1/me/notes/publications/{id}` | `{title, html, days}`: update, same link |
| POST | `/api/v1/me/notes/publications/{id}/link` | new link (the old one stops working) |
| DELETE | `/api/v1/me/notes/publications/{id}` | stop publishing |
| POST | `/api/v1/gepubliceerd` | `{token}`, without login: `{title, html, updated_at, expires_at}` |

`content` is an EncString type 2 (`2.<iv>|<ciphertext>|<mac>`) of
`{"v":1,"title","folder","body","pinned"}`, max. 2 MB. Uploading and deleting
attachments is in the audit log (`vault.note.file.upload`, `vault.note.file.delete`).

## Testing

`e2e/notes_e2e.py` goes through everything in Chromium and then checks in
PostgreSQL that no note or version contains plain text. See
[e2e/README.md](../e2e/README.md).
