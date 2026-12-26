<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { LauncherState } from '../shared/contracts'
import { memoryOptions, releaseNotes } from '../shared/presentation'
import { journeyOf, screenOf, type Screen } from '../shared/screen'
import Icon from './Icon.vue'
import { playerImages, type PlayerImages } from './player'
import Track from './Track.vue'
import Train from './Train.vue'
const api = window.launcher!
const state = ref<LauncherState>({ access: 'signed-out', busy: false, cancellable: false, running: false, runtimeReady: false, minecraftNeedsLogin: true, message: api ? 'Chargement…' : 'Ouvre l’application pour te connecter.', messageType: 'info', memoryMode: 'auto', memoryMb: 4096, maxMemoryMb: 4096, recommendedMemoryMb: 4096, launcherVersion: '0.1.0', update: 'idle', microsoftConfigured: false })
const settings = ref(false)
const settingsDialog = ref<HTMLDialogElement>()
const settingsButton = ref<HTMLButtonElement>()
const notesDialog = ref<HTMLDialogElement>()
const memorySelect = ref<HTMLSelectElement>()
const codePanel = ref<HTMLElement>()
const copied = ref(false)
const scenes = [
  { src: './scenes/towers.png', label: 'Vos constructions', alt: 'Deux tours reliées par une passerelle au bord d’un lac', position: '50% 30%' },
  { src: './scenes/fireworks.png', label: 'Les soirées ensemble', alt: 'Des joueurs réunis sous un feu d’artifice sur Fixed SMP', position: '50% 32%' },
  { src: './scenes/panorama.png', label: 'Un monde à explorer', alt: 'Vue panoramique sur les montagnes, les rivières et les constructions du serveur', position: '50% 62%' },
]
const scene = ref(1)
const turnScene = (step: number) => { scene.value = (scene.value + step + scenes.length) % scenes.length }
const failure = ref('')
const percent = ref<number>()
let unsubscribe: (() => void) | undefined
onMounted(async () => {
  if (!api) return
  unsubscribe = api.onState(value => { state.value = value; failure.value = '' })
  await act(async () => { state.value = await api.state() })
})
onUnmounted(() => unsubscribe?.())
async function act(action: () => Promise<unknown>) {
  failure.value = ''
  try { await action(); return true }
  catch { failure.value = state.value.messageType === 'error' ? state.value.message : 'L’action n’a pas abouti. Réessaie.'; return false }
}
const allowed = computed(() => state.value.access === 'allowed')
const disabled = computed(() => state.value.busy || state.value.running)
const needsMicrosoft = computed(() => state.value.minecraftNeedsLogin || !state.value.minecraftName)
const screen = computed(() => screenOf(state.value))
const arrived = computed(() => screen.value === 'ready' || screen.value === 'playing')
const player = ref<PlayerImages>()
watch(() => state.value.minecraftSkin?.image, async image => {
  const skin = state.value.minecraftSkin
  const images = skin && await playerImages(skin).catch(() => undefined)
  if (state.value.minecraftSkin?.image === image) player.value = images
})
const showsAccount = computed(() => ['expired', 'checking', 'unreachable', 'install', 'installing', 'paused', 'ready', 'playing'].includes(screen.value))
const error = computed(() => failure.value || (state.value.messageType === 'error' && !['unavailable', 'expired', 'crashed'].includes(screen.value) ? state.value.message : ''))
const journey = computed(() => {
  const current = journeyOf(screen.value, percent.value)
  return arrived.value || !error.value ? current : { ...current, problem: true }
})
const updatesPack = computed(() => !!state.value.installedVersion && state.value.installedVersion !== state.value.release?.version)
const expiry = computed(() => state.value.deviceCodeExpiresAt ? new Date(state.value.deviceCodeExpiresAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '')

interface View { title: string; text?: string; label?: string; run?: () => Promise<unknown> }
const views: Record<Screen, () => View> = {
  'signed-out': () => ({ title: 'Fixed SMP t’attend', text: 'Connecte-toi avec le compte Discord membre du serveur. Ton compte Minecraft vient juste après.', label: 'Continuer avec Discord', run: () => api.discordLogin() }),
  pending: () => ({ title: 'Valide dans ton navigateur', text: 'Discord attend ta confirmation. Reviens ici ensuite, le launcher prend la suite.', label: 'Connexion en cours' }),
  denied: () => ({ title: 'Ce compte n’est pas membre', text: 'Utilise le compte Discord avec lequel tu es sur Fixed SMP.', label: 'Changer de compte Discord', run: () => api.discordLogin() }),
  unavailable: () => ({ title: 'Impossible de vérifier ton accès', text: 'Ta session est gardée. Vérifie ta connexion internet, puis réessaie.', label: 'Réessayer', run: () => api.refresh() }),
  minecraft: () => ({ title: 'Ajoute ton compte Minecraft', text: 'Il te faut Minecraft Java, acheté avec un compte Microsoft.', label: 'Connecter Microsoft', run: () => api.microsoftLogin() }),
  connecting: () => ({ title: 'Connexion à Microsoft', text: state.value.message, label: 'Connexion en cours' }),
  code: () => ({ title: 'Saisis ce code chez Microsoft', text: `Sur microsoft.com/link${expiry.value && `, avant ${expiry.value}`}.${copied.value ? ' Le launcher attend ta validation.' : ''}` }),
  expired: () => ({ title: 'Reconnecte ton compte', text: 'Microsoft demande une nouvelle connexion. Ton installation est gardée.', label: 'Reconnecter Microsoft', run: () => api.microsoftLogin() }),
  checking: () => ({ title: 'Vérification du modpack', text: 'Le launcher cherche la dernière version.', label: 'Réessayer', run: () => api.refresh() }),
  unreachable: () => ({ title: 'Modpack introuvable', label: 'Réessayer', run: () => api.refresh() }),
  install: () => updatesPack.value
    ? { title: 'Mise à jour du modpack', text: `La version ${state.value.release?.version} remplace la ${state.value.installedVersion}.`, label: 'Mettre à jour et jouer', run: () => api.play() }
    : { title: 'Prêt à installer', text: `Minecraft, Java et le modpack ${state.value.release?.version} s’installent ensemble, dans un dossier à part.`, label: 'Installer et jouer', run: () => api.play() },
  installing: () => ({ title: (percent.value ?? 0) < 90 ? 'En route' : 'Presque arrivé', label: state.value.cancellable ? undefined : 'Ne ferme pas le launcher' }),
  paused: () => ({ title: 'Installation en pause', text: 'Les fichiers déjà téléchargés sont gardés.', label: 'Reprendre et jouer', run: () => api.play() }),
  ready: () => ({ title: 'Fixed SMP', text: 'Un monde à construire ensemble', label: 'Jouer', run: () => api.play() }),
  playing: () => ({ title: 'Bonne partie', text: 'Le launcher t’attend ici. Ferme Minecraft pour revenir au quai.', label: 'Minecraft est ouvert' }),
  crashed: () => ({ title: 'Minecraft s’est arrêté', text: 'Les journaux disent pourquoi. Tu peux aussi relancer tout de suite.', label: 'Relancer Minecraft', run: () => api.play() }),
}
const view = computed(() => views[screen.value]())
const signsIntoMicrosoft = computed(() => screen.value === 'minecraft' || screen.value === 'expired')
const actionDisabled = computed(() => !api || !view.value.run || disabled.value || (allowed.value && !state.value.microsoftConfigured && signsIntoMicrosoft.value))
const updateText = computed(() => {
  switch (state.value.update) {
    case 'available': return 'La mise à jour du launcher se télécharge'
    case 'ready': return state.value.running ? 'Ferme Minecraft pour mettre à jour le launcher' : state.value.busy ? 'La mise à jour du launcher attend la fin de l’opération' : 'La mise à jour du launcher est prête'
    case 'manual': case 'error': return state.value.updateMessage || 'Mise à jour du launcher indisponible'
  }
})
const memoryLock = computed(() => state.value.running ? 'Ferme Minecraft pour changer ce réglage' : 'Attends la fin de la préparation pour changer ce réglage')
async function maintain() {
  settingsDialog.value?.close()
  if (api) await act(() => api.install())
}
const notes = computed(() => releaseNotes(state.value.release?.notes || ''))
const releaseDate = computed(() => state.value.release && new Date(state.value.release.publishedAt).toLocaleDateString('fr-FR', { dateStyle: 'long' }))
const memories = computed(() => memoryOptions(state.value.maxMemoryMb, state.value.memoryMb))
const memoryValue = computed(() => state.value.memoryMode === 'auto' ? 'auto' : String(state.value.memoryMb))
const memoryLabel = (value: number) => (value / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Go'
const lastUpdateCheck = computed(() => state.value.updateCheckedAt ? new Date(state.value.updateCheckedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '')
async function openSettings() {
  settings.value = true
  failure.value = ''
  settingsDialog.value?.showModal()
  await nextTick()
  if (!memorySelect.value?.disabled) memorySelect.value?.focus()
}
function closeSettings() {
  settings.value = false
  if (state.value.deviceCode) codePanel.value?.focus({ preventScroll: true })
  else settingsButton.value?.focus()
}
async function changeMemory(event: Event) {
  const select = event.target as HTMLSelectElement
  if (api) await act(() => api.setMemory(select.value === 'auto' ? 'auto' : Number(select.value)))
  select.value = memoryValue.value
}
async function copyCode() {
  if (api) copied.value = await act(() => api.copyDeviceCode())
}
const defaultScene = computed(() => !allowed.value ? 1 : state.value.running || state.value.crashed ? 2 : 0)
watch(defaultScene, value => { scene.value = value })
watch(allowed, member => {
  if (member) return
  settingsDialog.value?.close()
  notesDialog.value?.close()
})
watch(state, (now, before) => {
  if (now.progress !== undefined) percent.value = now.progress
  else if (now.busy && !before.busy) percent.value = undefined
})
watch(() => state.value.deviceCode, async code => {
  copied.value = false
  if (!code) return
  settingsDialog.value?.close()
  notesDialog.value?.close()
  await nextTick()
  codePanel.value?.focus({ preventScroll: true })
  codePanel.value?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <div class="shell">
    <section class="scene photo-gallery" aria-label="Photos du serveur">
      <img class="scene-photo" :src="scenes[scene].src" :alt="scenes[scene].alt" :style="{ objectPosition: scenes[scene].position }">
      <div class="scene-shade"></div>
      <header class="topbar">
        <img class="wordmark" src="/wordmark.png" alt="Fixed By Design">
        <template v-if="allowed">
          <span class="member">{{ state.discordName }} sur Discord</span>
          <button ref="settingsButton" class="icon-button" aria-label="Paramètres" aria-haspopup="dialog" :aria-expanded="settings" @click="openSettings"><Icon name="settings" /></button>
        </template>
      </header>
      <aside v-if="updateText" class="update-banner" :class="{ 'is-error': state.update === 'error' }" aria-label="Mise à jour du launcher">
        <p role="status">{{ updateText }}</p>
        <button v-if="state.update === 'error'" class="text-button" :disabled="!api" @click="act(() => api.checkUpdate())">Réessayer</button>
        <button v-if="state.update === 'manual'" class="text-button" :disabled="!api" @click="act(() => api.downloadUpdate())"><Icon name="external" />Télécharger</button>
        <button v-if="state.update === 'ready'" class="text-button" :disabled="!api || disabled" @click="act(() => api.applyUpdate())">Redémarrer</button>
      </aside>
      <div class="scene-picker" role="group" aria-label="Changer de photo">
        <span aria-live="polite">{{ scenes[scene].label }}</span>
        <button aria-label="Photo précédente" @click="turnScene(-1)"><Icon name="previous" /></button>
        <button aria-label="Photo suivante" @click="turnScene(1)"><Icon name="next" /></button>
      </div>
      <Track :journey="journey" :rider="player?.rider" />
    </section>

    <main class="platform" :class="'on-' + screen">
      <section ref="codePanel" :class="screen === 'code' ? 'device-code' : 'copy'" tabindex="-1" aria-labelledby="title">
        <h1 id="title"><img v-if="screen === 'ready'" src="/station/title.webp" :alt="view.title"><template v-else>{{ view.title }}</template></h1>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-else-if="view.text" class="text">{{ view.text }}</p>
        <div v-if="screen === 'installing'" class="progress" role="progressbar" aria-label="Préparation du jeu" :aria-valuenow="percent === undefined ? undefined : Math.floor(percent)" :aria-valuetext="state.message" aria-valuemin="0" aria-valuemax="100">
          <strong v-if="percent !== undefined">{{ Math.floor(percent) }}&nbsp;%</strong>
          <span>{{ state.message }}</span>
        </div>
        <div v-if="screen === 'code'" class="code" role="img" :aria-label="'Code ' + state.deviceCode"><span v-for="(character, index) in state.deviceCode" :key="index">{{ character }}</span></div>
        <p v-if="arrived && state.release" class="release"><span>Modpack {{ state.release.version }}</span><button v-if="notes.length" class="text-button" aria-haspopup="dialog" @click="notesDialog?.showModal()">Voir les nouveautés</button></p>
      </section>

      <section class="actions" aria-label="Lancement du jeu">
        <div v-if="showsAccount" class="account">
          <img class="head" :src="player?.head ?? './station/head.webp'" width="40" height="40" alt="">
          <div><span :class="{ 'is-error': screen === 'expired' }">{{ screen === 'expired' ? 'Session Microsoft expirée' : 'Compte Minecraft' }}</span><strong>{{ state.minecraftName }}</strong></div>
          <button v-if="!disabled" class="text-button" :disabled="!state.microsoftConfigured" aria-label="Choisir un autre compte Minecraft" @click="act(() => api.microsoftLogin())">Changer</button>
        </div>
        <template v-if="screen === 'code'">
          <button class="primary" :disabled="!state.cancellable" @click="act(() => api.openMicrosoftLogin())"><Icon name="external" />Ouvrir la page Microsoft</button>
          <button class="secondary copy-code" :disabled="!state.cancellable" @click="copyCode"><Icon :name="copied ? 'check' : 'copy'" />{{ copied ? 'Code copié' : 'Copier le code' }}</button>
          <span v-if="copied" class="visually-hidden" role="status">Le code est dans le presse-papiers.</span>
        </template>
        <button v-if="view.label" class="primary play" :disabled="actionDisabled" @click="view.run && act(view.run)">{{ view.label }}</button>
        <button v-if="screen === 'crashed'" class="secondary" @click="act(() => api.openLogs())"><Icon name="log" />Ouvrir les journaux</button>
        <p v-if="screen === 'signed-out'" class="hint">Ta connexion reste sur cet appareil.</p>
        <p v-if="allowed && !state.microsoftConfigured" class="hint">Connexion Microsoft indisponible dans cette version du launcher.</p>
        <div v-if="state.cancellable" class="links">
          <button v-if="screen === 'pending'" class="text-button reopen" @click="act(() => api.openDiscordLogin())"><Icon name="external" />Rouvrir le navigateur</button>
          <button class="text-button cancel-operation" @click="act(() => api.cancelOperation())">Annuler</button>
        </div>
      </section>
    </main>

    <footer>
      <span>Launcher {{ state.launcherVersion }}</span>
      <p class="disclaimer">Édité par Fixed By Design. Produit Minecraft non officiel, ni approuvé par Mojang ou Microsoft, ni associé à eux.</p>
      <span v-if="state.update === 'checking' || state.update === 'current'" role="status" :title="lastUpdateCheck ? 'Dernière vérification : ' + lastUpdateCheck : undefined">{{ state.update === 'checking' ? 'Vérification…' : 'Launcher à jour' }}</span>
      <button v-if="state.update === 'idle' || state.update === 'current'" class="text-button" :disabled="!api" @click="act(() => api.checkUpdate())">Vérifier les mises à jour</button>
    </footer>

    <dialog ref="settingsDialog" class="drawer settings-dialog" aria-labelledby="settings-title" @close="closeSettings" @click.self="settingsDialog?.close()">
      <div class="drawer-body">
        <header><h2 id="settings-title">Paramètres</h2><button class="icon-button" aria-label="Fermer" @click="settingsDialog?.close()"><Icon name="close" /></button></header>
        <p v-if="failure" class="error" role="alert">{{ failure }}</p>
        <section aria-labelledby="memory-title">
          <h3><label id="memory-title" for="memory">Mémoire du jeu</label></h3>
          <div class="select"><select id="memory" ref="memorySelect" :value="memoryValue" :disabled="disabled" aria-describedby="memory-help" @change="changeMemory"><option value="auto">Auto, {{ memoryLabel(state.recommendedMemoryMb) }}</option><option v-for="memory in memories" :key="memory" :value="memory">{{ memoryLabel(memory) }}</option></select><Icon name="expand" /></div>
          <p id="memory-help" class="hint">{{ disabled ? memoryLock : 'Auto prend la moitié de la mémoire de ton ordinateur, 8 Go au plus' }}</p>
          <p v-if="state.preferredMemoryMb && state.preferredMemoryMb > state.memoryMb && state.memoryMode === 'manual'" class="hint notice">Ton choix de {{ memoryLabel(state.preferredMemoryMb) }} reste enregistré. {{ memoryLabel(state.memoryMb) }} sont utilisables sur cet appareil.</p>
        </section>
        <section aria-labelledby="installation-title">
          <h3 id="installation-title">Installation <span>{{ state.installedVersion ? 'Modpack ' + state.installedVersion : 'Pas encore installé' }}</span></h3>
          <div class="maintenance-actions">
            <button :disabled="state.busy" @click="act(() => api.openFolder())"><Icon name="folder" /><span>Ouvrir le dossier du jeu</span><Icon name="next" /></button>
            <button :disabled="state.busy" @click="act(() => api.openLogs())"><Icon name="log" /><span>Ouvrir les journaux</span><Icon name="next" /></button>
            <button :disabled="disabled || needsMicrosoft || !state.release" @click="maintain"><Icon name="verify" /><span>{{ state.runtimeReady ? 'Vérifier les fichiers' : 'Installer sans lancer' }}</span><Icon name="next" /></button>
          </div>
        </section>
        <section aria-labelledby="discord-title">
          <h3 id="discord-title">Compte Discord <span>{{ state.discordName }}</span></h3>
          <p class="hint">Se déconnecter retire aussi ton compte Minecraft de ce launcher.</p>
          <button class="secondary" :disabled="disabled" @click="act(() => api.logout())">Se déconnecter</button>
        </section>
      </div>
    </dialog>

    <dialog ref="notesDialog" class="drawer notes-dialog" aria-labelledby="notes-title" @click.self="notesDialog?.close()">
      <div class="drawer-body">
        <header><h2 id="notes-title">Nouveautés</h2><button class="icon-button" aria-label="Fermer" @click="notesDialog?.close()"><Icon name="close" /></button></header>
        <p class="hint">Modpack {{ state.release?.version }}, {{ releaseDate }}</p>
        <div class="notes-train"><Train :rider="player?.rider" /></div>
        <div class="notes-body" tabindex="0" role="region" aria-label="Notes de version">
          <template v-for="(note, index) in notes" :key="index">
            <h3 v-if="note.kind === 'heading'">{{ note.text }}</h3>
            <template v-else><h4 v-if="note.title">{{ note.title }}</h4><p v-if="note.text">{{ note.text }}</p></template>
          </template>
        </div>
        <button class="text-button" @click="act(() => api.openReleaseNotes())"><Icon name="external" />Tout lire sur Modrinth</button>
      </div>
    </dialog>
  </div>
</template>
