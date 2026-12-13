"use client";

import { useEffect, useMemo, useRef } from "react";
import { STATIONS, STOPS_TO_COLUMBIA } from "@/lib/line1";

/**
 * Race map, take three: the 1 line as an MTA-style strip map. One line that
 * snakes uptown, every stop marked (named on wide screens), the part you have
 * ridden in solid red and the rest faded, other riders as small avatar stacks
 * at their stops, and a marker for you that slides to your stop once.
 * (Take two was a toy track with clouds and a smiling train; it read as a game,
 * not a map.)
 */

export type MapRider = {
  id: string;
  name: string;
  avatarUrl: string | null;
  station: number;
  points: number;
  me: boolean;
  meme?: { text: string; postId: string; captionId: string } | null;
};

/** Stops that are always named, even on a phone. */
const LANDMARKS = new Set([0, 8, 13, 15, 20, STOPS_TO_COLUMBIA]);

/** Station names short enough to sit under the line. */
const SHORT: Record<number, string> = {
  2: "WTC Cortlandt",
  7: "Christopher St",
  12: "34 St–Penn",
  13: "Times Sq–42 St",
  15: "59 St–Columbus Cir",
  16: "66 St–Lincoln Ctr",
  22: "Cathedral Pkwy",
  [STOPS_TO_COLUMBIA]: "116 St–Columbia",
};
const label = (k: number) => SHORT[k] ?? STATIONS[k];

type Layout = { key: string; w: number; h: number; rows: number; x0: number; x1: number; yBottom: number; r: number };

// Wide screens: three rows. Phones: five shorter rows, so labels stay readable.
const WIDE: Layout = { key: "wide", w: 960, h: 430, rows: 3, x0: 96, x1: 864, yBottom: 338, r: 62 };
const TALL: Layout = { key: "tall", w: 400, h: 610, rows: 5, x0: 68, x1: 332, yBottom: 508, r: 50 };

type P = { x: number; y: number; dx: number; dy: number; onArc: boolean };

