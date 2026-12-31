import React, {useEffect, useMemo, useState} from 'react';
import {GpsMode, headingToTurkish} from '../hooks/useGpsTelemetry';

interface LiveRoadWidgetProps {
  mode: GpsMode;
  lat: number | null;
  lng: number | null;
  headingDeg: number | null;
  speedKmh: number;
  trail: {lat: number; lng: number}[];
  hasFix: boolean;
}

const TILE_SIZE = 256;
const ZOOM = 16;

function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const clamped = Math.min(0.9999, Math.max(-0.9999, sinLat));
  const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
  return {x, y};
}

/**
 * Hız göstergesinin yanında yer alan canlı harita & yol üzerinde ilerleyen Mokka göstergesi.
 * - Canlı GPS konumu varken ve internet erişimi olduğunda gerçek sokak haritasını (CARTO Dark) gösterir.
 * - İnternet yokken veya konum beklenirken çevrimdışı vektör yol görünümüne sorunsuz geçer.
 */
export const LiveRoadWidget: React.FC<LiveRoadWidgetProps> = ({
  mode,
  lat,
  lng,
  headingDeg,
  speedKmh,
  trail,
  hasFix,
}) => {
  const [tileErrors, setTileErrors] = useState(0);

  useEffect(() => {
    const onOnline = () => setTileErrors(0);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const showLiveMap =
    mode === 'live' && hasFix && lat !== null && lng !== null && tileErrors < 6;

  const mapData = useMemo(() => {
    if (!showLiveMap || lat === null || lng === null) return null;
    const center = latLngToWorldPx(lat, lng, ZOOM);
    const tileX = Math.floor(center.x / TILE_SIZE);
    const tileY = Math.floor(center.y / TILE_SIZE);
    const maxTile = Math.pow(2, ZOOM) - 1;
    const offsetX = center.x - tileX * TILE_SIZE;
    const offsetY = center.y - tileY * TILE_SIZE;

    const tiles: {key: string; url: string; dx: number; dy: number}[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ty = tileY + dy;
        if (ty < 0 || ty > maxTile) continue;
        const tx = ((tileX + dx) % (maxTile + 1) + (maxTile + 1)) % (maxTile + 1);
        const sub = ['a', 'b', 'c'][Math.abs(tx + ty) % 3];
        tiles.push({
          key: `${ZOOM}-${tx}-${ty}`,
          url: `https://${sub}.basemaps.cartocdn.com/dark_all/${ZOOM}/${tx}/${ty}.png`,
          dx: dx * TILE_SIZE - offsetX,
          dy: dy * TILE_SIZE - offsetY,
        });
      }
    }

    const trailPoints = trail
      .map((pt) => {
        const wp = latLngToWorldPx(pt.lat, pt.lng, ZOOM);
        return `${(wp.x - center.x + 120).toFixed(1)},${(wp.y - center.y + 105).toFixed(1)}`;
      })
      .join(' ');

    return {tiles, trailPoints};
  }, [lat, lng, showLiveMap, trail]);

  const rotation = headingDeg !== null && !Number.isNaN(headingDeg) ? headingDeg : 0;
  const isMoving = speedKmh > 1;
  const animDuration = isMoving ? `${Math.max(0.28, 1.8 - speedKmh / 90).toFixed(2)}s` : '0s';

  return (
    <div className="relative h-[196px] sm:h-[210px] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0B0D12] select-none">
      {/* Real Dark Street Map Tiles (when live GPS & online) */}
      {showLiveMap && mapData ? (
        <div className="absolute inset-0">
          <div className="relative h-full w-full overflow-hidden">
            {mapData.tiles.map((tile) => (
              <img
                key={tile.key}
                src={tile.url}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                draggable={false}
                onError={() => setTileErrors((c) => c + 1)}
                className="absolute h-[256px] w-[256px] max-w-none opacity-85 pointer-events-none"
                style={{
                  left: `calc(50% + ${tile.dx}px)`,
                  top: `calc(50% + ${tile.dy}px)`,
                }}
              />
            ))}
          </div>

          {/* Recorded GPS Route Polyline */}
          {trail.length > 1 && (
            <svg
              viewBox="0 0 240 210"
              preserveAspectRatio="xMidYMid slice"
              className="absolute inset-0 h-full w-full pointer-events-none"
              aria-hidden="true"
            >
              <polyline
                points={mapData.trailPoints}
                fill="none"
                stroke="#E11D2E"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.85"
              />
            </svg>
          )}

          {/* Subtle dark vignette for crisp contrast */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_45%,rgba(9,10,13,0.72)_100%)] pointer-events-none" />

          {/* Rotated Top-Down Black & Red GS Mokka Marker */}
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 transition-transform duration-300 pointer-events-none"
            style={{transform: `translate(-50%, -50%) rotate(${rotation}deg)`}}
          >
            <svg width="40" height="52" viewBox="0 0 40 52" aria-label="Araç konumu">
              {/* Soft headlight cone when moving */}
              {isMoving && (
                <polygon
                  points="13,12 27,12 36,0 4,0"
                  fill="rgba(255,255,255,0.18)"
                />
              )}
              {/* Car Body */}
              <rect x="10" y="10" width="20" height="34" rx="7" fill="#181B22" stroke="#F4F5F7" strokeWidth="1.8" />
              {/* Windshield & Cabin */}
              <rect x="13" y="17" width="14" height="15" rx="4" fill="#090A0D" />
              {/* Red GS Roof Accent Stripe */}
              <rect x="14.5" y="21" width="11" height="10" rx="2.5" fill="#E11D2E" />
              {/* Rear LED bar */}
              <line x1="13" y1="42" x2="27" y2="42" stroke="#FF4D5E" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </div>
        </div>
      ) : (
        /* Offline / Idle / Preview Perspective Moving Road */
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <svg
            viewBox="0 0 240 210"
            className="h-full w-full"
            preserveAspectRatio="xMidYMid slice"
            aria-label={mode === 'demo' ? 'Önizleme yol görünümü' : 'Çevrimdışı yol görünümü'}
          >
            <defs>
              <linearGradient id="mokkaRoadGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#090A0D" />
                <stop offset="100%" stopColor="#171A21" />
              </linearGradient>
              <linearGradient id="mokkaEdgeGlow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(225,29,46,0.05)" />
                <stop offset="100%" stopColor="rgba(225,29,46,0.75)" />
              </linearGradient>
            </defs>

            {/* Horizon & dark landscape */}
            <rect width="240" height="210" fill="url(#mokkaRoadGrad)" />

            {/* Subtle perspective road surface */}
            <polygon points="96,24 144,24 226,210 14,210" fill="#1E222B" />

            {/* GS Red road edge lines */}
            <line x1="96" y1="24" x2="14" y2="210" stroke="url(#mokkaEdgeGlow)" strokeWidth="2.5" />
            <line x1="144" y1="24" x2="226" y2="210" stroke="url(#mokkaEdgeGlow)" strokeWidth="2.5" />

            {/* Animated center dashed lane */}
            <line
              x1="120"
              y1="26"
              x2="120"
              y2="210"
              stroke="rgba(244,245,247,0.45)"
              strokeWidth="3"
              strokeDasharray="16 18"
              style={
                isMoving
                  ? {animation: `mokkaRoadScroll ${animDuration} linear infinite`}
                  : undefined
              }
            />

            {/* Top-down Black & Red GS Mokka on road */}
            <g transform="translate(100, 118)">
              {isMoving && (
                <polygon points="10,4 30,4 46,-26 -6,-26" fill="rgba(255,255,255,0.12)" />
              )}
              <rect x="6" y="4" width="28" height="48" rx="9" fill="#0F1117" stroke="#E5E7EB" strokeWidth="1.8" />
              <rect x="10" y="13" width="20" height="21" rx="5" fill="#1B1F27" />
              <rect x="12" y="18" width="16" height="14" rx="3" fill="#E11D2E" />
              <line x1="10" y1="49" x2="30" y2="49" stroke="#FF3B4E" strokeWidth="2.8" strokeLinecap="round" />
            </g>
          </svg>
        </div>
      )}

      {/* Clean Corner Readouts */}
      <div className="pointer-events-none absolute top-2 left-2 right-2 flex items-center justify-between gap-2 text-[10px] font-medium">
        <span className="rounded-md bg-[#090A0D]/80 px-2 py-0.5 text-[#E5E7EB] backdrop-blur-sm">
          {showLiveMap
            ? 'Canlı Harita'
            : mode === 'demo'
              ? 'Önizleme Yolu'
              : mode === 'live'
                ? 'GPS Bekleniyor'
                : 'Yol Görünümü'}
        </span>
        {headingDeg !== null && (
          <span className="rounded-md bg-[#090A0D]/80 px-2 py-0.5 font-mono tabular-nums text-[#FF6B78] backdrop-blur-sm">
            {headingToTurkish(headingDeg)} {headingDeg}°
          </span>
        )}
      </div>

      {showLiveMap && (
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="absolute bottom-1 right-1.5 text-[9px] text-white/45 hover:text-white/70"
        >
          © CARTO · OSM
        </a>
      )}
    </div>
  );
};
