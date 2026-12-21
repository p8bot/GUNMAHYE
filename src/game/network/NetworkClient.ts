import type { ClientMessage, ServerMessage, ServerNetInfo } from '../../shared/protocol';

export type NetworkPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'timeout'
  | 'refused'
  | 'mixed_content'
  | 'error'
  | 'disconnected';

export interface NetworkDiagnostic {
  phase: NetworkPhase;
  message: string;
  targetUrl: string;
  attempt: number;
  maxAttempts: number;
  pingMs: number;
  serverInfo: ServerNetInfo | null;
}

type MessageHandler = (msg: ServerMessage) => void;
type StatusHandler = (status: 'connecting' | 'connected' | 'disconnected', pingMs: number) => void;
type DiagnosticHandler = (diag: NetworkDiagnostic) => void;

const STORAGE_SERVER_URL_KEY = 'torque_bay_server_url_v1';
const CONNECT_TIMEOUT_MS = 4500;
const MAX_AUTO_ATTEMPTS = 5;

export function getSavedServerUrl(): string {
  try {
    return localStorage.getItem(STORAGE_SERVER_URL_KEY) || '';
  } catch {
    return '';
  }
}

export function saveServerUrl(url: string) {
  try {
    localStorage.setItem(STORAGE_SERVER_URL_KEY, url.trim());
  } catch {
    // ignore storage failures
  }
}

export function isZeroTierOrVpnIp(ip: string): boolean {
  const clean = ip.trim();
  return (
    /^10\.147\./.test(clean) ||
    /^10\.242\./.test(clean) ||
    /^192\.168\.19[1-6]\./.test(clean) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(clean)
  );
}

export function isPrivateOrLocalHost(host: string): boolean {
  const clean = host.trim().toLowerCase().split(':')[0];
  return (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean.endsWith('.local') ||
    clean.endsWith('.lan') ||
    /^10\./.test(clean) ||
    /^192\.168\./.test(clean) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(clean)
  );
}

export function isNativeCapacitorOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (win.Capacitor?.isNativePlatform?.()) return true;
  return proto === 'capacitor:' || proto === 'ionic:' || (proto === 'http:' && host === 'localhost' && /Android|wv\)/i.test(navigator.userAgent));
}

export function validateIpAndPort(
  ipRaw: string,
  portRaw: string
): { ok: true; address: string; ip: string; port: string } | { ok: false; error: string } {
  const ip = ipRaw
    .trim()
    .replace(/^wss?:\/\//i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .split(':')[0];
  const port = portRaw.trim().replace(/\D/g, '') || '3000';
  if (!ip) {
    return { ok: false, error: 'Ingresa una IP o dominio (ej. 10.147.20.14 o 192.168.192.10).' };
  }
  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip);
  const isHost = /^[a-zA-Z0-9.-]+$/.test(ip) && ip.includes('.');
  if (isIpv4) {
    const parts = ip.split('.').map(Number);
    if (parts.some((n) => n < 0 || n > 255)) {
      return { ok: false, error: 'Dirección IPv4 inválida (cada octeto debe estar entre 0 y 255).' };
    }
  } else if (!isHost && ip !== 'localhost') {
    return { ok: false, error: 'Formato inválido. Usa IPv4 (ej. 10.147.17.5) o dominio válido.' };
  }
  const portNum = Number(port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return { ok: false, error: 'Puerto inválido (debe estar entre 1 y 65535).' };
  }
  return { ok: true, address: `${ip}:${portNum}`, ip, port: String(portNum) };
}

/**
 * Resolves a user-entered ZeroTier / LAN / remote address into a WebSocket URL ending in `/ws`.
 * Raw private/VPN IPv4 addresses always use `ws://` so local tunnels never stall on TLS handshakes.
 */
