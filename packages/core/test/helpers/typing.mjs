// Headless editors have no browser to insert the text when no input rule handles it.
export function typeText(editor, text) {
  const { from, to } = editor.state.selection
  const insert = () => editor.state.tr.insertText(text, from, to)
  const handled = editor.state.plugins.some(plugin => plugin.props.handleTextInput?.(editor.view, from, to, text, insert))
  if (!handled) editor.view.dispatch(insert())
  return handled
}
