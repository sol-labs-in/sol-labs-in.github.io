// The camera, by web standards only: the highest resolution offered, the camera that looks away from the person where
// the device has one, any webcam otherwise. Pictures go to whoever is free; dropped, never queued.

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.facing = 'environment';
    this.device = null;
    this.devices = [];
    this.mirrored = false;
    this.pictured = false;
    this.generation = 0;
  }

  get canFlip() { return this.devices.length > 1; }
  get size() { return [this.video.videoWidth, this.video.videoHeight]; }

  /** Starts; [onPicture](video) is called for every new picture. Resolves to null or a trouble. */
  async open(onPicture) {
    const mine = ++this.generation;
    if (!navigator.mediaDevices?.getUserMedia) return 'NO_CAMERA';
    const wish = { width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } };
    if (this.device) wish.deviceId = { exact: this.device };
    else wish.facingMode = { ideal: this.facing };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: wish, audio: false });
    } catch (e) {
      if (mine !== this.generation) return null;
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return 'CAMERA_REFUSED';
      if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'NO_CAMERA';
      return 'CAMERA_BUSY';
    }
    if (mine !== this.generation) {
      stream.getTracks().forEach(t => t.stop());
      return null;
    }
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    const settings = track.getSettings?.() ?? {};
    // A camera that looks at the person is shown as a mirror; one that doesn't say (a webcam) does look at the person.
    this.mirrored = settings.facingMode !== 'environment';
    this.settle(track);
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = stream;
    this.video.play().catch(() => {});
    try {
      this.devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    } catch {
      this.devices = [];
    }
    this.watch(mine, onPicture);
    return null;
  }

  /** Continuous focus and a little darker than usual (a lit screen is what is looked at), where the camera offers it. */
  settle(track) {
    try {
      const can = track.getCapabilities?.() ?? {};
      const want = [];
      if (can.focusMode?.includes('continuous')) want.push({ focusMode: 'continuous' });
      const c = can.exposureCompensation;
      if (c) want.push({ exposureCompensation: Math.max(c.min, -1.5) });
      if (want.length) track.applyConstraints({ advanced: want }).catch(() => {});
    } catch { /* the camera as it is */ }
  }

  watch(mine, onPicture) {
    const video = this.video;
    let last = -1;
    const step = () => {
      if (mine !== this.generation) return;
      if (video.readyState >= 2 && video.videoWidth && video.currentTime !== last) {
        last = video.currentTime;
        this.pictured = true;
        onPicture(video);
      }
      next();
    };
    const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step));
    next();
  }

  /** To the camera on the other side (or the next one); what was caught stays. */
  flip() {
    const track = this.stream?.getVideoTracks()[0];
    const settings = track?.getSettings?.() ?? {};
    if (settings.facingMode) { // a phone: front and back, not every lens of it
      this.facing = settings.facingMode === 'environment' ? 'user' : 'environment';
      this.device = null;
    } else if (this.devices.length > 1) {
      const at = this.devices.findIndex(d => d.deviceId === settings.deviceId);
      this.device = this.devices[(at + 1) % this.devices.length].deviceId;
    }
  }

  close() {
    this.generation++;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.pictured = false;
  }
}
