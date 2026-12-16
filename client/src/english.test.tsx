import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import App from "./App";
import { SiteContentProvider } from "./hooks/useSiteContent";
import { renderApp } from "./test/render";
import { siteFixture } from "./test/fixtures";
import type { BookingOption, BookingReceipt, SiteContent } from "./content/types";
import type { BookingDetail } from "./admin/types";
import { portalUrl, waMessages, waPortalMessage } from "./admin/whatsapp";

const site: SiteContent = {
  ...siteFixture,
  amenities: siteFixture.amenities.map((a) => (a.slug === "majlis" ? { ...a, nameEn: "Majlis (sitting room)", capacityTextEn: "12 to 15 people" } : a)),
  contentEn: {
    general: { name: "Al Jood Rest House", tagline: "Al Aziziyah · Al Khobar", welcome: "Welcome to Al Jood Rest House", description: "A quiet place for family and friends.", location: { district: "Al Aziziyah", city: "Al Khobar", country: "Saudi Arabia" } },
    houseRules: ["Keep the rest house clean."],
    faqs: [{ q: "What are the check-in and check-out times?", a: "Check-in is at 2:00 PM." }],
    cancellationPolicy: null,
    gathernNotice: "Gathern fees may apply.",
    tourismLicenseText: "Licensed by the Ministry of Tourism",
    ticker: { welcome: "Welcome to Al Jood Rest House." },
  },
};

const FULL: BookingOption = { id: "full", name: "الاستراحة كاملة", nameEn: "Entire rest house", kind: "FULL", description: null, amenities: [], amenitiesEn: [], available: true, total: 1200, reason: null };
const receipt: BookingReceipt = {
  reference: "JD-000042", status: "NEW", startDate: "2026-11-12", endDate: "2026-11-13", items: ["الاستراحة كاملة"],
  lines: [{ date: "2026-11-12", resourceId: "full", resourceName: "الاستراحة كاملة", price: "1200.00" }],
  total: 1200, deposit: 500, payable: 1700, bank: null,
};

describe("English site", () => {
  afterEach(() => {
    document.documentElement.lang = "ar";
    document.documentElement.dir = "rtl";
  });

  it("switches the whole site to English with the header toggle, and back", async () => {
    renderApp("/", { site });
    expect(await screen.findByRole("heading", { level: 1, name: "أهلًا بكم في استراحة الجود" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Switch to English" })[0]!);
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome to Al Jood Rest House" })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getAllByRole("link", { name: "Book now" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Amenities & services" }).length).toBeGreaterThan(0);
    // The owner's English amenity name, the Arabic one where none was written.
    expect(screen.getByText("Majlis (sitting room)")).toBeInTheDocument();
    expect(screen.getByText("الخيمة الأرضية")).toBeInTheDocument();
    expect(screen.getAllByText("Welcome to Al Jood Rest House.").length).toBeGreaterThan(0); // news ticker
    // The choice is remembered, and the toggle goes back to Arabic.
    expect(localStorage.getItem("jood-lang")).toBe("en");
    fireEvent.click(screen.getAllByRole("button", { name: "التحويل إلى العربية" })[0]!);
    expect(await screen.findByRole("heading", { level: 1, name: "أهلًا بكم في استراحة الجود" })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("opens in English from a ?lang=en link and shows English FAQs", async () => {
    renderApp("/faq?lang=en", { site });
    expect(await screen.findByText("What are the check-in and check-out times?")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Frequently asked questions" })).toBeInTheDocument();
  });

  describe("booking in English", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 10, 10, 12)); // Tue 10 Nov 2026
    });
    afterEach(() => vi.useRealTimers());

    it("shows English labels and prices, sends the language and asks the server in English", async () => {
      const { fetchMock } = renderApp("/booking?lang=en", { site, options: [FULL], booking: { status: 201, body: receipt } });
      fireEvent.click(await screen.findByRole("button", { name: /12 November 2026/ }));
      expect(await screen.findByRole("radio", { name: /Entire rest house/ })).toBeChecked();
      expect(await screen.findByText("Total due")).toBeInTheDocument();
      expect(screen.getAllByText("SAR 1,700").length).toBeGreaterThan(0);
      fireEvent.change(screen.getByLabelText("Full name (three parts)"), { target: { value: "John Michael Smith" } });
      fireEvent.change(screen.getByLabelText(/National ID or Iqama number/), { target: { value: "2023456789" } });
      fireEvent.change(screen.getByLabelText("Mobile number (WhatsApp)"), { target: { value: "0501234567" } });
      fireEvent.click(screen.getByRole("checkbox", { name: /terms and house rules/ }));
      fireEvent.click(screen.getByRole("button", { name: "Send booking request" }));
      expect(await screen.findByRole("heading", { name: "Booking request received" })).toBeInTheDocument();
      // The receipt names what was booked in English.
      expect(screen.getByText("Entire rest house")).toBeInTheDocument();
      const call = fetchMock.mock.calls.find(([u]) => String(u) === "/api/public/bookings")!;
      const init = call[1] as RequestInit;
      expect(JSON.parse(String(init.body)).language).toBe("en");
      expect((init.headers as Record<string, string>)["X-Lang"]).toBe("en");
    });
  });
});

