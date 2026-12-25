import { InputRule, wrappingInputRule, type MarkdownTokenizer } from '@tiptap/react'
import { createVizelTaskListExtensions } from '@vizel/core'
import { paragraphRule } from './block-input.ts'

const [taskList, taskItem, ...keymaps] = createVizelTaskListExtensions()
const tokenizer = taskList.config.markdownTokenizer!
const taskOpening = /^ {0,3}[-+*][ \t]+\[[ xX]\](?=[ \t]|\n|$)/

const MarkdownTaskList = taskList.extend({
    markdownTokenizer: {
        ...tokenizer,
        start: source => taskOpening.test(source) ? 0 : -1,
        tokenize(source, tokens, lexer) {
            // Leave lines indented as code to the standard Markdown tokenizer.
            if (!taskOpening.test(source)) return

            const lines = source.split('\n')
            let normalized: string[] | undefined
            for (const [index, line] of lines.entries()) {
                const marker = taskOpening.exec(line)?.[0]
                if (!marker) break
                if (line === marker) {
                    normalized ??= [...lines]
                    normalized[index] = line + ' '
                }
            }

            // Tiptap expects a space after the marker even when the task text is empty.
            if (!normalized) return tokenizer.tokenize(source, tokens, lexer)
            const token = tokenizer.tokenize(normalized.join('\n'), tokens, lexer)
            if (!token?.raw) return token
            const raw = token.raw.split('\n').map((line, index) => line ? lines[index] : line).join('\n')
            return { ...token, raw }
        },
    } satisfies MarkdownTokenizer,
})

const MarkdownTaskItem = taskItem.extend({
    addInputRules() {
        return [
            new InputRule({
                find: /^\[([ xX])\] $/,
                handler: ({ state, range, match, chain }) => {
                    // StarterKit has already turned the leading bullet into a list item.
                    const start = state.doc.resolve(range.from)
                    if (start.depth < 3 || start.parentOffset !== 0 || start.index(-1) !== 0 ||
                        start.node(-2).type.name !== 'bulletList' || ['listItem', 'taskItem'].includes(start.node(-3).type.name)) return null

                    if (!chain().liftListItem('listItem').run()) return null
                    const { mapping } = state.tr
                    const from = mapping.map(range.from, 1)
                    const to = mapping.map(range.to, -1)
                    const checked = match[1].toLowerCase() === 'x'
                    const converted = chain().deleteRange({ from, to })
                        .toggleTaskList().updateAttributes('taskItem', { checked }).run()
                    if (!converted) return null
                },
            }),
            ...(this.parent?.() ?? []),
            // A complete marker may reach the paragraph without the bullet having converted.
            paragraphRule(wrappingInputRule({
                find: /^(?:[-+*][ \t]+)?\[([ xX])\] $/,
                type: this.editor.schema.nodes.taskItem,
                getAttributes: match => ({ checked: match[1].toLowerCase() === 'x' }),
            }), { allowFollowingText: true }),
        ]
    },
})

export const taskListExtensions = [MarkdownTaskList, MarkdownTaskItem, ...keymaps]
