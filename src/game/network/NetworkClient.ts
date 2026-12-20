import type { ClientMessage, ServerMessage } from '../../shared/protocol';

type MessageHandler = (msg: ServerMessage) => void;
type StatusHandler = (status: 'connecting' | 'connected' | 'disconnected', pingMs: number) => void;

const STORAGE_SERVER_URL_KEY = 'torque_bay_server_url_v1';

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

/**
 * Resolves a user-entered LAN/remote address into a full WebSocket endpoint ending in `/ws`.
 * Examples:
 *   ""                         -> current origin ws(s)://host/ws
 *   "192.168.1.25:3000"        -> ws://192.168.1.25:3000/ws
 *   "http://192.168.1.25:3000" -> ws://192.168.1.25:3000/ws
 *   "https://mi-juego.run.app" -> wss://mi-juego.run.app/ws
 *   "wss://mi-juego.run.app/ws"-> wss://mi-juego.run.app/ws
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
    const isSecureHost = /run\.app|vercel\.app|onrender\.com|fly\.dev/i.test(normalized);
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
  private reconnectTimer = 0;
  private pingTimer = 0;
  private destroyed = false;
  private customServerUrl: string;
  public playerId = '';
  public pingMs = 0;

  constructor(onMessage: MessageHandler, onStatus: StatusHandler, initialServerUrl?: string) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.customServerUrl = initialServerUrl ?? getSavedServerUrl();
    this.connect();
  }

  getServerUrl(): string {
    return this.customServerUrl;
  }

  setServerUrl(url: string) {
    const trimmed = url.trim();
    this.customServerUrl = trimmed;
    saveServerUrl(trimmed);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = 0;
    }
    this.stopPingLoop();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.connect();
  }

  private connect() {
    if (this.destroyed) return;
    this.onStatus('connecting', this.pingMs);

    let url: string;
    try {
      url = resolveWsUrl(this.customServerUrl);
    } catch {
      this.onStatus('disconnected', this.pingMs);
      return;
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.onStatus('disconnected', this.pingMs);
      this.reconnectTimer = window.setTimeout(() => this.connect(), 2200);
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.onStatus('connected', this.pingMs);
      this.startPingLoop();
    };

    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
      }
      if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.onStatus('connected', this.pingMs);
        return;
      }
      this.onMessage(msg);
    };

    ws.onclose = () => {
      this.stopPingLoop();
      this.ws = null;
      if (this.destroyed) return;
      this.onStatus('disconnected', this.pingMs);
      this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
    };

    ws.onerror = () => {
      // onclose handles reconnect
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
    this.stopPingLoop();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
