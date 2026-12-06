import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Selection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import { readMediaWidth } from '../src/extensions/media-width.ts'
import { mediaExtensions, readMediaUrl } from '../src/extensions/media.ts'

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, ...mediaExtensions, EditorMarkdown],
        content,
        contentType: 'markdown',
    })
    t.after(() => editor.destroy())
    return editor
}

test('inserted media round-trip as inline atoms in the surrounding paragraph', (t) => {
    const editor = createEditor(t, '前文后文')
    const position = 1 + '前文'.length
    assert.equal(editor.commands.insertContentAt(position, [
        { type: 'audio', attrs: { src: 'https://example.com/clip.mp3?key="a"&id=2' } },
        { type: 'video', attrs: { src: './movie.mp4' } },
    ]), true)

    const markdown = editor.getMarkdown()
    assert.equal(markdown, '前文<audio src="https://example.com/clip.mp3?key=&quot;a&quot;&amp;id=2" controls></audio>'
        + '<video src="./movie.mp4" controls playsinline></video>后文')
    assert.deepEqual(editor.getJSON().content[0].content.map(({ type }) => type), ['text', 'audio', 'video', 'text'])
    assert.deepEqual(createEditor(t, markdown).getJSON(), editor.getJSON())
})

test('standalone media and explicit line breaks survive Markdown round trips', (t) => {
    const audio = '<audio src="/clip.mp3" controls></audio>'
    const video = '<video src="/clip.mp4" controls playsinline></video>'
    const source = `前文\n\n${audio}\n\n后文  \n${video}  \n最后`
    const editor = createEditor(t, source)
    const content = editor.getJSON().content

    assert.deepEqual(content.map(({ type }) => type), ['paragraph', 'paragraph', 'paragraph'])
    assert.equal(content[1].content[0].type, 'audio')
    assert.deepEqual(content[2].content.map(({ type }) => type), ['text', 'hardBreak', 'video', 'hardBreak', 'text'])
    assert.equal(editor.getMarkdown(), source)
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('authored media reads a source without preserving autoplay or event handlers', (t) => {
    const editor = createEditor(t, '- 前文\n\n  <VIDEO autoplay onerror="unexpected()">'
        + '<source src="javascript&colon;unexpected()">'
        + '<source src="/movie.mp4?t=1&amp;id=2"></VIDEO>\n\n  后文')
    const item = editor.getJSON().content[0].content[0]
    assert.equal(item.content[1].content[0].type, 'video')
    assert.equal(item.content[1].content[0].attrs.src, '/movie.mp4?t=1&id=2')
    const markdown = editor.getMarkdown()
    assert.doesNotMatch(markdown, /autoplay|onerror|javascript/)
    assert.deepEqual(createEditor(t, markdown).getJSON(), editor.getJSON())
})

test('loose media lists keep their paragraph boundaries', (t) => {
    const source = '- 前文\n  \n  <audio src="/clip.mp3" controls></audio>\n\n  后文\n- 下一项'
    const editor = createEditor(t, source)
    const [first, second] = editor.getJSON().content[0].content

    editor.state.doc.check()
    assert.deepEqual(first.content.map(({ type }) => type), ['paragraph', 'paragraph', 'paragraph'])
    assert.equal(first.content[1].content[0].type, 'audio')
    assert.equal(second.content[0].content[0].text, '下一项')
    assert.equal(editor.getMarkdown(), source.replace('\n  \n', '\n\n'))
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('tight media list items keep following text and inline formatting inside the item', (t) => {
    const source = '- 前文\n  <audio src="/clip.mp3"></audio>\n  **后文** [引用][ref]\n- 下一项\n\n[ref]: /notes'
    const editor = createEditor(t, source)
    const [first, second] = editor.getJSON().content[0].content

    editor.state.doc.check()
    const { content } = first.content[0]
    assert.deepEqual(first.content.map(({ type }) => type), ['paragraph'])
    assert.equal(content[1].type, 'audio')
    assert.equal(content[3].marks[0].type, 'bold')
    assert.equal(content[5].marks[0].attrs.href, '/notes')
    assert.equal(second.content[0].content[0].text, '下一项')
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('explicit line breaks inside lists stay within the original item', (t) => {
    for (const [marker, indent] of [['- ', '  '], ['10. ', '    ']]) {
        const editor = createEditor(t, `${marker}前文`)
        const end = Selection.atEnd(editor.state.doc).from
        assert.equal(editor.commands.insertContentAt(end, [
            { type: 'hardBreak' },
            { type: 'audio', attrs: { src: '/clip.mp3' } },
            { type: 'hardBreak' },
            { type: 'text', text: '后文' },
        ]), true)
        const expected = `${marker}前文  \n${indent}<audio src="/clip.mp3" controls></audio>  \n${indent}后文`
        const markdown = editor.getMarkdown()
        assert.equal(markdown, expected)
        assert.deepEqual(createEditor(t, markdown).getJSON(), editor.getJSON())
    }
})

test('media-only list items save the player directly after the list marker', (t) => {
    for (const [source, listAt, kind, expected] of [
        ['- <audio src="/clip.mp3"></audio>\n- 下一项', doc => doc.content[0], 'audio',
            '- <audio src="/clip.mp3" controls></audio>\n- 下一项'],
        ['- 外层\n  10. <video src="/clip.mp4"></video>\n  11. 下一项', doc => doc.content[0].content[0].content[1], 'video',
            '- 外层\n  10. <video src="/clip.mp4" controls playsinline></video>\n  11. 下一项'],
    ]) {
        const editor = createEditor(t, source)
        const [first, second] = listAt(editor.getJSON()).content

        editor.state.doc.check()
        assert.deepEqual(first.content.map(({ type }) => type), ['paragraph'])
        assert.equal(first.content[0].content[0].type, kind)
        assert.equal(second.content[0].content[0].text, '下一项')
        const markdown = editor.getMarkdown()
        assert.equal(markdown, expected)
        const reopened = createEditor(t, markdown)
        reopened.state.doc.check()
        assert.deepEqual(reopened.getJSON(), editor.getJSON())
    }
})

test('numbered media lists preserve indentation and nested items on repeated saves', (t) => {
    const source = '10. 前文\n    <video src="/clip.mp4" width="260"></video>\n    **后文**\n    1. 子项\n11. 下一项'
    const editor = createEditor(t, source)
    const list = editor.getJSON().content[0]
    const first = list.content[0]

    editor.state.doc.check()
    assert.equal(list.attrs.start, 10)
    const { content } = first.content[0]
    assert.deepEqual(first.content.map(({ type }) => type), ['paragraph', 'orderedList'])
    assert.equal(content[1].type, 'video')
    assert.equal(content[1].attrs.width, 260)
    assert.equal(content[3].text, '后文')
    assert.equal(content[3].marks[0].type, 'bold')
    const markdown = editor.getMarkdown()
    const reopened = createEditor(t, markdown)
    assert.deepEqual(reopened.getJSON(), editor.getJSON())
    assert.equal(reopened.getMarkdown(), markdown)
})

test('reopening a numbered media item preserves its literal opening paragraph and allows splitting it', (t) => {
    const audio = '<audio src="/clip.mp3" controls></audio>'
    const editor = createEditor(t, `1. 标题\n\n   ${audio}\n2. 下一项`)
    editor.view.dispatch(editor.state.tr.insertText('## ', Selection.atStart(editor.state.doc).from))
    editor.state.doc.check()

    const markdown = editor.getMarkdown()
    assert.equal(markdown, `1. ## 标题\n\n   ${audio}\n2. 下一项`)
    const reopened = createEditor(t, markdown)
    reopened.state.doc.check()
    assert.deepEqual(reopened.getJSON(), editor.getJSON())

    assert.equal(reopened.commands.setTextSelection(Selection.atStart(reopened.state.doc).from + '## '.length), true)
    assert.equal(reopened.commands.splitListItem('listItem'), true)
    reopened.state.doc.check()
    const list = reopened.state.doc.firstChild
    assert.equal(list.childCount, 3)
    assert.equal(list.child(1).lastChild.firstChild.type.name, 'audio')
})

test('unsupported media URLs stay literal in Markdown', (t) => {
    const source = '<audio src="javascript&#58;unexpected()"></audio>'
    const editor = createEditor(t, source)
    assert.equal(editor.state.doc.firstChild.type.name, 'paragraph')
    assert.equal(editor.getText(), source)
    assert.match(editor.getMarkdown(), /^&lt;audio/)

    for (const url of ['data:audio/wav,bytes', 'java\tscript:unexpected()', 'https://user:password@example.com/clip.mp3']) {
        assert.equal(readMediaUrl(url), null)
    }
})

test('audio and video widths persist through Markdown and can be reset', (t) => {
    const source = '<audio src="./clip.mp3" controls></audio>\n\n<video src="./movie.mp4" controls playsinline></video>'
    const editor = createEditor(t, source)
    const { doc } = editor.state
    assert.equal(doc.firstChild.firstChild.attrs.width, null)
    assert.equal(doc.lastChild.firstChild.attrs.width, null)
    const videoPosition = doc.firstChild.nodeSize + 1

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'width', 360).setNodeAttribute(videoPosition, 'width', 640))
    const markdown = editor.getMarkdown()
    assert.equal(markdown, '<audio src="./clip.mp3" controls width="360" style="width: 360px; max-width: 100%"></audio>'
        + '\n\n<video src="./movie.mp4" controls playsinline width="640"></video>')
    assert.deepEqual(createEditor(t, markdown).getJSON(), editor.getJSON())

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'width', null).setNodeAttribute(videoPosition, 'width', null))
    assert.equal(editor.getMarkdown(), source)
})

test('relative widths survive Markdown and HTML output for audio and video', (t) => {
    const editor = createEditor(t, '<audio src="./clip.mp3" width="025.500%"></audio>\n\n<video src="./movie.mp4" width="50%"></video>')
    const { firstChild, lastChild } = editor.state.doc
    const audio = firstChild.firstChild
    const video = lastChild.firstChild
    assert.equal(audio.attrs.width, '25.5%')
    assert.equal(video.attrs.width, '50%')

    const markdown = editor.getMarkdown()
    assert.equal(markdown, '<audio src="./clip.mp3" controls width="25.5%" style="width: 25.5%; max-width: 100%"></audio>'
        + '\n\n<video src="./movie.mp4" controls playsinline width="50%" style="width: 50%"></video>')
    assert.deepEqual(createEditor(t, markdown).getJSON(), editor.getJSON())

    for (const node of [audio, video]) {
        const [tag, attrs] = node.type.spec.toDOM(node)
        assert.equal(tag, node.type.name)
        assert.equal(attrs.width, node.attrs.width)
        assert.equal(attrs.style, tag === 'audio' ? 'width: 25.5%; max-width: 100%' : 'width: 50%')
    }

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'width', null).setNodeAttribute(firstChild.nodeSize + 1, 'width', null))
    assert.equal(editor.getMarkdown(), '<audio src="./clip.mp3" controls></audio>'
        + '\n\n<video src="./movie.mp4" controls playsinline></video>')
})

test('media ignores invalid widths and arbitrary markup styles', (t) => {
    const source = '<video src="./movie.mp4" controls playsinline></video>'
    for (const width of ['0', '-1', '20.5', '0%', '101%', '100.000000000000000001%', '50%px', '9007199254740992']) {
        const editor = createEditor(t, `<video src="./movie.mp4" width="${width}" style="position: fixed"></video>`)
        assert.equal(editor.state.doc.firstChild.firstChild.attrs.width, null)
        assert.equal(editor.getMarkdown(), source)
    }

    assert.equal(readMediaWidth(' .500% '), '0.5%')
    assert.equal(readMediaWidth('100.00%'), '100%')
    assert.equal(readMediaWidth('0.0000001%'), '0.0000001%')
})
