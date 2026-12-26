import type { Access, LauncherState } from './contracts.js'

export type Screen = Exclude<Access, 'allowed'>
  | 'minecraft' | 'connecting' | 'code' | 'expired' | 'checking' | 'unreachable'
  | 'install' | 'installing' | 'paused' | 'ready' | 'playing' | 'crashed'

export function screenOf(state: LauncherState): Screen {
  if (state.access !== 'allowed') return state.access
  if (state.running) return 'playing'
  if (state.deviceCode) return 'code'
  if (state.busy && state.operation !== 'discord') return state.operation === 'microsoft' ? 'connecting' : 'installing'
  if (!state.minecraftName) return 'minecraft'
  if (state.minecraftNeedsLogin) return 'expired'
  if (!state.release) return state.messageType === 'error' ? 'unreachable' : 'checking'
  if (state.crashed) return 'crashed'
  if (state.runtimeReady) return 'ready'
  return state.preparationPaused ? 'paused' : 'install'
}

export interface Journey {
  passed: number
  train: number
  problem?: boolean
}

const beforeDiscord = { passed: 0, train: 29.6 }
const beforeMinecraft = { passed: 1, train: 50.6 }
const beforeInstall = { passed: 2, train: 71.6 }
const arrived = { passed: 4 }

export function journeyOf(screen: Screen, percent = 0): Journey {
  switch (screen) {
    case 'signed-out': case 'pending': return beforeDiscord
    case 'denied': case 'unavailable': return { ...beforeDiscord, problem: true }
    case 'minecraft': case 'connecting': case 'code': return beforeMinecraft
    case 'expired': return { ...beforeMinecraft, problem: true }
    case 'unreachable': return { ...beforeInstall, problem: true }
    case 'checking': case 'install': return beforeInstall
    case 'installing': case 'paused': return { ...beforeInstall, train: beforeInstall.train + percent * .2 }
    case 'ready': return { ...arrived, train: 63 }
    case 'crashed': return { ...arrived, train: 58, problem: true }
    case 'playing': return { ...arrived, train: 112 }
  }
}
