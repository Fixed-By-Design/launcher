const { app, BrowserWindow, ipcMain, nativeImage } = require('electron')
const assert = require('node:assert/strict')
const { mkdir, writeFile } = require('node:fs/promises')
const { join, resolve } = require('node:path')
const option = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1] }
const renderer = resolve(option('--renderer') || join(__dirname, '../dist/renderer'))
const output = option('--output')
const profile = option('--profile')
if (!profile) throw new Error('Run this test through npm run test:ui')
app.setPath('userData', profile)
const base = {
  access: 'signed-out', busy: false, cancellable: false, running: false,
  runtimeReady: false, minecraftNeedsLogin: true, messageType: 'info',
  message: 'Connecte-toi pour accéder à ton launcher.', memoryMode: 'auto', memoryMb: 4096,
  maxMemoryMb: 6144, recommendedMemoryMb: 4096, launcherVersion: '0.1.0',
  update: 'idle', microsoftConfigured: true,
}
let state = { ...base }
let window
const actions = []
const evidence = []
const errors = []
let rejectMemory = false
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const evaluate = script => window.webContents.executeJavaScript(script)
async function resize(width, height) {
  window.setContentSize(width, height)
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await evaluate(`innerWidth === ${width} && innerHeight === ${height}`)) return
    await delay(50)
  }
  throw new Error(`The native window did not reach the requested ${width}x${height} content size`)
}
const emit = () => window.webContents.send('ui-test:state', state)
ipcMain.handle('ui-test:state', () => state)
ipcMain.handle('ui-test:action', (_event, name, args) => {
  actions.push({ name, args })
  if (name === 'setMemory') {
    if (rejectMemory) throw new Error('Test: settings write failed')
    state.memoryMode = args[0] === 'auto' ? 'auto' : 'manual'
    state.memoryMb = args[0] === 'auto' ? state.recommendedMemoryMb : args[0]
    emit()
  }
  if (name === 'checkUpdate') { state.update = 'current'; state.updateCheckedAt = new Date().toISOString(); emit() }
  if (name === 'cancelOperation') { state.busy = false; state.cancellable = false; state.deviceCode = undefined; state.operation = undefined; state.message = 'Connexion annulée.'; emit() }
})

const reduceMotion = value => window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: value ? 'reduce' : 'no-preference' }] })
async function capture(name, next) {
  if (next) { state = { ...base, ...next }; emit() }
  await delay(100)
  await evaluate(`document.getAnimations().forEach(animation => animation.finish())`)
  await delay(50)
  await evaluate(`window.scrollTo(0, 0)`)
  const snapshot = await evaluate(`(() => {
    const bounds = selector => {
      const e = document.querySelector(selector);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return {top:r.top,bottom:r.bottom,left:r.left,right:r.right};
    };
    return {
      width:innerWidth,height:innerHeight,clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
      active:document.activeElement.id || document.activeElement.className,
      device:bounds('.device-code'),settings:bounds('dialog[open]'),update:bounds('.update-banner'),
      play:bounds('.play'),gallery:bounds('.photo-gallery'),copy:bounds('.platform'),title:bounds('h1'),cancel:bounds('.cancel-operation'),footer:bounds('footer'),
      train:document.querySelector('.track').style.getPropertyValue('--train'),
      clipped:[...document.querySelectorAll('button, h1, .text, .error, .hint, .progress, .stops li, .disclaimer')].filter(e=>e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e=>e.textContent.trim()),
      small:[...document.querySelectorAll('button, select')].filter(e=>e.offsetParent && e.getBoundingClientRect().height < 44).map(e=>e.textContent.trim()),
      text:document.body.innerText,
      missingImages:[...document.images].filter(e=>!e.complete || !e.naturalWidth).map(e=>e.src)
    };
  })()`)
  assert.ok(snapshot.scrollWidth <= snapshot.clientWidth, name + ': horizontal overflow')
  assert.deepEqual(snapshot.missingImages, [], name + ': missing image')
  if (snapshot.play) assert.ok(snapshot.play.top >= 0 && snapshot.play.bottom <= snapshot.height, name + ': primary launch action must be visible')
  if (snapshot.cancel) assert.ok(snapshot.cancel.top >= 0 && snapshot.cancel.bottom <= snapshot.height, name + ': cancellation must be visible')
  assert.ok(snapshot.title.top >= snapshot.gallery.bottom, name + ': the scene and main content must not overlap')
  assert.ok(snapshot.footer.bottom <= snapshot.height, name + ': the whole window must be visible without scrolling')
  assert.match(snapshot.text, /non officiel, ni approuvé par Mojang ou Microsoft/, name + ': the unofficial notice must stay visible')
  assert.deepEqual(snapshot.clipped, [], name + ': clipped text')
  assert.deepEqual(snapshot.small, [], name + ': targets under 44 px')
  evidence.push({ name, ...snapshot })
  if (output) await writeFile(join(output, name + '.png'), (await window.webContents.capturePage()).toPNG())
  return snapshot
}

