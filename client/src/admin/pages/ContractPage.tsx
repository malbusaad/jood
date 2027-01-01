import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowRight, CheckCircle2, Download, MessageCircle, Printer, Share2 } from "lucide-react";
import type { BookingDetail, Contract, ContractBlock } from "../types";
import { Button, ErrorNote, Loading, useApi, useMutation } from "../ui";
import { waLink, waMessages } from "../whatsapp";

/**
 * The contract document uses its own plain hex colours (see CONTRACT_CSS), not Tailwind colour
 * utilities: the PDF renderer (html2canvas) cannot parse the modern colour functions Tailwind 4 emits.
 *
 * Bilingual layout: each clause shows Arabic (right) and English (left) side by side, paragraph by
 * paragraph, so the contract stays short; tables are bilingual, full width, and never split
 * across pages.
 */
const CONTRACT_CSS = `
.jc { color: #1d2422; background: #ffffff; font-family: "IBM Plex Sans Arabic", sans-serif; font-size: 10.5px; line-height: 1.7; }
.jc .band { position: relative; background: #183b32; color: #f3ead8; padding: 14px 18px 12px; border-bottom: 3px solid #c4a46b; }
.jc .frame { position: absolute; left: 6px; right: 6px; top: 6px; bottom: 6px; border: 1px solid #6f6a4c; }
.jc .band-row { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.jc .mark { text-align: center; flex: none; padding: 0 10px; }
.jc .mark .ar { font-family: "El Messiri", serif; font-size: 24px; color: #c4a46b; line-height: 1.1; }
.jc .mark .en { font-size: 7.5px; letter-spacing: .4em; color: #d9c69c; margin-top: 3px; }
.jc .t-ar { font-family: "El Messiri", serif; font-size: 16px; font-weight: 600; text-align: right; flex: 1; }
.jc .t-en { font-family: "El Messiri", serif; font-size: 14px; font-weight: 600; text-align: left; flex: 1; }
.jc .sub { position: relative; display: flex; justify-content: space-between; margin-top: 7px; font-size: 9px; color: #d9c69c; }
.jc .body { padding: 4px 2px 0; }
.jc .sec { margin-top: 9px; }
.jc .keep { padding-bottom: 72px; margin-bottom: -72px; }
.jc .sh { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 2px 0; border-bottom: 1px solid #c4a46b; margin-bottom: 4px; }
.jc .sh .ar { font-family: "El Messiri", serif; font-size: 12.5px; font-weight: 600; color: #183b32; }
.jc .sh .en { font-family: "El Messiri", serif; font-size: 11.5px; font-weight: 600; color: #183b32; }
.jc .pair { display: flex; gap: 14px; }
.jc .pair > div { flex: 1 1 0; min-width: 0; padding: 1px 0; }
.jc .pair > .c-en { border-right: 1px solid #e4dccb; padding-right: 12px; font-size: 10px; line-height: 1.6; color: #2d3532; text-align: left; }
.jc p { margin: 2px 0; }
.jc .li { display: flex; gap: 6px; margin: 1px 0; }
.jc .n { flex: none; min-width: 13px; color: #8a6d3b; font-weight: 600; }
.jc table { width: 100%; border-collapse: collapse; margin: 6px 0 2px; font-size: 9.8px; line-height: 1.5; }
.jc th, .jc td { border: 1px solid #ddd5c4; padding: 3px 7px; vertical-align: middle; }
.jc .bt .l-ar { width: 25%; background: #f7f2e8; color: #183b32; font-weight: 500; text-align: right; }
.jc .bt .l-en { width: 25%; background: #f7f2e8; color: #183b32; font-weight: 500; text-align: left; }
.jc .bt .v { text-align: center; }
.jc .ve { display: block; color: #6b736f; font-size: 9px; }
.jc .bp thead th { background: #183b32; color: #f3ead8; font-weight: 500; text-align: center; border-color: #183b32; }
.jc .bp thead th .ve { color: #d9c69c; font-weight: 400; font-size: 8.5px; }
.jc .bp td { text-align: center; }
.jc .bp .tot td { background: #f7f2e8; font-weight: 600; color: #183b32; }
.jc .foot { margin-top: 14px; padding-top: 6px; border-top: 1px solid #c4a46b; display: flex; justify-content: space-between; gap: 12px; font-size: 8.5px; color: #6b736f; }
/* Arabic-only layout (older contract data) */
.jc h1 { font-family: "El Messiri", serif; color: #183b32; font-size: 20px; font-weight: 600; text-align: center; margin: 0 0 12px; }
.jc h2 { font-family: "El Messiri", serif; color: #183b32; font-size: 14px; font-weight: 600; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #c4a46b; }
.jc .kv th { width: 33%; background: #f7f2e8; font-weight: 500; text-align: start; }
`;

