import { useState } from "react";
import { CalendarX2, Pencil, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageTitle, inputClass, useApi, useMutation } from "../ui";

interface Resource {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "FULL" | "PART";
  active: boolean;
  allExcept?: boolean;
  sortOrder: number;
  amenities: { amenity: { id: string; name: string; available: boolean } }[];
  pricingRules: { id: string; active: boolean }[];
}
interface Conflict { id: string; resourceAId: string; resourceBId: string; reason: string | null }
interface Amenity { id: string; name: string }
type BookingPolicy = Record<string, unknown> & { fullOnlyWeekdays?: number[] };

const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
/** In «الكل ما عدا» mode, amenityIds are the excluded amenities. */
const emptyPart = { slug: "", name: "", description: "", active: true, sortOrder: 10, allExcept: false, amenityIds: [] as string[] };

/** Bookable parts (made of amenities), the days only the full rest house can be booked, and explicit conflicts. */
export default function ResourcesPage() {
  const { data, error, loading, reload } = useApi<{ resources: Resource[]; conflicts: Conflict[] }>("/api/admin/resources");
  const { data: amenities } = useApi<Amenity[]>("/api/admin/amenities");
  const m = useMutation();
  const [editing, setEditing] = useState<(typeof emptyPart & { id?: string }) | null>(null);
  const [conflict, setConflict] = useState({ a: "", b: "", reason: "" });

  const name = (id: string) => data?.resources.find((r) => r.id === id)?.name ?? "؟";
  const parts = data?.resources.filter((r) => r.kind === "PART") ?? [];
  const full = data?.resources.find((r) => r.kind === "FULL");
  const allAmenities = amenities ?? [];

  function edit(r: Resource) {
    const included = r.amenities.map((a) => a.amenity.id);
    const amenityIds = r.allExcept ? allAmenities.map((a) => a.id).filter((id) => !included.includes(id)) : included;
    setEditing({ id: r.id, slug: r.slug, name: r.name, description: r.description ?? "", active: r.active, sortOrder: r.sortOrder, allExcept: Boolean(r.allExcept), amenityIds });
  }

  async function save() {
    if (!editing) return;
    // The internal identifier is made automatically; the owner only names the part.
    const body = { ...(editing.id ? {} : { slug: `part-${Date.now().toString(36)}` }), name: editing.name, description: editing.description || null, active: editing.active, sortOrder: editing.sortOrder, allExcept: editing.allExcept, amenityIds: editing.amenityIds };
    const r = editing.id ? await m.run(`/api/admin/resources/${editing.id}`, "PATCH", body) : await m.run("/api/admin/resources", "POST", body);
    if (r) {
      setEditing(null);
      reload();
    }
  }

  const describe = (r: Resource) => {
    if (!r.allExcept) return `يشمل: ${r.amenities.map((a) => a.amenity.name).join("، ")}`;
    const included = new Set(r.amenities.map((a) => a.amenity.id));
    const excluded = allAmenities.filter((a) => !included.has(a.id)).map((a) => a.name);
    return `الاستراحة كاملة ما عدا: ${excluded.join("، ") || "—"}`;
  };

  return (
    <>
      <PageTitle title="الأجزاء والتعارض">
        <Button onClick={() => setEditing({ ...emptyPart })}><Plus className="size-4" /> جزء جديد</Button>
      </PageTitle>
      <div className="mb-5 space-y-1 rounded-xl bg-jood-beige px-4 py-3 text-sm leading-7">
        <p><span className="font-medium">الجزء</span> ما يُحجز منفصلًا عن بقية الاستراحة، ويتكون من مرفق أو أكثر (مثل المجلس الداخلي مع دورات مياهه).</p>
        <p>جزآن يشتركان في مرفق لا يُحجزان معًا تلقائيًا، و«الاستراحة كاملة» لا تُحجز مع أي جزء.</p>
        <p>لا يُحجز جزء قبل تحديد سعره من <Link to="/admin/pricing" className="underline">الأسعار الأساسية</Link>.</p>
      </div>
      <ErrorNote>{error || m.error}</ErrorNote>

      {editing && (
        <Card title={editing.id ? `تعديل ${editing.name}` : "جزء جديد"} className="mb-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="الاسم" hint="مثل: الاستراحة بدون المجلس الداخلي"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={inputClass} /></Field>
            <Field label="الوصف (اختياري)" className="md:col-span-2"><input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className={inputClass} /></Field>
            <fieldset className="md:col-span-2">
              <legend className="text-sm font-medium text-jood-ink/80">ماذا يشمل الجزء؟</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="ماذا يشمل الجزء؟">
                {([[false, "مرافق أختارها", "مثل: المجلس الداخلي + دورات مياهه"], [true, "الاستراحة كاملة ما عدا…", "اختر ما يُستثنى فقط، مثل المجلس الداخلي وملحقاته"]] as const).map(([v, l, h]) => (
                  <button key={l} type="button" role="radio" aria-checked={editing.allExcept === v} onClick={() => setEditing({ ...editing, allExcept: v, amenityIds: [] })}
                    className={`rounded-xl border p-3 text-start ${editing.allExcept === v ? "border-jood-green bg-jood-green/5 ring-1 ring-jood-green" : "border-jood-green/20 hover:bg-jood-beige/50"}`}>
                    <span className="block text-sm font-medium">{l}</span>
                    <span className="mt-0.5 block text-xs text-jood-ink/60">{h}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="md:col-span-2">
              <legend className="text-sm font-medium text-jood-ink/80">{editing.allExcept ? "المرافق المستثناة (لا يشملها الجزء)" : "المرافق التي يشملها"}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {allAmenities.map((a) => {
                  const on = editing.amenityIds.includes(a.id);
                  const onCls = editing.allExcept ? "border-red-700 bg-red-50 text-red-800 line-through" : "border-jood-green bg-jood-green text-jood-beige";
                  return (
                    <label key={a.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${on ? onCls : "border-jood-green/25"}`}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => setEditing({ ...editing, amenityIds: on ? editing.amenityIds.filter((x) => x !== a.id) : [...editing.amenityIds, a.id] })} />
                      {a.name}
                    </label>
                  );
                })}
              </div>
              {editing.allExcept && editing.amenityIds.length > 0 && (
                <p className="mt-2 text-xs text-jood-ink/65">يشمل {allAmenities.length - editing.amenityIds.length} مرفقًا. أي مرفق تضيفه لاحقًا ينضم إليه تلقائيًا.</p>
              )}
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} className="size-4 accent-jood-green" /> متاح للحجز</label>
          </div>
          <div className="mt-4 flex gap-2">
            <Button busy={m.busy} onClick={save} disabled={!editing.name || editing.amenityIds.length === 0}>حفظ</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button>
          </div>
        </Card>
      )}

      {loading && !data ? (
        <Loading />
      ) : (
        <div className="space-y-5">
          {full && (
            <Card title={full.name}>
              <p className="text-sm text-jood-ink/65">تشمل كل المرافق ({full.amenities.length}) ولا تُحجز مع أي جزء. {full.pricingRules.length === 0 && <span className="text-amber-800">لا توجد أسعار.</span>}</p>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={full.active} onChange={async () => { if (await m.run(`/api/admin/resources/${full.id}`, "PATCH", { active: !full.active })) reload(); }} className="size-4 accent-jood-green" />
                متاحة للحجز
              </label>
            </Card>
          )}

          <FullOnlyDays />

          <Card title="الأجزاء">
            {parts.length === 0 ? (
              <Empty>لم تُضف أجزاء بعد. حاليًا تُحجز «الاستراحة كاملة» فقط.</Empty>
            ) : (
              <ul className="-mx-5 divide-y divide-jood-green/10">
                {parts.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div className="min-w-0">
                      <span className="font-medium">{r.name}</span>
                      {!r.active && <span className="ms-2 rounded-full bg-stone-200 px-2 py-0.5 text-xs">موقوف</span>}
                      {r.pricingRules.filter((p) => p.active).length === 0 && <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">بلا سعر — غير قابل للحجز</span>}
                      <p className="text-sm text-jood-ink/60">{describe(r)}</p>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" aria-label={`تعديل ${r.name}`} onClick={() => edit(r)}><Pencil className="size-4" /></Button>
                      <Button variant="ghost" aria-label={`حذف ${r.name}`} onClick={async () => { if (confirm(`حذف «${r.name}»؟`) && (await m.run(`/api/admin/resources/${r.id}`, "DELETE"))) reload(); }}><Trash2 className="size-4" /></Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="تعارض إضافي بين جزأين">
            <p className="mb-3 text-sm text-jood-ink/60">نادرًا ما تحتاجه: فقط لجزأين لا يشتركان في مرفق ولا يصح حجزهما معًا (مثل مدخل مشترك).</p>
            {data && data.conflicts.length > 0 && (
              <ul className="mb-4 space-y-2 text-sm">
                {data.conflicts.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-jood-beige/60 px-3 py-2">
                    <span>{name(c.resourceAId)} ✕ {name(c.resourceBId)}{c.reason && <span className="text-jood-ink/60"> — {c.reason}</span>}</span>
                    <Button variant="ghost" aria-label="حذف التعارض" onClick={async () => { if (await m.run(`/api/admin/resources/conflicts/${c.id}`, "DELETE")) reload(); }}><Trash2 className="size-4" /></Button>
                  </li>
                ))}
              </ul>
            )}
            {parts.length >= 2 ? (
              <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
                <Field label="الجزء الأول"><select value={conflict.a} onChange={(e) => setConflict({ ...conflict, a: e.target.value })} className={inputClass}><option value="">—</option>{parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                <Field label="الجزء الثاني"><select value={conflict.b} onChange={(e) => setConflict({ ...conflict, b: e.target.value })} className={inputClass}><option value="">—</option>{parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                <Field label="السبب (اختياري)"><input value={conflict.reason} onChange={(e) => setConflict({ ...conflict, reason: e.target.value })} className={inputClass} /></Field>
                <Button busy={m.busy} disabled={!conflict.a || !conflict.b} onClick={async () => { if (await m.run("/api/admin/resources/conflicts", "POST", { resourceAId: conflict.a, resourceBId: conflict.b, reason: conflict.reason || null })) { setConflict({ a: "", b: "", reason: "" }); reload(); } }}>إضافة</Button>
              </div>
            ) : (
              <p className="text-xs text-jood-ink/50">يحتاج جزأين على الأقل.</p>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

/** «أيام الحجز الكامل فقط»: weekdays on which no part can be booked (stored in the booking policy). */
function FullOnlyDays() {
  const { data, reload } = useApi<{ bookingPolicy?: BookingPolicy }>("/api/admin/settings");
  const m = useMutation();
  const [draft, setDraft] = useState<number[] | null>(null);
  const policy = data?.bookingPolicy;
  const saved = policy?.fullOnlyWeekdays ?? [];
  const days = draft ?? saved;
  const changed = draft !== null && [...draft].sort().join() !== [...saved].sort().join();

  async function save() {
    if (!policy || draft === null) return;
    if (await m.run("/api/admin/settings/bookingPolicy", "PUT", { ...policy, fullOnlyWeekdays: [...draft].sort() })) {
      setDraft(null);
      reload();
    }
  }

  return (
    <Card title="أيام الحجز الكامل فقط">
      <p className="mb-3 flex items-start gap-2 text-sm text-jood-ink/65">
        <CalendarX2 aria-hidden className="mt-0.5 size-4 shrink-0 text-jood-gold" />
        في هذه الأيام لا تُحجز الأجزاء، وتُحجز «الاستراحة كاملة» فقط — في الموقع وفي الحجز اليدوي. ويشمل ذلك أي حجز تمر أيامه بها.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="أيام الحجز الكامل فقط">
        {DAYS.map((d, i) => {
          const on = days.includes(i);
          return (
            <button key={d} type="button" aria-pressed={on} onClick={() => setDraft(on ? days.filter((x) => x !== i) : [...days, i])}
              className={`rounded-full border px-4 py-1.5 text-sm ${on ? "border-jood-green bg-jood-green text-jood-beige" : "border-jood-green/25 hover:bg-jood-beige/60"}`}>
              {d}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-jood-ink/55">{saved.length ? `المحفوظ: ${[...saved].sort().map((i) => DAYS[i]).join("، ")}` : "لا توجد أيام محددة — يمكن حجز الأجزاء كل الأيام."}</p>
      {changed && (
        <div className="mt-3 flex gap-2">
          <Button busy={m.busy} onClick={save}>حفظ الأيام</Button>
          <Button variant="ghost" onClick={() => setDraft(null)}>إلغاء</Button>
        </div>
      )}
      <ErrorNote>{m.error}</ErrorNote>
    </Card>
  );
}