const colors = { green: [0, 160, 0, 255], blue: [200, 0, 0, 255], clear: [0, 0, 0, 0] }
function testSkin(height) {
  const pixels = Buffer.alloc(64 * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < 64; x++) {
    const hat = x >= 32 && y < 16
    const painted = height === 32 || (x >= 40 && x < 48 && y >= 8 && y < 12)
    pixels.set(!hat ? colors.green : painted ? colors.blue : colors.clear, (y * 64 + x) * 4)
  }
  return { image: nativeImage.createFromBitmap(pixels, { width: 64, height }).toDataURL(), slim: false }
}
const colorAt = (selector, x, y) => evaluate(`(() => {
  const image = document.querySelector('${selector}')
  const context = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight }).getContext('2d')
  context.drawImage(image, 0, 0)
  const [red, green, blue, alpha] = context.getImageData(${x}, ${y}, 1, 1).data
  return !alpha ? 'clear' : green > 60 && !red && !blue ? 'green' : blue > 60 && !red && !green ? 'blue' : 'other'
})()`)

app.whenReady().then(async () => {
  if (output) await mkdir(output, { recursive: true })
  window = new BrowserWindow({
    width: 1180, height: 748, useContentSize: true, enableLargerThanScreen: true, show: false,
    webPreferences: { preload: join(__dirname, '../tests/ui-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  })
  window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  await window.loadFile(join(renderer, 'index.html'))
  window.webContents.debugger.attach('1.3')
  await reduceMotion(false)
  await resize(1180, 748)
  await delay(400)
  const first = await capture('01-first-start')
  await resize(900, 632)
  await capture('01-minimum-first-start')
  await resize(1180, 748)
  const member = {
    access: 'allowed', discordName: 'Membre de test',
    release: { version: '1.9.1', versionId: 'MYxEsI5B', publishedAt: '2026-12-26T18:00:00.000Z', notes: '## Nouveautés\n- **Java** et `Fabric`\n[Notes](https://example.test)' },
  }
  const ready = { ...member, minecraftName: 'JoueurTest', minecraftNeedsLogin: false, runtimeReady: true, installedVersion: '1.9.1', message: 'Tout est prêt pour jouer.' }
  const readySnapshot = await capture('02-ready', ready)
  assert.equal(readySnapshot.gallery.bottom, first.gallery.bottom, 'Connected and disconnected views must share the same composition')
  assert.equal(first.train, '29.6')
  assert.equal(readySnapshot.train, '63')
  assert.equal(await evaluate(`document.querySelectorAll('.photo-gallery').length`), 1)
  assert.match(await evaluate(`document.querySelector('.scene-photo').src`), /towers/)
  await evaluate(`document.querySelectorAll('.scene-picker button')[0].click()`)
  assert.match(await evaluate(`document.querySelector('.scene-photo').src`), /panorama/)
  await evaluate(`document.querySelectorAll('.scene-picker button')[1].click()`)
  assert.match(await evaluate(`document.querySelector('.scene-photo').src`), /towers/)
  assert.equal(await evaluate(`/[#*]/.test(document.querySelector('.notes-body').textContent)`), false)
  assert.equal(await evaluate(`document.querySelector('.notes-dialog').open`), false)
  await evaluate(`document.querySelector('.release button').focus(); document.querySelector('.release button').click()`)
  assert.equal(await evaluate(`document.querySelector('.notes-dialog').open`), true)
  await evaluate(`document.querySelector('.notes-dialog .icon-button').click()`)
  assert.equal(await evaluate(`document.activeElement === document.querySelector('.release button')`), true)
  await evaluate(`document.querySelector('.icon-button').focus(); document.querySelector('.icon-button').click()`)
  let snapshot = await capture('03-settings')
  assert.equal(snapshot.active, 'memory')
  assert.ok(snapshot.settings.top >= 0 && snapshot.settings.bottom <= snapshot.height)
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('#memory option')].map(e=>e.value)`), ['auto', '2048', '4096', '6144'])
  assert.equal(await evaluate(`document.querySelector('#memory').value`), 'auto')
  await evaluate(`{ const select=document.querySelector('#memory'); select.value='6144'; select.dispatchEvent(new Event('change',{bubbles:true})) }`)
  await delay(60)
  assert.equal(state.memoryMb, 6144)
  assert.equal(state.memoryMode, 'manual')
  await capture('03-settings-manual')
  await evaluate(`{ const select=document.querySelector('#memory'); select.value='auto'; select.dispatchEvent(new Event('change',{bubbles:true})) }`)
  await delay(60)
  assert.equal(state.memoryMode, 'auto')
  assert.equal(state.memoryMb, 4096)
  assert.match(await evaluate(`document.querySelector('#memory option:checked').textContent`), /Auto, 4 Go/)
  assert.equal(await evaluate(`document.querySelector('.launch-context')`), null)
  rejectMemory = true
  await evaluate(`{ const select=document.querySelector('#memory'); select.value='6144'; select.dispatchEvent(new Event('change',{bubbles:true})) }`)
  await delay(60)
  assert.equal(await evaluate(`document.querySelector('#memory').value`), 'auto')
  assert.match(await evaluate(`document.querySelector('dialog [role="alert"]').textContent`), /Réessaie/)
  rejectMemory = false
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  for (let attempt = 0; attempt < 40 && !(await evaluate(`document.activeElement.className === 'icon-button'`)); attempt++) await delay(50)
  assert.equal(await evaluate(`document.querySelector('dialog').open`), false)
  assert.equal(await evaluate(`document.activeElement.className`), 'icon-button')

  await capture('03-modern-skin', { ...ready, minecraftSkin: testSkin(64) })
  assert.equal(await colorAt('.head', 4, 1), 'blue', 'The hat must cover the face where it is painted')
  assert.equal(await colorAt('.head', 4, 6), 'green', 'The face must show where the hat is not painted')
  assert.equal(await colorAt('.track .rider', 60, 100), 'green', 'The passenger must wear the skin of the player')
  assert.equal(await colorAt('.track .rider', 2, 2), 'clear')
  assert.equal(await evaluate(`document.querySelectorAll('.rider').length`), 2)
  const relief = nativeImage.createFromPath(join(__dirname, '../tests/fixtures/relief-skin.png'))
  await capture('03-relief-skin', { ...ready, minecraftSkin: { image: relief.toDataURL(), slim: true } })
  const drawn = nativeImage.createFromDataURL(await evaluate(`document.querySelector('.track .rider').src`)).toBitmap()
  const photographed = nativeImage.createFromPath(join(__dirname, '../tests/fixtures/relief-in-game.png')).toBitmap()
  let passenger = 0, different = 0
  for (let pixel = 0; pixel < drawn.length; pixel += 4) {
    if (drawn[pixel + 3] < 255) continue
    passenger++
    if ([0, 1, 2].some(channel => Math.abs(drawn[pixel + channel] - photographed[pixel + channel]) > 3)) different++
  }
  assert.ok(passenger > 35000, 'The passenger must be drawn with its relief')
  assert.equal(different, 0, 'A skin with a pierced second layer must match the same skin photographed in game')
  await capture('03-legacy-skin', { ...ready, minecraftSkin: testSkin(32) })
  assert.equal(await colorAt('.head', 4, 1), 'green', 'A legacy skin must not show its opaque second layer')
  assert.equal(await colorAt('.track .rider', 60, 100), 'green')
  await resize(900, 632)
  await capture('04-minimum-ready', ready)
  assert.equal(await evaluate(`document.querySelectorAll('.rider').length`), 0)
  assert.match(await evaluate(`document.querySelector('.track .train img').src`), /train\.webp/)
  await capture('04-minimum-first-install', { ...ready, runtimeReady: false, installedVersion: undefined, message: 'Minecraft, Java et le modpack seront installés avant de jouer.' })
  await capture('04-minimum-onboarding', { ...member, message: 'Connecte ton compte Minecraft Java.' })
  await capture('04-minimum-connecting', { ...member, busy: true, cancellable: true, operation: 'microsoft', message: 'Connexion à Microsoft…' })
  await capture('04-minimum-unconfigured', { ...member, microsoftConfigured: false, message: 'Connecte ton compte Minecraft Java.' })
  assert.equal(await evaluate(`document.querySelector('.play').disabled`), true)
  const code = { ...member, busy: true, cancellable: true, operation: 'microsoft', deviceCode: 'ABCD12345', deviceCodeExpiresAt: Date.now() + 600000, message: 'Saisis le code sur microsoft.com/link.' }
  snapshot = await capture('05-minimum-microsoft', code)
  assert.equal(snapshot.active, 'device-code')
  assert.ok(snapshot.device.top >= 0 && snapshot.device.bottom <= snapshot.height, 'The complete code and controls must be visible')
  await evaluate(`document.querySelector('.copy-code').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'copyDeviceCode')
  assert.match(await evaluate(`document.querySelector('.copy-code').textContent`), /copié/)
  snapshot = await capture('05-minimum-microsoft-copied')
  assert.ok(snapshot.device.bottom <= snapshot.height, 'Copy feedback must not hide the Microsoft controls')
  await evaluate(`document.querySelector('.actions .primary').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'openMicrosoftLogin')
  await evaluate(`document.querySelector('.cancel-operation').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'cancelOperation')
  assert.equal(await evaluate(`!!document.querySelector('.device-code')`), false)

  await capture('06-expired-account', { ...ready, minecraftNeedsLogin: true, messageType: 'error', message: 'Reconnecte ton compte Microsoft.' })
  assert.match(await evaluate(`document.querySelector('.play').textContent`), /Reconnecter Microsoft/)
  await evaluate(`document.querySelector('.play').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'microsoftLogin')
  await capture('07-download', { ...ready, runtimeReady: false, operation: 'install', busy: true, cancellable: true, message: 'Téléchargement du modpack…' })
  assert.equal(await evaluate(`document.querySelector('[role="progressbar"]').hasAttribute('aria-valuenow')`), false)
  assert.equal(await evaluate(`!!document.querySelector('.cancel-operation')`), true)
  const installing = { ...ready, runtimeReady: false, operation: 'install', busy: true, cancellable: true }
  assert.equal((await capture('07-download-files', { ...installing, progress: 31, message: 'Vérification des fichiers · 57 / 84' })).train, '77.8')
  snapshot = await capture('07-download-between-steps', { ...installing, message: 'Installation de Fabric 0.19.2…' })
  assert.equal(snapshot.train, '77.8', 'The train must not move back while a step has no measurable progress')
  assert.match(snapshot.text, /31\s%/)
  await capture('07-paused', { ...ready, runtimeReady: false, installedVersion: undefined, preparationPaused: true, message: 'La préparation est en pause. Tu peux la reprendre quand tu veux.' })
  assert.match(await evaluate(`document.querySelector('.play').textContent`), /Reprendre/)
  await capture('07-disk-full', { ...ready, runtimeReady: false, preparationPaused: true, messageType: 'error', message: 'Le disque est plein. Libère de l’espace, puis reprends la préparation.' })
  assert.match(await evaluate(`document.querySelector('.platform [role="alert"]').textContent`), /disque est plein/)
  assert.equal(await evaluate(`document.querySelectorAll('.banner')[2].src.includes('problem')`), true)
  await capture('07-new-version', { ...ready, runtimeReady: false, installedVersion: '1.9.0', message: 'Minecraft, Java et le modpack seront installés avant de jouer.' })
  assert.match(await evaluate(`document.querySelector('.play').textContent`), /Mettre à jour/)
  await capture('08-commit', { ...installing, cancellable: false, progress: 47.5, message: 'Application de la mise à jour…' })
  assert.equal(await evaluate(`!!document.querySelector('.cancel-operation')`), false)

  snapshot = await capture('09-updater-error', { ...ready, update: 'error', updateMessage: 'Impossible de vérifier la mise à jour. Réessaie.' })
  assert.ok(snapshot.update.top >= 0 && snapshot.update.bottom <= snapshot.height)
  await evaluate(`document.querySelector('.update-banner button').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'checkUpdate')
  assert.equal(await evaluate(`!!document.querySelector('.update-banner')`), false)
  snapshot = await capture('09-updater-manual', { ...ready, update: 'manual', updateMessage: 'La nouvelle version du launcher ne s’installe pas toute seule.' })
  assert.ok(snapshot.update.top >= 0 && snapshot.update.bottom <= snapshot.height)
  await evaluate(`document.querySelector('.update-banner button').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'downloadUpdate')
  await capture('10-updater-ready-running', { ...ready, running: true, update: 'ready', message: 'Minecraft est en cours d’exécution.' })
  assert.equal(await evaluate(`document.querySelector('.update-banner button').disabled`), true)
  await evaluate(`document.querySelector('.icon-button').click()`)
  snapshot = await capture('11-minimum-settings-running')
  assert.ok(snapshot.settings.top >= 0 && snapshot.settings.bottom <= snapshot.height)
  assert.equal(await evaluate(`document.querySelector('#memory').disabled`), true)
  await evaluate(`document.querySelector('dialog').close()`)
  await capture('12-large-memory', { ...ready, memoryMode: 'auto', memoryMb: 8192, recommendedMemoryMb: 8192, maxMemoryMb: 14336 })
  await evaluate(`document.querySelector('.icon-button').click()`)
  snapshot = await capture('12-large-memory-settings')
  assert.match(await evaluate(`document.querySelector('#memory option:checked').textContent`), /Auto, 8 Go/)
  assert.ok(snapshot.settings.top >= 0 && snapshot.settings.bottom <= snapshot.height)
  await evaluate(`document.querySelector('dialog').close()`)
  await capture('13-preserved-memory', { ...ready, memoryMode: 'manual', memoryMb: 6144, preferredMemoryMb: 12288 })
  await evaluate(`document.querySelector('.icon-button').click()`)
  snapshot = await capture('13-preserved-memory-settings')
  assert.match(await evaluate(`document.querySelector('dialog .notice').textContent`), /12 Go reste enregistré/)
  assert.ok(snapshot.settings.top >= 0 && snapshot.settings.bottom <= snapshot.height)
  await evaluate(`document.querySelector('dialog').close()`)
  await capture('14-discord-pending', { access: 'pending', busy: true, cancellable: true, operation: 'discord', message: 'Termine la connexion dans ton navigateur.' })
  await evaluate(`document.querySelector('.reopen').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'openDiscordLogin')
  await capture('15-discord-denied', { access: 'denied', message: 'Ce compte n’est pas autorisé à accéder au launcher.' })
  await evaluate(`document.querySelector('.play').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'discordLogin')
  await capture('16-access-outage', { access: 'unavailable', messageType: 'error', message: 'Le service de connexion est indisponible.' })
  assert.equal(await evaluate(`document.querySelectorAll('.platform button').length`), 1)
  await evaluate(`document.querySelector('.play').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'refresh')
  await capture('17-crash', { ...ready, crashed: true, messageType: 'error', message: 'Minecraft s’est fermé avec une erreur. Les journaux sont dans le dossier du jeu.' })
  await evaluate(`document.querySelector('.actions .secondary').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'openLogs')
  await resize(1180, 748)
  await capture('17-crash-wide')
  assert.match(await evaluate(`document.querySelector('.scene-photo').src`), /panorama/)
  const trainBox = () => evaluate(`(() => { const { left, right } = document.querySelector('.track .train').getBoundingClientRect(); return { left, right, width: innerWidth } })()`)
  await capture('17-ready-before-playing', ready)
  await evaluate(`window.realTimeout = setTimeout; window.setTimeout = (action, ms) => ms > 40000 ? (window.visit = action, 0) : realTimeout(action, ms); true`)
  await capture('17-playing', { ...ready, running: true, message: 'Minecraft est en cours d’exécution.' })
  let train = await trainBox()
  assert.ok(train.left >= train.width, 'The train must leave the window while the game runs')
  const visitWhile = hidden => evaluate(`Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); visit(); document.querySelector('.track .train').getAnimations().length`)
  assert.equal(await visitWhile(true), 0, 'The train must not run in a hidden window')
  await reduceMotion(true)
  assert.equal(await visitWhile(false), 0, 'The train must stay away when the system reduces motion')
  await reduceMotion(false)
  assert.equal(await visitWhile(false), 1)
  await evaluate(`window.setTimeout = realTimeout; true`)
  await evaluate(`{ const [visit] = document.querySelector('.track .train').getAnimations(); visit.pause(); visit.currentTime = 4500; true }`)
  train = await trainBox()
  assert.ok(train.left > 0 && train.right < train.width, 'The train must pass by again')
  if (output) await writeFile(join(output, '17-visit.png'), (await window.webContents.capturePage()).toPNG())
  await evaluate(`document.querySelector('.track .train').getAnimations().forEach(visit => visit.finish())`)
  state = { ...base, ...ready }; emit()
  const holdArrival = `(() => {
    const arrival = document.querySelector('.track .train').getAnimations().find(animation => !(animation instanceof CSSTransition))
    if (!arrival) return false
    arrival.pause(); arrival.currentTime = 0
    return true
  })()`
  for (let attempt = 0; attempt < 40 && !(await evaluate(holdArrival)); attempt++) await delay(50)
  train = await trainBox()
  assert.ok(train.right <= 1, 'The train must come back from the left when the game closes')
  await capture('17-back', ready)
  train = await trainBox()
  assert.ok(Math.abs(train.right / train.width - .63) < .01, 'The train must stop at the platform')
  await capture('17-download-wide', { ...installing, progress: 62, message: 'Ressources Minecraft · 980 / 4085' })
  await capture('17-code-wide', code)
  await resize(1920, 1048)
  await capture('17-large', ready)
  await resize(1180, 748)
  const longNotes = '## Fixed SMP 1.10.0\n\n### New\n\n- **Rail networks** (Minecarts Overhaul 0.6.0). Chain carts together and cut them with an axe. Fly a banner on a locomotive, and a detector rail with the same banner beside it sorts trains at a junction.\n- **Elytra** (Exploration Reloaded 0.5.0). Gliders everywhere, wings that beat with Space in the End only.\n- **Goat mounts**. Space charges a jump, R prepares and releases the ram.\n\n### Server\n\n- Adds ServerCore and Fabric Per Player Spawns. Breeding now stops at 32 animals of a kind, or 32 villagers, within 64 blocks.\n- FancyMenu is now client-only.\n\nHosting your own server: update it before the clients.'
  await capture('18-notes', { ...ready, release: { ...ready.release, version: '1.10.0', notes: longNotes } })
  await evaluate(`document.querySelector('.release button').click()`)
  await evaluate(`document.querySelector('.notes-dialog > div > .text-button').click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'openReleaseNotes')
  await capture('18-notes-expanded')
  await evaluate(`document.querySelector('.notes-dialog').close(); document.querySelector('.icon-button').click()`)
  await evaluate(`document.querySelectorAll('.maintenance-actions button')[1].click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'openLogs')
  await evaluate(`document.querySelectorAll('.maintenance-actions button')[2].click()`)
  await delay(60)
  assert.equal(actions.at(-1).name, 'install')
  assert.equal(await evaluate(`document.querySelector('dialog').open`), false)
  assert.deepEqual(errors, [])
  if (output) await writeFile(join(output, 'evidence.json'), JSON.stringify({ evidence, actions, errors }, null, 2))
  console.log(`UI regression checks passed: ${evidence.length} rendered states, shared composition, visible actions, keyboard focus, cancellation, account recovery, automatic/manual memory, updates and production assets.`)
  app.exit(0)
}).catch(error => { console.error(error, { rendererErrors: errors }); app.exit(1) })