/** Text blocks. Markers are written as text: html2canvas places native list markers on the wrong side in RTL. */
function Lines({ block }: { block: ContractBlock }) {
  switch (block.type) {
    case "title":
    case "heading":
    case "paragraph":
      return <p>{block.text}</p>;
    case "ordered":
      return (
        <div role="list">
          {block.items.map((t, i) => (
            <div key={i} className="li" role="listitem"><span className="n">{block.start + i}.</span><span>{t}</span></div>
          ))}
        </div>
      );
    case "bullets":
      return (
        <div role="list">
          {block.items.map((t, i) => (
            <div key={i} className="li" role="listitem"><span className="n">•</span><span>{t}</span></div>
          ))}
        </div>
      );
    default:
      return null;
  }
}

/** English text inside an Arabic cell. */
function En({ children }: { children: React.ReactNode }) {
  return <span className="ve" dir="ltr" lang="en">{children}</span>;
}

/** Bilingual tables: Arabic label | value (with its English form) | English label. */
function BiTable({ block }: { block: ContractBlock }) {
  if (block.type === "biTable") {
    return (
      <table className="bt">
        <tbody>
          {block.rows.map((r) => (
            <tr key={r.ar}>
              <th className="l-ar">{r.ar}</th>
              <td className="v">
                {r.value}
                {r.valueEn && r.valueEn !== r.value && <En>{r.valueEn}</En>}
              </td>
              <th className="l-en" dir="ltr" lang="en">{r.en}</th>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (block.type === "biPrices") {
    return (
      <table className="bp">
        <thead>
          <tr>
            <th>التاريخ<En>Date</En></th>
            <th>البند<En>Item</En></th>
            <th>الأيام<En>Days</En></th>
            <th>سعر اليوم<En>Price per day</En></th>
          </tr>
        </thead>
        <tbody>
          {block.rows.map((r, i) => (
            <tr key={i}>
              <td>{r.dateAr}<En>{r.dateEn}</En></td>
              <td>{r.item}{r.itemEn !== r.item && <En>{r.itemEn}</En>}</td>
              <td>{r.days}</td>
              <td>{r.price}</td>
            </tr>
          ))}
          <tr className="tot">
            <td colSpan={3}>مبلغ الحجز قبل الخصم<En>Booking amount before discount</En></td>
            <td>{block.total}</td>
          </tr>
        </tbody>
      </table>
    );
  }
  return <Block block={block} />;
}

type Pair = readonly [ContractBlock[], ContractBlock[]];

const isList = (b: ContractBlock): b is Extract<ContractBlock, { type: "ordered" | "bullets" }> => b.type === "ordered" || b.type === "bullets";

/** One list item as its own block, keeping its number. */
function item(b: Extract<ContractBlock, { type: "ordered" | "bullets" }>, i: number): ContractBlock {
  return b.type === "ordered" ? { type: "ordered", start: b.start + i, items: [b.items[i]!] } : { type: "bullets", items: [b.items[i]!] };
}

/** A clause as single units: each paragraph, and each list item with its own number. */
function units(blocks: ContractBlock[]): ContractBlock[] {
  return blocks.flatMap((b) => (isList(b) ? b.items.map((_, i) => item(b, i)) : [b]));
}

/**
 * Rows of the clause: when both languages have the same structure, each paragraph and each list item
 * sits on its own row next to its translation, and a row moves to the next page whole, so no line is
 * ever cut by a page break. Otherwise (the owner changed one text only) the two texts run as two columns.
 */
function pairRows(ar: ContractBlock[], en: ContractBlock[]): Pair[] {
  const a = units(ar);
  const e = units(en);
  if (a.length !== e.length) return [[ar, en]];
  return a.map((x, k) => [[x], [e[k]!]] as const);
}

function PairRow({ pair }: { pair: Pair }) {
  return (
    <div className="pair">
      <div className="c-ar" dir="rtl">{pair[0].map((x, j) => <Lines key={j} block={x} />)}</div>
      <div className="c-en" dir="ltr" lang="en">{pair[1].map((x, j) => <Lines key={j} block={x} />)}</div>
    </div>
  );
}

function Bilingual({ c }: { c: Contract }) {
  const b = c.bilingual!;
  return (
    <>
      <div className="band">
        <div className="frame" />
        <div className="band-row">
          <div className="t-ar" dir="rtl">{b.titleAr}</div>
          <div className="mark">
            <div className="ar">الجود</div>
            <div className="en">AL JOOD</div>
          </div>
          <div className="t-en" dir="ltr" lang="en">{b.titleEn}</div>
        </div>
        <div className="sub">
          <span dir="rtl">العزيزية، الخبر — المملكة العربية السعودية</span>
          <span dir="ltr" lang="en">Al Aziziyah, Al Khobar — Saudi Arabia</span>
        </div>
      </div>
      <div className="body">
        {b.sections.map((sec, i) => {
          const headAr = sec.ar[0]?.type === "heading" ? sec.ar[0].text : null;
          const headEn = sec.en[0]?.type === "heading" ? sec.en[0].text : null;
          const ar = headAr ? sec.ar.slice(1) : sec.ar;
          const en = headEn ? sec.en.slice(1) : sec.en;
          const rows = pairRows(ar, en);
          return (
            <div key={i} className="sec">
              {(headAr || headEn) && (
                // The box reaches a few lines below the heading, so a heading never ends a page on its own.
                <div className="keep">
                  <div className="sh">
                    <span className="ar" dir="rtl">{headAr}</span>
                    <span className="en" dir="ltr" lang="en">{headEn}</span>
                  </div>
                </div>
              )}
              {rows.map((r, k) => <PairRow key={k} pair={r} />)}
              {sec.tables.map((t, k) => <BiTable key={`t${k}`} block={t} />)}
            </div>
          );
        })}
        <div className="foot">
          <span dir="rtl">استراحة الجود — رقم الحجز {c.reference} · النص العربي هو المعتمد</span>
          <span dir="ltr" lang="en">Al Jood Rest House — {c.reference} · The Arabic text prevails</span>
        </div>
      </div>
    </>
  );
}

function Block({ block }: { block: ContractBlock }) {
  switch (block.type) {
    case "title":
      return <h1>{block.text}</h1>;
    case "heading":
      return <h2>{block.text}</h2>;
    case "table":
      return (
        <table className="kv">
          <tbody>
            {block.rows.map(([k, v]) => (
              <tr key={k}><th>{k}</th><td>{v}</td></tr>
            ))}
          </tbody>
        </table>
      );
    case "prices":
      return (
        <table>
          <thead><tr><th>اليوم</th><th>البند</th><th>السعر</th></tr></thead>
          <tbody>
            {block.rows.map((r, i) => (
              <tr key={i}><td>{r.date}</td><td>{r.item}</td><td>{r.price}</td></tr>
            ))}
          </tbody>
        </table>
      );
    case "biTable":
    case "biPrices":
      return <BiTable block={block} />;
    default:
      return <Lines block={block} />;
  }
}

/** The parts of jsPDF used to number the pages. */
interface PdfPages {
  internal: { getNumberOfPages(): number; pageSize: { getWidth(): number; getHeight(): number } };
  setPage(n: number): void;
  setFontSize(n: number): void;
  setTextColor(r: number, g: number, b: number): void;
  text(t: string, x: number, y: number, o?: object): void;
}

/** The filled contract as a printable A4 page, with PDF download and (on phones) sharing to WhatsApp. */
export default function ContractPage() {
  const { id } = useParams();
  const { data: c, error, loading } = useApi<Contract>(`/api/admin/bookings/${id}/contract`);
  const pageRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<"pdf" | "share" | "send" | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  // The booking, for the WhatsApp message sent with the contract (welcome, booking number, deposit received).
  const { data: booking, reload: reloadBooking } = useApi<BookingDetail>(`/api/admin/bookings/${id}`);
  const [params] = useSearchParams();
  const sendMode = params.get("send") === "1";
  const m = useMutation();
  /** The PDF, made in advance so «send» opens the share menu at once (phones refuse it after a long wait). */
  const [ready, setReady] = useState<File | null>(null);
  const [sent, setSent] = useState(false);

  async function makePdf(): Promise<Blob> {
    // Rendered by the browser, so Arabic letters join and lines run right-to-left correctly.
    const { default: html2pdf } = await import("html2pdf.js");
    const worker = html2pdf();
    type Options = Omit<Parameters<typeof worker.set>[0], "jsPDF"> & {
      jsPDF?: { unit?: string; format?: string; orientation?: "portrait" | "landscape"; compress?: boolean };
      pagebreak?: { mode?: string[]; avoid?: string[] };
    };
    const options: Options = {
      margin: [8, 8, 11, 8],
      // A light file that is quick to send on WhatsApp and still sharp when printed.
      image: { type: "jpeg", quality: 0.78 },
      html2canvas: { scale: 1.7, useCORS: true, backgroundColor: "#ffffff" },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait", compress: true },
      // Supported at runtime (keeps tables, rows and list items whole); missing from the bundled types.
      pagebreak: { mode: ["css", "legacy"], avoid: ["table", "tr", ".pair", ".keep", ".li", "p", "h2"] },
    };
    const ref = c?.reference ?? "";
    // Page numbers in the bottom margin: «JD-000007 · 1 / 3».
    const job = worker.set(options as Parameters<typeof worker.set>[0]).from(pageRef.current!).toPdf();
    const pdf = (await job.get("pdf")) as PdfPages;
    const n = pdf.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i);
      pdf.setFontSize(7.5);
      pdf.setTextColor(140, 120, 80);
      pdf.text(`${ref}  ·  ${i} / ${n}`, pdf.internal.pageSize.getWidth() / 2, pdf.internal.pageSize.getHeight() - 5, { align: "center" });
    }
    return job.outputPdf("blob");
  }

  const fileName = c ? `Jood-contract-${c.reference}.pdf` : "Jood-contract.pdf";

  async function download() {
    setBusy("pdf");
    setPdfError(null);
    try {
      const blob = await makePdf();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      console.error("[pdf]", err);
      setPdfError("تعذر إنشاء ملف PDF. استخدم «طباعة» ثم «حفظ كـ PDF».");
    } finally {
      setBusy(null);
    }
  }

  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";
  const message = booking ? (waMessages(booking).find((x) => x.key === "contract")?.text ?? "") : "";

  // Prepare the PDF once the contract (and its fonts) are on the page.
  useEffect(() => {
    if (!c || !canShareFiles) return;
    let cancelled = false;
    (async () => {
      try {
        await document.fonts?.ready;
        const blob = await makePdf();
        if (!cancelled) setReady(new File([blob], fileName, { type: "application/pdf" }));
      } catch (err) {
        console.error("[pdf]", err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c]);

  async function markSent() {
    setSent(true);
    if (booking && !booking.contractSentAt) {
      await m.run(`/api/admin/bookings/${booking.id}`, "PATCH", { contractSent: true });
      reloadBooking();
    }
  }

  /**
   * «أرسل العقد مع الرسالة»: one share to WhatsApp carrying the PDF and the message together.
   * The message is also copied, in case the chosen app keeps only the file (then paste it as the caption).
   */
  async function sendBoth() {
    setPdfError(null);
    setBusy("send");
    void navigator.clipboard?.writeText(message).catch(() => undefined);
    try {
      const file = ready ?? new File([await makePdf()], fileName, { type: "application/pdf" });
      if (!navigator.canShare?.({ files: [file], text: message })) throw new Error("unsupported");
      await navigator.share({ files: [file], text: message });
      await markSent();
    } catch (err) {
      if ((err as Error).name !== "AbortError") setPdfError("تعذر فتح المشاركة. استخدم «تنزيل العقد وفتح واتساب».");
    } finally {
      setBusy(null);
    }
  }

  /** Computers (no file sharing): downloads the PDF and opens the guest's chat with the message written. */
  async function downloadAndOpen() {
    const phone = booking?.guest.phone ?? null;
    window.open(waLink(phone, message), "_blank", "noopener");
    await download();
    await markSent();
  }

  async function share() {
    setBusy("share");
    setPdfError(null);
    try {
      const file = new File([await makePdf()], fileName, { type: "application/pdf" });
      if (!navigator.canShare?.({ files: [file] })) throw new Error("unsupported");
      await navigator.share({ files: [file], title: fileName });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setPdfError("المشاركة غير مدعومة في هذا المتصفح. نزّل الملف وأرسله يدويًا.");
    } finally {
      setBusy(null);
    }
  }

  if (loading && !c) return <Loading />;
  if (!c) return <div className="p-6"><ErrorNote>{error ?? "تعذر تحميل العقد"}</ErrorNote></div>;

  return (
    <div className="min-h-dvh bg-stone-200 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 print:hidden">
        <Link to={`/admin/bookings/${id}`} className="inline-flex items-center gap-1 text-sm text-jood-green">
          <ArrowRight aria-hidden className="size-4" /> العودة إلى الحجز
        </Link>
        <div className="flex flex-wrap gap-2">
          {booking && message && (canShareFiles ? (
            <Button busy={busy === "send" || !ready} disabled={busy !== null || !ready} onClick={sendBoth}>
              <MessageCircle aria-hidden className="size-4" /> {ready ? "أرسل العقد مع الرسالة" : "جاري تجهيز العقد…"}
            </Button>
          ) : (
            <Button busy={busy === "pdf"} disabled={busy !== null} onClick={downloadAndOpen}>
              <MessageCircle aria-hidden className="size-4" /> تنزيل العقد وفتح واتساب
            </Button>
          ))}
          {canShareFiles && (
            <Button variant="secondary" busy={busy === "share"} onClick={share}>
              <Share2 aria-hidden className="size-4" /> مشاركة الملف فقط
            </Button>
          )}
          <Button variant="secondary" busy={busy === "pdf"} onClick={download}>
            <Download aria-hidden className="size-4" /> تنزيل PDF
          </Button>
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" /> طباعة
          </Button>
        </div>
      </div>
      <div className="mx-auto max-w-[210mm] space-y-2 px-4 print:hidden">
        {c.warnings.map((w) => (
          <p key={w} className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900">تنبيه: {w}</p>
        ))}
        {booking && message && (sendMode || sent) && (
          <div className={`rounded-xl px-4 py-3 text-sm ${sent ? "bg-emerald-50 text-emerald-900" : "bg-jood-beige text-jood-ink/80"}`} role="status">
            {sent ? (
              <p className="flex items-center gap-2">
                <CheckCircle2 aria-hidden className="size-4 shrink-0" /> تم تسجيل إرسال العقد. إذا وصل الملف بدون الرسالة، فالرسالة منسوخة: الصقها في المحادثة.
              </p>
            ) : (
              <p>
                {canShareFiles
                  ? "اضغط «أرسل العقد مع الرسالة» ثم اختر واتساب ومحادثة الضيف: يُرسل ملف العقد والرسالة معًا."
                  : "اضغط «تنزيل العقد وفتح واتساب»: تُفتح محادثة الضيف والرسالة مكتوبة، ثم أرفق ملف العقد الذي نزل."}
              </p>
            )}
            {!sent && <p className="mt-1 whitespace-pre-line text-xs text-jood-ink/60">{message}</p>}
          </div>
        )}
        <ErrorNote>{pdfError ?? m.error}</ErrorNote>
      </div>

      <div className="mx-auto mt-4 max-w-[210mm] bg-white shadow-lg print:mt-0 print:shadow-none">
        <style>{CONTRACT_CSS}</style>
        <div ref={pageRef} dir="rtl" lang="ar" className="jc" style={{ padding: c.bilingual ? "6mm 7mm" : "12mm 14mm" }}>
          {c.bilingual ? (
            <Bilingual c={c} />
          ) : (
            <>
              {c.blocks.map((b, i) => <Block key={i} block={b} />)}
              <p className="foot">استراحة الجود — العزيزية، الخبر · رقم الحجز {c.reference}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