const TOKEN = "a".repeat(43);
const portal = {
  siteName: "استراحة الجود", guestName: "John Smith", reference: "JD-000007", startDate: "2026-12-10", endDate: "2026-12-11",
  checkIn: "14:00", checkOut: "04:00", items: ["الاستراحة كاملة"], houseRules: ["المحافظة على نظافة الاستراحة."],
  departureInstructions: ["إطفاء الأنوار."], contact: { phone: null, whatsapp: null, email: null, mapUrl: null },
  location: { district: "العزيزية", city: "الخبر", country: "السعودية" },
  codes: { entryCode: "4321", wifiName: null, wifiPassword: null }, codesAvailableOn: null,
  language: "en",
  en: { siteName: "Al Jood Rest House", items: ["Entire rest house"], houseRules: ["Keep the rest house clean."], departureInstructions: ["Switch off the lights."], location: { district: "Al Aziziyah", city: "Al Khobar", country: "Saudi Arabia" } },
};

function renderPortal(path = `/g/${TOKEN}`) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    const body = url.pathname === `/api/guest/${TOKEN}` ? portal : url.pathname === "/api/public/site" ? siteFixture : { error: "x" };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  render(
    <MemoryRouter initialEntries={[path]}>
      <SiteContentProvider>
        <App />
      </SiteContentProvider>
    </MemoryRouter>,
  );
}

describe("guest portal in English", () => {
  it("opens in the guest's language with English door instructions, and switches to Arabic", async () => {
    renderPortal();
    expect(await screen.findByRole("heading", { name: "Welcome, John" })).toBeInTheDocument();
    expect(screen.getByText("Keep the rest house clean.")).toBeInTheDocument();
    expect(screen.getByText("Booked: Entire rest house")).toBeInTheDocument();
    const steps = screen.getByRole("list", { name: "How to open the door" });
    expect(within(steps).getByText(/key to open the door/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "التحويل إلى العربية" }));
    expect(await screen.findByRole("heading", { name: "أهلًا John" })).toBeInTheDocument();
    expect(screen.getByText("المحافظة على نظافة الاستراحة.")).toBeInTheDocument();
  });

  it("a ?lang=ar link wins over the booking language", async () => {
    renderPortal(`/g/${TOKEN}?lang=ar`);
    expect(await screen.findByRole("heading", { name: "أهلًا John" })).toBeInTheDocument();
  });
});

