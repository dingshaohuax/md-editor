import { Combobox } from '@base-ui/react/combobox'
import { ReactRenderer } from '@tiptap/react'
import { useContext } from 'react'
import { LuCheck, LuChevronDown } from 'react-icons/lu'
import CodeCopyButton from '../../components/code-copy-button'
import { isHorizontalScrollbar } from '../../components/editor/block-selection'
import { EditorControlsContext } from '../../components/editor-controls'
import { codeForCopy } from './diff'
import { diffTracking } from './diff-commands'
import { codeLanguages, grammarAliases } from './grammars'
import { CodeGutter, type CodeGutterProps } from './gutter'
import { codeHighlighting } from './highlighting'
import MarkdownCodeBlock from './markdown'

const languageNames = new Map([
    ['cpp', 'C++'],
    ['csharp', 'C#'],
    ['css', 'CSS'],
    ['graphql', 'GraphQL'],
    ['html', 'HTML'],
    ['javascript', 'JavaScript'],
    ['json', 'JSON'],
    ['jsx', 'JSX'],
    ['objectivec', 'Objective-C'],
    ['sql', 'SQL'],
    ['tsx', 'TSX'],
    ['typescript', 'TypeScript'],
    ['xml', 'XML'],
    ['yaml', 'YAML'],
])

// These fences share a grammar but have their own labels and must keep their IDs.
const standalone = ['html', 'jsx', 'tsx']
const languages = [
    { id: '', label: '纯文本', aliases: ['plaintext', 'text', 'txt'] },
    ...[...codeLanguages, ...standalone].sort().map((id) => ({
        id,
        label: languageNames.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1),
        aliases: grammarAliases(id).filter((alias) => !standalone.includes(alias)),
    })),
]
type LanguageOption = (typeof languages)[number]

type LanguagePickerProps = {
    language: string | null
    onLanguageChange: (language: string | null) => void
}

function CodeLanguagePicker({ language, onLanguageChange }: LanguagePickerProps) {
    const controls = useContext(EditorControlsContext)
    const id = language?.toLowerCase() ?? ''
    const knownLanguage = languages.find((option) => option.id === id || option.aliases.includes(id))
    // A previously saved fence may have a label outside the available grammars.
    const selected = knownLanguage ?? { id: language ?? '', label: language ?? '', aliases: [] }

    if (!controls?.editable) return language ? <span>{selected.label}</span> : null

    return (
        <Combobox.Root
            items={knownLanguage ? languages : [...languages, selected]}
            value={selected}
            itemToStringLabel={(option) => option.label}
            itemToStringValue={(option) => option.id}
            isItemEqualToValue={(option, value) => option.id === value.id}
            filter={(option, query) => {
                const search = query.trim().toLowerCase()
                return [option.label, option.id, ...option.aliases].some((text) => text.toLowerCase().includes(search))
            }}
            onValueChange={(option) => {
                if (option && option.id !== selected.id) onLanguageChange(option.id || null)
            }}
        >
            <Combobox.Trigger type="button" className="md-editor-code-language-trigger" aria-label="代码语言" aria-description={selected.label}>
                <span>{selected.label}</span>
                <Combobox.Icon render={<LuChevronDown aria-hidden="true" />} />
            </Combobox.Trigger>
            <Combobox.Portal container={controls.portalContainer}>
                <Combobox.Positioner className="md-editor-code-language-positioner" side="bottom" align="end" sideOffset={4}>
                    <Combobox.Popup className="md-editor-code-language-popup" aria-label="选择代码语言">
                        <Combobox.Input className="md-editor-code-language-search" aria-label="搜索语言" placeholder="搜索语言…" />
                        <Combobox.Empty className="md-editor-code-language-empty">未找到语言</Combobox.Empty>
                        <Combobox.List className="md-editor-code-language-list">
                            {(option: LanguageOption) => (
                                <Combobox.Item key={option.id} value={option} className="md-editor-code-language-option">
                                    <span>{option.label}</span>
                                    <Combobox.ItemIndicator render={<LuCheck aria-hidden="true" />} />
                                </Combobox.Item>
                            )}
                        </Combobox.List>
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
    )
}

