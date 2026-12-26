import type { PlayerSkin } from '../shared/contracts'
import riderMap from './rider-map.png?inline'

export interface PlayerImages {
  head: string
  rider: string
}

// Each map pixel holds the skin texel and light seen in game. Per model: the body, then the relief from front to back.
const layersPerModel = 7

const legacyLimbs = [
  [4, 16, 20, 48, 4], [8, 16, 24, 48, 4], [0, 20, 24, 52, 12], [4, 20, 20, 52, 12], [8, 20, 16, 52, 12], [12, 20, 28, 52, 12],
  [44, 16, 36, 48, 4], [48, 16, 40, 48, 4], [40, 20, 40, 52, 12], [44, 20, 36, 52, 12], [48, 20, 32, 52, 12], [52, 20, 44, 52, 12],
]

function canvas(width: number, height: number) {
  const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingEnabled = false
  return context
}

async function load(source: string) {
  const image = new Image()
  image.src = source
  await image.decode()
  return image
}

function convertLegacy(sheet: CanvasRenderingContext2D, image: HTMLImageElement) {
  for (const [fromX, fromY, toX, toY, height] of legacyLimbs) {
    sheet.setTransform(-1, 0, 0, 1, toX + 4, 0)
    sheet.drawImage(image, fromX, fromY, 4, height, 0, toY, 4, height)
  }
  sheet.resetTransform()
  const right = sheet.getImageData(32, 0, 32, 32).data
  const paintsHat = right.some((value, index) => index % 4 === 3 && value < 128)
  if (!paintsHat) sheet.clearRect(32, 0, 32, 16)
}

function drawHead(sheet: HTMLCanvasElement) {
  const head = canvas(8, 8)
  head.drawImage(sheet, 8, 8, 8, 8, 0, 0, 8, 8)
  head.drawImage(sheet, 40, 8, 8, 8, 0, 0, 8, 8)
  return head.canvas.toDataURL()
}

function drawLayer(map: ImageData, skin: ImageData, opaque: boolean) {
  const layer = canvas(map.width, map.height)
  const drawn = layer.createImageData(map.width, map.height)
  for (let pixel = 0; pixel < map.data.length; pixel += 4) {
    const [u, v, light, visible] = map.data.subarray(pixel, pixel + 4)
    if (!visible) continue
    const texel = (v / 4 * 64 + u / 4) * 4
    for (let channel = 0; channel < 3; channel++) drawn.data[pixel + channel] = skin.data[texel + channel] * light / 255
    drawn.data[pixel + 3] = opaque ? 255 : skin.data[texel + 3]
  }
  layer.putImageData(drawn, 0, 0)
  return layer.canvas
}

function drawRider(sheet: CanvasRenderingContext2D, maps: HTMLImageElement, slim: boolean) {
  const width = maps.width / (2 * layersPerModel)
  const source = canvas(maps.width, maps.height)
  source.drawImage(maps, 0, 0)
  const rider = canvas(width, maps.height)
  const skin = sheet.getImageData(0, 0, 64, 64)
  const draw = (layer: number) => {
    const map = source.getImageData((slim ? layersPerModel + layer : layer) * width, 0, width, maps.height)
    rider.drawImage(drawLayer(map, skin, layer === 0), 0, 0)
  }
  draw(0)
  for (let relief = layersPerModel - 1; relief > 0; relief--) draw(relief)
  return rider.canvas.toDataURL()
}

export async function playerImages(skin: PlayerSkin): Promise<PlayerImages> {
  const [image, maps] = await Promise.all([load(skin.image), load(riderMap)])
  const sheet = canvas(64, 64)
  sheet.drawImage(image, 0, 0)
  if (image.height === 32) convertLegacy(sheet, image)
  return { head: drawHead(sheet.canvas), rider: drawRider(sheet, maps, skin.slim) }
}
