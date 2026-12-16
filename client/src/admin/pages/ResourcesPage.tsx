import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageTitle, inputClass, money, useApi, useMutation } from "../ui";

interface Resource {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  nameEn?: string | null;
  descriptionEn?: string | null;
  kind: "FULL" | "PART";
  active: boolean;
  availableWeekdays?: number[];
  sortOrder: number;
  amenities: { amenity: { id: string; name: string; available: boolean } }[];
  pricingRules: { id: string; active: boolean; kind?: string; price?: string }[];
}
interface Amenity { id: string; name: string }

const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const emptyUnit = { name: "", description: "", nameEn: "", descriptionEn: "", active: true, amenityIds: [] as string[], price: "", days: [0, 1, 2, 3] };

const unitPrice = (r: Resource) => r.pricingRules.find((p) => p.active && (p.kind ?? "WEEKDAY") === "WEEKDAY")?.price;
const daysText = (days: number[] | undefined) =>
  !days || days.length === 0 || days.length === 7 ? "كل الأيام" : [...days].sort().map((d) => DAYS[d]).join("، ");

/**
 * «الحجز الجزئي»: the rest house is booked whole; the owner may let a few amenities (each with its
 * annexes) be booked alone, on set weekdays, at a fixed daily price. One partial booking a day, and
 * none during seasons or special prices.
 */
