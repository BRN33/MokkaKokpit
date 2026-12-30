import React from 'react';

interface SpeedArcGaugeProps {
  speedKmh: number;
  maxScale?: number;
  speedLimitKmh: number;
  mode: 'idle' | 'live' | 'demo';
  compact?: boolean;
}

export const SpeedArcGauge: React.FC<SpeedArcGaugeProps> = ({
  speedKmh,
  maxScale = 200,
  speedLimitKmh,
  mode,
  compact = false,
}) => {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 112;
  const startAngle = 140;
  const sweepAngle = 260;

  const clamped = Math.max(0, Math.min(maxScale, speedKmh));
  const ratio = clamped / maxScale;
  const isOverLimit = speedKmh > speedLimitKmh && speedLimitKmh > 0;

  const polar = (angleDeg: number, r: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return {x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad)};
  };

  const describeArc = (startDeg: number, endDeg: number, r: number) => {
    const start = polar(endDeg, r);
    const end = polar(startDeg, r);
    const largeArcFlag = endDeg - startDeg <= 180 ? '0' : '1';
    return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
  };

  const startCompass = startAngle + 90;
  const endCompass = startCompass + sweepAngle;
  const activeEndCompass = startCompass + sweepAngle * Math.max(0.001, ratio);

  const trackPath = describeArc(startCompass, endCompass, radius);
  const activePath = describeArc(startCompass, activeEndCompass, radius);

  const ticks = [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200];

  const modeLabel =
    mode === 'live' ? 'Canlı GPS' : mode === 'demo' ? 'Önizleme Modu' : 'Hazır';

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className={`w-full h-auto ${compact ? 'max-w-[205px]' : 'max-w-[240px] sm:max-w-[270px]'}`}
        role="img"
        aria-label={`Hız göstergesi: ${speedKmh} kilometre/saat`}
      >
        {/* Outer Subtle Bezel Ring */}
        <path
          d={trackPath}
          fill="none"
          stroke="rgba(255,255,255,0.09)"
          strokeWidth="12"
          strokeLinecap="round"
        />

        {/* Active GS Red Speed Arc */}
        {clamped > 0 && (
          <path
            d={activePath}
            fill="none"
            stroke={isOverLimit ? '#FF3B4E' : '#E11D2E'}
            strokeWidth="13"
            strokeLinecap="round"
            style={{transition: 'stroke-dashoffset 180ms ease-out, stroke 180ms ease-out'}}
          />
        )}

        {/* Scale Ticks */}
        {ticks.map((tick) => {
          const tickAngle = startCompass + (tick / maxScale) * sweepAngle;
          const inner = polar(tickAngle, radius - 18);
          const outer = polar(tickAngle, radius - 11);
          const labelPos = polar(tickAngle, radius - 34);
          const isMajor = tick % 40 === 0;
          const isLimitZone = tick >= speedLimitKmh;
          return (
            <g key={tick}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={
                  isLimitZone
                    ? 'rgba(225,29,46,0.75)'
                    : isMajor
                      ? 'rgba(255,255,255,0.55)'
                      : 'rgba(255,255,255,0.2)'
                }
                strokeWidth={isMajor ? 2 : 1.25}
                strokeLinecap="round"
              />
              {isMajor && (
                <text
                  x={labelPos.x}
                  y={labelPos.y}
                  fill="rgba(255,255,255,0.48)"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {tick}
                </text>
              )}
            </g>
          );
        })}

        {/* Digital Speed Readout */}
        <text
          x={cx}
          y={cy - 6}
          fill={isOverLimit ? '#FCA5A5' : '#FFFFFF'}
          fontSize="66"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
          textAnchor="middle"
          dominantBaseline="central"
          className="tabular-nums"
        >
          {speedKmh}
        </text>
        <text
          x={cx}
          y={cy + 38}
          fill="#9CA3AF"
          fontSize="13"
          fontWeight="500"
          fontFamily="DM Sans, sans-serif"
          textAnchor="middle"
        >
          km/sa
        </text>
        <text
          x={cx}
          y={cy + 84}
          fill={isOverLimit ? '#FF6B78' : mode === 'live' ? '#22C55E' : '#E11D2E'}
          fontSize="12"
          fontWeight="600"
          fontFamily="DM Sans, sans-serif"
          textAnchor="middle"
        >
          {isOverLimit ? `Hız Sınırı (${speedLimitKmh}) Aşıldı` : modeLabel}
        </text>
      </svg>
    </div>
  );
};
