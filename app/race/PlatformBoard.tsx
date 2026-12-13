"use client";

import { useEffect, useState } from "react";
import { STATIONS, STOPS_TO_COLUMBIA } from "@/lib/line1";

/**
 * The race as a platform countdown clock: amber LED rows on black, a clock in
 * the corner, a strip of station lights, and a ticker that scrolls along the
 * bottom. Each row is a rider's train and how many stops it is from Columbia,
 * the way the real boards show minutes to the next train.
 */

export type BoardRow = {
  id: string;
  rank: number;
  name: string;
  station: number;
  arrived: boolean;
  me: boolean;
};

const short = (k: number) =>
  STATIONS[Math.min(k, STOPS_TO_COLUMBIA)]
    .replace("116 St–Columbia University", "116 St–Columbia")
    .replace("Christopher St–Stonewall", "Christopher St")
    .replace("59 St–Columbus Circle", "59 St–Columbus Cir")
    .replace("66 St–Lincoln Center", "66 St–Lincoln Ctr");

function useNyClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    // the server doesn't know the viewer's clock, so the time appears after mount
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);
  if (!now) return null;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { h: get("hour"), m: get("minute"), ap: get("dayPeriod"), tick: now.getSeconds() % 2 === 0 };
}

function Bullet({ size = 18 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#ee352e] font-sans font-bold leading-none text-white shadow-[0_0_8px_rgba(238,53,46,.6)]"
    >
      1
    </span>
  );
}