type CodeBlockToolbarProps = LanguagePickerProps & { readCode: () => string }

function CodeBlockToolbar({ readCode, ...languagePickerProps }: CodeBlockToolbarProps) {
    return (
        <>
            <CodeLanguagePicker {...languagePickerProps} />
            <CodeCopyButton readCode={readCode} />
        </>
    )
}

const EditableCodeBlock = MarkdownCodeBlock.extend({
    addProseMirrorPlugins() {
        return [...(this.parent?.() ?? []), diffTracking(this.name), codeHighlighting(this.name)]
    },

    addNodeView() {
        const prefix = this.options.languageClassPrefix
        return ({ node, editor, getPos, view }) => {
            const { ownerDocument } = view.dom
            const dom = ownerDocument.createElement('div')
            dom.className = 'md-editor-code-block'
            let currentNode = node
            const toolbarRenderer = new ReactRenderer<unknown, CodeBlockToolbarProps>(CodeBlockToolbar, {
                editor,
                className: 'md-editor-code-toolbar',
                props: {
                    language: node.attrs.language,
                    readCode: () => codeForCopy(currentNode.textContent, currentNode.attrs.diffs),
                    onLanguageChange(language: string | null) {
                        const position = getPos()
                        if (!editor.isEditable || position === undefined || view.state.doc.nodeAt(position) !== currentNode) return
                        if (language === currentNode.attrs.language) return
                        view.dispatch(view.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, language }))
                    },
                },
            })
            const toolbar = toolbarRenderer.element
            toolbar.contentEditable = 'false'

            const body = ownerDocument.createElement('div')
            body.className = 'md-editor-code-body'
            const pre = ownerDocument.createElement('pre')
            const code = ownerDocument.createElement('code')
            const gutter = new ReactRenderer<unknown, CodeGutterProps>(CodeGutter, {
                editor,
                className: 'md-editor-code-gutter',
                props: { editor, getPos, body, code, language: node.attrs.language, diffs: node.attrs.diffs },
            })
            gutter.element.contentEditable = 'false'
            pre.append(code)
            body.append(gutter.element, pre)
            dom.append(toolbar, body)

            function showLanguage(language: string | null) {
                toolbarRenderer.updateProps({ language })
                code.className = language && prefix ? `${prefix}${language}` : ''
            }

            showLanguage(node.attrs.language)

            return {
                dom,
                contentDOM: code,
                update(nextNode) {
                    if (nextNode.type !== node.type) return false
                    if (nextNode.attrs.language !== currentNode.attrs.language) showLanguage(nextNode.attrs.language)
                    if (nextNode.attrs.diffs !== currentNode.attrs.diffs || nextNode.attrs.language !== currentNode.attrs.language) {
                        gutter.updateProps({ language: nextNode.attrs.language, diffs: nextNode.attrs.diffs })
                    }
                    currentNode = nextNode
                    return true
                },
                stopEvent(event) {
                    const { type, target } = event
                    // 保留原生滚动，避免 ProseMirror 把拖动起点定位到最后一行。
                    if (type === 'mousedown' && target === pre) return isHorizontalScrollbar(pre, (event as MouseEvent).clientY)
                    // 工具栏空白定位到首行，按钮和行标记继续处理自己的事件。
                    if (type === 'mousedown' && target === toolbar) return false
                    return target instanceof Node && (toolbar.contains(target) || gutter.element.contains(target))
                },
                ignoreMutation: ({ target, type }) => toolbar.contains(target) || gutter.element.contains(target)
                    || (target === code && type === 'attributes'),
                destroy() {
                    gutter.destroy()
                    toolbarRenderer.destroy()
                },
            }
        }
    },
})

export default EditableCodeBlock
