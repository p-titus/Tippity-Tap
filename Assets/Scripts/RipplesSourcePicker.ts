// RipplesSourcePicker - three small icon pills (microphone, song 1, song 2) that choose the audio source.
// Visible when the Lens opens, fades out after a few seconds, and comes back with a palm-up hand
// (in the Lens Studio preview, press M instead: there are no hands there).
// Must not: analyse audio or draw ripples. It only calls RipplesAudioAnalysis.setSource and shows state.
import {Button} from "SpectaclesUIKit.lspkg/Scripts/Components/Button/Button"
import {ElementContent} from "SpectaclesUIKit.lspkg/Scripts/Components/Content/ElementContent"
import {HandInputData} from "SpectaclesInteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {RipplesAudioAnalysis} from "./RipplesAudioAnalysis"

const SOURCES = ["mic", "room", "loveAndLoss"]

@component
export class RipplesSourcePicker extends BaseScriptComponent {
  @ui.label('<span style="color: #60A5FA;">RipplesSourcePicker - three icon pills that choose the audio source</span>')
  @ui.separator

  @ui.group_start("References")
  @input
  @hint("The RipplesAudioAnalysis component whose source the pills choose.")
  analysis!: RipplesAudioAnalysis

  @input
  @hint("The user's head / camera object (the row is placed in front of it).")
  head!: SceneObject

  @input
  @hint("Icon for the microphone pill (mic.png).")
  micIcon!: Texture

  @input
  @hint("Icon for the first song, Love And Loss (music_note.png).")
  song1Icon!: Texture

  @input
  @hint("Icon for the second song, Room (music_note_2.png).")
  song2Icon!: Texture
  @ui.group_end

  @ui.separator
  @ui.group_start("Look")
  @input
  @widget(new SliderWidget(2, 8, 0.1))
  @hint("Pill width in cm.")
  pillWidthCm: number = 4.4

  @input
  @widget(new SliderWidget(1.5, 6, 0.1))
  @hint("Pill height in cm. A pill is as round at the ends as it is tall.")
  pillHeightCm: number = 3

  @input
  @widget(new SliderWidget(0.5, 4, 0.1))
  @hint("Icon size in cm.")
  iconSizeCm: number = 1.8

  @input
  @widget(new SliderWidget(0, 3, 0.1))
  @hint("Gap between pills in cm.")
  gapCm: number = 1
  @ui.group_end

  @ui.separator
  @ui.group_start("Placement")
  @input
  @widget(new SliderWidget(30, 120, 1))
  @hint("How far in front of the head the row appears, in cm.")
  distanceCm: number = 60

  @input
  @widget(new SliderWidget(-20, 40, 1))
  @hint("How far below eye level the row appears, in cm (negative = above).")
  dropCm: number = 12
  @ui.group_end

  @ui.separator
  @ui.group_start("Show and hide")
  @input
  @widget(new SliderWidget(2, 20, 0.5))
  @hint("Seconds the row stays visible after it appears.")
  showSeconds: number = 6

  @input
  @widget(new SliderWidget(0.5, 5, 0.5))
  @hint("Seconds the row stays visible after you pick a source.")
  afterPickSeconds: number = 2

  @input
  @widget(new SliderWidget(0.1, 1.5, 0.05))
  @hint("Seconds for the fade in and fade out.")
  fadeSeconds: number = 0.4

  @input
  @hint("Bring the row back with a palm-up hand (Specs). The preview has no hands: press M there.")
  palmUpRecall: boolean = true

  @input
  @widget(new SliderWidget(0.5, 0.95, 0.01))
  @hint("How level the palm must be to count as palm-up (0.5 = loose, 0.95 = very flat).")
  palmUpLevel: number = 0.75

  @input
  @widget(new SliderWidget(0.1, 1, 0.05))
  @hint("Seconds the palm must stay up before the row appears.")
  palmHoldSeconds: number = 0.35

  @input
  @hint("Turn on if palm-up does not trigger but palm-down does (flips which side counts as the palm).")
  flipPalm: boolean = false
  @ui.group_end

  private root!: SceneObject
  private pills: SceneObject[] = []
  private buttons: Button[] = []
  private contents: ElementContent[] = []
  private alpha = 1
  private wantVisible = true
  private timer = 0
  private palmTime = 0
  private cooldown = 0
  private lastFlat = new vec3(0, 0, -1)
  private t = 0
  private readonly hands = HandInputData.getInstance()

