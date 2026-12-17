# BMI Annotation Tool

A self-hosted, collaborative text annotation app in the style of Label Studio,
built with Next.js and SQLite. An admin uploads a data file, defines the
labeling interface in XML and assigns accounts to it. Each annotator works on a
private copy, and the admin reviews disagreements and exports the results.

- **Label Studio-compatible.** The same XML configs, and JSON exports that
  import back into Label Studio or this tool.
- **Spans, relations and questions.** Named entities, relation extraction,
  classification, ratings and free text, per document or per span.
- **Private by default.** Annotators never see each other's work.
- **Several projects.** Each account is on one project at a time, and moving
  between projects never deletes work.
- **Reviewer Mode.** Compare two annotators side by side, adjudicate conflicts
  and export the ground truth.
- **One process, one file.** A Node server and a single SQLite database, with
  no external services.

## Contents

- [Quick start](#quick-start)
- [Workflow](#workflow)
- [Projects](#projects)
- [Labeling configuration](#labeling-configuration)
- [Import and export](#import-and-export)
- [Reviewer Mode](#reviewer-mode)
- [Accounts](#accounts)
- [Deployment](#deployment)
- [How it works](#how-it-works)

## Quick start

Requires Node 20 or newer.

```bash
npm install
node scripts/seed_db.mjs --email you@example.com --password 'secret' --role admin
npm run dev
```

Open <http://localhost:9002> and sign in with the account you just seeded.
[`demo/`](demo/README.md) has synthetic clinical notes and a keyword list to
try it with.

## Workflow

1. **Sign in** as an admin.
2. **Create accounts** for the annotators in **Access Settings** (account
   menu).
3. **Define the interface** in **Labeling Setup**: write the XML or start from
   a template.
4. **Upload a project**: a `.csv`, `.xlsx` or Label Studio `.json` file. Pick
   the text column, then tick the accounts that should work on it.
5. **Annotators sign in** and land on their project. Every change saves
   automatically, and they have no admin controls.
6. **Review** disagreements in Reviewer Mode.
7. **Export** the annotators you want as JSON or CSV.

## Projects

Uploading another file adds a project and leaves the existing ones in place.
The upload dialog asks which accounts move to the new project, and the rest
stay where they are.

The top bar reads left to right as project, mode, actions, account:

| Control | What it does |
|---|---|
| **Project menu** (admin only) | Names the open project and lists every project with its case and account counts. Picking one opens it. Also holds **Upload new project…** and **Manage projects…**, which opens or deletes a project. |
| **Annotate \| Review** | Switches between your own annotating and Reviewer Mode. |
| **Labeling Setup** | Edits the open project's XML config. |
| **Export** | Downloads the open project's annotations. |
| **Account menu** | **Access Settings**, change password, log out. |

- **Moving accounts.** Access Settings has a project picker per account, so an
  annotator can be moved to any existing project without a new upload.
  Annotators see one project, the one an admin put them on.
- **Nothing is lost on a move.** Annotations are stored per case and per
  account, so moving back to a project brings the earlier work back.
- **Deleting a project** leaves its accounts on no project until they are
  reassigned.
- **Saving a config that is in use.** When other accounts are on the project
  or it already has saved answers, Labeling Setup asks first, with the project
  name and the counts. The server refuses the change without that
  confirmation.
- **Admins see their own projects.** That is the ones they uploaded, plus any
  another admin put them on. The server enforces this on every project route,
  so another admin's file names, cases and annotations never reach the
  browser. In account lists those show as "Another admin's project". New
  admin accounts start on no project, and projects from before uploaders were
  recorded stay visible to every admin.

## Labeling configuration

The interface is defined by a Label Studio-style XML config. Admins edit it in
**Labeling Setup**, which has an editor, templates, a live preview and
validation. Save is disabled while the config is invalid.

```xml
<View>
  <Text name="text" value="$text" />
  <Labels name="entities" toName="text">
    <Label value="Person" />
    <Label value="Organization" />
    <Label value="Location" />
  </Labels>
  <Header value="Mentions pain" hint="Yes if the note reports current pain." />
  <Choices name="pain" toName="text" choice="single" required="true">
    <Choice value="Yes" hotkey="y" />
    <Choice value="No" hotkey="n" />
  </Choices>
</View>
```

| Tag | Purpose |
|---|---|
| `<Text value="$field">` | The text to annotate, read from a column of the uploaded file. |
| `<Labels>` | Span labels for highlighting text. |
| `<Relations>` | Typed links between two spans. |
| `<Choices>` | A single- or multiple-choice question. |
| `<Rating>` | A rating scale. |
| `<TextArea>` | Free text. |
| `<Header>` | The title of the control that follows it. `hint="..."` adds small print under the title. |
| `<View>` | Groups tags. `style="..."` takes CSS for layout. |

Controls point at a text with `toName`. `perRegion="true"` asks the question
once per span instead of once per document, and `required="true"` makes a case
count as annotated only once that control is answered.

Built-in templates: Classification, Document Questions, Named Entity
Recognition, Relation Extraction, Aspect-Based Sentiment and Summarization.
The default config is in [`src/config/labeling.json`](src/config/labeling.json).

### Question mode

A config with three or more document-level questions (`<Choices>`, `<Rating>`
or `<TextArea>` without `perRegion`) is shown in question mode:

- **Pinned text.** On screens 1280 px and wider the text stays on the left
  with the questions beside it, so the annotator never scrolls away from the
  text. With several `<Text>` tags, the one the questions point to is shown in
  full and the others share the remaining height. A top-level `<View>` that
  holds both a text and a question keeps the config stacked.
- **One row per question**, titled by the `<Header>` right before it.
- **Keyboard.** A `<Choice hotkey="y">` picks that choice, `←` and `→` change
  the case, and `Enter` goes to the next unannotated case. Keys are ignored
  while typing in a field or with a dialog open.

### Text display

- `<Text dialogue="true">` marks a conversation. Each line that opens with
  `Name:` is a turn, with a gap above it and the name in that speaker's
  colour. `**words**` show in bold.
- `<View style="...">` lays out what is inside it. For example,
  `display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: 0.75rem`
  puts several `<Text>`s side by side.
- `<Text style="...">` styles that text's box, e.g.
  `padding: 0.5rem 0.75rem; min-height: 0` for a tighter one.

## Import and export

**Import** takes `.csv`, `.xlsx` or a Label Studio `.json` export. Annotations
already in the file are stripped.

- The admin picks the column that holds the text to annotate. It is mirrored
  into `$text`, which the config references, and `text` / `raw_text` columns
  are preselected.
- Cases take their IDs from a column of the file, or are numbered
  automatically.
- Every parsed row becomes a case, including one with a blank text cell, so
  case numbers stay aligned with the source file.
- An optional keyword file, one term per line, is highlighted in every text
  for every annotator.

**Export** lets the admin tick which accounts to include, add the adjudicated
ground truth, and leave out the text column.

| Format | Contents |
|---|---|
| JSON | Label Studio format. One object per case, with one `annotations` entry per annotator tagged `completed_by`. |
| CSV | One row per case and annotator. |

JSON exports round-trip back through import.

## Reviewer Mode

**Review** in the top bar compares two annotators on a project.

- Spans are coloured by annotator, with overlaps in a third colour, and each
  question is marked Conflict or Agreed.
- The reviewer accepts one annotator's answer, accepts all of one annotator's
  answers, clears them, or answers the question directly.
- Blind adjudication hides who gave which answer. It is on by default and
  saved per project.
- Agreement is the share of matching cases among those at least two people
  annotated.

## Accounts

There are two roles, `annotator` (the default) and `admin`. There is no public
sign-up: admins create every account, and everyone signs in by email.

Create the first admin with the seed script:

```bash
node scripts/seed_db.mjs --email you@example.com --password 'secret' --role admin
```

The script also imports accounts from `src/config/accounts.json`, keeping
their PBKDF2 hashes. After that, admins add accounts in **Access Settings**.

## Deployment

The app is a long-lived Node process (`next start`) and cannot be served as
static files.

```bash
npm install
npm run build
node scripts/seed_db.mjs --email you@example.com --password 'secret' --role admin
npm run start
```

Put a reverse proxy such as nginx in front for TLS and a public URL. Run only
**one** server process per database: SQLite's file locking is unreliable on
network filesystems, and a second process risks corrupting annotations.

| Variable | Purpose |
|---|---|
| `DATA_DIR` | Directory of the SQLite database. Defaults to `./data`. |
| `BASE_PATH` | Path prefix when served under a subpath. Set at **build time**. |
| `NODE_ENV=production` | Turns on `Secure` session cookies. |
| `INSECURE_COOKIES=true` | Turns `Secure` cookies back off for plain HTTP. Leave unset when a proxy terminates TLS. |

### Serving under a subpath

When the proxy serves the app under a prefix such as
`https://example.org/myapp/`, set `BASE_PATH` before building. It is baked
into the build and also read at runtime to scope the session cookie.

```bash
export DATA_DIR=/srv/annotation-tool/data
export BASE_PATH=/myapp
export NODE_ENV=production

npm run build
npm run start -- -H 0.0.0.0 -p 3000
```

The proxy forwards `/myapp/` to the Node server without stripping the prefix:

```nginx
location /myapp/ {
    proxy_pass http://127.0.0.1:3000;   # no trailing slash
}
```

Leave `BASE_PATH` unset to serve at the domain root.

### Bozkurt Lab production (llm1)

The lab's instance runs on llm1 behind nginx at `/bmilabelapp/bozlabtool`. To
ship a change, push it to `main`, then on llm1 run:

```bash
cd /labs/bozkurtlab/annotation-tool/NER_annotation_tool
bash scripts/deploy_llm1.sh           # pull main, build, restart, verify
bash scripts/deploy_llm1.sh --check   # verify only
```

From a laptop, reach llm1 through the login node:
`ssh -t <user>@oddjobs.bmi.emory.edu ssh llm1`.

| | |
|---|---|
| Service | systemd user unit `annotation-tool`. Restart it with `systemctl --user restart annotation-tool`. |
| Listens on | `127.0.0.1:8001`, reached only through nginx |
| Code | `/labs/bozkurtlab/annotation-tool/NER_annotation_tool` on `main` |
| Data | `/labs/bozkurtlab/annotation-tool/data` |
| Runtime | nvm Node 20, plus GCC 11 libraries from `/opt/modules/gcc/GCC1140/lib64` |
| Logs | `~/annotation-tool.log` |

Always deploy with the script rather than starting the server by hand. Its
header explains what the service's environment provides.

## How it works

State lives in one SQLite file at `DATA_DIR/annotation.db`, not in the
browser.

| Table | Holds |
|---|---|
| `project`, `tasks` | The uploaded projects and their rows. |
| `users`, `sessions` | Accounts and httpOnly cookie sessions. `users.project_id` is the project an account is on. |
| `annotations` | Each user's results, keyed by `(task, user)`. |

## License

[MIT](LICENSE)
