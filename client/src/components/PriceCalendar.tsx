import { createContext, useContext, useEffect, useState, type TdHTMLAttributes } from "react";
import { DayPicker, type DayProps } from "react-day-picker";
import { ar, enGB } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { api } from "../api/client";
import type { CalendarDay } from "../content/types";
import { currentLang, useLang } from "../lib/i18n";

const numberFmt = new Intl.NumberFormat("en-US");

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Day data for the cells; read through context so the cell component keeps one identity (see BookingForm). */
const CalendarContext = createContext<{ days: Map<string, CalendarDay>; today: Date }>({ days: new Map(), today: new Date() });

// Display-only calendar: DayPicker renders plain cells (no buttons), so customise the cell itself.
function PricedDay({ day, modifiers, children, ...props }: DayProps) {
  const { days, today } = useContext(CalendarContext);
  const d = days.get(iso(day.date));
  const visible = !modifiers.hidden && !modifiers.outside && day.date >= today;
  return (
    <td {...(props as TdHTMLAttributes<HTMLTableCellElement>)}>
      {children && (
        <span className="jood-day">
          <span className="block leading-none">{children}</span>
          {visible && d?.available && d.price !== null && (
            <span className="mt-1 block text-[10px] leading-none opacity-70">{numberFmt.format(d.price)}</span>
          )}
          {visible && d && !d.available && d.price !== null && <span className="mt-1 block text-[10px] leading-none">{currentLang() === "en" ? "Booked" : "محجوز"}</span>}
        </span>
      )}
    </td>
  );
}

const calendarComponents = { Day: PricedDay };

/** Calendar of the full rest house: real price and availability per day, from the server. */
export default function PriceCalendar() {
  const { tr } = useLang();
  const [today] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [days, setDays] = useState<Map<string, CalendarDay>>(new Map());
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const from = iso(month);
    const to = iso(new Date(month.getFullYear(), month.getMonth() + 1, 1));
    setError(false);
    api<{ days: CalendarDay[] }>(`/api/public/calendar?from=${from}&to=${to}`)
      .then((res) => {
        if (!cancelled) setDays(new Map(res.days.map((d) => [d.date, d])));
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [month]);

  const info = (d: Date) => days.get(iso(d));
  const isPast = (d: Date) => d < today;

  return (
    <div className="jood-calendar overflow-x-auto rounded-3xl border border-jood-green/10 bg-white/80 p-4 sm:p-6">
      <CalendarContext.Provider value={{ days, today }}>
        <DayPicker
          locale={currentLang() === "en" ? enGB : ar}
          dir={currentLang() === "en" ? "ltr" : "rtl"}
          numerals="latn"
          weekStartsOn={0}
          showOutsideDays={false}
          month={month}
          onMonthChange={setMonth}
          startMonth={new Date(today.getFullYear(), today.getMonth())}
          disabled={{ before: today }}
          modifiers={{
            peak: (d: Date) => {
              const i = info(d);
              const prices = [...days.values()].map((x) => x.price ?? 0);
              return !!i?.available && i.price !== null && prices.length > 0 && i.price === Math.max(...prices);
            },
            booked: (d: Date) => {
              const i = info(d);
              return !!i && !i.available && i.price !== null && !isPast(d);
            },
          }}
          modifiersClassNames={{ peak: "jood-peak", booked: "jood-booked" }}
          components={calendarComponents}
        />
      </CalendarContext.Provider>
      {error && <p className="mt-3 text-center text-xs text-jood-ink/60">{tr("تعذر تحميل الأسعار، حاول لاحقًا.", "Could not load prices; please try again later.")}</p>}
      <div className="mt-4 flex flex-wrap gap-4 text-xs text-jood-ink/70">
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-full border border-jood-green/30 bg-white" />
          {tr("متاح", "Available")}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-full bg-jood-gold/40" />
          {tr("متاح بسعر أعلى", "Available, higher price")}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-full bg-jood-green/15" />
          {tr("محجوز", "Booked")}
        </span>
      </div>
    </div>
  );
}
