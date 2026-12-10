import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anchorNavigationEvent, installKeyboardScrollRestore } from '../src/scroll-target.ts'

function fixture(t, touch = true) {
    const viewport = Object.assign(new EventTarget(), { height: 800, scale: 1 })
    const browser = Object.assign(new EventTarget(), {
        visualViewport: viewport, innerWidth: 390, innerHeight: 800, scrollY: 120,
        matchMedia: query => ({ matches: touch && query.includes('pointer: coarse') }),
        scrollTo({ top, behavior }) {
            this.scrollY = top
            this.behavior = behavior
        },
    })
    const editor = Object.assign(new EventTarget(), {
        ownerDocument: { defaultView: browser }, isContentEditable: true, scrollTop: 80,
        matches: () => true,
        scrollTo({ top }) { this.scrollTop = top },
    })
    const stop = installKeyboardScrollRestore(editor)
    if (stop) t.after(stop)
    function resize(height) {
        viewport.height = height
        viewport.dispatchEvent(new Event('resize'))
    }
    return { editor, browser, viewport, resize, stop }
}

test('keyboard dismissal restores both scroll offsets even after blur and multiple resize events', t => {
    const { editor, browser, resize } = fixture(t)
    editor.dispatchEvent(new Event('pointerdown'))
    browser.scrollY = 300
    editor.dispatchEvent(new Event('focus'))
    resize(500)
    editor.scrollTop = 220
    editor.dispatchEvent(new Event('pointerdown'))
    resize(430)
    editor.matches = () => false
    editor.dispatchEvent(new Event('blur'))
    resize(800)
    assert.equal(browser.scrollY, 120)
    assert.equal(browser.behavior, 'instant')
    assert.equal(editor.scrollTop, 80)
})

test('WebView can reopen the keyboard with the editor still focused', t => {
    const { editor, browser } = fixture(t)
    for (const initial of [120, 250]) {
        browser.scrollY = initial
        editor.dispatchEvent(new Event('pointerdown'))
        browser.innerHeight = 480
        browser.dispatchEvent(new Event('resize'))
        browser.scrollY += 200
        browser.innerHeight = 800
        browser.dispatchEvent(new Event('resize'))
        assert.equal(browser.scrollY, initial)
        assert.equal(browser.behavior, 'smooth')
    }
})

test('manual scrolling, outline navigation and cleanup cancel a pending return', t => {
    for (const event of ['touchmove', 'wheel', anchorNavigationEvent, 'unmount']) {
        const { editor, browser, resize, stop } = fixture(t)
        editor.dispatchEvent(new Event('focus'))
        resize(450)
        if (event === 'unmount') stop()
        else (event === anchorNavigationEvent ? editor : browser).dispatchEvent(new Event(event))
        browser.scrollY = 650
        resize(800)
        assert.equal(browser.scrollY, 650, event)
    }
})

test('read-only mode, desktop resizing, browser toolbars, rotation and zoom do not restore old positions', t => {
    for (const cause of ['readonly', 'desktop', 'toolbar', 'rotation', 'zoom']) {
        const { editor, browser, viewport, resize } = fixture(t, cause !== 'desktop')
        editor.isContentEditable = cause !== 'readonly'
        editor.dispatchEvent(new Event('focus'))
        if (cause === 'rotation') browser.innerWidth = 800
        if (cause === 'zoom') viewport.scale = 2
        resize(cause === 'toolbar' ? 750 : 400)
        browser.scrollY = 330
        viewport.scale = 1
        browser.innerWidth = 390
        resize(800)
        assert.equal(browser.scrollY, 330, cause)
    }
})
