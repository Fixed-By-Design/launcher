import { z } from 'zod'
import { requestSignal } from '../installer/files.js'
import type { PlayerSkin } from '../shared/contracts.js'

const pngSignature = '89504e470d0a1a0a'
const profileSchema = z.object({ properties: z.array(z.object({ name: z.string(), value: z.string() })) })
const texturesSchema = z.object({ textures: z.object({ SKIN: z.object({ url: z.string().url(), metadata: z.object({ model: z.string() }).optional() }).optional() }) })

export async function playerSkin(id: string): Promise<PlayerSkin | undefined> {
  const response = await fetch('https://sessionserver.mojang.com/session/minecraft/profile/' + id, { signal: requestSignal() })
  if (!response.ok) throw new Error('Profil Minecraft indisponible.')
  if (response.status === 204) return undefined
  const textures = profileSchema.parse(await response.json()).properties.find(property => property.name === 'textures')
  if (!textures) return undefined
  const skin = texturesSchema.parse(JSON.parse(Buffer.from(textures.value, 'base64').toString('utf8'))).textures.SKIN
  if (!skin) return undefined
  const url = new URL(skin.url)
  if (url.hostname !== 'textures.minecraft.net') throw new Error('Adresse de skin inattendue.')
  url.protocol = 'https:'
  const image = await fetch(url, { signal: requestSignal() })
  if (!image.ok) throw new Error('Skin indisponible.')
  const png = Buffer.from(await image.arrayBuffer())
  if (png.length > 65536 || png.subarray(0, 8).toString('hex') !== pngSignature) throw new Error('Skin invalide.')
  return { image: 'data:image/png;base64,' + png.toString('base64'), slim: skin.metadata?.model === 'slim' }
}
