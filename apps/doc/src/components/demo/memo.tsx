import type { CustomBlockDefinition } from '@dingshaohuax/md-editor'
import { LuStickyNote } from 'react-icons/lu'
import { MemoCard, memoTitle } from './memo-card'

export const memo: CustomBlockDefinition = {
  name: 'memo',
  label: '便签',
  icon: <LuStickyNote />,
  content: 'markdown',
  getTitle: ({ attrs }) => memoTitle(attrs),
  render: props => <MemoCard {...props} />,
}
