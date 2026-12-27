# Translating Forma3D

The editor is written in English and ships with Spanish. Each other language is one file.

## Where the text lives

| File | What it holds |
| --- | --- |
| `src/languages.js` | The list of languages and the lookup |
| `src/locale.es.js` | Every Spanish text, keyed by the English it replaces |

Components write the English text where it is shown and pass it through a lookup:

```jsx
const t=useText()
return <button title={t('Save now')}>{t('Save')}</button>
```

`useText` comes from `src/preferences.jsx`. Outside a component, use `translator(language)` from `src/languages.js`. The lookup may be called `t`, `s`, `tr` or `say`.

## Rules

- **Values go in braces.** `t('Keep {count} local copies',{count})`. Write the whole sentence as one entry so each language can order its words.
- **One word, two meanings.** Add a note after `##`: `t('Build')` is software, `t('Build##body')` is a physique. The note is never shown.
- **Labels kept in data** are looked up where they are shown: `{t(label)}`. Keep the English in the data, because it is often also a saved value.
- **Leave as they are:** names typed by the user, product names, file formats and units.

## Adding a language

1. Copy `src/locale.es.js` to `src/locale.<code>.js`, for example `src/locale.fr.js`, and translate the right-hand side of each line. Keep every `{value}` and every key.
2. Add one line to `languages` in `src/languages.js`: `fr:{name:'Français',messages:french,decimal:','}`. Leave `decimal` out if the language writes 1.5.
3. Run `npm test`.

The settings list and the server pick the new language up from that one line.

## What the tests check

`tests/locale-coverage.test.mjs` fails when:

- text sits between tags, or in `aria-label`, `title`, `placeholder` or `alt`, without a lookup;
- a lookup has no entry in a language table;
- a table entry loses or gains a `{value}`;
- code picks its words by asking which language is chosen.

It reads the source, so it cannot see a label that is stored in data and shown without a lookup. Check new panels in the editor with the language switched.
