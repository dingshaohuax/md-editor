import { Tokenizer } from 'marked'

const opener = /^(?:\*{1,3}|_{1,3})(?![*_\s])/
const labelEnd = /(?:[\p{Pe}\p{Pf}\p{Po}]|\p{S})$/u

// In *提示：*正文 and ***价格￥***100, Marked sees the closing run as another opener.
// Limit the exception to a matching pair on one line, outside identifiers and expressions.
export function tokenizeEmphasis(this: Tokenizer, source: string, maskedSource: string, previousCharacter = '') {
    const delimiter = opener.exec(source)?.[0]
    if (!delimiter || /\w/.test(previousCharacter)) return false

    // Marked may retry one character later. Don't turn a mismatched **label:* into italic.
    const start = maskedSource.length - source.length
    if (maskedSource[start - 1] === delimiter[0]) return false

    // Search the mask so escaped delimiters, code and link destinations cannot close the label.
    const masked = maskedSource.slice(start)
    const close = masked.indexOf(delimiter, delimiter.length)
    if (close < 0) return false
    const end = close + delimiter.length
    if (!/^[\p{L}\p{N}]/u.test(masked.slice(end))) return false

    const label = masked.slice(delimiter.length, close)
    if (!labelEnd.test(label) || /[\r\n]/.test(label)) return false

    // Let Marked validate the opener and parse nested marks, without changing the source.
    const token = Tokenizer.prototype.emStrong.call(this, source.slice(0, end), masked.slice(0, end), previousCharacter)
    return token?.raw.length === end ? token : false
}
