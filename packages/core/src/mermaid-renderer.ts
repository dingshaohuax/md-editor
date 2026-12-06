import type { MermaidConfig } from 'mermaid'

export type MermaidTheme = 'default' | 'dark'

let pending = Promise.resolve()

function withMermaid<T>(config: MermaidConfig, run: (mermaid: typeof import('mermaid').default) => Promise<T>): Promise<T> {
    // Mermaid queues rendering and parsing, but initialize changes its shared config immediately.
    const result = pending.then(async () => {
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({ ...config, startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true })
        return run(mermaid)
    })
    pending = result.then(() => undefined, () => undefined)
    return result
}

export function createMermaidRenderer(config: MermaidConfig = {}) {
    return {
        initialize(nextConfig: MermaidConfig) { config = nextConfig },
        render(id: string, code: string) { return withMermaid(config, (mermaid) => mermaid.render(id, code)) },
        parse(code: string) { return withMermaid(config, (mermaid) => mermaid.parse(code)) },
    }
}