export default function ResourcesPage() {
  const { data, error, loading, reload } = useApi<{ resources: Resource[] }>("/api/admin/resources");
  const { data: amenities } = useApi<Amenity[]>("/api/admin/amenities");
  const m = useMutation();
  const [editing, setEditing] = useState<(typeof emptyUnit & { id?: string }) | null>(null);

  const units = data?.resources.filter((r) => r.kind === "PART") ?? [];

  function edit(r: Resource) {
    setEditing({
      id: r.id,
      name: r.name,
      description: r.description ?? "",
      nameEn: r.nameEn ?? "",
      descriptionEn: r.descriptionEn ?? "",
      active: r.active,
      amenityIds: r.amenities.map((a) => a.amenity.id),
      price: unitPrice(r) ? String(Number(unitPrice(r))) : "",
      days: r.availableWeekdays?.length ? r.availableWeekdays : [0, 1, 2, 3, 4, 5, 6],
    });
  }

  async function save() {
    if (!editing) return;
    const body = {
      ...(editing.id ? {} : { slug: `part-${Date.now().toString(36)}` }),
      name: editing.name,
      description: editing.description || null,
      nameEn: editing.nameEn.trim() || null,
      descriptionEn: editing.descriptionEn.trim() || null,
      active: editing.active,
      amenityIds: editing.amenityIds,
      allExcept: false,
      price: Number(editing.price),
      availableWeekdays: [...editing.days].sort(),
    };
    const r = editing.id ? await m.run(`/api/admin/resources/${editing.id}`, "PATCH", body) : await m.run("/api/admin/resources", "POST", body);
    if (r) {
      setEditing(null);
      reload();
    }
  }

  const valid = editing && editing.name.trim() && editing.amenityIds.length > 0 && editing.price !== "" && Number(editing.price) >= 0 && editing.days.length > 0;

  return (
    <>
      <PageTitle title="الحجز الجزئي">
        <Button onClick={() => setEditing({ ...emptyUnit })}><Plus className="size-4" /> مرفق للحجز الجزئي</Button>
      </PageTitle>
      <div className="mb-5 space-y-1.5 rounded-xl bg-jood-beige px-4 py-3 text-sm leading-7">
        <p>الأصل أن تُحجز <span className="font-medium">الاستراحة كاملة</span>. هنا تختار مرافق تُحجز منفردة، كل مرفق مع ملحقاته (مثل الخيمة مع دورة المياه الخارجية والمغسلتين).</p>
        <ul className="list-inside list-disc text-jood-ink/80">
          <li>حجز جزئي واحد فقط في اليوم، ولا يُحجز معه الاستراحة كاملة.</li>
          <li>يُحجز كل مرفق في أيامه المحددة فقط (مثل الأحد إلى الأربعاء).</li>
          <li>يُغلق الحجز الجزئي تلقائيًا في أيام <Link to="/admin/special-prices" className="underline">المواسم والأسعار الخاصة</Link>.</li>
        </ul>
      </div>
      <ErrorNote>{error || m.error}</ErrorNote>

      {editing && (
        <Card title={editing.id ? `تعديل ${editing.name}` : "مرفق جديد للحجز الجزئي"} className="mb-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="الاسم الظاهر للضيف" hint="مثل: الخيمة وملحقاتها"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={inputClass} /></Field>
            <Field label="سعر اليوم (ريال)" hint="سعر ثابت لكل أيام إتاحته">
              <input type="number" min={0} step="0.01" inputMode="decimal" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} className={inputClass} />
            </Field>
            <fieldset className="md:col-span-2">
              <legend className="text-sm font-medium text-jood-ink/80">المرفق وملحقاته</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {amenities?.map((a) => {
                  const on = editing.amenityIds.includes(a.id);
                  return (
                    <label key={a.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${on ? "border-jood-green bg-jood-green text-jood-beige" : "border-jood-green/25"}`}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => setEditing({ ...editing, amenityIds: on ? editing.amenityIds.filter((x) => x !== a.id) : [...editing.amenityIds, a.id] })} />
                      {a.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="md:col-span-2">
              <legend className="text-sm font-medium text-jood-ink/80">أيام الإتاحة (كل أسبوع)</legend>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="أيام الإتاحة">
                {DAYS.map((d, i) => {
                  const on = editing.days.includes(i);
                  return (
                    <button key={d} type="button" aria-pressed={on} onClick={() => setEditing({ ...editing, days: on ? editing.days.filter((x) => x !== i) : [...editing.days, i] })}
                      className={`rounded-full border px-4 py-1.5 text-sm ${on ? "border-jood-green bg-jood-green text-jood-beige" : "border-jood-green/25 hover:bg-jood-beige/60"}`}>
                      {d}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-jood-ink/55">الأيام غير المختارة للحجز الكامل فقط.</p>
            </fieldset>
            <Field label="وصف قصير (اختياري)" className="md:col-span-2"><input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className={inputClass} /></Field>
            <Field label="الاسم بالإنجليزية (اختياري)" hint="يظهر لمن يتصفح الموقع بالإنجليزية"><input dir="ltr" value={editing.nameEn} onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })} className={inputClass} /></Field>
            <Field label="الوصف بالإنجليزية (اختياري)"><input dir="ltr" value={editing.descriptionEn} onChange={(e) => setEditing({ ...editing, descriptionEn: e.target.value })} className={inputClass} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} className="size-4 accent-jood-green" /> متاح للحجز</label>
          </div>
          <div className="mt-4 flex gap-2">
            <Button busy={m.busy} onClick={save} disabled={!valid}>حفظ</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button>
          </div>
        </Card>
      )}

      {loading && !data ? (
        <Loading />
      ) : (
        <Card title="المرافق المتاحة للحجز الجزئي">
          {units.length === 0 ? (
            <Empty>لا توجد مرافق للحجز الجزئي — تُحجز الاستراحة كاملة فقط.</Empty>
          ) : (
            <ul className="-mx-5 divide-y divide-jood-green/10" aria-label="مرافق الحجز الجزئي">
              {units.map((r) => {
                const price = unitPrice(r);
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{r.name}</span>
                        {!r.active && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs">موقوف</span>}
                        {price ? <span className="text-sm text-jood-green">{money(price)} / اليوم</span> : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">بلا سعر</span>}
                      </p>
                      <p className="text-sm text-jood-ink/60">يشمل: {r.amenities.map((a) => a.amenity.name).join("، ")}</p>
                      <p className="text-xs text-jood-ink/55">الأيام: {daysText(r.availableWeekdays)}</p>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" aria-label={`تعديل ${r.name}`} onClick={() => edit(r)}><Pencil className="size-4" /></Button>
                      <Button variant="ghost" aria-label={`حذف ${r.name}`} onClick={async () => { if (confirm(`حذف «${r.name}»؟`) && (await m.run(`/api/admin/resources/${r.id}`, "DELETE"))) reload(); }}><Trash2 className="size-4" /></Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
