/**
 * assetTransfer.ts
 * Transferencia LAN/P2P directa por fragmentos (sin internet) para skins `.glb` y mapas `.glb`.
 * - Fragmenta `ArrayBuffer` en chunks base64 seguros (~44KB por mensaje WebSocket/DataChannel).
 * - Cachea localmente en memoria + IndexedDB (`torquebay_assets_v1`) para carga instantánea al reentrar.
 * - Detecta chunks faltantes y reintenta automáticamente hasta completar 100%.
 * - Emite progreso en tiempo real (`0..100%`) para el toast discreto en esquina.
 */

import type { ClientMessage, ServerMessage } from '../../shared/protocol';

const CHUNK_SIZE = 44 * 1024;
const DB_NAME = 'torquebay_assets_v1';
const DB_STORE = 'assets';

export interface AssetProgressEvent {
  assetKind: 'skin' | 'map';
  assetId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  percent: number;
  done: boolean;
}

interface IncomingTransfer {
  assetKind: 'skin' | 'map';
  assetId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  totalChunks: number;
  totalBytes: number;
  chunks: Map<number, Uint8Array>;
  lastChunkAt: number;
}

interface OutgoingAsset {
  assetKind: 'skin' | 'map';
  assetId: string;
  name: string;
  buffer: ArrayBuffer;
  totalChunks: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<ArrayBuffer | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, buf: ArrayBuffer): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(buf, key);
  } catch {
    // ignore quota errors
  }
}

export class AssetTransferManager {
  private outgoing = new Map<string, OutgoingAsset>();
  private incoming = new Map<string, IncomingTransfer>();
  private memoryCache = new Map<string, ArrayBuffer>();
  private sendFn: (msg: ClientMessage) => void;
  private onProgress: (ev: AssetProgressEvent) => void;
  private onComplete: (kind: 'skin' | 'map', assetId: string, ownerId: string, name: string, buf: ArrayBuffer) => void;
  private retryTimer = 0;

  constructor(
    sendFn: (msg: ClientMessage) => void,
    onProgress: (ev: AssetProgressEvent) => void,
    onComplete: (kind: 'skin' | 'map', assetId: string, ownerId: string, name: string, buf: ArrayBuffer) => void
  ) {
    this.sendFn = sendFn;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.retryTimer = window.setInterval(() => this.checkRetries(), 2200);
  }

  public async registerAndAnnounce(kind: 'skin' | 'map', assetId: string, name: string, buffer: ArrayBuffer) {
    const totalChunks = Math.max(1, Math.ceil(buffer.byteLength / CHUNK_SIZE));
    this.outgoing.set(assetId, { assetKind: kind, assetId, name, buffer, totalChunks });
    this.memoryCache.set(assetId, buffer);
    void idbPut(assetId, buffer);

    this.sendFn({
      type: 'asset_announce',
      assetKind: kind,
      assetId,
      name,
      totalBytes: buffer.byteLength,
      totalChunks,
    });
  }

  public reannounceAll() {
    for (const asset of this.outgoing.values()) {
      this.sendFn({
        type: 'asset_announce',
        assetKind: asset.assetKind,
        assetId: asset.assetId,
        name: asset.name,
        totalBytes: asset.buffer.byteLength,
        totalChunks: asset.totalChunks,
      });
    }
  }

  public requestAssetNow(kind: 'skin' | 'map', assetId: string) {
    const t = this.incoming.get(assetId);
    if (t) {
      const missing: number[] = [];
      for (let i = 0; i < t.totalChunks; i++) {
        if (!t.chunks.has(i)) missing.push(i);
        if (missing.length >= 24) break;
      }
      t.lastChunkAt = Date.now();
      this.sendFn({
        type: 'asset_request',
        assetKind: kind,
        assetId,
        ownerId: t.ownerId,
        missingChunks: missing.length > 0 ? missing : undefined,
      });
      return;
    }
    this.sendFn({
      type: 'asset_request',
      assetKind: kind,
      assetId,
    });
  }

