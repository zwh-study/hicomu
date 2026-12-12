import { describe, expect, it } from 'vitest'
import { buildPluginSrcDoc, PLUGIN_MESSAGE_SKIN } from '../lib/plugin-runtime'
import { sanitizeSpaceSkin } from '../lib/portal-config'

describe('community plugin sandbox document', () => {
  it('puts the deny-by-default CSP and SDK before a full document’s first script', () => {
    const doc = buildPluginSrcDoc(
      '<!doctype html><html><head><script>window.early = true</script></head><body>x</body></html>',
    )
    const cspAt = doc.indexOf('Content-Security-Policy')
    const sdkAt = doc.indexOf('window.hic = api')
    const userAt = doc.indexOf('window.early')
    expect(cspAt).toBeGreaterThan(-1)
    expect(sdkAt).toBeGreaterThan(-1)
    expect(userAt).toBeGreaterThan(-1)
    expect(cspAt).toBeLessThan(userAt)
    expect(sdkAt).toBeLessThan(userAt)
    expect(doc).toContain("default-src 'none'")
    expect(doc).toContain("connect-src 'none'")
    expect(doc).toContain("script-src 'unsafe-inline'")
  })

  it('wraps a bare fragment in a document with the same boundary', () => {
    const doc = buildPluginSrcDoc('<h1>hi</h1>')
    expect(doc.startsWith('<!doctype html>')).toBe(true)
    expect(doc).toContain('Content-Security-Policy')
    expect(doc).toContain('<body><h1>hi</h1></body>')
  })

  it('adds a head when a full document has none', () => {
    const doc = buildPluginSrcDoc('<html><body><script>1</script></body></html>')
    expect(doc).toContain('<head>')
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<body>'))
  })

  it('exposes hic.room, hic.media.upload, hic.bus, and hic.ui.fullscreen on the sandbox SDK', () => {
    const doc = buildPluginSrcDoc('<div>rpg</div>')
    expect(doc).toContain('setPresence')
    expect(doc).toContain('onPresence')
    expect(doc).toContain('media:')
    expect(doc).toContain('bus:')
    expect(doc).toContain('ui.fullscreen')
    expect(doc).toContain('setSkin')
    expect(doc).toContain(PLUGIN_MESSAGE_SKIN)
  })

  it('sanitizes space theme-skin tokens and strips unsafe CSS or disallowed variables', () => {
    const clean = sanitizeSpaceSkin({
      primary: '#ec4899',
      radius: 20,
      blurPx: 14,
      surfaceOpacity: 0.75,
      tone: 'dark',
      pluginId: 'cp-aabbccddeeff',
      bgGradient: 'linear-gradient(135deg, #1e1b4b, #312e81)',
      customVars: {
        '--hc-surface': 'rgba(30, 27, 75, 0.78)',
        '--hc-text': '#f8fafc',
        '--evil-var': 'red',
        '--hc-bg': 'url(https://evil.test/x); color: red',
      },
    })
    expect(clean.primary).toBe('#ec4899')
    expect(clean.radius).toBe(20)
    expect(clean.blurPx).toBe(14)
    expect(clean.surfaceOpacity).toBe(0.75)
    expect(clean.tone).toBe('dark')
    expect(clean.pluginId).toBe('cp-aabbccddeeff')
    expect(clean.customVars).toEqual({
      '--hc-surface': 'rgba(30, 27, 75, 0.78)',
      '--hc-text': '#f8fafc',
    })
  })
})