export default function PlatformBoard({
  rows,
  me,
  ticker,
  moreArrived = 0,
}: {
  rows: BoardRow[];
  /** arrived riders not listed (only the first two get a row) */
  moreArrived?: number;
  /** your station, or null when signed out */
  me: { station: number } | null;
  ticker: string[];
}) {
  const clock = useNyClock();
  const myStation = me?.station ?? -1;

  return (
    <div className="pb-board relative overflow-hidden rounded-xl border border-white/10 bg-[#0a0a0a] font-mono text-[#ffb000] shadow-[inset_0_1px_0_rgba(255,255,255,.06),0_10px_30px_rgba(0,0,0,.25)]">
      <style>{`
        .pb-led { text-shadow: 0 0 6px rgba(255,176,0,.55), 0 0 1px rgba(255,200,80,.9); letter-spacing: .06em; }
        .pb-matrix::after { content: ""; position: absolute; inset: 0; pointer-events: none;
          background-image: radial-gradient(circle, transparent 0.9px, rgba(10,10,10,.5) 1.25px);
          background-size: 3px 3px; }
        /* "backwards" so no transform is left on the rows after they flip in */
        .pb-row { animation: pb-in .45s ease-out backwards; }
        @keyframes pb-in { from { transform: translateY(60%); opacity: 0; } }
        .pb-blink { animation: pb-blink 1.1s steps(2, start) infinite; }
        @keyframes pb-blink { to { visibility: hidden; } }
        .pb-ticker { display: inline-block; padding-left: 100%; animation: pb-scroll var(--pb-dur, 30s) linear infinite; white-space: nowrap; }
        @keyframes pb-scroll { to { transform: translateX(-100%); } }
        .pb-dot-me { animation: pb-glow 1.2s ease-in-out infinite alternate; }
        @keyframes pb-glow { from { box-shadow: 0 0 2px #ffb000; } to { box-shadow: 0 0 10px 2px #ffb000; } }
        @media (prefers-reduced-motion: reduce) {
          .pb-blink, .pb-dot-me, .pb-row { animation: none; }
          .pb-ticker { animation: none; padding-left: 0; white-space: normal; }
        }
      `}</style>

      {/* header: line, direction, clock */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Bullet size={20} />
          <span className="pb-led truncate text-[12px] font-bold uppercase sm:text-[13px]"><span className="max-[399px]:hidden">Uptown · </span>116 St–Columbia</span>
        </div>
        <span className="pb-led shrink-0 text-[13px] font-bold tabular-nums sm:text-[15px]" aria-label="Time in New York">
          {clock ? (
            <>
              {clock.h}
              <span style={{ opacity: clock.tick ? 1 : 0.2 }}>:</span>
              {clock.m}
              <span className="ml-1 text-[10px]">{clock.ap}</span>
            </>
          ) : (
            "--:--"
          )}
        </span>
      </div>

      {/* station lights: one per stop, lit up to where you are */}
      <div className="border-b border-white/10 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-[3px]" role="img" aria-label={me ? `You are at ${STATIONS[myStation]}, stop ${myStation} of ${STOPS_TO_COLUMBIA}` : "23 stops from South Ferry to Columbia"}>
          {STATIONS.map((name, k) => {
            const passed = k <= myStation;
            const here = k === myStation;
            const end = k === STOPS_TO_COLUMBIA;
            return (
              <span
                key={name}
                title={name}
                className={`h-2 flex-1 rounded-[2px] ${here ? "pb-dot-me bg-[#ffd166]" : passed ? "bg-[#ffb000]" : end ? "bg-[#3ddc84]/70" : "bg-[#ffb000]/15"}`}
              />
            );
          })}
        </div>
        <div className="pb-led mt-1.5 flex justify-between text-[10px] font-bold uppercase text-[#ffb000]/70">
          <span>South Ferry</span>
          <span>Columbia</span>
        </div>
      </div>

      {/* the trains */}
      <ol className="pb-matrix relative divide-y divide-white/[.06]">
        {rows.map((r, i) => {
          const left = Math.max(0, STOPS_TO_COLUMBIA - r.station);
          const gap = moreArrived > 0 && r.arrived && !rows[i + 1]?.arrived;
          return [(
            <li
              key={r.id}
              className={`pb-row grid grid-cols-[1.6rem_auto_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2 sm:grid-cols-[2rem_auto_minmax(0,9rem)_minmax(0,1fr)_auto] sm:gap-x-3 sm:px-4 ${
                r.me ? "bg-[#ffb000]/10" : ""
              }`}
              style={{ animationDelay: `${i * 90}ms` }}
            >
              <span className="pb-led text-right text-[13px] font-bold tabular-nums sm:text-[15px]">{r.rank}</span>
              <Bullet />
              <span className="pb-led min-w-0 text-[13px] font-bold uppercase sm:text-[15px]">
                <span className="block truncate">
                  {r.name}
                  {r.me && <span className="pb-blink ml-1.5 text-white">◀ You</span>}
                </span>
                {/* phones: the station goes under the name */}
                <span className="block truncate text-[11px] font-semibold text-[#ffb000]/75 sm:hidden">{r.arrived ? "116 St–Columbia" : short(r.station)}</span>
              </span>
              <span className="pb-led hidden truncate text-[15px] font-semibold uppercase text-[#ffb000]/80 sm:block">
                {r.arrived ? "116 St–Columbia" : short(r.station)}
              </span>
              <span className="pb-led text-right text-[13px] font-bold uppercase tabular-nums sm:text-[15px]">
                {r.arrived || left === 0 ? (
                  <span className="text-[#3ddc84] [text-shadow:0_0_6px_rgba(61,220,132,.6)]">Arrived</span>
                ) : left <= 2 ? (
                  <span className="pb-blink">Due</span>
                ) : (
                  <>
                    {left}
                    <span className="ml-1 text-[11px] sm:text-[12px]">{left === 1 ? "stop" : "stops"}</span>
                  </>
                )}
              </span>
            </li>
          ),
          gap && (
            <li key="more" className="pb-led px-3 py-1.5 text-center text-[11px] font-bold uppercase text-[#3ddc84]/80 sm:px-4 sm:text-[12px]">
              + {moreArrived} more {moreArrived === 1 ? "train" : "trains"} at Columbia
            </li>
          )];
        })}
      </ol>

      {/* ticker */}
      {ticker.length > 0 && (
        <div className="overflow-hidden border-t border-white/10 bg-black px-3 py-2 sm:px-4">
          <p
            className="pb-ticker pb-led text-[12px] font-bold uppercase sm:text-[13px]"
            style={{ ["--pb-dur" as string]: `${Math.max(18, ticker.join("").length * 0.28)}s` }}
          >
            {ticker.join("   ·   ")}
          </p>
        </div>
      )}
    </div>
  );
}
