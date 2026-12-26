import { useMemo } from 'react';
import { Home, Store } from 'lucide-react';
import stickerMapRiderTop from '../assets/images/sticker_map_rider_top.png';
import stickerDone from '../assets/images/sticker_stage_done.png';
import stickerPacking from '../assets/images/sticker_stage_packing.png';
import {
  TOWNSHIP_BLOCK_PADS,
  TOWNSHIP_COMPLEX_HUBS,
  TOWNSHIP_OUTLINE_PATH,
  TOWNSHIP_PARKS,
  TOWNSHIP_ROADS,
  TOWNSHIP_TREES,
  TOWNSHIP_VIEWBOX,
  buildTownshipStreetRoute,
  getTownshipHub,
  resolveRiderTownshipPosition,
  resolveTownshipBlockPoint,
} from '../lib/kollurTownshipMap';
import { computeContinuousOrderProgress } from '../lib/orderProgress';
import { pickText } from '../lib/i18n';
import type { Language, Order, RiderLocation, Shop } from '../types/schema';

interface CandyKollurLiveMapProps {
  order: Order;
  shop?: Shop;
  riderLocation?: RiderLocation | null;
  lang: Language;
}

const PAD_FILL_VAR: Record<'cream' | 'butter' | 'sage' | 'peach', string> = {
  cream: 'var(--kk-candy-pad-cream)',
  butter: 'var(--kk-candy-pad-butter)',
  sage: 'var(--kk-candy-pad-sage)',
  peach: 'var(--kk-candy-pad-peach)',
};

const HUB_ACCENT_VAR: Record<'teal' | 'butter' | 'peach', string> = {
  teal: 'var(--kk-candy-hub-teal)',
  butter: 'var(--kk-candy-hub-butter)',
  peach: 'var(--kk-candy-hub-peach)',
};

/**
 * Clean minimal Scandi-Pinterest editorial map of Kollur Double Bed Room House
 * Township in parchment cream & botanical olive, featuring a smooth rotating
 * top-down (upside) rider illustration synced to GPS and road direction.
 */
