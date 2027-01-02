import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage from '../src/extensions/image.ts'
import MarkdownLink from '../src/extensions/link.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ paragraph: false, link: false }), MarkdownParagraph, MarkdownLink, MarkdownImage, ...mediaExtensions, EditorMarkdown],
        content,
        contentType: 'markdown',
    })
    t.after(() => editor.destroy())
    return editor
}

function createTypingEditor(t, content) {
    const editor = createEditor(t, content)
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    editor.commands.selectTextblockEnd()
    return editor
}

test('inline images convert on closing or a fallback space and preserve the next space', t => {
    const source = '![说明](./photo(2).png "示例 图片")'
    for (const fallback of [false, true]) {
        const editor = createTypingEditor(t, '前后')
        editor.commands.setTextSelection(2)
        if (fallback) {
            editor.view.dispatch(editor.state.tr.insertText(source))
            assert.ok(typeText(editor, ' '))
        } else {
            for (const char of source) typeText(editor, char)
        }
        const image = editor.state.doc.firstChild.child(1)
        assert.equal(image.type.name, 'image')
        assert.equal(image.attrs.src, './photo(2).png')
        assert.equal(image.attrs.alt, '说明')
        assert.equal(image.attrs.title, '示例 图片')
        typeText(editor, ' ')
        typeText(editor, '继续')
        assert.equal(editor.getMarkdown(), '前![说明](<./photo(2).png> "示例 图片") 继续后')
        assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
    }
})

test('image shortcuts preserve blank labels, reject unsafe sources and leave code alone', t => {
    const editor = createTypingEditor(t, '正文')
    assert.ok(typeText(editor, '![](https://example.org/photo.png)'))
    assert.equal(editor.getMarkdown(), '正文![](https://example.org/photo.png)')

    for (const source of ['\\![图](./a.png)', '`![图](./a.png)', '$![图](./a.png)', '![图]()',
        '![图](javascript:invalid)', '![图](data:image/png;base64,123)', '![图](./photo(2)']) {
        const literal = createTypingEditor(t, '正文 ')
        assert.equal(typeText(literal, source), false, source)
        assert.equal(typeText(literal, ' '), false, source)
        assert.equal(literal.getText(), '正文 ' + source + ' ')
    }
    const block = createTypingEditor(t, '```md\n![图](./a.png)\n```')
    assert.equal(typeText(block, ' '), false)
})

test('formatting shortcuts leave image addresses and titles intact', t => {
    for (const path of ['../foo*bar*z.png', './images/==name==.png', 'https://example.org/_a_/~~b~~.jpg']) {
        const editor = createTypingEditor(t, '正文')
        for (const char of '![图片](' + path + ' "示例 **标题**")') typeText(editor, char)
        const image = editor.state.doc.firstChild.lastChild
        assert.equal(image.attrs.src, path)
        assert.equal(image.attrs.title, '示例 **标题**')
    }
})

test('code in an earlier span does not prevent the next image from converting', t => {
    const editor = createTypingEditor(t, '示例 `变量$x` 后面 ')
    for (const char of '![图](a.png)') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.lastChild.attrs.src, 'a.png')
})

test('image shortcuts preserve nested labels, inline code in labels and bracketed destinations', t => {
    for (const [source, alt, src] of [
        ['![some ![nested] text](img.jpg)', 'some ![nested] text', 'img.jpg'],
        ['![示例 `xx`](img.png)', '示例 xx', 'img.png'],
        ['![A](<https://a.org/a>)', 'A', 'https://a.org/a'],
    ]) {
        const editor = createTypingEditor(t, '之前')
        for (const char of source) typeText(editor, char)
        const image = editor.state.doc.firstChild.lastChild
        assert.equal(image.attrs.alt, alt, source)
        assert.equal(image.attrs.src, src, source)
        assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
    }
})

