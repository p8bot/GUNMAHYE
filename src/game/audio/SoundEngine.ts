/**
 * SoundEngine.ts
 * Sintetizador procedural Web Audio de alto impacto con bus compresor:
 * - Disparos multicapa (golpe grave, estallido bandpass con variación orgánica, clic metálico)
 * - Cohetes/mortero potentes con whoosh presurizado y cola sub-grave
 * - Hitmarker táctico (con campana sutil en headshot)
 * - Recarga realista de dos tiempos (cargador + cerrojo)
 * - Slide en asfalto, salto, disparos distantes de bots/enemigos y explosiones con escombros
 */

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  public muted = false;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Bus master con compresor para sonido contundente sin distorsión en altavoces móviles
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.92;
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Buffer de ruido blanco reutilizable (1.5s)
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Motor continuo sutil (solo en modo vehículo)
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.frequency.value = 55;
      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.compressor);
      this.engineOsc.start();
    } catch {
      // Ignore Web Audio failures in restricted environments
    }
  }

  private get out(): AudioNode | null {
    return this.compressor || this.ctx?.destination || null;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.ctx.currentTime, 0.03);
    }
    if (this.engineGain && this.ctx && muted) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  updateEngine(speedRatio: number, boosting: boolean, active: boolean) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const baseFreq = 52 + Math.min(1.3, Math.abs(speedRatio)) * 96 + (boosting ? 42 : 0);
    const vol = 0.018 + Math.min(1, Math.abs(speedRatio)) * 0.035 + (boosting ? 0.025 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineGain.gain.setTargetAtTime(vol, now, 0.06);
  }

  playShot(weapon: 'autocannon' | 'rockets' | 'mortar' | 'mine' | 'shotgun' | 'smg') {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;

    if (weapon === 'shotgun') {
      // 1. Boom sub-grave contundente
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(160 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.18);
      subG.gain.setValueAtTime(0.46, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      sub.connect(subG);
      subG.connect(this.out);
      sub.start(now);
      sub.stop(now + 0.23);

      // 2. Estallido ancho de pólvora y cuerpo grave
      this.playFilteredNoise('lowpass', 2400 * jitter, 0.7, 0.22, 0.42, 340);
      this.playFilteredNoise('highpass', 1100 * jitter, 0.9, 0.095, 0.22);

      // 3. Acción de corredera ("chk-chk") ~0.27s después del tiro
      const pumpClick = (offset: number, startF: number, endF: number, dur: number, vol: number) => {
        if (!this.ctx || !this.out) return;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(startF, now + offset);
        o.frequency.exponentialRampToValueAtTime(endF, now + offset + dur);
        g.gain.setValueAtTime(vol, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur + 0.01);
        o.connect(g);
        g.connect(this.out);
        o.start(now + offset);
        o.stop(now + offset + dur + 0.02);
      };
      pumpClick(0.26, 760, 290, 0.055, 0.13);
      pumpClick(0.36, 380, 920, 0.05, 0.12);
    } else if (weapon === 'smg') {
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(240 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(75, now + 0.04);
      subG.gain.setValueAtTime(0.2, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      sub.connect(subG);
      subG.connect(this.out);
      sub.start(now);
      sub.stop(now + 0.05);
      this.playFilteredNoise('bandpass', 2400 * jitter, 1.6, 0.055, 0.2, 850);
    } else if (weapon === 'autocannon') {
      // 1. Golpe grave en el pecho
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(195 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.065);
      subG.gain.setValueAtTime(0.32, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      sub.connect(subG);
      subG.connect(this.out);
      sub.start(now);
      sub.stop(now + 0.08);

      // 2. Estallido seco de pólvora (bandpass)
      this.playFilteredNoise('bandpass', 1850 * jitter, 1.3, 0.085, 0.28, 620);

      // 3. Chasquido metálico del cerrojo
      const snap = this.ctx.createOscillator();
      const snapG = this.ctx.createGain();
      snap.type = 'triangle';
      snap.frequency.setValueAtTime(2400 * jitter, now);
      snap.frequency.exponentialRampToValueAtTime(520, now + 0.022);
      snapG.gain.setValueAtTime(0.14, now);
      snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      snap.connect(snapG);
      snapG.connect(this.out);
      snap.start(now);
      snap.stop(now + 0.032);
    } else if (weapon === 'rockets') {
      // Ignición grave + whoosh presurizado
      const thump = this.ctx.createOscillator();
      const thumpG = this.ctx.createGain();
      thump.type = 'sawtooth';
      thump.frequency.setValueAtTime(145 * jitter, now);
      thump.frequency.exponentialRampToValueAtTime(36, now + 0.26);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(750, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.26);
      thumpG.gain.setValueAtTime(0.28, now);
      thumpG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      thump.connect(lp);
      lp.connect(thumpG);
      thumpG.connect(this.out);
      thump.start(now);
      thump.stop(now + 0.3);

      // Whoosh del cohete
      this.playFilteredNoise('bandpass', 1350 * jitter, 0.85, 0.32, 0.26, 360);
      // Estallido inicial seco
      this.playFilteredNoise('highpass', 1400, 0.7, 0.07, 0.16);
    } else if (weapon === 'mortar') {
      // Tubo hueco "THOOMP!" + aire comprimido
      const pop = this.ctx.createOscillator();
      const popG = this.ctx.createGain();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(220 * jitter, now);
      pop.frequency.exponentialRampToValueAtTime(52, now + 0.24);
      popG.gain.setValueAtTime(0.36, now);
      popG.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      pop.connect(popG);
      popG.connect(this.out);
      pop.start(now);
      pop.stop(now + 0.28);

      this.playFilteredNoise('bandpass', 580 * jitter, 1.8, 0.22, 0.24, 190);
      this.playFilteredNoise('lowpass', 280, 0.9, 0.14, 0.18);
    } else {
      // Mina: bip táctico + cierre metálico
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.setValueAtTime(420, now + 0.045);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(now);
      osc.stop(now + 0.13);
    }
  }

  // Disparo lejano del bot o jugadores remotos (suave, con sensación espacial)
  playDistantShot(distance: number, pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    const falloff = Math.max(0.08, 1 - distance / 72);
    this.playFilteredNoise('bandpass', 950 + Math.random() * 260, 1.5, 0.075, 0.16 * falloff, 380, pan);
  }

  // Hitmarker táctico nítido (campana aguda en headshot)
  playHitmarker(headshot = false) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    this.playFilteredNoise('bandpass', headshot ? 3200 : 2400, 3.2, 0.032, headshot ? 0.24 : 0.18);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1680 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2350 : 620, now + (headshot ? 0.08 : 0.035));
    g.gain.setValueAtTime(headshot ? 0.2 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.1 : 0.045));
    osc.connect(g);
    g.connect(this.out);
    osc.start(now);
    osc.stop(now + (headshot ? 0.11 : 0.05));
  }

  // Recarga mecánica de dos tiempos (extraer cargador + cerrojo)
  playReload() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const click = (offset: number, startF: number, endF: number, dur: number, vol: number) => {
      if (!this.ctx || !this.out) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(startF, now + offset);
      o.frequency.exponentialRampToValueAtTime(endF, now + offset + dur);
      g.gain.setValueAtTime(vol, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur + 0.01);
      o.connect(g);
      g.connect(this.out);
      o.start(now + offset);
      o.stop(now + offset + dur + 0.02);
    };
    click(0.0, 620, 260, 0.055, 0.14);   // sale cargador
    click(0.45, 340, 720, 0.05, 0.13);   // entra cargador
    click(0.68, 1280, 520, 0.065, 0.16); // cerrojo atrás-adelante
  }

  playSlide() {
    if (this.muted || !this.ctx || !this.out) return;
    this.playFilteredNoise('bandpass', 720, 0.9, 0.36, 0.14, 240);
  }

  playJump() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, now);
    o.frequency.exponentialRampToValueAtTime(280, now + 0.09);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    o.connect(g);
    g.connect(this.out);
    o.start(now);
    o.stop(now + 0.12);
  }

  playExplosion(intensity = 1, pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const k = Math.min(1.3, Math.max(0.2, intensity));
    // Rugido medio/grave
    this.playFilteredNoise('lowpass', 480, 0.9, 0.62 * k, 0.38 * k, 95, pan);
    // Escombros agudos
    this.playFilteredNoise('highpass', 1800, 0.6, 0.24 * k, 0.12 * k, undefined, pan);
    // Boom sub-grave
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.46);
    gain.gain.setValueAtTime(0.38 * k, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(gain);
    this.connectWithPan(gain, pan);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  playImpact(strength = 0.6, pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    this.playFilteredNoise('bandpass', 780, 1.1, 0.11, Math.min(0.24, 0.08 + strength * 0.14), 260, pan);
  }

  playPlayerHurt() {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, now);
    o.frequency.exponentialRampToValueAtTime(62, now + 0.12);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    o.connect(g);
    g.connect(this.out);
    o.start(now);
    o.stop(now + 0.15);
    this.playFilteredNoise('lowpass', 620, 1.0, 0.08, 0.18, 180);
  }

  playDisconnect(pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(520, now);
    o.frequency.exponentialRampToValueAtTime(140, now + 0.28);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    o.connect(g);
    this.connectWithPan(g, pan);
    o.start(now);
    o.stop(now + 0.32);
    this.playFilteredNoise('bandpass', 1100, 1.4, 0.22, 0.09, 260, pan);
  }

  playPickup(isGood = true) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGood ? 520 : 320, now);
    osc.frequency.setValueAtTime(isGood ? 780 : 240, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.out);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playGrappleFire(pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    // Disparo neumático del gancho + silbido agudo del cable
    this.playFilteredNoise('bandpass', 2400, 1.8, 0.18, 0.26, 720, pan);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, now);
    o.frequency.exponentialRampToValueAtTime(1480, now + 0.08);
    o.frequency.exponentialRampToValueAtTime(640, now + 0.16);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    o.connect(g);
    this.connectWithPan(g, pan);
    o.start(now);
    o.stop(now + 0.2);
    // Clang metálico de anclaje breve
    const clang = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    clang.type = 'triangle';
    clang.frequency.setValueAtTime(1850, now + 0.09);
    clang.frequency.exponentialRampToValueAtTime(890, now + 0.17);
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.setValueAtTime(0.14, now + 0.09);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    clang.connect(cg);
    this.connectWithPan(cg, pan);
    clang.start(now + 0.09);
    clang.stop(now + 0.24);
  }

  playGrappleRelease() {
    if (this.muted || !this.ctx || !this.out) return;
    this.playFilteredNoise('highpass', 1400, 0.8, 0.12, 0.12, 520);
  }

  playMantle() {
    if (this.muted || !this.ctx || !this.out) return;
    // Apoyo de manos en el borde + impulso de tela
    this.playFilteredNoise('lowpass', 680, 0.9, 0.16, 0.2, 220);
    this.playFilteredNoise('bandpass', 1200, 1.0, 0.22, 0.1, 480);
  }

  private connectWithPan(node: AudioNode, pan = 0) {
    if (!this.ctx || !this.out) return;
    const clamped = Math.max(-1, Math.min(1, pan));
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(clamped) > 0.02) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamped;
      node.connect(panner);
      panner.connect(this.out);
    } else {
      node.connect(this.out);
    }
  }

  private playFilteredNoise(
    type: BiquadFilterType,
    startFreq: number,
    q: number,
    duration: number,
    volume: number,
    endFreq?: number,
    pan = 0
  ) {
    if (!this.ctx || !this.noiseBuf || !this.out) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    this.connectWithPan(gain, pan);
    // Offset aleatorio para evitar fase repetitiva en ráfagas rápidas
    const maxOffset = Math.max(0, this.noiseBuf.duration - duration - 0.05);
    src.start(now, Math.random() * maxOffset);
    src.stop(now + duration + 0.02);
  }

  dispose() {
    try {
      this.engineOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
