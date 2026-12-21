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
  private krmShotBuf: AudioBuffer | null = null;
  private krmKillBuf: AudioBuffer | null = null;
  private krmPreloadStarted = false;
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

      // Precargar sonidos reales extraídos de la KRM (disparo y efecto de baja)
      this.preloadKrmSamples();
    } catch {
      // Ignore Web Audio failures in restricted environments
    }
  }

  private preloadKrmSamples() {
    if (this.krmPreloadStarted || !this.ctx) return;
    this.krmPreloadStarted = true;
    const loadSample = (url: string, assign: (buf: AudioBuffer) => void) => {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((arr) => {
          if (!this.ctx) return null;
          return this.ctx.decodeAudioData(arr);
        })
        .then((decoded) => {
          if (decoded) assign(decoded);
        })
        .catch(() => {
          // Si falla la carga o decodificación, se mantiene el sonido procedural de respaldo
        });
    };
    loadSample('/audio/krm_shot.mp3', (buf) => {
      this.krmShotBuf = buf;
    });
    loadSample('/audio/krm_kill.mp3', (buf) => {
      this.krmKillBuf = buf;
    });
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
      if (this.krmShotBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.krmShotBuf;
        // Variación mínima para que suene idéntico al clip real pero orgánico en ráfagas
        src.playbackRate.value = 0.985 + Math.random() * 0.03;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(1.0, now);
        src.connect(g);
        g.connect(this.out);
        src.start(now);
        return;
      }

      // Respaldo procedural mientras termina de decodificar el audio real
      // 1. Boom sub-grave de alto impacto (Glorious Blaze KRM)
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(188 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(26, now + 0.28);
      subG.gain.setValueAtTime(0.58, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
      sub.connect(subG);
      subG.connect(this.out);
      sub.start(now);
      sub.stop(now + 0.33);

      // 2. Rugido de pólvora y aliento de dragón (capas grave + crepitación media + chasquido agudo)
      this.playFilteredNoise('lowpass', 2600 * jitter, 0.75, 0.3, 0.48, 220);
      this.playFilteredNoise('bandpass', 1480 * jitter, 1.15, 0.26, 0.28, 460);
      this.playFilteredNoise('highpass', 1350 * jitter, 0.9, 0.11, 0.25);

      // 3. Cola metálica incandescente sutil
      const flare = this.ctx.createOscillator();
      const flareG = this.ctx.createGain();
      flare.type = 'sawtooth';
      flare.frequency.setValueAtTime(420 * jitter, now);
      flare.frequency.exponentialRampToValueAtTime(92, now + 0.22);
      const flareLp = this.ctx.createBiquadFilter();
      flareLp.type = 'lowpass';
      flareLp.frequency.setValueAtTime(1600, now);
      flareLp.frequency.exponentialRampToValueAtTime(260, now + 0.22);
      flareG.gain.setValueAtTime(0.11, now);
      flareG.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      flare.connect(flareLp);
      flareLp.connect(flareG);
      flareG.connect(this.out);
      flare.start(now);
      flare.stop(now + 0.25);

      // 4. Acción de corredera metálica doble ("CHK-CHK") con clic de resorte
      const pumpClick = (offset: number, startF: number, endF: number, dur: number, vol: number) => {
        if (!this.ctx || !this.out) return;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(startF, now + offset);
        o.frequency.exponentialRampToValueAtTime(endF, now + offset + dur);
        g.gain.setValueAtTime(vol, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur + 0.015);
        o.connect(g);
        g.connect(this.out);
        o.start(now + offset);
        o.stop(now + offset + dur + 0.025);
        const r = this.ctx.createBufferSource();
        if (this.noiseBuf) {
          r.buffer = this.noiseBuf;
          const bf = this.ctx.createBiquadFilter();
          bf.type = 'bandpass';
          bf.frequency.value = offset < 0.3 ? 1900 : 2500;
          bf.Q.value = 3.5;
          const rg = this.ctx.createGain();
          rg.gain.setValueAtTime(vol * 0.55, now + offset);
          rg.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          r.connect(bf);
          bf.connect(rg);
          rg.connect(this.out);
          r.start(now + offset, Math.random() * 0.6);
          r.stop(now + offset + dur + 0.015);
        }
      };
      pumpClick(0.25, 860, 260, 0.06, 0.16);
      pumpClick(0.37, 360, 1080, 0.055, 0.15);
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
      // Sniper de alto impacto: estallido supersónico seco + sub-grave profundo + ciclo de cerrojo
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(220 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(30, now + 0.34);
      subG.gain.setValueAtTime(0.62, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      sub.connect(subG);
      subG.connect(this.out);
      sub.start(now);
      sub.stop(now + 0.4);

      // Látigo supersónico agudo + cuerpo de pólvora + eco lejano
      this.playFilteredNoise('highpass', 1800 * jitter, 0.85, 0.09, 0.34, 900);
      this.playFilteredNoise('bandpass', 1550 * jitter, 1.0, 0.24, 0.42, 320);
      this.playFilteredNoise('lowpass', 920 * jitter, 0.7, 0.48, 0.28, 120);

      // Chasquido metálico inmediato del disparo
      const snap = this.ctx.createOscillator();
      const snapG = this.ctx.createGain();
      snap.type = 'sawtooth';
      snap.frequency.setValueAtTime(3100 * jitter, now);
      snap.frequency.exponentialRampToValueAtTime(360, now + 0.036);
      snapG.gain.setValueAtTime(0.16, now);
      snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.044);
      snap.connect(snapG);
      snapG.connect(this.out);
      snap.start(now);
      snap.stop(now + 0.05);

      // Ciclo mecánico del cerrojo ("chk-clack")
      const boltStep = (offset: number, startF: number, endF: number, dur: number, vol: number) => {
        if (!this.ctx || !this.out) return;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(startF, now + offset);
        o.frequency.exponentialRampToValueAtTime(endF, now + offset + dur);
        g.gain.setValueAtTime(vol, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur + 0.015);
        o.connect(g);
        g.connect(this.out);
        o.start(now + offset);
        o.stop(now + offset + dur + 0.025);
      };
      boltStep(0.32, 1380, 620, 0.05, 0.13);
      boltStep(0.45, 760, 1650, 0.055, 0.14);
      boltStep(0.56, 1120, 420, 0.045, 0.12);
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

  // Hitmarker táctico nítido y diferenciado: cuerpo / cabeza (crítico) / eliminación
  playHitmarker(kind: boolean | 'body' | 'head' | 'kill' = 'body') {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    const resolved: 'body' | 'head' | 'kill' =
      kind === true ? 'head' : kind === false ? 'body' : kind;

    if (resolved === 'body') {
      // Sonido seco, corto y satisfactorio de impacto en cuerpo ("tick-thud")
      this.playFilteredNoise('bandpass', 2650, 3.8, 0.028, 0.24, 1400);
      const tick = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(1180, now);
      tick.frequency.exponentialRampToValueAtTime(420, now + 0.032);
      tg.gain.setValueAtTime(0.22, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      tick.connect(tg);
      tg.connect(this.out);
      tick.start(now);
      tick.stop(now + 0.045);
      return;
    }

    if (resolved === 'head') {
      // Crítico / Headshot: doble ping metálico cristalino + chasquido seco
      this.playFilteredNoise('highpass', 3200, 1.4, 0.035, 0.24);
      const ping1 = this.ctx.createOscillator();
      const g1 = this.ctx.createGain();
      ping1.type = 'triangle';
      ping1.frequency.setValueAtTime(1920, now);
      ping1.frequency.exponentialRampToValueAtTime(2680, now + 0.065);
      g1.gain.setValueAtTime(0.26, now);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      ping1.connect(g1);
      g1.connect(this.out);
      ping1.start(now);
      ping1.stop(now + 0.12);

      const ping2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      ping2.type = 'sine';
      ping2.frequency.setValueAtTime(3280, now + 0.018);
      ping2.frequency.exponentialRampToValueAtTime(3520, now + 0.11);
      g2.gain.setValueAtTime(0.001, now);
      g2.gain.linearRampToValueAtTime(0.18, now + 0.022);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      ping2.connect(g2);
      g2.connect(this.out);
      ping2.start(now + 0.018);
      ping2.stop(now + 0.17);
      return;
    }

    // Eliminación (Kill): crujido táctico + pop sub-grave + doble confirmación aguda ascendente
    this.playFilteredNoise('bandpass', 2200, 2.2, 0.07, 0.3, 980);
    const pop = this.ctx.createOscillator();
    const popG = this.ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(260, now);
    pop.frequency.exponentialRampToValueAtTime(64, now + 0.11);
    popG.gain.setValueAtTime(0.32, now);
    popG.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    pop.connect(popG);
    popG.connect(this.out);
    pop.start(now);
    pop.stop(now + 0.14);

    const k1 = this.ctx.createOscillator();
    const kg1 = this.ctx.createGain();
    k1.type = 'triangle';
    k1.frequency.setValueAtTime(1046, now);
    k1.frequency.exponentialRampToValueAtTime(1318, now + 0.08);
    kg1.gain.setValueAtTime(0.22, now);
    kg1.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    k1.connect(kg1);
    kg1.connect(this.out);
    k1.start(now);
    k1.stop(now + 0.15);

    const k2 = this.ctx.createOscillator();
    const kg2 = this.ctx.createGain();
    k2.type = 'sine';
    k2.frequency.setValueAtTime(1568, now + 0.055);
    k2.frequency.exponentialRampToValueAtTime(2093, now + 0.16);
    kg2.gain.setValueAtTime(0.001, now);
    kg2.gain.linearRampToValueAtTime(0.24, now + 0.062);
    kg2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    k2.connect(kg2);
    kg2.connect(this.out);
    k2.start(now + 0.055);
    k2.stop(now + 0.29);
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

  // Efecto sonoro legendario al eliminar con la Glorious Blaze KRM (sample real + respaldo)
  playBlazeKill(pan = 0) {
    if (this.muted || !this.ctx || !this.out) return;
    const now = this.ctx.currentTime;

    if (this.krmKillBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.krmKillBuf;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(1.05, now);
      src.connect(g);
      this.connectWithPan(g, pan);
      src.start(now);
      return;
    }

    // 1. Impacto sub-grave descendente (respaldo procedural)
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.65);
    subG.gain.setValueAtTime(0.42, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    sub.connect(subG);
    this.connectWithPan(subG, pan);
    sub.start(now);
    sub.stop(now + 0.75);

    // 2. Llamarada ascendente + viento ardiente (~1.6s)
    this.playFilteredNoise('bandpass', 420, 0.9, 0.95, 0.3, 2100, pan);
    this.playFilteredNoise('highpass', 1800, 0.7, 0.55, 0.14, 900, pan);

    // 3. Acorde/campana dorada brillante (confirmación mítica de baja)
    const notes = [587.33, 880, 1174.66]; // D5 - A5 - D6
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.out) return;
      const start = now + idx * 0.055;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = idx === 2 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(freq, start);
      o.frequency.exponentialRampToValueAtTime(freq * 1.015, start + 0.85);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.12, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + 1.05 + idx * 0.15);
      o.connect(g);
      this.connectWithPan(g, pan);
      o.start(start);
      o.stop(start + 1.25 + idx * 0.15);
    });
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

  playUiTick(kind: 'hover' | 'tap' | 'toggle' | 'confirm' | 'tab' = 'tap') {
    if (this.muted || !this.ctx || !this.out) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (kind === 'hover') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.025);
      gain.gain.setValueAtTime(0.018, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.028);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(now);
      osc.stop(now + 0.032);
      return;
    }

    if (kind === 'confirm') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.085);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(now);
      osc.stop(now + 0.15);
      this.playFilteredNoise('bandpass', 1800, 2.2, 0.035, 0.02);
      return;
    }

    if (kind === 'toggle') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, now);
      osc.frequency.exponentialRampToValueAtTime(710, now + 0.045);
      gain.gain.setValueAtTime(0.042, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(now);
      osc.stop(now + 0.07);
      return;
    }

    if (kind === 'tab') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.04);
      gain.gain.setValueAtTime(0.036, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(gain);
      gain.connect(this.out);
      osc.start(now);
      osc.stop(now + 0.06);
      return;
    }

    // Default crisp tactile tap
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.038);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    osc.connect(gain);
    gain.connect(this.out);
    osc.start(now);
    osc.stop(now + 0.055);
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

export function triggerHaptic(ms = 6) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported vibration API
  }
}
