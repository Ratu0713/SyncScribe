// frontend/src/components/editor/CodeEditor.jsx
import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { vscodeDark, vscodeLight } from '@uiw/codemirror-theme-vscode';
import { yCollab } from 'y-codemirror.next';
import { getLanguageExtension } from '../../utils/languageLoader';
import { useTheme } from '../../context/ThemeContext';

const colorTheme = (theme) => (theme === 'light' ? vscodeLight : vscodeDark);

const readOnlyExtension = (readOnly) => [
  EditorState.readOnly.of(readOnly),
  EditorView.editable.of(!readOnly),
];

// Layout and colors that follow the app theme (the syntax colors come from the vscode theme)
const baseTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '13.5px', backgroundColor: 'var(--ed)' },
  '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '12px 0' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': { backgroundColor: 'var(--ed)', color: 'var(--ln)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--hover)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--hover)', color: 'var(--tx)' },
});

export default function CodeEditor({ yText, awareness, filename, readOnly = false }) {
  const { theme } = useTheme();
  const editorContainerRef = useRef(null);
  const editorViewRef = useRef(null);
  const languageCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());

  // 1. Initialize CodeMirror 6 with the Yjs binding
  useEffect(() => {
    if (!editorContainerRef.current || !yText || !awareness) return undefined;

    const state = EditorState.create({
      doc: yText.toString(),
      extensions: [
        lineNumbers(),
        themeCompartmentRef.current.of(colorTheme(theme)),
        baseTheme,
        languageCompartmentRef.current.of(getLanguageExtension(filename)),
        readOnlyCompartmentRef.current.of(readOnlyExtension(readOnly)),
        keymap.of([...defaultKeymap, indentWithTab]),
        yCollab(yText, awareness),
      ],
    });

    const view = new EditorView({ state, parent: editorContainerRef.current });
    editorViewRef.current = view;

    return () => {
      view.destroy();
      editorViewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yText, awareness]);

  // 2. Change the syntax parser when the file extension changes
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: languageCompartmentRef.current.reconfigure(getLanguageExtension(filename)),
    });
  }, [filename]);

  // 3. Switch between editable and read-only without rebuilding the editor
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(readOnlyExtension(readOnly)),
    });
  }, [readOnly]);

  // 4. Switch the syntax colors when the app theme changes
  useEffect(() => {
    if (!editorViewRef.current) return;
    editorViewRef.current.dispatch({
      effects: themeCompartmentRef.current.reconfigure(colorTheme(theme)),
    });
  }, [theme]);

  return <div ref={editorContainerRef} className="ss-editor" />;
}