export function resolveWsUrl(customInput?: string): string {
  const raw = (customInput ?? getSavedServerUrl()).trim();
  if (!raw) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  let normalized = raw;
  if (/^https:\/\//i.test(normalized)) {
    normalized = normalized.replace(/^https:\/\//i, 'wss://');
  } else if (/^http:\/\//i.test(normalized)) {
    normalized = normalized.replace(/^http:\/\//i, 'ws://');
  } else if (!/^wss?:\/\//i.test(normalized)) {
    const hostPart = normalized.replace(/\/.*$/, '');
    const isPrivate = isPrivateOrLocalHost(hostPart);
    const isSecureHost = !isPrivate && /run\.app|vercel\.app|onrender\.com|fly\.dev/i.test(hostPart);
    normalized = `${isSecureHost ? 'wss' : 'ws'}://${normalized}`;
  }

  normalized = normalized.replace(/\/+$/, '');
  if (!/\/ws$/i.test(normalized)) {
    normalized += '/ws';
  }
  return normalized;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private onMessage: MessageHandler;
  private onStatus: StatusHandler;
  private onDiagnostic?: DiagnosticHandler;
  private reconnectTimer = 0;
  private connectTimeoutTimer = 0;
  private pingTimer = 0;
  private destroyed = false;
  private manualStop = false;
  private customServerUrl: string;
  private attempt = 0;
  private lastDiag: NetworkDiagnostic;
  public playerId = '';
  public pingMs = 0;
  public serverInfo: ServerNetInfo | null = null;

  constructor(
    onMessage: MessageHandler,
    onStatus: StatusHandler,
    initialServerUrl?: string,
    onDiagnostic?: DiagnosticHandler
  ) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.onDiagnostic = onDiagnostic;
    this.customServerUrl = (initialServerUrl ?? getSavedServerUrl()).trim();
    this.lastDiag = {
      phase: 'idle',
      message: 'Modo local (sin servidor LAN)',
      targetUrl: '',
      attempt: 0,
      maxAttempts: MAX_AUTO_ATTEMPTS,
      pingMs: 0,
      serverInfo: null,
    };

    // En Capacitor Android sin IP guardada, no spammeamos errores hacia ws://localhost/ws.
    if (!this.customServerUrl && isNativeCapacitorOrigin()) {
      this.emitDiag('idle', 'Ingresa la IP:Puerto ZeroTier del host', '');
      this.onStatus('disconnected', 0);
      return;
    }

    this.connect(true);
  }

  getServerUrl(): string {
    return this.customServerUrl;
  }

  getDiagnostic(): NetworkDiagnostic {
    return this.lastDiag;
  }

  private emitDiag(phase: NetworkPhase, message: string, targetUrl: string) {
    this.lastDiag = {
      phase,
      message,
      targetUrl,
      attempt: this.attempt,
      maxAttempts: MAX_AUTO_ATTEMPTS,
      pingMs: this.pingMs,
      serverInfo: this.serverInfo,
    };
    this.onDiagnostic?.(this.lastDiag);
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = 0;
    }
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = 0;
    }
    this.stopPingLoop();
  }

  private closeSocketOnly() {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }
  }

  setServerUrl(url: string) {
    const trimmed = url.trim();
    this.customServerUrl = trimmed;
    saveServerUrl(trimmed);
    this.manualStop = false;
    this.attempt = 0;
    this.serverInfo = null;
    this.clearTimers();
    this.closeSocketOnly();

    if (!trimmed && isNativeCapacitorOrigin()) {
      this.onStatus('disconnected', 0);
      this.emitDiag('idle', 'Ingresa la IP:Puerto ZeroTier del host', '');
      return;
    }

    this.connect(true);
  }

  retryNow() {
    this.manualStop = false;
    this.attempt = 0;
    this.clearTimers();
    this.closeSocketOnly();
    this.connect(true);
  }

  disconnect() {
    this.manualStop = true;
    this.clearTimers();
    this.closeSocketOnly();
    this.onStatus('disconnected', 0);
    this.emitDiag('disconnected', 'Desconectado manualmente', this.lastDiag.targetUrl);
  }

  private scheduleRetry(targetUrl: string, phase: NetworkPhase, reason: string) {
    if (this.destroyed || this.manualStop) return;
    if (this.attempt >= MAX_AUTO_ATTEMPTS) {
      this.onStatus('disconnected', this.pingMs);
      this.emitDiag(phase, `${reason} (máx. intentos alcanzado)`, targetUrl);
      return;
    }
    const delayMs = Math.min(4500, 1400 + this.attempt * 750);
    this.onStatus('disconnected', this.pingMs);
    this.emitDiag(phase, `${reason} · Reintento en ${(delayMs / 1000).toFixed(1)}s`, targetUrl);
    this.reconnectTimer = window.setTimeout(() => this.connect(false), delayMs);
  }

  private connect(resetAttempts: boolean) {
    if (this.destroyed || this.manualStop) return;
    this.clearTimers();
    this.closeSocketOnly();

    if (resetAttempts) {
      this.attempt = 0;
    }

    let url: string;
    try {
      url = resolveWsUrl(this.customServerUrl);
    } catch {
      this.onStatus('disconnected', this.pingMs);
      this.emitDiag('error', 'Dirección IP:Puerto inválida', this.customServerUrl);
      return;
    }

    // Detectar bloqueo Mixed Content si la página corre en HTTPS y el destino es ws:// privado
    const pageIsHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
    if (pageIsHttps && url.startsWith('ws://')) {
      this.onStatus('disconnected', this.pingMs);
      this.emitDiag(
        'mixed_content',
        'HTTPS bloquea ws:// local. Usa la APK Android o abre el juego por http://.',
        url
      );
      return;
    }

    this.attempt += 1;
    const displayTarget = url.replace(/^wss?:\/\//i, '').replace(/\/ws$/i, '');
    this.onStatus('connecting', this.pingMs);
    this.emitDiag(
      'connecting',
      `Conectando a ${displayTarget} (${this.attempt}/${MAX_AUTO_ATTEMPTS})...`,
      url
    );

    const startedAt = performance.now();
    let opened = false;
    let settled = false;

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleRetry(url, 'error', `No se pudo abrir conexión a ${displayTarget}`);
      return;
    }
    this.ws = ws;

    this.connectTimeoutTimer = window.setTimeout(() => {
      if (settled || opened || this.ws !== ws) return;
      settled = true;
      this.closeSocketOnly();
      this.scheduleRetry(url, 'timeout', `Timeout: ${displayTarget} no respondió`);
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      opened = true;
      settled = true;
      if (this.connectTimeoutTimer) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = 0;
      }
      this.attempt = 0;
      this.onStatus('connected', this.pingMs);
      this.emitDiag('connected', `Conectado a ${displayTarget}`, url);
      this.send({ type: 'ping', t: performance.now() });
      this.startPingLoop();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
        if (msg.serverInfo) {
          this.serverInfo = msg.serverInfo;
          this.emitDiag('connected', `Conectado a ${displayTarget}`, url);
        }
      }
      if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.onStatus('connected', this.pingMs);
        this.emitDiag('connected', `Conectado · ${this.pingMs} ms`, url);
        return;
      }
      this.onMessage(msg);
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.stopPingLoop();
      if (this.connectTimeoutTimer) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = 0;
      }
      this.ws = null;
      if (this.destroyed || this.manualStop || settled) return;
      settled = true;

      const elapsedMs = performance.now() - startedAt;
      if (!opened) {
        if (elapsedMs < 2600) {
          this.scheduleRetry(
            url,
            'refused',
            `Conexión rechazada en ${displayTarget} (revisa puerto/firewall)`
          );
        } else {
          this.scheduleRetry(url, 'timeout', `Timeout al conectar con ${displayTarget}`);
        }
      } else {
        const codeHint = ev.code && ev.code !== 1000 ? ` (código ${ev.code})` : '';
        this.scheduleRetry(url, 'disconnected', `Se perdió conexión con ${displayTarget}${codeHint}`);
      }
    };

    ws.onerror = () => {
      // onclose classifies refused vs timeout cleanly
    };
  }

  private startPingLoop() {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', t: performance.now() });
    }, 2500);
  }

  private stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = 0;
    }
  }

  send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  dispose() {
    this.destroyed = true;
    this.clearTimers();
    this.closeSocketOnly();
  }
}
