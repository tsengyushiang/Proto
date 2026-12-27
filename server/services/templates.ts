import { declarationScript, type Declaration } from './params.ts'

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

const document = (title: string, head: string, body: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
${head}  <title>${escape(title)}</title>
</head>
<body>
${body}
</body>
</html>
`

/** A feature page around some body content. The links to styles and scripts are added for it. */
export const page = (title: string, body: string) => document(title, '', body)

export interface Demo {
  description: string
  stateKeys: Record<string, string>
  declaration: Declaration
  /** What pages copy. */
  template: string
  /** What the demo needs next to it, such as the button that opens it. */
  extra: string[]
}

/** The page that shows a component on its own. */
export function demoPage(name: string, { description, stateKeys, declaration, template, extra }: Demo) {
  const head = [
    ...(description ? [`  <meta name="description" content="${escape(description)}">\n`] : []),
    ...Object.entries(stateKeys).map(([state, key]) => `  <meta name="state:${state}" content="${escape(key)}">\n`),
    `  ${declarationScript(declaration)}\n`,
  ].join('')
  const shown = /^<tr\b/i.test(template) ? `<table class="table" data-demo-rows>${template}</table>` : template
  return document(name, head, `  <section data-demo>\n    ${[...extra, shown].join('\n    ')}\n  </section>`)
}

/** Screen templates of create_screen. */
export const builtInTemplates: Record<string, string> = {
  blank: `  <main class="card">
    <h1>Untitled</h1>
  </main>`,
  list: `  <main class="card">
    <h1>Users</h1>
    <button class="button" type="button" data-map-key="add">Add user</button>
    <table class="table">
      <tr><th>Name</th><th>Email</th></tr>
      <tr data-map-item="alex"><td>Alex</td><td>alex@example.com</td></tr>
    </table>
  </main>`,
  form: `  <main class="card">
    <h1>Add user</h1>
    <label class="field">Name <input class="input" type="text" data-map-key="name"></label>
    <label class="field">Email <input class="input" type="email" data-map-key="email"></label>
    <button class="button" type="button" data-map-key="save">Save</button>
    <button class="button button-secondary" type="button" data-map-key="cancel">Cancel</button>
  </main>`,
}

export const defaultTokens = `:root {
  --color-primary: #2563eb;
  --color-on-primary: #ffffff;
  --color-secondary: #e2e8f0;
  --color-background: #f8fafc;
  --color-surface: #ffffff;
  --color-text: #0f172a;
  --color-muted: #64748b;
  --color-border: #cbd5e1;
  --color-success: #16a34a;
  --color-warning: #d97706;
  --color-danger: #dc2626;
  --font-family-body: system-ui, sans-serif;
  --font-family-heading: system-ui, sans-serif;
  --font-family-code: ui-monospace, monospace;
  --font-size-small: 14px;
  --font-size-body: 16px;
  --font-size-title: 28px;
  --font-weight-regular: 400;
  --font-weight-bold: 700;
  --line-height-body: 1.5;
  --space-small: 8px;
  --space-medium: 16px;
  --space-large: 32px;
  --radius-small: 4px;
  --radius-medium: 8px;
  --shadow-card: 0 1px 3px rgba(15, 23, 42, 0.12);
}
`

/** Links follow the token too, instead of the browser's blue. A class on a link still wins. */
export const linkStyles = `a {
  color: var(--color-primary);
}

a:hover {
  text-decoration-thickness: 2px;
}
`

export const defaultBase = `/* A hidden element stays hidden whatever class it has. Scripts show it. */
[hidden] { display: none !important; }

body {
  margin: 0;
  padding: var(--space-large);
  background: var(--color-background);
  color: var(--color-text);
  font-family: var(--font-family-body);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
}

h1 {
  margin: 0 0 var(--space-medium);
  font-family: var(--font-family-heading);
  font-size: var(--font-size-title);
  font-weight: var(--font-weight-bold);
}

${linkStyles}`

/** The rules of built-in components, written like a single style sheet and then split. */
export const defaultStyles = `.card {
  padding: var(--space-large);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}

.button {
  padding: var(--space-small) var(--space-medium);
  border: 0;
  border-radius: var(--radius-medium);
  background: var(--color-primary);
  color: var(--color-on-primary);
  font: inherit;
  cursor: pointer;
}

.button-secondary { background: var(--color-secondary); color: var(--color-text); }
.button-danger { background: var(--color-danger); color: var(--color-on-primary); }
.button:hover { filter: brightness(1.1); }
.button:focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; }
.button:active { filter: brightness(0.9); }
.button:disabled { opacity: 0.5; cursor: default; }
.tab { background: transparent; color: var(--color-muted); }
.tab[aria-selected="true"] { background: var(--color-primary); color: var(--color-on-primary); }

