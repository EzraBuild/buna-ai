import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/base";
import { Funnel } from "@/components/charts";
import { DataTable } from "@/components/data-table";
import { PlatformGlyph } from "@/components/platform-glyph";
import { DailyStatForm, RunButton } from "@/components/client";
import { toggleLearning } from "../actions";
import { platformFunnels, postFunnels, campaignEconomics, holdoutLift } from "@/lib/analytics/metrics";
import { addisDayKey, businessNow, shortDate } from "@/lib/time";
import { birr } from "@/lib/money";

export const metadata = { title: "Results" };

const platformName = (p: string) => (p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase());

export default async function Results() {
  const { business, canEdit, tdb } = await requireAccess();
  const [funnels, econ, lift, learnings, arms, posts, stats] = await Promise.all([
    platformFunnels(business),
    campaignEconomics(business),
    holdoutLift(business),
    tdb.learning.findMany({ where: { businessId: business.id }, orderBy: { updatedAt: "desc" } }),
    tdb.arm.findMany({ where: { businessId: business.id }, orderBy: [{ dimension: "asc" }, { option: "asc" }] }),
    tdb.post.findMany({ where: { businessId: business.id, status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, take: 30 }),
    tdb.dailyStat.findMany({ where: { businessId: business.id }, orderBy: { date: "desc" }, take: 10 }),
  ]);
  const perPost = await postFunnels(business, posts.map((p) => p.id));
  const totals = Object.values(funnels).reduce((a, f) => ({ opens: a.opens + f.opens, claims: a.claims + f.claims, redemptions: a.redemptions + f.redemptions, revenueCents: a.revenueCents + f.revenueCents, discountCents: a.discountCents + f.discountCents }), { opens: 0, claims: 0, redemptions: 0, revenueCents: 0, discountCents: 0 });
  const platforms = Object.entries(funnels).filter(([, f]) => f.opens || f.claims || f.redemptions);

  return (
    <div className="space-y-5">
      <PageHeader title="Results" info="Customers through the door, all time, counted by codes redeemed at the counter. Each platform has its own tracked link, so platforms are compared on the same terms." />
      <div className="grid grid-cols-2 gap-5 xl:grid-cols-4">
        <Stat label="Offer opens" value={totals.opens} />
        <Stat label="Codes claimed" value={totals.claims} hint={totals.opens ? `${Math.round((totals.claims / totals.opens) * 100)}% of opens` : undefined} />
        <Stat label="Redeemed" value={totals.redemptions} hint={totals.claims ? `${Math.round((totals.redemptions / totals.claims) * 100)}% of claims` : undefined} />
        <Stat label="Sales vs discount" value={totals.discountCents ? `${(totals.revenueCents / totals.discountCents).toFixed(1)}×` : "-"} hint={`${birr(totals.revenueCents)} for ${birr(totals.discountCents)}`} />
      </div>

      <Card title="Funnels by platform" description="Each platform has its own tracked link, so they're compared on the same terms: customers through the door.">
        {platforms.length === 0 ? (
          <Empty title="No claims yet">When customers tap an offer link and claim a code, each platform&apos;s funnel appears here.</Empty>
        ) : (
          <>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {platforms.map(([p, f]) => (
                <Funnel key={p} name={platformName(p)} icon={<PlatformGlyph platform={p} className="size-4 text-muted-foreground" />} opens={f.opens} claims={f.claims} redeemed={f.redemptions} extra={<span className="font-mono text-[11px] text-dim">{birr(f.revenueCents)} sales</span>} />
              ))}
            </div>
            <details className="mt-4 text-sm">
              <summary className="label-mono cursor-pointer">Table view</summary>
              <Table head={["Platform", "Opens", "Claims", "Redeemed", "Sales", "Discount"]} caption="Funnel by platform">
                {platforms.map(([p, f]) => (
                  <tr key={p}>
                    <td className="px-3 py-2 font-medium">{platformName(p)}</td>
                    <td className="px-3 py-2 tabular-nums">{f.opens}</td>
                    <td className="px-3 py-2 tabular-nums">{f.claims}</td>
                    <td className="px-3 py-2 tabular-nums">{f.redemptions}</td>
                    <td className="px-3 py-2 tabular-nums">{birr(f.revenueCents)}</td>
                    <td className="px-3 py-2 tabular-nums">{birr(f.discountCents)}</td>
                  </tr>
                ))}
              </Table>
            </details>
          </>
        )}
      </Card>

      <Card label={`Each post · ${posts.length}`} title="Which posts brought customers in" flush>
        <div className="p-3">
          <DataTable
            caption="Published posts with their funnel"
            searchPlaceholder="Search captions"
            tags={[...new Set(posts.map((p) => platformName(p.platform)))]}
            defaultSort={{ col: 0, dir: "desc" }}
            empty="No posts published yet."
            columns={[
              { label: "When", sortable: true },
              { label: "Platform" },
              { label: "Post" },
              { label: "Opens", sortable: true, align: "right" },
              { label: "Claims", sortable: true, align: "right" },
              { label: "Redeemed", sortable: true, align: "right" },
              { label: "Reactions", sortable: true, align: "right" },
            ]}
            rows={posts.map((p) => {
              const f = perPost.get(p.id);
              const n = (v: number | undefined) => Math.round(v ?? 0);
              return {
                key: p.id,
                tag: platformName(p.platform),
                text: `${p.caption} ${p.platform} ${p.postType}`,
                sort: [p.publishedAt?.getTime() ?? 0, p.platform, p.postType, n(f?.opens), n(f?.claims), n(f?.redemptions), p.reactions ?? null],
                cells: [
                  <span key="w" className="font-mono text-[12px]">{p.publishedAt ? shortDate(p.publishedAt) : "-"}</span>,
                  <span key="p" className="inline-flex items-center gap-1.5"><PlatformGlyph platform={p.platform} className="size-3.5 text-muted-foreground" />{platformName(p.platform)}</span>,
                  <span key="c" lang={p.language} className="block max-w-md truncate text-muted-foreground"><span className="font-mono text-[10px] uppercase tracking-wider text-dim">{p.postType.toLowerCase().replace(/_/g, " ")}</span> · {p.caption}</span>,
                  <span key="o" className="font-mono tabular-nums">{n(f?.opens)}</span>,
                  <span key="cl" className="font-mono tabular-nums">{n(f?.claims)}</span>,
                  <span key="r" className={`font-mono tabular-nums ${n(f?.redemptions) > 0 ? "text-foreground" : "text-dim"}`}>{n(f?.redemptions)}</span>,
                  <span key="re" className="font-mono tabular-nums text-muted-foreground">{p.reactions ?? "-"}</span>,
                ],
              };
            })}
          />
          <p className="mt-2 text-xs text-muted-foreground">Telegram posts have their own links. On other platforms a campaign&apos;s link is shared, so each claim is credited to the latest post on that platform before it.</p>
        </div>
      </Card>

      <div className="grid items-stretch gap-5 xl:grid-cols-2 [&>*]:h-full">
      <Card title="Offers: sales against discount cost" label="Economics">
        {econ.length === 0 ? (
          <p className="text-sm text-muted-foreground">No offers yet.</p>
        ) : (
          <Table head={["Offer", "Status", "Claimed", "Redeemed", "Sales (est.)", "Discount", "Return"]}>
            {econ.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-medium">{c.offerText ?? c.name}</td>
                <td className="px-3 py-2"><Badge>{c.status.toLowerCase()}</Badge></td>
                <td className="px-3 py-2 tabular-nums">{c.claims}</td>
                <td className="px-3 py-2 tabular-nums">{c.redemptions}</td>
                <td className="px-3 py-2 tabular-nums">{birr(c.revenueCents)}</td>
                <td className="px-3 py-2 tabular-nums">{birr(c.discountCents)}</td>
                <td className="px-3 py-2 tabular-nums">{c.roi ? `${c.roi.toFixed(1)}×` : "-"}</td>
              </tr>
            ))}
          </Table>
        )}
        <p className="mt-2 text-xs text-muted-foreground">Sales use your average spend ({birr(business.avgSpendCents)}) unless staff enter the bill.</p>
      </Card>

      <Card title="Attribution isn't lift" label="Holdout days">
        {lift ? (
          <p className="text-sm">
            On days with offers you averaged <strong>{lift.offerDayAvg.toFixed(0)}</strong> customers; on {lift.holdoutDays} holdout days without offer posts, <strong>{lift.holdoutDayAvg.toFixed(0)}</strong>. Estimated lift: <strong>{lift.lift.toFixed(0)} customers a day</strong>.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">A redeemed code shows where a customer came from, not whether they would have come anyway. Enter your daily customer numbers below, and Buna will keep a few random days a month free of offer posts to measure real lift.</p>
        )}
        <div className="mt-3">
          <DailyStatForm today={addisDayKey(businessNow(business))} disabled={!canEdit} />
        </div>
        {stats.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Recent: {stats.map((s) => `${shortDate(s.date)}: ${s.customers ?? "?"}${s.holdoutDay ? " (holdout)" : ""}`).join(" · ")}
          </p>
        )}
      </Card>

      </div>

      <Card title="What Buna has learned" label="Learning">
        {learnings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet: Buna needs a few weeks of real data, and starts from sensible defaults.</p>
        ) : (
          <ul className="space-y-2">
            {learnings.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className={l.active ? "" : "text-muted-foreground line-through"}>
                  {l.statement} <span className="text-xs text-muted-foreground">({Math.round(l.confidence * 100)}% confident)</span>
                </span>
                <RunButton run={toggleLearning.bind(null, l.id, !l.active)} label={l.active ? "That's wrong" : "Restore"} disabled={!canEdit} />
              </li>
            ))}
          </ul>
        )}
        <details className="mt-4 text-sm">
          <summary className="label-mono cursor-pointer">Estimates behind the choices (Thompson sampling)</summary>
          <Table head={["Choice", "Option", "Posts", "Redemptions", "Estimate per post"]}>
            {arms.map((a) => (
              <tr key={a.id}>
                <td className="px-3 py-1.5 text-xs">{a.dimension.toLowerCase().replace(/_/g, " ")}</td>
                <td className="px-3 py-1.5">{a.option.toLowerCase().replace(/_/g, " ")}</td>
                <td className="px-3 py-1.5 tabular-nums">{a.pulls}</td>
                <td className="px-3 py-1.5 tabular-nums">{a.rewards}</td>
                <td className="px-3 py-1.5 tabular-nums">{(a.shape / a.rate).toFixed(2)}</td>
              </tr>
            ))}
          </Table>
        </details>
      </Card>
    </div>
  );
}