describe("WhatsApp messages for English guests", () => {
  const b = {
    id: "b1", reference: "JD-000009", guestLanguage: "EN", startDate: "2026-12-10T00:00:00.000Z", endDate: "2026-12-12T00:00:00.000Z",
    totalAmount: "2400.00", depositAmount: "500.00", paid: "0.00", payment: undefined,
    guest: { id: "g1", name: "John Smith", phone: "966500000000", email: null, notes: null, nationalId: null, nationalIdMasked: null },
    items: [{ id: "i1", date: "2026-12-10", price: "1200.00", resource: { id: "full", name: "الاستراحة كاملة", kind: "FULL" } }],
  } as unknown as BookingDetail;

  it("writes every step in English and opens the portal in English", () => {
    const m = Object.fromEntries(waMessages(b).map((x) => [x.key, x.text]));
    expect(m.deposit).toMatch(/^Hello John, this is Al Jood Rest House about your booking request JD-000009\./);
    expect(m.deposit).toContain("Entire rest house — Thu, 10 Dec 2026 (2 days)");
    expect(m.deposit).toContain("SAR 1,200");
    expect(m.contract).toContain("(Arabic and English)");
    expect(m.balance).toContain("SAR 2,400");
    const p = waPortalMessage(b, "https://jood.example/g/abc");
    expect(p).toContain("https://jood.example/g/abc?lang=en");
    expect(p).toMatch(/^Hello John, welcome to Al Jood Rest House\./);
    // The link shown and copied in the booking page opens the portal in English too.
    expect(portalUrl(b, "https://jood.example/g/abc")).toBe("https://jood.example/g/abc?lang=en");
    expect(portalUrl({ guestLanguage: "AR" }, "https://jood.example/g/abc")).toBe("https://jood.example/g/abc");
    // Arabic guests keep the Arabic messages.
    expect(waMessages({ ...b, guestLanguage: "AR" })[0]!.text).toMatch(/^مرحبًا John/);
  });
});

describe("bilingual contract page", () => {
  it("shows each clause in Arabic and English side by side, with bilingual tables", async () => {
    const contract = {
      reference: "JD-000009", guestName: "John Smith", guestPhone: "966500000000", blocks: [], warnings: [],
      bilingual: {
        titleAr: "عقد حجز استراحة الجود", titleEn: "Al Jood Rest House — Booking Contract",
        sections: [
          {
            ar: [{ type: "heading", text: "البند الأول: تفاصيل الحجز" }, { type: "ordered", start: 1, items: ["بند أول", "بند ثان"] }],
            en: [{ type: "heading", text: "Clause 1: Booking details" }, { type: "ordered", start: 1, items: ["First term", "Second term"] }],
            tables: [
              { type: "biTable", rows: [{ ar: "المحجوز", en: "Booked", value: "الاستراحة كاملة", valueEn: "Entire rest house" }] },
              { type: "biPrices", rows: [{ dateAr: "الخميس", dateEn: "Thu", item: "الاستراحة كاملة", itemEn: "Entire rest house", days: 2, price: "1,200 ريال" }], total: "2,400 ريال" },
            ],
          },
        ],
      },
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
      if (url.pathname === "/api/auth/me") return json(200, { user: { id: "u1", email: "o@x", name: "المالك", role: "OWNER" } });
      if (url.pathname === "/api/admin/bookings/b1/contract") return json(200, contract);
      if (url.pathname === "/api/admin/notifications") return json(200, { items: [], unread: 0 });
      return json(404, { error: "not found" });
    }));
    render(
      <MemoryRouter initialEntries={["/admin/bookings/b1/contract"]}>
        <SiteContentProvider>
          <App />
        </SiteContentProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Al Jood Rest House — Booking Contract")).toBeInTheDocument();
    expect(screen.getByText("عقد حجز استراحة الجود")).toBeInTheDocument();
    // Each numbered term sits on one row next to its translation.
    const row = screen.getByText("بند ثان").closest(".pair")!;
    expect(within(row as HTMLElement).getByText("Second term")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /المحجوز.*Booked/ })).toBeInTheDocument();
    expect(screen.getByText("Price per day")).toBeInTheDocument();
    expect(screen.getByText("2,400 ريال")).toBeInTheDocument();
  });
});
