import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar, displayName } from "@/app/components/PostCard";
import { LineBullet, VibeBullet } from "@/app/components/LineBullet";
import { ShareButton } from "@/app/components/CopyButton";
import { getCurrentProfile } from "@/lib/profile";
import { getPostsByUser, type PostWithCaptions } from "@/lib/posts";
import { getRace, weekStartNY, STATIONS } from "@/lib/race";
import { createClient } from "@/lib/supabase/server";
import { isVibe } from "@/lib/vibes";

/**
 * Someone's week in New York as a subway line: every moment they posted is a
 * stop, the AI's best caption is the announcement, and the funniest one is
 * marked. Anyone can open it, so it is the thing you share.
 */

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string }> };

const WEEK_MS = 7 * 24 * 3600 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o }).format(new Date(iso));

async function load(id: string, last: boolean) {
  const thisWeek = weekStartNY();
  const from = last ? new Date(new Date(thisWeek).getTime() - WEEK_MS).toISOString() : thisWeek;
  const to = last ? thisWeek : null;
  const [race, posts, viewer] = await Promise.all([getRace(), getPostsByUser(id, 80), getCurrentProfile()]);
  const rider = race.riders.find((r) => r.user_id === id);
  let name = rider?.first_name ?? posts[0]?.author?.first_name ?? null;
  let avatar = rider?.avatar_url ?? posts[0]?.author?.avatar_url ?? null;
  if (!rider && !posts.length) {
    const supabase = await createClient();
    const { data } = await supabase.from("public_profiles").select("first_name, avatar_url").eq("id", id).maybeSingle<{ first_name: string | null; avatar_url: string | null }>();
    if (!data) return null;
    name = data.first_name;
    avatar = data.avatar_url;
  }
  const week = posts.filter((p) => p.created_at >= from && (!to || p.created_at < to)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { rider, name, avatar, week, from, last, isMe: viewer.user?.id === id };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!UUID.test(id)) return { title: "Week not found" };
  const d = await load(id, false);
  return { title: d ? `${displayName(d.name)}'s week on the 1` : "Week not found" };
}

const top = (p: PostWithCaptions) => p.captions.find((c) => c.id === p.leading_caption_id) ?? [...p.captions].sort((a, b) => b.score - a.score)[0];
const laughs = (p: PostWithCaptions) => p.captions.reduce((n, c) => n + c.upvotes, 0);

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[26px] font-bold leading-none tabular-nums sm:text-[30px]">{value}</p>
      <p className="mt-1 text-[13px] text-white/70">{label}</p>
    </div>
  );
}

