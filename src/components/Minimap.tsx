/**
 * Minimap.tsx
 * Minimapa táctico circular estilo CODM (el jugador siempre mira hacia arriba).
 * Muestra obstáculos/estructuras del mapa activo, jugadores enemigos PvP y bots
 * con indicador de elevación (▲/▼) cuando están en otro nivel.
 */

import React, { useMemo } from 'react';
import { ACTIVE_MAP, WORLD_COLLIDERS } from '../game/world/MapLayout';

export interface RadarEnemyDot {
  x: number;
  y: number;
  z: number;
  kind: 'player' | 'bot';
}

interface MinimapProps {
  mapId: string;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  enemies: RadarEnemyDot[];
  size?: number;
}

const RADAR_RADIUS_M = 46;
const MAP_HALF_PX = 54;

export const Minimap: React.FC<MinimapProps> = ({
  mapId,
  playerX,
  playerY,
  playerZ,
  playerYaw,
  enemies,
  size = 112,
}) => {
  // Capturar cajas de colisión del mapa activo una sola vez por cambio de mapa
  const blocks = useMemo(() => {
    void ACTIVE_MAP;
    return WORLD_COLLIDERS.filter((c) => c.maxY - c.minY >= 0.9 && c.halfX >= 0.8 && c.halfZ >= 0.8).slice(0, 72);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapId]);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const rPx = size * 0.48;
  const scale = (MAP_HALF_PX / RADAR_RADIUS_M) * (size / 112);

  // En el sistema del juego, forward del jugador es (+sin(yaw), +cos(yaw))
  // Para que forward quede ARRIBA (-Y en SVG), rotamos cada vector relativo por -yaw:
  const cosY = Math.cos(playerYaw);
  const sinY = Math.sin(playerYaw);

  const project = (wx: number, wz: number) => {
    const dx = wx - playerX;
    const dz = wz - playerZ;
    // right = (-cosY, sinY), forward = (sinY, cosY)
    const right = dx * -cosY + dz * sinY;
    const fwd = dx * sinY + dz * cosY;
    return {
      x: cx + right * scale,
      y: cy - fwd * scale,
      right,
      fwd,
    };
  };

  // Posición del norte (-Z) en el borde
  const north = project(playerX, playerZ - 100);
  const nLen = Math.max(1, Math.hypot(north.x - cx, north.y - cy));
  const nx = cx + ((north.x - cx) / nLen) * (rPx - 7);
  const ny = cy + ((north.y - cy) / nLen) * (rPx - 7);

  const clipId = 'tb-radar-clip';

  return (
    <div
      style={{ width: size, height: size }}
      className="pointer-events-none relative overflow-hidden rounded-full border-2 border-cyan-300/55 bg-[#08111f]/86 shadow-[0_0_16px_rgba(8,145,178,0.28)]"
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="block">
        <defs>
          <clipPath id={clipId}>
            <circle cx={cx} cy={cy} r={rPx} />
          </clipPath>
        </defs>

        {/* Anillos guía sutiles */}
        <circle cx={cx} cy={cy} r={rPx * 0.35} fill="none" stroke="rgba(125,211,252,0.16)" strokeWidth="0.8" />
        <circle cx={cx} cy={cy} r={rPx * 0.7} fill="none" stroke="rgba(125,211,252,0.16)" strokeWidth="0.8" />
        <line x1={cx} y1={cy - rPx} x2={cx} y2={cy + rPx} stroke="rgba(125,211,252,0.1)" strokeWidth="0.7" />
        <line x1={cx - rPx} y1={cy} x2={cx + rPx} y2={cy} stroke="rgba(125,211,252,0.1)" strokeWidth="0.7" />

        {/* Cono de visión del jugador */}
        <path
          d={`M ${cx} ${cy} L ${cx - rPx * 0.48} ${cy - rPx * 0.85} A ${rPx} ${rPx} 0 0 1 ${cx + rPx * 0.48} ${cy - rPx * 0.85} Z`}
          fill="rgba(56,189,248,0.12)"
          clipPath={`url(#${clipId})`}
        />

        {/* Estructuras / muros del mapa rotando con la cámara */}
        <g clipPath={`url(#${clipId})`}>
          {blocks.map((b) => {
            const p = project(b.cx, b.cz);
            if (Math.hypot(p.x - cx, p.y - cy) > rPx + Math.max(b.halfX, b.halfZ) * scale * 1.6) {
              return null;
            }
            const w = b.halfX * 2 * scale;
            const h = b.halfZ * 2 * scale;
            // Rotación de la caja relativa al yaw del jugador (aprox. para mantener máxima fluidez)
            const relDeg = ((-Math.atan2(b.sin, b.cos) - playerYaw) * 180) / Math.PI;
            return (
              <rect
                key={b.id}
                x={p.x - w * 0.5}
                y={p.y - h * 0.5}
                width={Math.max(2, w)}
                height={Math.max(2, h)}
                rx={1}
                fill={b.maxY > 4 ? 'rgba(148,163,184,0.42)' : 'rgba(100,116,139,0.34)'}
                stroke="rgba(226,232,240,0.22)"
                strokeWidth="0.6"
                transform={`rotate(${relDeg} ${p.x} ${p.y})`}
              />
            );
          })}

          {/* Puntos enemigos (jugadores PvP y bots) */}
          {enemies.map((e, i) => {
            const p = project(e.x, e.z);
            let ex = p.x;
            let ey = p.y;
            const dist = Math.hypot(ex - cx, ey - cy);
            const clamped = dist > rPx - 6;
            if (clamped) {
              const s = (rPx - 6) / dist;
              ex = cx + (ex - cx) * s;
              ey = cy + (ey - cy) * s;
            }
            const dy = e.y - playerY;
            const isPvp = e.kind === 'player';
            return (
              <g key={i}>
                <circle
                  cx={ex}
                  cy={ey}
                  r={clamped ? 2.6 : isPvp ? 3.8 : 3.2}
                  fill={isPvp ? '#ff3b5c' : '#f97316'}
                  stroke="#0f172a"
                  strokeWidth="1"
                />
                {!clamped && dy > 2.2 && (
                  <polygon points={`${ex},${ey - 6.5} ${ex - 2.4},${ey - 3.6} ${ex + 2.4},${ey - 3.6}`} fill="#fde047" />
                )}
                {!clamped && dy < -2.2 && (
                  <polygon points={`${ex},${ey + 6.5} ${ex - 2.4},${ey + 3.6} ${ex + 2.4},${ey + 3.6}`} fill="#38bdf8" />
                )}
              </g>
            );
          })}
        </g>

        {/* Flecha del jugador local siempre mirando arriba */}
        <polygon
          points={`${cx},${cy - 5.5} ${cx - 3.8},${cy + 4} ${cx},${cy + 1.8} ${cx + 3.8},${cy + 4}`}
          fill="#38bdf8"
          stroke="#ffffff"
          strokeWidth="0.9"
        />

        {/* Marca Norte */}
        <text
          x={nx}
          y={ny + 3}
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fill="#fde047"
          fontFamily="system-ui, sans-serif"
        >
          N
        </text>
      </svg>
    </div>
  );
};
