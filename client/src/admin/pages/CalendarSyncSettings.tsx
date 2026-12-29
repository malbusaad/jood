import { useState } from "react";
import { Check, Copy, RefreshCw, Trash2 } from "lucide-react";
import { Button, Card, ErrorNote, Field, Loading, dateTime, dayLabel, inputClass, useApi, useMutation } from "../ui";

interface Feed {
  id: string;
  name: string;
  url: string;
  active: boolean;
  lastSyncAt: string | null;
  lastTryAt: string | null;
  lastError: string | null;
  upcoming: string[];
}
interface SyncState {
  exportUrl: string;
  feeds: Feed[];
  result?: { ok: boolean; error?: string; days?: number };
}

/** «ربط التقويم»: our .ics link for other booking sites (e.g. Liwanee), and their links that close days here. */
export function CalendarSyncSettings() {
  const { data, error, loading, setData } = useApi<SyncState>("/api/admin/calendar-sync");
  const m = useMutation();
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState("ليواني");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function act(path: string, method: string, body?: unknown) {
    setNote(null);
    const r = await m.run<SyncState>(path, method, body);
    if (!r) return null;
    setData(r);
    if (r.result) setNote(r.result.ok ? `تمت المزامنة: ${r.result.days ?? 0} يوم محجوز في التقويم.` : `تعذرت المزامنة: ${r.result.error}`);
    return r;
  }

  async function copy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.exportUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote>{error}</ErrorNote>;

  return (
    <>
      <Card title="رابط تقويم الاستراحة">
        <p className="-mt-2 mb-3 text-sm text-jood-ink/65">
          انسخ هذا الرابط والصقه في الموقع الآخر (في ليواني: الخطوة 2 ← «رابط تقويم آخر»). يقرأ منه الأيام المحجوزة عندنا فيغلقها عنده.
          لا يحتوي الرابط أسماء الضيوف ولا أي بيانات، فقط «محجوز». لا تنشره للعامة.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input readOnly dir="ltr" value={data.exportUrl} aria-label="رابط تقويم الاستراحة" className={`${inputClass} min-w-0 flex-1 font-mono text-xs`} onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" onClick={copy}>
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? "تم النسخ" : "نسخ"}
          </Button>
        </div>
        <p className="mt-3 text-xs text-jood-ink/55">
          تُرسل كل الأيام المحجوزة في الموقع (الاستراحة كاملة أو جزء منها، والطلبات التي تنتظر الدفع)، ولا تُرسل الأيام القادمة من الموقع الآخر.
        </p>
        <button
          type="button"
          className="mt-2 text-xs text-red-800 underline-offset-2 hover:underline"
          disabled={m.busy}
          onClick={() => {
            if (window.confirm("سيتوقف الرابط الحالي عن العمل، ويجب لصق الرابط الجديد في كل موقع آخر. متابعة؟")) void act("/api/admin/calendar-sync/export/rotate", "POST");
          }}
        >
          إنشاء رابط جديد (يوقف الرابط الحالي)
        </button>
      </Card>

      <Card title="تقاويم المواقع الأخرى">
        <p className="-mt-2 mb-4 text-sm text-jood-ink/65">
          الصق رابط التقويم الذي ينتهي بـ ‎.ics من الموقع الآخر (في ليواني: الخطوة 1 ← «رابط تقويم ليواني» ← نسخ). تُقرأ الأيام المحجوزة فيه كل 30 دقيقة
          وتُغلق للحجز في موقعنا تلقائيًا. يصلك إشعار عند وجود حجز جديد هناك، أو إذا تعارض مع حجز عندنا.
        </p>

        {data.feeds.length > 0 && (
          <ul className="mb-5 space-y-3">
            {data.feeds.map((f) => (
              <li key={f.id} className="rounded-xl border border-jood-ink/10 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    {f.name}
                    {!f.active && <span className="ms-2 rounded-full bg-jood-beige px-2 py-0.5 text-xs text-jood-ink/70">موقوف</span>}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" disabled={m.busy} onClick={() => act(`/api/admin/calendar-sync/feeds/${f.id}/sync`, "POST")}>
                      <RefreshCw className="h-4 w-4" aria-hidden /> مزامنة الآن
                    </Button>
                    <Button type="button" variant="secondary" disabled={m.busy} onClick={() => act(`/api/admin/calendar-sync/feeds/${f.id}`, "PATCH", { active: !f.active })}>
                      {f.active ? "إيقاف" : "تشغيل"}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`حذف ${f.name}`}
                      disabled={m.busy}
                      onClick={() => {
                        if (window.confirm(`حذف تقويم ${f.name}؟ ستُفتح أيامه للحجز في الموقع.`)) void act(`/api/admin/calendar-sync/feeds/${f.id}`, "DELETE");
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>
                <p dir="ltr" className="mt-1 truncate text-end font-mono text-xs text-jood-ink/50">{f.url}</p>
                <p className="mt-2 text-sm">
                  {f.lastError ? (
                    <span className="text-red-800">
                      آخر محاولة{f.lastTryAt ? ` (${dateTime(f.lastTryAt)})` : ""} فشلت: {f.lastError}
                      {f.lastSyncAt ? " — تبقى الأيام من آخر مزامنة ناجحة." : ""}
                    </span>
                  ) : f.lastSyncAt ? (
                    <span className="text-emerald-800">آخر مزامنة: {dateTime(f.lastSyncAt)}</span>
                  ) : (
                    <span className="text-jood-ink/60">لم تتم المزامنة بعد</span>
                  )}
                </p>
                <div className="mt-2 text-sm">
                  {f.upcoming.length === 0 ? (
                    <span className="text-jood-ink/60">لا توجد أيام محجوزة قادمة في هذا التقويم.</span>
                  ) : (
                    <>
                      <span className="text-jood-ink/70">أيام محجوزة قادمة ({f.upcoming.length}):</span>
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {f.upcoming.slice(0, 40).map((d) => (
                          <span key={d} className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs text-sky-900">{dayLabel(d)}</span>
                        ))}
                        {f.upcoming.length > 40 && <span className="text-xs text-jood-ink/60">و{f.upcoming.length - 40} أخرى</span>}
                      </span>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <form
          className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act("/api/admin/calendar-sync/feeds", "POST", { name, url: url.trim() });
            if (r) setUrl("");
          }}
        >
          <Field label="اسم التقويم">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </Field>
          <Field label="رابط التقويم (.ics)">
            <input className={inputClass} dir="ltr" type="url" inputMode="url" placeholder="https://…/calendar.ics" value={url} onChange={(e) => setUrl(e.target.value)} required />
          </Field>
          <Button type="submit" busy={m.busy}>إضافة</Button>
        </form>
        {note && <p className={`mt-3 text-sm ${note.startsWith("تمت") ? "text-emerald-800" : "text-red-800"}`}>{note}</p>}
        <ErrorNote>{m.error}</ErrorNote>
      </Card>
    </>
  );
}