  public async handleServerMessage(msg: ServerMessage) {
    if (msg.type === 'asset_announce') {
      // Ya lo tenemos en memoria o IndexedDB?
      const cached = this.memoryCache.get(msg.assetId) ?? (await idbGet(msg.assetId));
      if (cached) {
        this.memoryCache.set(msg.assetId, cached);
        this.onProgress({
          assetKind: msg.assetKind,
          assetId: msg.assetId,
          ownerId: msg.ownerId,
          ownerName: msg.ownerName,
          name: msg.name,
          percent: 100,
          done: true,
        });
        this.onComplete(msg.assetKind, msg.assetId, msg.ownerId, msg.name, cached);
        return;
      }

      if (!this.incoming.has(msg.assetId)) {
        this.incoming.set(msg.assetId, {
          assetKind: msg.assetKind,
          assetId: msg.assetId,
          ownerId: msg.ownerId,
          ownerName: msg.ownerName,
          name: msg.name,
          totalChunks: Math.max(1, msg.totalChunks),
          totalBytes: msg.totalBytes,
          chunks: new Map(),
          lastChunkAt: Date.now(),
        });
        this.onProgress({
          assetKind: msg.assetKind,
          assetId: msg.assetId,
          ownerId: msg.ownerId,
          ownerName: msg.ownerName,
          name: msg.name,
          percent: 0,
          done: false,
        });
      }

      this.sendFn({
        type: 'asset_request',
        assetKind: msg.assetKind,
        assetId: msg.assetId,
        ownerId: msg.ownerId,
      });
    } else if (msg.type === 'asset_request') {
      const asset = this.outgoing.get(msg.assetId);
      if (!asset) return;
      const bytes = new Uint8Array(asset.buffer);
      const indices =
        msg.missingChunks && msg.missingChunks.length > 0
          ? msg.missingChunks
          : Array.from({ length: asset.totalChunks }, (_, i) => i);

      // Envío escalonado suave para no saturar WebRTC DataChannel / WebSocket móvil
      indices.forEach((idx, order) => {
        if (idx < 0 || idx >= asset.totalChunks) return;
        window.setTimeout(() => {
          const start = idx * CHUNK_SIZE;
          const end = Math.min(bytes.length, start + CHUNK_SIZE);
          this.sendFn({
            type: 'asset_chunk',
            assetKind: asset.assetKind,
            assetId: asset.assetId,
            chunkIndex: idx,
            totalChunks: asset.totalChunks,
            data: uint8ToBase64(bytes.subarray(start, end)),
            targetId: msg.requesterId,
          });
        }, order * 16);
      });
    } else if (msg.type === 'asset_chunk') {
      const t = this.incoming.get(msg.assetId);
      if (!t) return;
      t.chunks.set(msg.chunkIndex, base64ToUint8(msg.data));
      t.lastChunkAt = Date.now();
      const pct = Math.min(100, Math.round((t.chunks.size / t.totalChunks) * 100));

      if (t.chunks.size >= t.totalChunks) {
        // Reensamblar ArrayBuffer completo
        let totalLen = 0;
        for (let i = 0; i < t.totalChunks; i++) {
          totalLen += t.chunks.get(i)?.length ?? 0;
        }
        const merged = new Uint8Array(totalLen);
        let offset = 0;
        for (let i = 0; i < t.totalChunks; i++) {
          const part = t.chunks.get(i);
          if (part) {
            merged.set(part, offset);
            offset += part.length;
          }
        }
        this.incoming.delete(msg.assetId);
        this.memoryCache.set(msg.assetId, merged.buffer);
        void idbPut(msg.assetId, merged.buffer);

        this.onProgress({
          assetKind: t.assetKind,
          assetId: t.assetId,
          ownerId: t.ownerId,
          ownerName: t.ownerName,
          name: t.name,
          percent: 100,
          done: true,
        });
        this.onComplete(t.assetKind, t.assetId, t.ownerId, t.name, merged.buffer);
      } else {
        this.onProgress({
          assetKind: t.assetKind,
          assetId: t.assetId,
          ownerId: t.ownerId,
          ownerName: t.ownerName,
          name: t.name,
          percent: pct,
          done: false,
        });
      }
    }
  }

  private checkRetries() {
    const now = Date.now();
    for (const t of this.incoming.values()) {
      if (now - t.lastChunkAt < 2000) continue;
      const missing: number[] = [];
      for (let i = 0; i < t.totalChunks; i++) {
        if (!t.chunks.has(i)) missing.push(i);
        if (missing.length >= 24) break;
      }
      if (missing.length > 0) {
        t.lastChunkAt = now;
        this.sendFn({
          type: 'asset_request',
          assetKind: t.assetKind,
          assetId: t.assetId,
          ownerId: t.ownerId,
          missingChunks: missing,
        });
      }
    }
  }

  public dispose() {
    if (this.retryTimer) {
      clearInterval(this.retryTimer);
      this.retryTimer = 0;
    }
  }
}
