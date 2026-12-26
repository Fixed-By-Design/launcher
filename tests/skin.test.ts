import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestSignal } from '../src/installer/files.js'
import type { playerSkin as PlayerSkinSource } from '../src/electron/skin.js'
import { z } from 'zod'
import { sourceModule } from './source-fixture.js'

const texture = 'http://textures.minecraft.net/texture/abc'
const encoded = (textures: object) => ({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures })).toString('base64') }] })
const png = Buffer.from('89504e470d0a1a0a00', 'hex')
function skinFrom(profile: Response, image: Buffer = png) {
  const requested: string[] = []
  const { playerSkin } = sourceModule<{ playerSkin: typeof PlayerSkinSource }>(new URL('../src/electron/skin.ts', import.meta.url), {
    zod: { z }, '../installer/files.js': { requestSignal },
  }, { Buffer, fetch: async (url: string | URL) => { requested.push(String(url)); return requested.length === 1 ? profile : new Response(new Uint8Array(image)) } })
  return { skin: playerSkin('a'.repeat(32)), requested }
}

test('a player skin is downloaded over HTTPS from the texture server', async () => {
  const { skin, requested } = skinFrom(Response.json(encoded({ SKIN: { url: texture } })))
  assert.equal((await skin)?.slim, false)
  assert.match((await skin)!.image, /^data:image\/png;base64,/)
  assert.deepEqual(requested, ['https://sessionserver.mojang.com/session/minecraft/profile/' + 'a'.repeat(32), 'https://textures.minecraft.net/texture/abc'])
})

test('the arm width follows the player model', async () => {
  const slim = { SKIN: { url: texture, metadata: { model: 'slim' } } }
  assert.equal((await skinFrom(Response.json(encoded(slim))).skin)?.slim, true)
})

test('a player without a custom skin keeps the default head', async () => {
  assert.equal(await skinFrom(Response.json(encoded({}))).skin, undefined)
  assert.equal(await skinFrom(new Response(null, { status: 204 })).skin, undefined)
})

test('unexpected addresses, files and outages are refused', async () => {
  await assert.rejects(skinFrom(Response.json(encoded({ SKIN: { url: 'https://example.test/a.png' } }))).skin, /inattendue/)
  await assert.rejects(skinFrom(Response.json(encoded({ SKIN: { url: texture } })), Buffer.from('<html></html>')).skin, /invalide/)
  await assert.rejects(skinFrom(new Response('', { status: 429 })).skin, /indisponible/)
})