.field { display: block; margin-bottom: var(--space-medium); }
.input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  max-width: 320px;
  padding: var(--space-small);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  font: inherit;
}

.table { width: 100%; margin-top: var(--space-medium); border-collapse: collapse; }
.table th, .table td { padding: var(--space-small); border-bottom: 1px solid var(--color-border); text-align: left; }
`

export const modalStyles = `.modal {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: grid;
  place-items: center;
  padding: var(--space-medium);
  overflow: auto;
  background: rgba(15, 23, 42, 0.5);
}

.modal-box {
  box-sizing: border-box;
  width: 100%;
  max-width: 480px;
  padding: var(--space-large);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}

.modal-actions { display: flex; justify-content: flex-end; gap: var(--space-small); margin-top: var(--space-medium); }
`

/** Opens with data-open="<id of the modal>", closes with data-close, the backdrop or Escape. */
export const modalScript = `(function () {
  var SELECTOR = '[data-component="modal"]'

  document.addEventListener('click', function (event) {
    var opener = event.target.closest('[data-open]')
    if (opener) {
      var modal = document.getElementById(opener.getAttribute('data-open'))
      if (modal) modal.hidden = false
      return
    }
    var box = event.target.closest(SELECTOR)
    if (box && (event.target === box || event.target.closest('[data-close]'))) box.hidden = true
  })

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return
    var open = document.querySelectorAll(SELECTOR + ':not([hidden])')
    if (open.length) open[open.length - 1].hidden = true
  })
})()
`

const option = (options: string[], description: string) => ({ type: 'option' as const, options, description })
const text = (value: string, description: string) => ({ type: 'text' as const, default: value, description })
const flag = (description: string) => ({ type: 'boolean' as const, default: false, description })
const slot = (description: string) => ({ type: 'slot' as const, description })

/** The components a new design system starts with, besides what its styles name. */
export const builtInComponents: Record<string, Omit<Demo, 'stateKeys'> & { stateKeys?: Record<string, string> }> = {
  button: {
    description: 'A button.',
    declaration: {
      params: {
        label: text('Button', 'Its words'),
        kind: { ...option(['primary', 'secondary', 'danger'], 'How much it stands out'), default: 'primary' },
        disabled: flag('It cannot be pressed'),
        opens: text('', 'id of the modal it opens'),
        closes: flag('It closes the modal it is in'),
      },
      events: { click: 'It was pressed' },
    },
    template:
      '<button class="button" type="button" data-map-key="button" data-param-text="label" data-param-class="kind:button-*" data-param-attr="disabled:disabled data-open:opens data-close:closes">Button</button>',
    extra: [],
  },
  tab: {
    description: 'One of a row of tabs.',
    declaration: {
      params: { label: text('Tab', 'Its words'), selected: flag('It is the one shown') },
      events: { select: 'It was chosen' },
    },
    template:
      '<button class="button tab" type="button" aria-selected="false" data-map-key="tab" data-param-text="label" data-param-attr="aria-selected:selected">Tab</button>',
    extra: [],
  },
  field: {
    description: 'A labelled text field.',
    declaration: {
      params: {
        label: text('Name', 'What is asked for'),
        type: { ...option(['text', 'email', 'password', 'number', 'search'], 'What is typed'), default: 'text' },
        value: text('', 'What it holds'),
        placeholder: text('', 'What it shows while empty'),
        disabled: flag('It cannot be typed in'),
      },
      events: { input: 'Its words changed' },
    },
    template:
      '<label class="field"><span data-param-text="label">Name</span> <input class="input" type="text" data-map-key="input" data-param-attr="type:type value:value placeholder:placeholder disabled:disabled"></label>',
    extra: [],
  },
  card: {
    description: 'A panel that groups what belongs together.',
    declaration: { params: { content: slot('What it holds') }, events: {} },
    template: '<section class="card" data-param-slot="content"><p>Content</p></section>',
    extra: [],
  },
  table: {
    description: 'Rows of records.',
    declaration: { params: { rows: slot('The rows, the first of headings') }, events: {} },
    template:
      '<table class="table" data-param-slot="rows"><tr><th>Name</th><th>Email</th></tr><tr data-map-item="alex"><td>Alex</td><td>alex@example.com</td></tr></table>',
    extra: [],
  },
  modal: {
    description: 'A dialog over the page. Every modal uses it.',
    stateKeys: { open: 'open' },
    declaration: {
      params: {
        title: text('Title', 'Its heading'),
        body: slot('What it says'),
        actions: slot('Its buttons; one closes it'),
      },
      events: { close: 'It was closed' },
    },
    extra: ['<button class="button" type="button" data-open="example-modal" data-map-key="open">Open</button>'],
    template: `<div class="modal" data-component="modal" id="example-modal" role="dialog" aria-modal="true" hidden>
      <div class="modal-box">
        <h2 data-param-text="title">Title</h2>
        <div data-param-slot="body"><p>Content</p></div>
        <div class="modal-actions" data-param-slot="actions"><button class="button button-secondary" type="button" data-close data-map-key="close">Cancel</button></div>
      </div>
    </div>`,
  },
}

/** How pages and components are written. Given to agents, and kept in each project's README. */
export const RULES = `Structure
- index.html is the entry point. Each feature is a folder, features/<name>/, with <name>.html, and
  <name>.css and <name>.js when it needs them. Every page must work when double-clicked (file://):
  relative paths only, plain <script> (no type="module"), no fetch().
- UI used by two or more features, or repeated on one screen (posts, cards, list rows), is a component,
  project-components/<name>/ with <name>.html (a demo page that opens on its own), <name>.css and
  <name>.js. Put each copy on the page with insert_component; a list built by JavaScript clones it.
- A repeated block is one component holding all that belongs to each item (a post: header, picture,
  actions, comments). Items that differ are one component with parameters, such as a boolean that
  shows a part.
- Every modal uses the modal component: content
  for one feature goes inside the copy, its code in the feature folder.
- styles/ holds the design tokens and base.css only. Tokens, base.css, terminology and the
  components the project was given are its copy of the design system: do not edit them here.
  The design system changes with its own tools, only when the user asks, and reaches this project
  with sync_design_system. New components are the project's own.
- Pages load nothing from outside the platform (no CDN scripts, web fonts or remote images): put
  files under assets/ and use relative paths.
- A project can have its own token values (colours, fonts, sizes): set them with
  set_project_tokens, never by giving the variables new values in CSS. A sync keeps them.
- A component declares all that may differ between its copies, in params of create_component or
  update_component: {"label": {"type": "text", "default": "Save", "description": "…"}}. Types: text,
  boolean, option (with options) and slot. events names what it tells of, for the people who build
  it: {"like": "The heart was pressed"}.
- The design is built from these, so declare them as code would take them. Data is always text,
  boolean or option parameters, never HTML. Repeated data (rows, posts, choices) is a component of
  one item, placed once for each. A slot only holds other components or layout, such as the body of
  a dialog; fill it with insert_component into, not with props.
- The element says what each parameter changes: data-param-text="name" (its text),
  data-param-slot="name" (a slot), data-param-attr="src:photo aria-pressed:liked"
  (attributes; a boolean adds or removes one), data-param-class="liked:is-liked kind:card-* tone"
  (a class while true, a class built from the value, the value itself) and data-param-show="liked" or
  "kind=ad" (shown only then). Every declared parameter is bound somewhere.
- A component that holds what another component already is (a button, an avatar) is made with it,
  never drawn again: put <div data-use="button" data-use-props='{"label":"Follow"}'></div> in html
  where it goes (the platform writes the copy there). data-use-pass="theirs:mine" hands a parameter
  of this component on to it (data-use-pass="selected:following"), data-use-show="mine" shows it
  only then, and data-map-key on it tells it apart. Make the inner component first.
- A component looks right with its own CSS and those of the components it holds, so that it can be
  taken alone: a style that several need, such as that of icons, belongs to a component they are made
  with, or is in each one's CSS, not in a style sheet under assets/.
- The element with data-component="<name>", or else the first one, is what pages copy; elements
  beside it are for the demo. <meta name="description"> says when to use it;
  <meta name="state:open" content="<data-map-key>"> names a state of its own and the element clicked
  to reach it.
- Component JavaScript finds its elements by classes and data-component, never by data-map-*
  attributes, and works for several copies on one page (use event delegation).
- Put copies on a page with insert_component, giving what differs in props, and change them with
  set_component_props. Do not edit a copy by hand, except inside its slots: a copy is made again
  from its component and its props.
- Interactions are real JavaScript in the project files. No <style> and no style attributes; take
  values from the tokens, and words from terminology.yaml.

IDs
- data-map-id is assigned by the server. Never invent one, and keep the ones you find.
- Give every interactive element (button, link, field, anything with a click handler), and every
  element a step or comment points at, a data-map-key, unique within its component or feature
  (e.g. save, cancel). Keep the key when you move or restyle the element. Do not reuse a removed key.
- HTML built in JavaScript includes data-map-key too. Repeated items (rows, cards) also set
  data-map-item to a stable value of the data, such as a record ID, never the index. Sample data is
  the same on every load.

Usage guide (the map)
- Every interaction has a step: the element (its data-map-key), the trigger, what comes of it, and
  notes. Update the map whenever interactions are added, changed or removed.
- After writing, fix the warnings that come back before saying that a comment is done.

Specification
- spec/ holds the project specification as HTML pages, read by people in the app and delivered with
  the project. Keep it finely divided: spec/index.html links to everything, then one page for each
  screen and one for each topic (data, rules, decisions, what is left). Give each a <title>.
- Put the pages in folders by subject (spec/<subject>/<page>.html, deeper when it helps): the app
  shows the folders as a tree.
- Each page links styles/tokens.css and styles/base.css, and links the other pages and the screens
  it describes, all with addresses relative to its own folder. A link to a screen that is not made
  yet is fine: the app marks the page until the screen exists.
- A screen says where the list of screens puts it with <meta name="map:group" content="Subject">
  in its head, levels separated by "/". Group screens as soon as there are more than a few.
- A change to a screen is not finished until the pages that describe it say the same: do both in
  one go, without being asked. Write them in the language of the user.`

/** Around the rules in a project's README: between them the platform keeps the rules current. */
export const RULES_MARK = {
  begin: '<!-- design-map: rules, kept current by the platform; what the project adds goes after the end mark -->',
  end: '<!-- design-map: end of rules -->',
}
export const agentReadme = `# Rules for agents\n\n${RULES_MARK.begin}\n${RULES}\n${RULES_MARK.end}\n`

/** Files of a new project. The design system is copied in next to them. */
export const projectFiles: Record<string, string> = {
  'features/home/home.html': page(
    'Home',
    `  <main class="card">
    <h1>New project</h1>
    <p>This is the first screen.</p>
    <button class="button" type="button" data-map-key="primary">Primary button</button>
  </main>`,
  ),
  'spec/index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Overview</title>
  <link rel="stylesheet" href="../styles/tokens.css">
  <link rel="stylesheet" href="../styles/base.css">
</head>
<body>
  <main class="card">
    <h1>Overview</h1>
    <ul>
      <li><a href="../features/home/home.html">Home</a>: the first screen.</li>
    </ul>
  </main>
</body>
</html>
`,
  'README.md': agentReadme,
}

export const defaultTerminology = `# The words screens use. One entry per idea.
# Add a line per language. "avoid" lists words not to use instead.
save:
  en: Save
  zh-Hant: 儲存
  avoid: [Submit, OK]
  note: Button that keeps changes
cancel:
  en: Cancel
  zh-Hant: 取消
  avoid: [Abort]
delete:
  en: Delete
  zh-Hant: 刪除
  avoid: [Remove, Erase]
  note: For actions that cannot be undone
`
