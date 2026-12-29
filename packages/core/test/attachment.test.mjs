import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history } from '@tiptap/pm/history'
import { NodeSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { applyAttachmentRename, Attachment } from '../src/extensions/attachment.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownLink from '../src/extensions/link.ts'
import { applyMediaInsertion, findMediaInsertionPosition } from '../src/extensions/media-insert.ts'
import { taskListExtensions } from '../src/extensions/task-list.ts'

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ link: false }), MarkdownLink, Attachment, ...taskListExtensions, ...createVizelTableExtensions(), EditorMarkdown],
        content,
        ...(typeof content === 'string' && { contentType: 'markdown' }),
    })
    t.after(() => editor.destroy())
    return editor
}

const card = {
    type: 'attachment',
    attrs: { url: './files/notes.pdf', name: '项目说明.pdf', size: 0, mimeType: '' },
}
const uploaded = { ...card, attrs: { ...card.attrs, size: 8192, mimeType: 'application/pdf' } }

const text = value => ({ type: 'text', text: value })
const paragraph = (...content) => ({ type: 'paragraph', content })

test('inserting an attachment link at the caret keeps its URL and uses the decoded filename', t => {
    const editor = createEditor(t, '前后')
    editor.commands.setTextSelection(2)
    const { doc, selection, tr } = editor.state
    const position = findMediaInsertionPosition(doc, doc.firstChild, 0, 'attachment', selection)
    const url = './files/%E6%8A%A5%E5%91%8A%202.pdf?download=1#page=3'
    assert.ok(applyMediaInsertion(tr, position, 'attachment', url))
    editor.view.dispatch(tr)
    assert.equal(editor.state.selection.from, 3)
    assert.equal(editor.getMarkdown(), `前[报告 2.pdf](${url} "attachment")后`)
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('attachment links with missing or malformed filenames still produce usable cards', t => {
    const editor = createEditor(t, { type: 'doc', content: [paragraph()] })
    for (const [url, name] of [['https://example.com/?id=123', '附件'], ['/files/100%.txt', '100%.txt']]) {
        const { tr } = editor.state
        assert.ok(applyMediaInsertion(tr, 1, 'attachment', url))
        assert.equal(tr.doc.nodeAt(1).attrs.name, name)
    }
})

test('uploaded attachments persist only the name, URL and exact title marker', t => {
    const editor = createEditor(t, { type: 'doc', content: [paragraph(uploaded)] })
    const link = '[项目说明.pdf](./files/notes.pdf "attachment")'
    assert.equal(editor.getMarkdown(), link)
    const reopened = createEditor(t, link)
    assert.equal(reopened.state.doc.toString(), 'doc(paragraph(attachment))')
    assert.deepEqual({ ...reopened.state.doc.firstChild.firstChild.attrs }, card.attrs)
    assert.equal(reopened.getMarkdown(), link)
})

test('file destinations stay readable and use angle brackets for spaces or unmatched parentheses', t => {
    for (const [href, destination] of [
        ['./notes(v2).pdf?q=1&x=2', './notes(v2).pdf?q=1&x=2'],
        ['./a b.pdf', '<./a b.pdf>'], ['./a)b.pdf', '<./a)b.pdf>'], ['./file(x.pdf', '<./file(x.pdf>'],
    ]) {
        const attachment = { ...card, attrs: { ...card.attrs, url: href } }
        const editor = createEditor(t, { type: 'doc', content: [paragraph(attachment)] })
        assert.equal(editor.getMarkdown(), `[项目说明.pdf](${destination} "attachment")`)
        assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
    }
})

test('a reused attachment view can rename only its own card after setContent', t => {
    const link = '[项目说明.pdf](./files/notes.pdf "attachment")'
    const editor = createEditor(t, link + link)
    editor.registerPlugin(history())
    const node = editor.state.doc.nodeAt(2)
    editor.commands.setContent(link + link, { contentType: 'markdown' })
    const { tr } = editor.state
    assert.notEqual(tr.doc.nodeAt(2), node)
    assert.ok(applyAttachmentRename(tr, 2, node, '新名称.pdf'))
    editor.view.dispatch(tr)
    assert.equal(editor.getMarkdown(), link + '[新名称.pdf](./files/notes.pdf "attachment")')
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), link + link)
})

test('a stale rename cannot overwrite a different attachment with the same name', t => {
    const editor = createEditor(t, '[项目说明.pdf](./files/notes.pdf "attachment")')
    const node = editor.state.doc.nodeAt(1)
    editor.commands.setContent('[项目说明.pdf](./files/other.pdf "attachment")', { contentType: 'markdown' })
    const { tr } = editor.state
    assert.equal(applyAttachmentRename(tr, 1, node, '新名称.pdf'), false)
    assert.equal(tr.docChanged, false)
})