  onAwake() {
    this.root = this.sceneObject
    const icons = [this.micIcon, this.song2Icon, this.song1Icon]
    const n = SOURCES.length
    const step = this.pillWidthCm + this.gapCm
    for (let i = 0; i < n; i++) {
      const so = global.scene.createSceneObject("Pill_" + SOURCES[i])
      so.setParent(this.root)
      so.getTransform().setLocalPosition(new vec3((i - (n - 1) / 2) * step, 0, 0))
      const btn = so.createComponent(Button.getTypeName()) as Button
      btn.setVariant({theme: "SnapOS3", shape: "Capsule"})
      btn.size = new vec3(this.pillWidthCm, this.pillHeightCm, 1)
      btn.setIsToggleable(true)
      const ec = so.createComponent(ElementContent.getTypeName()) as ElementContent
      ec.leadingIcon = icons[i]
      ec.leadingIconSize = this.iconSizeCm
      ec.iconLayout = "left" // one icon and no text: the direction does not matter
      const src = SOURCES[i]
      btn.onTriggerUp.add(() => this.pick(src))
      this.pills.push(so)
      this.buttons.push(btn)
      this.contents.push(ec)
    }
    this.createEvent("OnStartEvent").bind(() => {
      this.place()
      this.show(this.showSeconds)
    })
    this.createEvent("UpdateEvent").bind(() => this.update())
    this.createEvent("KeyPressEvent").bind((e: KeyPressEvent) => {
      if (e.key === Keys.M) this.recall()
    })
  }

  /** True when this interactor is pressing one of the pills, so RipplesMain must not also make an anchor of it. */
  ownsInteractor(interactor: any): boolean {
    if (this.alpha <= 0.01 || !interactor || !interactor.currentInteractable) return false
    let o: SceneObject | null = interactor.currentInteractable.sceneObject
    while (o) {
      if (o.isSame(this.root)) return true
      o = o.hasParent() ? o.getParent() : null
    }
    return false
  }

  /** Bring the row back, in front of the view as it is now. */
  recall() {
    if (this.wantVisible) {
      this.timer = this.showSeconds
      return
    }
    this.place()
    this.show(this.showSeconds)
  }

  private pick(src: string) {
    this.analysis.setSource(src)
    this.timer = Math.min(this.timer, this.afterPickSeconds)
    this.syncToggles()
  }

  private show(seconds: number) {
    this.wantVisible = true
    this.timer = seconds
    this.root.enabled = true
    this.syncToggles()
  }

  private syncToggles() {
    for (let i = 0; i < this.buttons.length; i++) this.buttons[i].isOn = SOURCES[i] === this.analysis.audioSource
  }

  /** Puts the row in front of the head, level, turned to face it. Done once per appearance so nothing is stuck to the head. */
  private place() {
    const ht = this.head.getTransform()
    const eye = ht.getWorldPosition()
    const view = ht.forward.uniformScale(-1)
    let flat = new vec3(view.x, 0, view.z)
    flat = flat.length > 0.2 ? flat.normalize() : this.lastFlat
    this.lastFlat = flat
    const pos = new vec3(eye.x + flat.x * this.distanceCm, eye.y - this.dropCm, eye.z + flat.z * this.distanceCm)
    const tr = this.root.getTransform()
    tr.setWorldPosition(pos)
    tr.setWorldRotation(quat.fromEulerAngles(0, Math.atan2(eye.x - pos.x, eye.z - pos.z), 0))
  }

  private update() {
    const dt = getDeltaTime()
    this.t += dt
    this.cooldown = Math.max(0, this.cooldown - dt)
    if (this.wantVisible) {
      this.timer -= dt
      if (this.timer <= 0) {
        this.wantVisible = false
        this.cooldown = 1
      }
      this.syncToggles() // a press flips a toggle on its own; the source is the truth
    }
    if (this.palmUpRecall && !this.wantVisible && this.cooldown <= 0) this.watchPalm(dt)
    else this.palmTime = 0

    const target = this.wantVisible ? 1 : 0
    const step = dt / Math.max(0.05, this.fadeSeconds)
    this.alpha = this.alpha < target ? Math.min(target, this.alpha + step) : Math.max(target, this.alpha - step)
    for (let i = 0; i < this.buttons.length; i++) {
      this.buttons[i].opacity = this.alpha
      this.contents[i].opacity = this.alpha
    }
    // fully faded: switch the pills off so an invisible pill can never catch a tap
    if (!this.wantVisible && this.alpha <= 0) this.root.enabled = false
  }

  /** Palm-up: the palm's outward direction points up, held for a moment. */
  private watchPalm(dt: number) {
    let up = false
    for (const side of ["left", "right"] as const) {
      const hand = this.hands.getHand(side)
      if (!hand.isTracked()) continue
      const w = hand.wrist.position
      const a = hand.indexKnuckle.position.sub(w)
      const b = hand.pinkyKnuckle.position.sub(w)
      let n = a.cross(b)
      if (n.length < 0.001) continue
      n = n.normalize()
      // index x pinky points out of the right palm; the left hand mirrors it
      const y = (side === "right" ? n.y : -n.y) * (this.flipPalm ? -1 : 1)
      if (y > this.palmUpLevel) up = true
    }
    this.palmTime = up ? this.palmTime + dt : 0
    if (this.palmTime >= this.palmHoldSeconds) {
      this.palmTime = 0
      this.recall()
    }
  }
}
