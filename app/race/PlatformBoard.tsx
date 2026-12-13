"use client";

import Link from "next/link";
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
  message,
  moreArrived = 0,
}: {
  rows: BoardRow[];
  /** arrived riders not listed (only the leader gets a row) */
  moreArrived?: number;
  /** your station, or null when signed out */
  me: { station: number } | null;
  /** one line along the bottom, like the board's service message */
  message: string;
}) {
  const clock = useNyClock();
  const myStation = me?.station ?? -1;

  return (
    <div className="pb-board relative overflow-hidden rounded-xl border border-white/10 bg-[#0a0a0a] font-mono text-[#ffb000] shadow-[inset_0_1px_0_rgba(255,255,255,.06),0_10px_30px_rgba(0,0,0,.25)]">
      <style>{`
        .pb-led { text-shadow: 0 0 7px rgba(255,176,0,.5), 0 0 1px rgba(255,200,80,.9); letter-spacing: .05em; }
        .pb-matrix::after { content: ""; position: absolute; inset: 0; pointer-events: none;
          background-image: radial-gradient(circle, transparent 1px, rgba(10,10,10,.45) 1.4px);
          background-size: 3.5px 3.5px; }
        /* "backwards" so no transform is left on the rows after they flip in */
        .pb-row { animation: pb-in .45s ease-out backwards; }
        @keyframes pb-in { from { transform: translateY(60%); opacity: 0; } }
        .pb-blink { animation: pb-blink 1.1s steps(2, start) infinite; }
        @keyframes pb-blink { to { visibility: hidden; } }
        .pb-dot-me { animation: pb-glow 1.2s ease-in-out infinite alternate; }
        @keyframes pb-glow { from { box-shadow: 0 0 2px #ffb000; } to { box-shadow: 0 0 10px 2px #ffb000; } }
        @media (prefers-reduced-motion: reduce) {
          .pb-blink, .pb-dot-me, .pb-row { animation: none; }
        }
      `}</style>

      {/* header: line, direction, clock */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Bullet size={24} />
          <span className="pb-led truncate text-[15px] font-bold uppercase sm:text-[18px]">
            <span className="max-[399px]:hidden">Uptown · </span>116 St–Columbia
          </span>
        </div>
        <span className="pb-led shrink-0 text-[16px] font-bold tabular-nums sm:text-[19px]" aria-label="Time in New York">
          {clock ? (
            <>
              {clock.h}
              <span style={{ opacity: clock.tick ? 1 : 0.2 }}>:</span>
              {clock.m}
              <span className="ml-1 text-[11px] sm:text-[12px]">{clock.ap}</span>
            </>
          ) : (
            "--:--"
          )}
        </span>
      </div>

      {/* your trip as a strip of station lights (signed in only) */}
      {me && (
        <div className="border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-[3px]" role="img" aria-label={`You are at ${STATIONS[myStation]}, stop ${myStation} of ${STOPS_TO_COLUMBIA}`}>
            {STATIONS.map((name, k) => {
              const passed = k <= myStation;
              const here = k === myStation;
              const end = k === STOPS_TO_COLUMBIA;
              return (
                <span
                  key={name}
                  title={name}
                  className={`h-2.5 flex-1 rounded-[2px] ${here ? "pb-dot-me bg-[#ffd166]" : passed ? "bg-[#ffb000]" : end ? "bg-[#3ddc84]/70" : "bg-[#ffb000]/15"}`}
                />
              );
            })}
          </div>
          <div className="pb-led mt-2 flex justify-between text-[11px] font-bold uppercase text-[#ffb000]/70 sm:text-[12px]">
            <span>South Ferry</span>
            <span>Columbia</span>
          </div>
        </div>
      )}

      {/* the trains */}
      <ol className="pb-matrix relative divide-y divide-white/[.06]">
        {rows.map((r, i) => {
          const left = Math.max(0, STOPS_TO_COLUMBIA - r.station);
          const gap = moreArrived > 0 && r.arrived && !rows[i + 1]?.arrived;
          const where = r.arrived ? "116 St–Columbia" : short(r.station);
          return [
            <li
              key={r.id}
              className={`pb-row grid grid-cols-[1.8rem_auto_minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-3 sm:grid-cols-[2.4rem_auto_minmax(0,11rem)_minmax(0,1fr)_auto] sm:gap-x-4 sm:px-5 ${
                r.me ? "bg-[#ffb000]/10" : ""
              }`}
              style={{ animationDelay: `${i * 90}ms` }}
            >
              <span className="pb-led text-right text-[16px] font-bold tabular-nums sm:text-[20px]">{r.rank}</span>
              <Bullet size={22} />
              <span className="pb-led min-w-0 text-[16px] font-bold uppercase sm:text-[20px]">
                <span className="block truncate">
                  <Link href={`/week/${r.id}`} className="underline-offset-4 hover:underline">
                    {r.name}
                  </Link>
                  {r.me && <span className="pb-blink ml-2 text-white">◀</span>}
                </span>
                {/* phones: the station goes under the name */}
                <span className="block truncate text-[13px] font-semibold text-[#ffb000]/75 sm:hidden">{where}</span>
              </span>
              <span className="pb-led hidden truncate text-[18px] font-semibold uppercase text-[#ffb000]/80 sm:block">{where}</span>
              <span className="pb-led text-right text-[16px] font-bold uppercase tabular-nums sm:text-[20px]">
                {r.arrived || left === 0 ? (
                  <span className="text-[#3ddc84] [text-shadow:0_0_7px_rgba(61,220,132,.55)]">Arrived</span>
                ) : left <= 2 ? (
                  <span className="pb-blink">Due</span>
                ) : (
                  <>
                    {left}
                    <span className="ml-1 text-[12px] sm:text-[14px]">{left === 1 ? "stop" : "stops"}</span>
                  </>
                )}
              </span>
            </li>,
            gap && (
              <li key="more" className="pb-led px-4 py-2 text-center text-[13px] font-bold uppercase text-[#3ddc84]/80 sm:px-5 sm:text-[14px]">
                + {moreArrived} more at Columbia
              </li>
            ),
          ];
        })}
      </ol>

      {/* one service line, not a wall of text */}
      <p className="pb-led border-t border-white/10 bg-black px-4 py-2.5 text-[14px] font-bold uppercase sm:px-5 sm:text-[16px]">{message}</p>
    </div>
  );
}