test('attachments retain their latest names between editable text and adjacent cards', t => {
    const block = paragraph(text('前!'), card, card, text('后'))
    const editor = createEditor(t, { type: 'doc', content: [block] })
    const name = '一份[备忘] &lt; \\ *`$~|\n📎.txt'
    const url = './files/转义) <x> &amp; #fragment'
    editor.commands.setNodeSelection(3)
    editor.commands.updateAttributes('attachment', { name, url, size: 0, mimeType: '' })
    const reopened = createEditor(t, editor.getMarkdown())
    assert.deepEqual(reopened.getJSON(), editor.getJSON())
    const firstCard = reopened.state.doc.firstChild.child(1)
    assert.equal(firstCard.attrs.name, name)
    assert.equal(firstCard.attrs.url, url)
    assert.equal(firstCard.attrs.size, 0)
    const afterCard = 3 + firstCard.nodeSize
    reopened.view.dispatch(reopened.state.tr.insertText('输入', afterCard))
    assert.equal(reopened.state.doc.child(0).child(2).text, '输入')
    assert.deepEqual(createEditor(t, reopened.getMarkdown()).getJSON(), reopened.getJSON())
})

test('a plain URL immediately before an attachment does not consume the card label', t => {
    const block = paragraph(text('https://example.com'), card)
    const editor = createEditor(t, { type: 'doc', content: [block] })
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('old titles, partial markers and ordinary links stay links, including inside a numbered list', t => {
    const titles = [null, '原始标题', 'md-editor-attachment', 'md-editor-attachment:8192:application%2Fpdf', 'attachment-extra', 'Attachment']
    for (const title of titles) {
        const link = `[说明](./file.pdf${title ? ' "' + title + '"' : ''})`
        const source = `${link}\n\n1. ${link}`
        const editor = createEditor(t, source)
        for (const node of [editor.state.doc.firstChild.firstChild, editor.state.doc.child(1).firstChild.firstChild.firstChild]) {
            assert.equal(node.type.name, 'text')
            assert.equal(node.marks[0].type.name, 'link')
            assert.equal(node.marks[0].attrs.title, title)
        }
        assert.equal(editor.getMarkdown(), source)
    }
})

test('attachment syntax in code stays literal', t => {
    const marked = '[说明](./file "attachment")'
    const source = '\`' + marked + '\`\n\n\`\`\`md\n' + marked + '\n\`\`\`'
    const editor = createEditor(t, source)
    assert.equal(editor.state.doc.firstChild.firstChild.marks[0].type.name, 'code')
    assert.equal(editor.state.doc.lastChild.type.name, 'codeBlock')
    assert.equal(editor.state.doc.lastChild.textContent, marked)
})

test('inline attachments in lists, blockquotes and table cells retain their siblings', t => {
    const spaced = { ...card, attrs: { ...card.attrs, name: 'Q2  最终稿.pdf', url: './my  file.pdf' } }
    const block = paragraph(text('参见'), card, text('与'), spaced, text('。'))
    const content = ['bulletList', 'orderedList', 'taskList'].map(type => ({
        type, content: [{ type: type === 'taskList' ? 'taskItem' : 'listItem', content: [block] }],
    }))
    content.push({ type: 'blockquote', content: [block] }, {
        type: 'table', content: ['tableHeader', 'tableCell'].map(type => ({
            type: 'tableRow', content: [{ type, content: [block] }],
        })),
    })
    const editor = createEditor(t, { type: 'doc', content })
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('HTML clipboard cards expose a normal link and read only valid file addresses', t => {
    const editor = createEditor(t, { type: 'doc', content: [paragraph(uploaded)] })
    assert.equal(editor.getText(), '项目说明.pdf (./files/notes.pdf)')
    const node = editor.state.doc.firstChild.firstChild
    const [tag, attrs, link] = node.type.spec.toDOM(node)
    assert.equal(tag, 'span')
    assert.deepEqual(link, ['a', { href: card.attrs.url }, card.attrs.name])
    const element = { getAttribute(name) { return attrs[name] ?? null } }
    const [rule] = node.type.spec.parseDOM
    assert.ok(rule.tag.includes('div[data-upload-file-card]'))
    assert.deepEqual(rule.getAttrs(element), uploaded.attrs)
    delete attrs['data-mime']
    assert.equal(rule.getAttrs(element).mimeType, '')
    attrs['data-url'] = 'javascript:alert(1)'
    assert.equal(rule.getAttrs(element), false)
})

test('undoing deletion of a selected attachment keeps the adjacent copy just pasted', t => {
    const editor = createEditor(t, { type: 'doc', content: [paragraph(card)] })
    editor.registerPlugin(history())
    const dispatch = editor.extensionManager.dispatchTransaction(tr => editor.view.dispatch(tr))
    const beforePaste = editor.getJSON()
    dispatch(editor.state.tr.insert(2, editor.state.doc.firstChild.firstChild).setMeta('paste', true))
    const afterPaste = editor.getJSON()
    dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)))
    dispatch(editor.state.tr.deleteSelection())
    assert.deepEqual(editor.getJSON(), beforePaste)
    assert.equal(editor.commands.undo(), true)
    assert.deepEqual(editor.getJSON(), afterPaste)
    assert.equal(editor.commands.undo(), true)
    assert.deepEqual(editor.getJSON(), beforePaste)
})
