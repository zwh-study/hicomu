// Run only with an isolated HiComu data directory and an already running instance.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const { BASE_URL, CHROME_BIN, HICOMU_DATA_DIR, HICOMU_STUDIO_SMOKE } = process.env
assert(BASE_URL && CHROME_BIN && HICOMU_DATA_DIR && HICOMU_STUDIO_SMOKE === 'isolated',
  'Set BASE_URL, CHROME_BIN, HICOMU_DATA_DIR, and HICOMU_STUDIO_SMOKE=isolated for a disposable instance')
const base = new URL(BASE_URL).origin
const invite = execFileSync(process.execPath, ['scripts/mint-invite.mjs'], { encoding: 'utf8' }).trim()
const username = `studio_${Date.now().toString(36)}`
const password = 'isolated-smoke-pass-123'
const signup = await fetch(`${base}/api/auth/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username, password, invite }),
})
assert.equal(signup.status, 201, await signup.text())
const [cookie] = signup.headers.get('set-cookie').split(';')
const separator = cookie.indexOf('=')
const profile = await mkdtemp(path.join(tmpdir(), 'hicomu-studio-chrome-'))
const chrome = spawn(CHROME_BIN, ['--headless', '--disable-gpu', '--no-first-run', '--window-size=1440,1000', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
let ws
try {
  let port
  for (let i = 0; i < 50 && !port; i++) {
    port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0]
    if (!port) await sleep(100)
  }
  assert(port, 'Chrome did not start')
  const tabs = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
  ws = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  const pending = new Map()
  const writes = []
  let sequence = 0
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
    if (message.method === 'Network.requestWillBeSent' && message.params.request.method === 'PATCH' && message.params.request.url.endsWith('/portal')) {
      writes.push(JSON.parse(message.params.request.postData ?? '{}'))
    }
  }
  async function call(method, params) {
    const message = await new Promise((resolve) => {
      pending.set(++sequence, resolve)
      ws.send(JSON.stringify({ id: sequence, method, params }))
    })
    if (message.error) throw new Error(JSON.stringify(message.error))
    return message.result
  }
  async function js(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  async function wait(expression, description) {
    for (let i = 0; i < 65; i++) {
      if (await js(expression)) return
      await sleep(100)
    }
    throw new Error(`${description}; focus=${await js('document.activeElement?.outerHTML?.slice(0,220)')}`)
  }
  const button = (label) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`
  const click = (label) => js(`${button(label)}.click()`)
  const cells = `Array.from(document.querySelectorAll('.hc-portal-grid-editor [data-module-id]'))`
  // Measure within the canvas: focusing a control can scroll the surrounding app shell.
  const rects = () => js(`(()=>{const c=document.querySelector('.hc-studio-canvas').getBoundingClientRect();return ${cells}.map(el=>{const r=el.getBoundingClientRect();return [r.x-c.x,r.y-c.y,r.width,r.height]})})()`)
  function unchanged(before, after) {
    assert.equal(after.length, before.length)
    before.forEach((r, i) => r.forEach((value, j) => assert(Math.abs(value - after[i][j]) <= 1, `Canvas cell ${i} moved or resized: ${r} → ${after[i]}`)))
  }
  const key = async (value, code, virtual) => {
    const params = { key: value, code, windowsVirtualKeyCode: virtual }
    await call('Input.dispatchKeyEvent', { type: 'keyDown', ...params, ...(value === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) })
    await call('Input.dispatchKeyEvent', { type: 'keyUp', ...params })
  }
  async function go(url) {
    await call('Page.navigate', { url: `${base}${url}` })
    await wait(`location.pathname===${JSON.stringify(url)} && document.readyState==='complete'`, `did not load ${url}`)
  }

  const home = `/h/${username}`
  const studio = `${home}/settings/layout`
  await call('Network.enable')
  await call('Network.setCookie', { url: base, name: cookie.slice(0, separator), value: cookie.slice(separator + 1) })
  const appearance = `document.querySelector('.hc-settings-appearance')`
  const trigger = button('外观设置')
  const panel = `document.getElementById(${trigger}?.getAttribute('aria-controls'))`
  const categories = () => js(`[...${panel}.querySelectorAll('button[aria-pressed]')].map(b => b.textContent.trim())`)
  const previewOffset = () => js(`document.querySelector('.hc-studio-canvas').getBoundingClientRect().top - ${appearance}.getBoundingClientRect().top`)
  async function checkAppearance(expectedCategories) {
    await wait(`!!${appearance} && Object.keys(${appearance}).some(k=>k.startsWith('__reactProps$'))`, 'Appearance did not hydrate')
    assert.equal(await js(`${appearance}.getBoundingClientRect().height`), 48, 'Closed appearance toolbar must be 48px')
    assert.equal(await js(`${appearance}.querySelectorAll('button').length`), 1, 'Expected one closed appearance control')
    assert.equal(await js(`!!${appearance}.querySelector('input:not([hidden]), textarea')`), false, 'A form renders before opening')
    assert.equal(await js(`${trigger}?.getAttribute('aria-expanded')`), 'false')
    const before = await previewOffset()
    await js(`${trigger}.focus()`)
    await key('Enter', 'Enter', 13)
    await wait(`${trigger}.getAttribute('aria-expanded') === 'true' && !!${panel}`, 'Keyboard could not open appearance')
    assert.deepEqual(await categories(), expectedCategories)
    assert.equal(await js(`${panel}.querySelector('[aria-pressed="true"]').textContent`), '基本信息')
    assert.equal(await previewOffset(), before, 'Opening appearance moved the preview')
    assert(await js(`(() => { const r = ${panel}.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= ${trigger}.getBoundingClientRect().bottom })()`), 'The popover does not fit below the trigger')
    await click('主题')
    await wait(`!!${panel}?.querySelector('input[type=color]')`, 'Theme form did not replace basic info')
    assert.equal(await js(`!!${panel}.querySelector('textarea')`), false, 'More than one form is shown')
    assert.equal(await previewOffset(), before, 'Changing category moved the preview')
    await js(`${panel}.querySelector('button[aria-pressed="true"]').focus()`)
    await key('Escape', 'Escape', 27)
    await wait(`${trigger}.getAttribute('aria-expanded') === 'false'`, 'Escape did not close appearance')
    assert(await js(`document.activeElement === ${trigger}`), 'Escape did not restore focus to the trigger')
    await click('外观设置')
    await wait(`${trigger}.getAttribute('aria-expanded') === 'true'`, 'Appearance did not reopen')
    await js(`document.querySelector('.hc-page-title').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
    await wait(`${trigger}.getAttribute('aria-expanded') === 'false'`, 'Outside pointer interaction did not close appearance')
    assert.equal(await previewOffset(), before, 'Dismissing appearance moved the preview')
  }

  const communitySlug = `studio-${Date.now().toString(36)}`
  const createCommunity = await fetch(`${base}/api/communities`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: '浮层验收社区', slug: communitySlug, visibility: 'private' }),
  })
  const created = await createCommunity.json()
  assert.equal(createCommunity.status, 201, JSON.stringify(created))
  const communityStudio = `/c/${communitySlug}/settings/layout`
  await go(communityStudio)
  await wait(`!!${button('跳过引导')}`, 'Onboarding did not become ready')
  await click('跳过引导')
  await wait(`!${button('跳过引导')}`, 'Onboarding did not close')
  await checkAppearance(['基本信息', '头像', '主题', '样式'])
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true })
  await checkAppearance(['基本信息', '头像', '主题', '样式'])
  await call('Emulation.clearDeviceMetricsOverride')

  await click('外观设置')
  const intro = `${panel}.querySelector('textarea')`
  await js(`${intro}.focus()`)
  await call('Input.insertText', { text: '浮层内的未保存草稿' })
  await click('样式')
  await wait(`!!${button('保存样式')}`, 'Style editor did not open in the same panel')
  await click('外观设置')
  await wait(`${trigger}.getAttribute('aria-expanded') === 'false'`, 'Trigger did not close appearance')
  await click('外观设置')
  await wait(`${intro}?.value === '浮层内的未保存草稿'`, 'The draft was lost after switching or closing')
  await click('保存基本信息')
  await wait(`${panel}.querySelector('[role=status]')?.textContent === '基本信息已保存'`, 'Appearance save did not report success')
  await click('头像')
  await wait(`!!${panel}.querySelector('input[type=file]')`, 'Avatar upload is not available')
  await js(`(() => {
    const input = ${panel}.querySelector('input[type=file]')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    canvas.getContext('2d').fillRect(0, 0, 16, 16)
    const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0))
    const files = new DataTransfer()
    files.items.add(new File([bytes], 'avatar.png', { type: 'image/png' }))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await wait(`!!${button('移除图片')}`, 'Uploaded avatar did not appear')
  await click('移除图片')
  await wait(`${panel}.querySelector('[role=status]')?.textContent === '已恢复为主题色头像'`, 'Removing the avatar did not report success')
  const community = await fetch(`${base}/api/communities/${created.community.id}`, { headers: { cookie } }).then(r => r.json())
  assert.equal(community.community.intro, '浮层内的未保存草稿')
  assert.equal(community.community.avatarImage ?? null, null)

  await go(home)
  assert.equal(await js(`!!document.querySelector('.hc-portal-grid')`), false, 'Legacy home changed before opt-in')
  await go(studio)
  await checkAppearance(['基本信息', '主题'])
  await wait(`${cells}.length >= 2`, 'Unified canvas did not show both modules')
  await wait(`Object.keys(${cells}[0]).some(k=>k.startsWith('__reactProps$'))`, 'Canvas did not hydrate')
  assert.equal(await js(`!!${button('管理模块')}`), false, 'A second editor is still accessible')

  async function dialogRoundTrip(mobile) {
    const before = await rects()
    const select = `document.querySelector('[aria-label^="选择模块："]')`
    assert(await js(`!!${select}`), 'Canvas has no dedicated selection control')
    await js(`${select}.focus()`)
    await key('Enter', 'Enter', 13)
    await wait(`${cells}[0].dataset.selected==='true'`, 'Keyboard could not select the first module')
    unchanged(before, await rects())
    const beforeWrites = writes.length
    await js(`${button('设置')}.focus()`)
    await key('Enter', 'Enter', 13)
    await wait(`!!document.querySelector('dialog[open]')`, 'Settings did not open a dialog')
    unchanged(before, await rects())
    if (mobile) assert(await js(`document.querySelector('dialog[open]').getBoundingClientRect().width >= innerWidth - 1`), 'Mobile settings are not full screen')
    await key('Tab', 'Tab', 9)
    assert(await js(`document.querySelector('dialog[open]').contains(document.activeElement)`), 'Tab escaped settings')
    await key('Escape', 'Escape', 27)
    await wait(`!document.querySelector('dialog[open]')`, 'Escape did not close settings')
    assert.equal(await js('document.activeElement.textContent.trim()'), '设置', 'Focus did not return to the opener')
    assert.equal(writes.length, beforeWrites, 'Cancelled settings wrote to the portal')
    unchanged(before, await rects())
  }

  await dialogRoundTrip(false)
  await click('发布此布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not publish the canvas')
  const resize = `document.querySelector('[aria-label^="缩放："]')`
  await js(`${resize}.focus()`)
  for (let i = 0; i < 10; i++) await key('ArrowLeft', 'ArrowLeft', 37)
  await wait(`${cells}[0].style.gridColumn.endsWith('span 2')`, 'Keyboard resize failed')
  const move = `document.querySelector('[aria-label^="移动："]')`
  await js(`${move}.scrollIntoView({block:'center'})`)
  await sleep(150)
  const drag = await js(`(()=>{const h=${move}.getBoundingClientRect(),g=document.querySelector('.hc-portal-grid-editor .hc-portal-grid');return {x:h.x+h.width/2,y:h.y+h.height/2,dx:(g.getBoundingClientRect().width+parseFloat(getComputedStyle(g).columnGap))/4}})()`)
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x: drag.x, y: drag.y })
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', buttons: 1, x: drag.x + drag.dx, y: drag.y })
  await wait(`!!document.querySelector('.hc-portal-guide-x')`, 'Quarter-width guide did not appear')
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: drag.x + drag.dx, y: drag.y })
  await wait(`!document.querySelector('.hc-portal-guide-x')&&${cells}[0].style.gridColumn.startsWith('4 /')`, 'Drag did not snap and dismiss its guide')
  await click('保存布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not save the changed grid')
  const beforeRestore = writes.length
  await click('恢复旧排布')
  await wait(`!!document.querySelector('.hc-portal-legacy-preview')`, 'Restore preview missing')
  assert.equal(writes.length, beforeRestore, 'Restore preview wrote to the portal')
  await click('确认恢复旧排布')
  await wait(`!!${button('发布双端布局')}`, 'Could not restore legacy publication')
  await go(home)
  assert.equal(await js(`!!document.querySelector('.hc-portal-grid')`), false, 'Legacy publication was not used on the home page')
  await go(studio)
  await wait(`!!${button('发布双端布局')}`, 'Did not retain the saved canvas while restored')
  await click('发布双端布局')
  await click('确认发布双端布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not republish the saved canvas')

  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true })
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await click('手机')
  await dialogRoundTrip(true)
  assert(await js(`(()=>{const b=${button('设置')}; const s=getComputedStyle(b); return s.appearance==='none' && parseFloat(s.borderTopLeftRadius)>0})()`), 'Editor actions use unstyled browser buttons')
  await click('本端隐藏')
  await click('保存布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not save mobile-only hide')
  await call('Emulation.clearDeviceMetricsOverride')
  await go(home)
  await wait(`document.querySelector('[data-portal-device=desktop] [data-module-id]').style.gridColumn.startsWith('4 /')`, 'Mobile hide or legacy restore displaced the saved desktop grid')
  assert.equal(await js(`!!document.querySelector('.hc-portal-grid-editor, .hc-portal-grid-handle, [data-selected]')`), false, 'Editor chrome leaked to visitors')
  await go(studio)
  await wait(`${cells}.length===2 && Object.keys(${cells}[0]).some(k=>k.startsWith('__reactProps$'))`, 'Desktop canvas did not reload')
  await js(`document.querySelector('.hc-portal-module-inventory summary').click()`)
  await click('固定文字')
  await wait(`${cells}.length===3 && !!${button('保存布局')}`, 'Adding a text module did not place it on this device')
  await click('保存布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not save placement of the new text module')
  await js(`document.querySelector('[aria-label="选择模块：固定文字"]').click()`)
  await click('设置')
  await wait(`!!document.querySelector('dialog[open] textarea')`, 'Text settings are not available on the new canvas')
  await js(`document.querySelector('dialog[open] textarea').focus()`)
  await call('Input.insertText', { text: '从新画布修改的内容' })
  await click('保存设置')
  await wait(`!document.querySelector('dialog[open]') && document.querySelector('.hc-portal-grid-editor').textContent.includes('从新画布修改的内容')`, 'Saving text settings did not update the preview')
  await click('复制')
  await wait(`${cells}.length===4 && !!${button('保存布局')}`, 'Duplicate did not get an independent placement')
  await click('保存布局')
  await wait(`!!${button('恢复旧排布')}`, 'Could not save the duplicate placement')
  await js(`window.confirm=()=>false; document.querySelectorAll('[aria-label="选择模块：固定文字"]')[1].click()`)
  await click('移除')
  await wait(`!!document.querySelector('.hc-portal-remove-dialog[open]')`, 'Removal is not confirmed in the studio dialog')
  await click('确认移除')
  await wait(`${cells}.length===3 && !!${button('恢复旧排布')}`, 'Removal did not update the unified canvas')
  // Promote only the disposable account in the isolated fixture, then obtain an admin session.
  const usersPath = path.join(HICOMU_DATA_DIR, 'users.json')
  const users = JSON.parse(await readFile(usersPath, 'utf8'))
  users.users.find(user => user.username === username).siteRole = 'admin'
  await writeFile(`${usersPath}.tmp`, JSON.stringify(users))
  await rename(`${usersPath}.tmp`, usersPath)
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  assert.equal(login.status, 200, await login.text())
  const session = login.headers.get('set-cookie').split(';')[0]
  await call('Network.setCookie', { url: base, name: cookie.slice(0, separator), value: session.slice(separator + 1) })
  await go('/explore/settings/layout')
  await checkAppearance(['基本信息', '主题'])
  console.log('Studio smoke passed: 48px appearance popover for community, home and explore; no preview shift on desktop/mobile; keyboard, drafts, save and avatar; existing canvas and publication flows.')
} finally {
  ws?.close()
  if (chrome.exitCode === null) {
    chrome.kill()
    await new Promise((resolve) => chrome.once('exit', resolve))
  }
  await rm(profile, { recursive: true, force: true })
}
