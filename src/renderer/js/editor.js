// The code editor of the workspace (CodeMirror 6, MIT), in Soul's colours.
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches, search } from '@codemirror/search';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting, HighlightStyle, LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { tags as t } from '@lezer/highlight';

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: '#ff9d5c' }, { tag: [t.string, t.special(t.string), t.regexp], color: '#c3dc8d' }, { tag: [t.comment, t.meta], color: '#8a7e70', fontStyle: 'italic' }, { tag: [t.number, t.bool, t.null, t.atom], color: '#8fd3f0' },
  { tag: [t.typeName, t.className, t.tagName, t.namespace], color: '#ffcf7d' }, { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#ffe2b0' }, { tag: [t.propertyName, t.attributeName], color: '#e6d3b8' }, { tag: [t.annotation, t.processingInstruction], color: '#d9a9ff' }, { tag: t.heading, color: '#ffcf7d', fontWeight: '700' }, { tag: t.link, color: '#9fe3ff', textDecoration: 'underline' }, { tag: t.invalid, color: '#ff8f86' },
]);
const look = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', color: '#f4ede1', backgroundColor: 'transparent' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' }, '.cm-content': { caretColor: '#ffb454', padding: '8px 0 40vh' }, '&.cm-focused': { outline: 'none' }, '.cm-cursor': { borderLeftColor: '#ffb454', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'transparent', color: '#62594e', border: 'none' }, '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#c9bfb0' }, '.cm-activeLine': { backgroundColor: 'rgba(255,232,200,.035)' }, '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(255,140,50,.28) !important' }, '.cm-selectionMatch': { backgroundColor: 'rgba(255,232,200,.1)' }, '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(255,180,84,.25)', outline: 'none' }, '.cm-foldGutter span': { color: '#62594e' }, '.cm-foldPlaceholder': { background: 'rgba(255,232,200,.1)', border: 'none', color: '#c9bfb0' },
  '.cm-panels': { backgroundColor: '#1a1512', color: '#f4ede1', borderColor: 'rgba(255,232,200,.1) !important' }, '.cm-panel.cm-search': { padding: '8px 10px', fontFamily: 'var(--body)' }, '.cm-textfield': { background: 'rgba(255,232,200,.06)', border: '1px solid rgba(255,232,200,.14)', borderRadius: '7px', color: 'inherit', fontSize: '13px' }, '.cm-button': { background: 'rgba(255,232,200,.1)', border: 'none', borderRadius: '7px', color: 'inherit', fontSize: '13px' }, '.cm-panel.cm-search label': { fontSize: '12.5px' }, '.cm-searchMatch': { backgroundColor: 'rgba(255,209,102,.25)' }, '.cm-searchMatch-selected': { backgroundColor: 'rgba(255,140,50,.5)' },
}, { dark: true });
const german = EditorState.phrases.of({ Find: 'Suchen', Replace: 'Ersetzen', next: 'weiter', previous: 'zurück', all: 'alle', 'match case': 'Groß/klein', regexp: 'Regex', 'by word': 'ganzes Wort', replace: 'ersetzen', 'replace all': 'alle ersetzen', close: 'schließen', 'current match': 'Treffer', 'on line': 'in Zeile', 'Go to line': 'Gehe zu Zeile', go: 'los' });

export class Editor {
  constructor(host, { onSave, onChange, onSelect, onAsk }) { this.on = { onSave, onChange, onSelect, onAsk }; this.lang = new Compartment(); this.quiet = false; this.view = new EditorView({ parent: host }); }
  /** State of one file; keeps undo history and cursor while other files are shown. */
  state(name, text) {
    const unit = /^\t/m.test(text) ? '\t' : (/^( {2,8})\S/m.exec(text) || [0, /\.(java|py|cs|rs|kt|gradle)$/.test(name) ? '    ' : '  '])[1];
    const st = EditorState.create({ doc: text, extensions: [lineNumbers(), foldGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(), EditorState.allowMultipleSelections.of(true), indentOnInput(), bracketMatching(), rectangularSelection(), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(), search({ top: true }), syntaxHighlighting(colors), look, german, EditorState.tabSize.of(4), indentUnit.of(unit), this.lang.of([]),
      keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { this.on.onSave(); return true; } }, { key: 'Mod-l', preventDefault: true, run: () => { this.on.onAsk(); return true; } }, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
      EditorView.updateListener.of((u) => { if (u.docChanged && !this.quiet) this.on.onChange(); if (u.selectionSet || u.docChanged) this.on.onSelect(this.selection()); })] });
    return st;
  }
  async show(name, state) { this.quiet = true; this.view.setState(state); this.quiet = false; const d = LanguageDescription.matchFilename(languages, /\.(gradle|groovy)$/.test(name) ? 'a.groovy' : /\.(mcmeta|json5)$/.test(name) ? 'a.json' : name); if (!d) return; const token = this.token = {}; try { const l = await d.load(); if (this.token === token) this.view.dispatch({ effects: this.lang.reconfigure(l) }); } catch {} }
  text() { return this.view.state.doc.toString(); }
  selection() { const s = this.view.state, r = s.selection.main; return { from: s.doc.lineAt(r.from).number, to: s.doc.lineAt(r.to).number, text: r.empty ? '' : s.sliceDoc(r.from, r.to) }; }
  /** New contents from disk, the cursor stays where it was. */
  replace(text) { const s = this.view.state, at = Math.min(s.selection.main.head, text.length); this.quiet = true; this.view.dispatch({ changes: { from: 0, to: s.doc.length, insert: text }, selection: { anchor: at } }); this.quiet = false; }
  line(n) { const d = this.view.state.doc, l = d.line(Math.max(1, Math.min(d.lines, n))); this.view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); }
  focus() { this.view.focus(); }
}