/** The track is straight rows joined by half circles; positions are worked out exactly, no DOM measuring. */
function geometry(L: Layout) {
  const len = L.x1 - L.x0;
  const arc = Math.PI * L.r;
  const total = L.rows * len + (L.rows - 1) * arc;

  const at = (sIn: number): P => {
    let s = Math.max(0, Math.min(sIn, total));
    for (let i = 0; i < L.rows; i++) {
      const y = L.yBottom - i * 2 * L.r;
      const right = i % 2 === 0;
      if (s <= len || i === L.rows - 1) {
        const d = Math.min(s, len);
        return { x: right ? L.x0 + d : L.x1 - d, y, dx: right ? 1 : -1, dy: 0, onArc: false };
      }
      s -= len;
      if (s <= arc) {
        const th = s / L.r;
        const side = right ? 1 : -1;
        const cx = right ? L.x1 : L.x0;
        return {
          x: cx + side * L.r * Math.sin(th),
          y: y - L.r + L.r * Math.cos(th),
          dx: side * Math.cos(th),
          dy: -Math.sin(th),
          // only the middle of a bend counts: there the label goes inside the curve
          onArc: th > 0.9 && th < Math.PI - 0.9,
        };
      }
      s -= arc;
    }
    return { x: L.x1, y: L.yBottom, dx: 1, dy: 0, onArc: false };
  };

  let d = `M ${L.x0} ${L.yBottom}`;
  for (let i = 0; i < L.rows; i++) {
    const y = L.yBottom - i * 2 * L.r;
    const right = i % 2 === 0;
    const xEnd = right ? L.x1 : L.x0;
    d += ` H ${xEnd}`;
    if (i < L.rows - 1) d += ` A ${L.r} ${L.r} 0 0 ${right ? 0 : 1} ${xEnd} ${y - 2 * L.r}`;
  }

  const stationS = STATIONS.map((_, k) => (k / STOPS_TO_COLUMBIA) * total);
  return { total, at, d, stationS };
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

const INK = "#16181a";
const RED = "#ee352e";
const MUTED = "#6b7280";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

function Face({ r, id, size }: { r: MapRider; id: string; size: number }) {
  const rad = size / 2;
  return (
    <g>
      <circle r={rad + 2} fill="#fff" />
      {r.avatarUrl ? (
        <>
          <clipPath id={id}>
            <circle r={rad} />
          </clipPath>
          <circle r={rad} fill="#eef0f3" />
          <image href={r.avatarUrl} x={-rad} y={-rad} width={size} height={size} clipPath={`url(#${id})`} preserveAspectRatio="xMidYMid slice" />
        </>
      ) : (
        <>
          <circle r={rad} fill="#eef0f3" />
          <text y={3.4} textAnchor="middle" fontSize={9} fontWeight={700} fill={INK}>
            {initials(r.name)}
          </text>
        </>
      )}
      <circle r={rad} fill="none" stroke="rgba(22,24,26,.18)" strokeWidth={1} />
    </g>
  );
}

function MapSvg({ L, riders, className }: { L: Layout; riders: MapRider[]; className: string }) {
  const g = useMemo(() => geometry(L), [L]);
  const meRef = useRef<SVGGElement>(null);
  const ridden = useRef<SVGPathElement>(null);
  const wide = L.key === "wide";

  const me = riders.find((r) => r.me);
  const target = me ? me.station : -1;

  // Other riders, stacked per station; at most three faces per stop, then "+N".
  const stacks = useMemo(() => {
    const others = riders.filter((r) => !r.me && r.points > 0).sort((a, b) => b.points - a.points);
    const byStation = new Map<number, MapRider[]>();
    for (const r of others) byStation.set(r.station, [...(byStation.get(r.station) ?? []), r]);
    return [...byStation.entries()].map(([k, list]) => {
      const p = g.at(g.stationS[k]);
      const inward = p.onArc ? (p.x > L.w / 2 ? -1 : 1) : 0;
      return { k, list, p, inward };
    });
  }, [riders, g, L.w]);

  // Slide your marker from South Ferry to your stop once; the ridden part of the line fills in behind it.
  useEffect(() => {
    const el = meRef.current;
    const line = ridden.current;
    if (!el || !line || target < 0) return;
    const sEnd = g.stationS[target];
    const set = (s: number) => {
      const p = g.at(s);
      el.setAttribute("transform", `translate(${p.x} ${p.y})`);
      line.setAttribute("stroke-dasharray", `${s} ${g.total + 10}`);
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || sEnd === 0) {
      set(sEnd);
      return;
    }
    const dur = Math.min(2200, 500 + target * 70);
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      set(ease(k) * sEnd);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [g, target]);

  const sf = g.at(0);
  const mePt = target >= 0 ? g.at(g.stationS[target]) : sf;
  const meLabel = me
    ? me.station === 0
      ? "You · South Ferry"
      : me.station >= STOPS_TO_COLUMBIA
        ? "You · Arrived"
        : `You · ${label(me.station)}`
    : "";
  const pillW = meLabel.length * 6.6 + 22;
  const pillX = Math.max(pillW / 2 + 6, Math.min(L.w - pillW / 2 - 6, mePt.x));

  return (
    <svg viewBox={`0 0 ${L.w} ${L.h}`} className={className} role="img" aria-label="The 1 train from South Ferry to Columbia, with this week's riders">
      <defs>
        <pattern id={`cm-grid-${L.key}`} width={24} height={24} patternUnits="userSpaceOnUse">
          <circle cx={1} cy={1} r={1} fill="#16181a" fillOpacity={0.06} />
        </pattern>
      </defs>
      <rect width={L.w} height={L.h} fill="#fbfbfa" />
      <rect width={L.w} height={L.h} fill={`url(#cm-grid-${L.key})`} />

      {/* the line: the whole route faded, the part you have ridden in solid red */}
      <path d={g.d} fill="none" stroke={RED} strokeOpacity={0.2} strokeWidth={wide ? 9 : 8} strokeLinecap="round" strokeLinejoin="round" />
      <path
        ref={ridden}
        d={g.d}
        fill="none"
        stroke={RED}
        strokeWidth={wide ? 9 : 8}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={`0 ${g.total + 10}`}
        pathLength={g.total}
      />

      {/* stops */}
      {STATIONS.map((name, k) => {
        const p = g.at(g.stationS[k]);
        const big = LANDMARKS.has(k);
        const passed = target >= 0 && k <= target;
        const here = k === target;
        const terminal = k === 0 || k === STOPS_TO_COLUMBIA;
        const named = wide || big || here;
        const side = p.onArc ? (p.x > L.w / 2 ? -1 : 1) : 0;
        const lx = side ? p.x + side * 16 : Math.max(40, Math.min(L.w - 40, p.x));
        const ly = side ? p.y + 4 : p.y + (big ? 24 : 21);
        const anchor = side === -1 ? "end" : side === 1 ? "start" : "middle";
        return (
          <g key={k}>
            <title>{name}</title>
            {terminal ? (
              <>
                <circle cx={p.x} cy={p.y} r={11} fill={RED} stroke="#fff" strokeWidth={2.5} />
                <text x={p.x} y={p.y + 4.2} textAnchor="middle" fontSize={12} fontWeight={800} fill="#fff">
                  1
                </text>
              </>
            ) : big ? (
              <circle cx={p.x} cy={p.y} r={6.5} fill="#fff" stroke={INK} strokeWidth={2.4} />
            ) : (
              <circle cx={p.x} cy={p.y} r={3.4} fill="#fff" stroke={passed ? INK : "#9aa0a6"} strokeWidth={1.6} />
            )}
            {named && (
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                fontSize={big || here ? (wide ? 12.5 : 12) : 10.5}
                fontWeight={here ? 800 : big ? 700 : 500}
                fill={here ? RED : big ? INK : MUTED}
                stroke="#fbfbfa"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {label(k)}
              </text>
            )}
          </g>
        );
      })}

      {/* other riders: stacked faces above their stop (inside the curve on a bend) */}
      {stacks.map(({ k, list, p, inward }) => {
        const shown = list.slice(0, 3);
        const extra = list.length - shown.length;
        const size = wide ? 22 : 20;
        const step = size * 0.62;
        const width = (shown.length - 1) * step + (extra > 0 ? step + 6 : 0);
        const ox = inward ? p.x + inward * (size + 6) - (inward < 0 ? width : 0) : p.x - width / 2;
        const oy = inward ? p.y : p.y - size - 4;
        return (
          <g key={k} transform={`translate(${ox} ${oy})`}>
            <title>{list.map((r) => `${r.name}: ${r.points} ${r.points === 1 ? "stop" : "stops"}`).join("\n")}</title>
            {shown.map((r, j) => (
              <g key={r.id} transform={`translate(${j * step} 0)`}>
                <Face r={r} id={`cm-${L.key}-${r.id}`} size={size} />
              </g>
            ))}
            {extra > 0 && (
              <g transform={`translate(${shown.length * step + 6} 0)`}>
                <circle r={size / 2 + 2} fill="#fff" />
                <circle r={size / 2} fill={INK} />
                <text y={3.4} textAnchor="middle" fontSize={9} fontWeight={700} fill="#fff">
                  +{extra}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* you */}
      {me && (
        <>
          <g ref={meRef} transform={`translate(${sf.x} ${sf.y})`}>
            <circle r={14} fill={RED} fillOpacity={0.18} className="cm-pulse-ring" />
            <circle r={8.5} fill="#fff" stroke={RED} strokeWidth={3} />
            <circle r={3.6} fill={RED} />
          </g>
          <g transform={`translate(${pillX} ${mePt.y - 34})`} pointerEvents="none">
            <rect x={-pillW / 2} y={-12} width={pillW} height={22} rx={11} fill={INK} />
            <text y={3.5} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#fff">
              {meLabel}
            </text>
          </g>
        </>
      )}
    </svg>
  );
}

export default function SubwayMap({ riders }: { riders: MapRider[] }) {
  const me = riders.find((r) => r.me);
  const out = riders.filter((r) => r.points > 0).length;
  const arrived = riders.filter((r) => r.station >= STOPS_TO_COLUMBIA).length;
  return (
    <div className="overflow-hidden rounded-2xl border border-ink/10 bg-[#fbfbfa] shadow-sm">
      <style>{`
        .cm-pulse-ring { transform-box: fill-box; transform-origin: center; animation: cm-ring 1.8s ease-out infinite; }
        @keyframes cm-ring { from { transform: scale(.7); opacity: 1; } to { transform: scale(1.7); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .cm-pulse-ring { animation: none; } }
      `}</style>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-ink/10 bg-white px-4 py-2.5">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-bullet-red text-[11px] font-bold text-white">
            1
          </span>
          7 Av Local · Uptown
          <span className="font-normal text-muted">South Ferry → 116 St–Columbia</span>
        </p>
        <p className="text-xs tabular-nums text-muted">
          {out} {out === 1 ? "rider" : "riders"} out · {arrived} at Columbia
        </p>
      </div>
      <MapSvg L={WIDE} riders={riders} className="hidden h-auto w-full sm:block" />
      <MapSvg L={TALL} riders={riders} className="block h-auto w-full sm:hidden" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-ink/10 bg-white px-4 py-2.5 text-[13px] text-ink/75">
        {me && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full border-[3px] border-bullet-red bg-white" />
            You
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-1.5 w-5 rounded-full bg-bullet-red" />
          {me ? "Ridden" : "The 1 line"}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-3.5 w-3.5 rounded-full border border-ink/20 bg-[#eef0f3]" />
          Other riders
        </span>
        <span>1 vote = 1 stop uptown</span>
        <span className="font-semibold text-ink sm:ml-auto">Tap the map for the live 3D view →</span>
      </div>
    </div>
  );
}