export function CandyKollurLiveMap({
  order,
  shop,
  riderLocation = null,
  lang,
}: CandyKollurLiveMapProps) {
  const originComplex = shop?.complex_id ?? order.complex_id;
  const originHub = useMemo(() => getTownshipHub(originComplex), [originComplex]);

  const destination = useMemo(
    () => resolveTownshipBlockPoint(order.complex_id, order.block_tower),
    [order.complex_id, order.block_tower]
  );

  const route = useMemo(
    () =>
      buildTownshipStreetRoute(
        { x: originHub.x, y: originHub.y },
        destination.point
      ),
    [originHub.x, originHub.y, destination.point]
  );

  const progress = useMemo(
    () =>
      computeContinuousOrderProgress({
        order,
        shop,
        riderLocation: riderLocation ?? order.rider_location ?? null,
      }),
    [order, shop, riderLocation]
  );

  const riderPos = useMemo(
    () =>
      resolveRiderTownshipPosition({
        status: order.status,
        routePoints: route.points,
        riderLocation: riderLocation ?? order.rider_location ?? null,
        progressPct: progress?.progressPct ?? 0,
      }),
    [order.status, order.rider_location, route.points, riderLocation, progress?.progressPct]
  );

  const shopName = shop ? pickText(shop.name_i18n, lang) : originHub.label;
  const destLabel = destination.blockNumber
    ? `Block ${destination.blockNumber}${order.flat_no ? ` · ${order.flat_no}` : ''}`
    : order.block_tower || 'Your Door';

  const isRiding = order.status === 'out_for_delivery';
  const isDelivered = order.status === 'delivered';
  const isPacking = order.status === 'packing' || order.status === 'accepted';
  const useTopDownRider = !isDelivered && !isPacking;

  const driverCutoutSrc = isDelivered
    ? stickerDone
    : isPacking
      ? stickerPacking
      : stickerMapRiderTop;

  const statusMetaText =
    progress?.arrivalTimeLabel ||
    (isRiding
      ? 'On the way'
      : order.status === 'ready_for_pickup'
        ? 'Ready'
        : order.status === 'packing'
          ? 'Packing'
          : isDelivered
            ? 'Delivered'
            : 'Confirmed');

  const driverLeftPct = Math.max(8, Math.min(92, (riderPos.x / TOWNSHIP_VIEWBOX.width) * 100));
  const driverTopPct = Math.max(12, Math.min(88, (riderPos.y / TOWNSHIP_VIEWBOX.height) * 100));

  return (
    <div
      data-testid="candy-kollur-live-map"
      className="rounded-2xl overflow-hidden select-none"
      style={{
        backgroundColor: 'var(--kk-candy-canvas)',
        border: '1px solid var(--kk-candy-strip-border)',
        boxShadow: '0 10px 24px -16px rgba(32, 42, 16, 0.22)',
      }}
    >
      <div className="relative w-full aspect-[640/520] overflow-hidden">
        <svg
          viewBox={`0 0 ${TOWNSHIP_VIEWBOX.width} ${TOWNSHIP_VIEWBOX.height}`}
          preserveAspectRatio="xMidYMid slice"
          className="w-full h-full block"
          role="img"
          aria-label={`Minimal delivery map of Kollur 2BHK Township from ${originHub.label} to ${destLabel}`}
        >
          {/* Quiet warm parchment backdrop */}
          <rect
            x="0"
            y="0"
            width={TOWNSHIP_VIEWBOX.width}
            height={TOWNSHIP_VIEWBOX.height}
            fill="var(--kk-candy-canvas)"
          />

          {/* Soft botanical green township perimeter & ground */}
          <path
            d={TOWNSHIP_OUTLINE_PATH}
            fill="var(--kk-candy-turf)"
            stroke="var(--kk-candy-turf-stroke)"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <path
            d={TOWNSHIP_OUTLINE_PATH}
            fill="var(--kk-candy-township)"
          />

          {/* Clean diagonal ORR Service Road ribbon */}
          <g strokeLinecap="round">
            {TOWNSHIP_ROADS.filter((r) => r.tier === 'orr').map((road, idx) => (
              <g key={`orr-${idx}`}>
                <path d={road.d} fill="none" stroke="var(--kk-candy-orr)" strokeWidth="15" opacity="0.88" />
                <path
                  d={road.d}
                  fill="none"
                  stroke="#FAF4E6"
                  strokeOpacity="0.45"
                  strokeWidth="1.2"
                  strokeDasharray="6 10"
                />
              </g>
            ))}
          </g>

          {/* Clean flat minimal street grid */}
          <g fill="none" stroke="var(--kk-candy-road)" strokeLinecap="round" strokeLinejoin="round">
            {TOWNSHIP_ROADS.filter((r) => r.tier === 'lane').map((r, i) => (
              <path key={`l-${i}`} d={r.d} strokeWidth="6" />
            ))}
            {TOWNSHIP_ROADS.filter((r) => r.tier === 'arterial').map((r, i) => (
              <path key={`a-${i}`} d={r.d} strokeWidth="11" />
            ))}
          </g>

          {/* Whisper-soft botanical pocket parks */}
          <g>
            {TOWNSHIP_PARKS.map((park, i) => (
              <rect
                key={`pk-${i}`}
                x={park.x}
                y={park.y}
                width={park.w}
                height={park.h}
                rx={park.rx}
                fill="var(--kk-candy-park)"
                opacity="0.85"
              />
            ))}
          </g>

          {/* Ultra-clean flat architectural apartment footprints */}
          <g>
            {TOWNSHIP_BLOCK_PADS.map((pad) => (
              <rect
                key={pad.id}
                x={pad.x}
                y={pad.y}
                width={pad.w}
                height={pad.h}
                rx={pad.rx}
                fill={PAD_FILL_VAR[pad.tone]}
                stroke="var(--kk-candy-pad-stroke)"
                strokeWidth="0.7"
              />
            ))}
          </g>

          {/* Minimal two-tone olive trees */}
          <g pointerEvents="none" opacity="0.88">
            {TOWNSHIP_TREES.map((tree, idx) => (
              <g key={`tr-${idx}`}>
                <circle cx={tree.x} cy={tree.y} r={tree.r * 0.92} fill="#66823B" />
                <circle cx={tree.x - tree.r * 0.22} cy={tree.y - tree.r * 0.22} r={tree.r * 0.45} fill="#8EAA56" />
              </g>
            ))}
          </g>

          {/* Minimal typography labels */}
          <text
            x="530"
            y="108"
            transform="rotate(46 530 108)"
            fontSize="9.6"
            fontWeight="600"
            fill="var(--kk-candy-ink-soft)"
            letterSpacing="0.1em"
            textAnchor="middle"
            opacity="0.72"
          >
            ORR SERVICE RD
          </text>
          <text
            x="278"
            y="495"
            fontSize="10"
            fontWeight="600"
            fill="var(--kk-candy-ink-soft)"
            letterSpacing="0.12em"
            textAnchor="middle"
            opacity="0.72"
          >
            KOLLUR 2BHK TOWNSHIP
          </text>

          {/* Minimal compass needle top-left */}
          <g transform="translate(46, 46)" pointerEvents="none" opacity="0.8">
            <circle cx="0" cy="0" r="16" fill="var(--kk-candy-strip)" stroke="var(--kk-candy-strip-border)" strokeWidth="1" />
            <path d="M 0 -9.5 L 2.5 -1.2 L 0 0 L -2.5 -1.2 Z" fill="var(--kk-candy-ink)" />
            <path d="M 0 9.5 L 2.2 1.2 L 0 0 L -2.2 1.2 Z" fill="var(--kk-candy-ink-soft)" opacity="0.35" />
            <text x="0" y="-10.6" fontSize="6" fontWeight="700" fill="var(--kk-candy-ink)" textAnchor="middle">
              N
            </text>
          </g>

          {/* Silky fluid street-following delivery route */}
          <g>
            <path
              d={route.svgPath}
              fill="none"
              stroke="var(--kk-candy-route-glow)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.18"
            />
            <path
              d={route.svgPath}
              fill="none"
              stroke="var(--kk-candy-route-glow)"
              strokeWidth="4.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={route.svgPath}
              fill="none"
              stroke="var(--kk-candy-route-dash)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 10"
              className="kk-colony-route-dash"
            />
          </g>

          {/* Minimal Complex 1, 2, 3 market hubs */}
          <g>
            {TOWNSHIP_COMPLEX_HUBS.map((hub) => {
              const isOrigin = hub.id === originComplex;
              const accent = HUB_ACCENT_VAR[hub.accent];
              const labelY = hub.id === 2 ? hub.y - 25 : hub.y + 27;
              return (
                <g key={hub.id} data-hub-id={hub.id}>
                  {isOrigin && (
                    <circle
                      cx={hub.x}
                      cy={hub.y}
                      r="20"
                      fill={accent}
                      opacity="0.2"
                      className="kk-colony-pin-ripple"
                    />
                  )}
                  <rect
                    x={hub.x - 15}
                    y={hub.y - 11}
                    width="30"
                    height="22"
                    rx="7"
                    fill="#FAF4E6"
                    stroke={accent}
                    strokeWidth={isOrigin ? '2.4' : '1.4'}
                  />
                  <rect
                    x={hub.x - 12}
                    y={hub.y - 8}
                    width="24"
                    height="6"
                    rx="2.5"
                    fill={accent}
                  />
                  <text
                    x={hub.x}
                    y={hub.y + 7.2}
                    fontSize="9.2"
                    fontWeight="800"
                    fill="#202C12"
                    textAnchor="middle"
                  >
                    {hub.shortLabel}
                  </text>

                  <g>
                    <rect
                      x={hub.x - 30}
                      y={labelY - 9}
                      width="60"
                      height="16"
                      rx="8"
                      fill={isOrigin ? 'var(--kk-candy-ink)' : 'var(--kk-candy-strip)'}
                      stroke={isOrigin ? 'none' : 'var(--kk-candy-strip-border)'}
                      strokeWidth="0.9"
                    />
                    <text
                      x={hub.x}
                      y={labelY + 2}
                      fontSize="8.8"
                      fontWeight="700"
                      fill={isOrigin ? 'var(--kk-candy-hub-active-ink)' : 'var(--kk-candy-ink)'}
                      textAnchor="middle"
                    >
                      {hub.label}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>

          {/* Clean minimal customer Home destination marker */}
          <g
            transform={`translate(${destination.point.x}, ${destination.point.y})`}
            data-testid="candy-home-pin"
          >
            <circle
              cx="0"
              cy="0"
              r="15"
              fill="var(--kk-candy-home)"
              opacity="0.22"
              className="kk-colony-pin-ripple"
            />
            <circle
              cx="0"
              cy="0"
              r="9.5"
              fill="var(--kk-candy-home)"
              stroke="#FAF4E6"
              strokeWidth="2.2"
            />
            <path
              d="M -3.8 0.5 L 0 -3.2 L 3.8 0.5 M -2.6 0.5 V 3.4 H 2.6 V 0.5"
              fill="none"
              stroke="#FAF4E6"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>

        {/* Smooth fluid TOP-DOWN (upside) rider cutout synced to real road heading & GPS */}
        <div
          data-testid="candy-rider-scooter"
          data-gps-source={riderPos.source}
          className="absolute pointer-events-none z-10 kk-map-scooter-glide"
          style={{
            left: `${driverLeftPct.toFixed(2)}%`,
            top: `${driverTopPct.toFixed(2)}%`,
            transform: 'translate(-50%, -50%)',
          }}
        >
          {/* Silky pulsing olive GPS ring centered right around the top-down rider */}
          <span
            aria-hidden="true"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border-2 kk-map-driver-ripple"
            style={{ borderColor: '#6D8C2B' }}
          />
          <span
            aria-hidden="true"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border kk-map-driver-ripple"
            style={{ borderColor: '#3E5221', animationDelay: '1.15s' }}
          />

          {/* Compact upright arrival pill */}
          <div
            className="absolute left-1/2 -top-7 -translate-x-1/2 px-2 py-0.5 rounded-full text-[9.5px] font-bold whitespace-nowrap shadow-sm border"
            style={{
              backgroundColor: 'var(--kk-candy-ink)',
              color: 'var(--kk-candy-hub-active-ink)',
              borderColor: 'rgba(250, 244, 230, 0.22)',
            }}
          >
            {isDelivered
              ? 'Arrived'
              : isPacking
                ? 'Packing'
                : progress?.arrivalTimeLabel || 'Rider'}
          </div>

          {/* Smooth top-down overhead scooter rider rotated along road direction */}
          <div className="kk-map-driver-bob relative flex items-center justify-center">
            <img
              src={driverCutoutSrc}
              alt="Top-down delivery rider on Kollur Township map"
              width={useTopDownRider ? 42 : 46}
              height={useTopDownRider ? 48 : 46}
              draggable={false}
              className={`kk-cutout-img block object-contain ${
                useTopDownRider ? 'w-[42px] h-[48px] kk-map-heading-turn' : 'w-[46px] h-[46px]'
              }`}
              style={
                useTopDownRider
                  ? { transform: `rotate(${riderPos.headingDeg.toFixed(1)}deg)` }
                  : undefined
              }
            />
          </div>
        </div>
      </div>

      {/* Clean integrated caption strip below the map */}
      <div
        className="px-3.5 py-2.5 space-y-1 text-[11px]"
        style={{
          backgroundColor: 'var(--kk-candy-strip)',
          borderTop: '1px solid var(--kk-candy-strip-border)',
          color: 'var(--kk-candy-ink)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 inline-flex items-center gap-1.5 font-semibold truncate">
            <Store size={12.5} className="shrink-0" style={{ color: HUB_ACCENT_VAR[originHub.accent] }} aria-hidden="true" />
            <span className="truncate">{shopName}</span>
          </span>
          <span
            className="font-bold whitespace-nowrap shrink-0 tabular-nums"
            style={{
              color:
                riderPos.source === 'live_gps'
                  ? 'var(--kk-candy-hub-teal)'
                  : 'var(--kk-candy-ink)',
            }}
          >
            {statusMetaText}
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 text-[10.5px] font-medium truncate"
          style={{ color: 'var(--kk-candy-ink-soft)' }}
        >
          <span className="shrink-0">{originHub.label}</span>
          <span className="opacity-50" aria-hidden="true">→</span>
          <Home size={10.5} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{destLabel}</span>
        </div>
      </div>
    </div>
  );
}