export default async function WeekPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { w } = await searchParams;
  if (!UUID.test(id)) notFound();
  const d = await load(id, w === "last");
  if (!d) notFound();

  const who = d.isMe ? "Your" : `${displayName(d.name)}'s`;
  const end = new Date(new Date(d.from).getTime() + WEEK_MS - 1).toISOString();
  const range = `${fmt(d.from, { month: "short", day: "numeric" })} – ${fmt(end, { month: "short", day: "numeric" })}`;
  const given = d.last ? null : (d.rider?.votes_week ?? 0);
  const received = d.week.reduce((n, p) => n + laughs(p), 0);
  const best = d.week.reduce<PostWithCaptions | null>((b, p) => (!b || laughs(p) > laughs(b) ? p : b), null);
  const bestId = best && laughs(best) > 0 ? best.id : null;
  const station = d.rider && !d.last ? STATIONS[d.rider.station] : null;
  const href = `/week/${id}${d.last ? "?w=last" : ""}`;

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6">
      {/* the sign over the platform: whose week, which week, and the totals */}
      <section aria-labelledby="week-title" className="rounded-xl bg-sign px-5 pb-5 pt-4 text-white sm:px-7">
        <div aria-hidden="true" className="h-px bg-white/60" />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Avatar name={displayName(d.name)} url={d.avatar} size={40} onDark />
          <p className="whitespace-nowrap text-sm text-white/80">{range}</p>
          <nav aria-label="Which week" className="ml-auto flex whitespace-nowrap rounded-full bg-white/10 p-0.5 text-[13px] font-semibold">
            <Link href={`/week/${id}`} aria-current={!d.last ? "page" : undefined} className={`rounded-full px-3 py-1 ${!d.last ? "bg-white text-ink" : "text-white/80 hover:text-white"}`}>
              This week
            </Link>
            <Link href={`/week/${id}?w=last`} aria-current={d.last ? "page" : undefined} className={`rounded-full px-3 py-1 ${d.last ? "bg-white text-ink" : "text-white/80 hover:text-white"}`}>
              Last week
            </Link>
          </nav>
        </div>
        <h1 id="week-title" className="mt-3 text-[28px] font-bold leading-[1.08] tracking-tight sm:text-[38px]">
          {who} week on the 1
        </h1>
        <div className="mt-5 grid grid-cols-3 gap-4 border-t border-white/15 pt-4">
          <Stat value={d.week.length} label={d.week.length === 1 ? "moment" : "moments"} />
          <Stat value={received} label="laughs received" />
          <Stat value={given ?? "–"} label="laughs given" />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <ShareButton
            url={href}
            title={`${who} week on the 1`}
            text={`${who} week in New York, as a subway line: ${d.week.length} ${d.week.length === 1 ? "stop" : "stops"}.`}
            className="rounded-full bg-metro px-4 py-2 text-sm font-bold text-ink hover:bg-metro-deep"
          >
            {d.isMe ? "Share my week" : "Share this week"}
          </ShareButton>
          {d.isMe && !d.last && (
            <Link href="/create" className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20">
              Add a moment
            </Link>
          )}
          {station && <span className="ml-auto text-[13px] text-white/70">Race: at {station}</span>}
        </div>
      </section>

      {/* the line: one stop per moment, oldest at the bottom like a ride uptown reads top-down */}
      {d.week.length === 0 ? (
        <section className="mt-5 rounded-xl border bg-card p-6 text-center">
          <p className="text-lg font-bold">No stops {d.last ? "last week" : "yet this week"}.</p>
          <p className="mt-1 text-[15px] text-muted">
            {d.isMe ? "Post a moment from your week and it becomes the first stop on your line." : `${displayName(d.name)} hasn't posted a moment ${d.last ? "last week" : "this week"} yet.`}
          </p>
          {d.isMe && !d.last && (
            <Link href="/create" className="mt-4 inline-block rounded-full bg-metro px-5 py-2.5 text-sm font-bold text-ink hover:bg-metro-deep">
              Post a moment
            </Link>
          )}
        </section>
      ) : (
        <ol aria-label={`${who} week, stop by stop`} className="relative mt-6 pl-12 sm:pl-16">
          {/* the route */}
          <span aria-hidden="true" className="absolute bottom-6 left-[19px] top-3 w-[7px] rounded-full bg-[#ee352e] sm:left-[27px]" />
          {d.week.map((p, i) => {
            const c = top(p);
            const funniest = p.id === bestId;
            const name = p.context?.trim() || p.theme || "A moment";
            return (
              <li key={p.id} className="relative pb-5">
                {/* the stop */}
                <span
                  aria-hidden="true"
                  className={`absolute top-3 flex items-center justify-center rounded-full border-[3px] border-ink bg-white ${
                    funniest ? "-left-[42px] h-9 w-9 sm:-left-[50px]" : "-left-[37px] h-[26px] w-[26px] sm:-left-[45px]"
                  }`}
                >
                  {funniest ? "★" : <span className="text-[11px] font-bold tabular-nums">{i + 1}</span>}
                </span>
                <Link href={`/p/${p.id}`} className="group block overflow-hidden rounded-xl border bg-card transition-colors hover:border-ink/40">
                  <div className="flex items-baseline justify-between gap-3 border-b bg-paper/60 px-4 py-2">
                    <p className="line-clamp-2 min-w-0 text-[15px] font-bold leading-snug">{name}</p>
                    <p className="shrink-0 text-[13px] text-muted">{fmt(p.created_at, { weekday: "short", hour: "numeric", minute: "2-digit" })}</p>
                  </div>
                  <div className="flex gap-3 p-3 sm:gap-4 sm:p-4">
                    {p.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="h-16 w-16 shrink-0 rounded-lg border object-cover sm:h-24 sm:w-24" />
                    )}
                    <div className="min-w-0 flex-1">
                      {c ? (
                        <>
                          <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">
                            {isVibe(c.vibe) && <VibeBullet vibe={c.vibe} size={18} />}
                            Announcement
                          </p>
                          <p className="mt-1 text-[16px] leading-snug">{/^["“'‘]/.test(c.text) ? c.text : `“${c.text}”`}</p>
                        </>
                      ) : (
                        <p className="text-[15px] text-muted">No caption yet.</p>
                      )}
                      <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] font-semibold">
                        <span className={laughs(p) > 0 ? "text-go" : "text-muted"}>▲ {laughs(p)} {laughs(p) === 1 ? "laugh" : "laughs"}</span>
                        {funniest && <span className="rounded-full bg-metro px-2 py-0.5 text-ink">Funniest stop</span>}
                      </p>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
          {/* the end of the line so far */}
          <li className="relative">
            <span aria-hidden="true" className="absolute -left-[40px] top-0 sm:-left-[48px]">
              <LineBullet letter="1" bg="#ee352e" size={32} />
            </span>
            <p className="pt-1 text-[15px] font-bold">{d.last ? "End of the week" : "Next stop: whatever happens next"}</p>
            <p className="text-[13px] text-muted">{d.last ? "Everyone started a new line on Monday." : "The line starts over on Monday."}</p>
          </li>
        </ol>
      )}
    </main>
  );
}