test('percentage image widths survive standalone and inline Markdown round trips', (t) => {
    const text = '![示例](./photo.png?size=large&v=2 "说明")'
    const image = '<img src="./photo.png?size=large&amp;v=2" alt="示例" width="25%" style="width: 25%" title="说明" />'

    for (const [prefix, suffix] of [['', ''], ['之前', '之后'], ['- ', ''], ['> ', '']]) {
        const editor = createEditor(t, `${prefix}${text}${suffix}`)
        let position
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === 'image') position = pos
        })
        assert.equal(typeof position, 'number')
        editor.view.dispatch(editor.state.tr.setNodeAttribute(position, 'width', '25%'))

        const saved = editor.getMarkdown()
        assert.equal(saved, `${prefix}${image}${suffix}`)
        assert.deepEqual(createEditor(t, saved).getJSON(), editor.getJSON())
    }
})

test('a sized image followed by a hard break remains in the same paragraph', (t) => {
    const image = '<img src="/photo.png" alt="图" width="25%" style="width: 25%" />'
    const source = `${image}  \n**图片说明**\n\n## 下一节`
    const editor = createEditor(t, source)
    const [paragraph, heading] = editor.getJSON().content

    assert.equal(paragraph.type, 'paragraph')
    assert.deepEqual(paragraph.content.map(({ type }) => type), ['image', 'hardBreak', 'text'])
    assert.equal(paragraph.content[0].attrs.width, '25%')
    assert.deepEqual(paragraph.content[2].marks, [{ type: 'bold' }])
    assert.equal(heading.type, 'heading')
    assert.equal(editor.getMarkdown(), source)
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('sized image attributes escape quotes and HTML once on each round trip', t => {
    const source = '<img src="/p?a=1&amp;b=2" alt="&lt;图&gt; &quot;A&quot;" width="320" title="&amp;lt;" />'
    const editor = createEditor(t, source)
    assert.equal(editor.state.doc.firstChild.firstChild.attrs.alt, '<图> "A"')
    assert.equal(editor.getMarkdown(), source)
})

test('pixel widths retain their existing HTML shape and can be reset', (t) => {
    const editor = createEditor(t, '<img src="/photo.png" alt="图片" width="320" height="180" />')
    assert.equal(editor.state.doc.firstChild.firstChild.attrs.width, 320)
    assert.equal(editor.state.doc.firstChild.firstChild.attrs.height, 180)
    assert.equal(editor.getMarkdown(), '<img src="/photo.png" alt="图片" width="320" />')

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'width', null).setNodeAttribute(1, 'height', null))
    const { width, height } = editor.state.doc.firstChild.firstChild.attrs
    assert.equal(width, null)
    assert.equal(height, null)
    assert.equal(editor.getMarkdown(), '![图片](/photo.png)')
})

test('relative widths use the natural image height', (t) => {
    const editor = createEditor(t, '<img src="/photo.png" alt="图" width="25%" height="180" style="width: 25%; max-width: 100%" />')
    const image = editor.state.doc.firstChild.firstChild
    assert.equal(image.attrs.height, null)
    assert.equal(image.type.spec.toDOM(image)[1].style, 'width: 25%')
    assert.equal(editor.getMarkdown(), '<img src="/photo.png" alt="图" width="25%" style="width: 25%" />')
})

test('ordinary text and Markdown images still parse alongside media and sized images', (t) => {
    const source = '# 文档\n\n前文\n\n<audio src="./example.mp3" controls></audio>\n\n中间\n\n'
        + '<video src="./example.mp4" controls playsinline></video>\n\n![示例](/photo.png)\n\n'
        + '<img src="/another.png" alt="图" width="25%" style="width: 25%" />'
    const editor = createEditor(t, source)
    const blocks = editor.getJSON().content
    assert.deepEqual(blocks.map(({ type }) => type),
        ['heading', 'paragraph', 'paragraph', 'paragraph', 'paragraph', 'paragraph', 'paragraph'])
    assert.deepEqual(blocks.slice(1).map(({ content }) => content[0].type),
        ['text', 'audio', 'text', 'video', 'image', 'image'])
    assert.equal(editor.getMarkdown(), source)
})

test('sized images preserve only validated widths and generated styles', (t) => {
    for (const width of ['0%', '101%', '25px%;', '9007199254740992', '25%; position: fixed']) {
        const editor = createEditor(t, `<img src="/photo.png" alt="图" width="${width}" style="position: fixed" />`)
        assert.equal(editor.state.doc.firstChild.firstChild.attrs.width, null)
        assert.equal(editor.getMarkdown(), '![图](/photo.png)')
    }
})
