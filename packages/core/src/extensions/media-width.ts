export type RelativeWidth = `${number}%`
export type MediaWidth = number | RelativeWidth

export function readMediaWidth(value: unknown): MediaWidth | null {
    if (typeof value === 'string') {
        const text = value.trim()
        const percentage = /^(\d*)(?:\.(\d+))?%$/.exec(text)
        if (percentage) {
            const whole = Number(percentage[1])
            const fraction = percentage[2]?.replace(/0+$/, '') ?? ''
            if (whole > 100 || (whole === 100 && fraction) || (whole === 0 && !fraction)) return null

            return `${whole}${fraction ? `.${fraction}` : ''}%` as RelativeWidth
        }
        value = /^\d+$/.test(text) ? Number(text) : null
    }

    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}
