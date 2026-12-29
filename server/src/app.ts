import { calendarExportRouter } from "./routes/calendar.js";
import { fetchFeed, type FeedFetcher } from "./services/calendarSync.js";
import path from "node:path";
import fs from "node:fs";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { Prisma, type PrismaClient } from "@prisma/client";
import { healthRouter } from "./routes/health.js";
import { authRouter } from "./routes/auth.js";
import { publicRouter } from "./routes/public.js";
import { adminRouter } from "./routes/admin/index.js";
import { guestRouter } from "./routes/guest.js";
import { loadSession, requireSameOrigin } from "./auth/session.js";
import { localizeError } from "./lib/errorsEn.js";
import { HttpError } from "./lib/http.js";
import type { WhatsAppConfig, WhatsAppSender, WhatsAppTemplateSender } from "./services/notifications.js";
import type { LockClient } from "./services/ttlock.js";
import { enablePushNotifications } from "./services/notifications.js";
import type { PushSend } from "./services/push.js";
import { logoVersion, SITE_IMAGES } from "./services/licenseLogo.js";
import { makeSecretBox, type SecretBox } from "./lib/secretBox.js";

export interface AppOptions {
  db: PrismaClient;
  /** Directory of the built React client; served as static files when present. */
  clientDistDir?: string;
  /** Secure cookies require HTTPS — true in production. */
  secureCookies?: boolean;
  /** Extra origins allowed to send admin mutations (e.g. the Vite dev server). */
  allowedOrigins?: string[];
  /** Failed logins allowed per IP per 15 minutes. */
  loginLimit?: number;
  /** Requests per IP per 15 minutes across the API. */
  apiLimit?: number;
  /** Booking requests per IP per hour. */
  bookingLimit?: number;
  /** Discount-code checks per IP per 15 minutes. */
  codeCheckLimit?: number;
  /** Sends owner notifications to WhatsApp; null when not configured. */
  whatsapp?: WhatsAppSender | null;
  /** WhatsApp Cloud API settings (connection check) and template sender for guest messages. */
  waConfig?: WhatsAppConfig | null;
  waSend?: WhatsAppTemplateSender | null;
  /** Phone/browser notifications for admins (Web Push); null to turn off. */
  push?: { send: PushSend; subject: string } | null;
  /** Public site address, used to build guest portal links. */
  publicBaseUrl?: string;
  /** TTLock client for door codes; null when not configured. */
  lock?: LockClient | null;
  /** Encrypts door codes at rest (derived from SESSION_SECRET in production). */
  secretBox?: SecretBox;
  /** Downloads other sites' calendars (ربط التقويم); replaced in tests. */
  calendarFetch?: FeedFetcher;
}

export function createApp({
  db,
  clientDistDir,
  secureCookies = false,
  allowedOrigins = [],
  loginLimit = 10,
  apiLimit = 300,
  bookingLimit = 10,
  codeCheckLimit = 30,
  whatsapp = null,
  waConfig = null,
  waSend = null,
  push = null,
  publicBaseUrl = "http://localhost:5173",
  lock = null,
  secretBox = makeSecretBox("development-only-secret-not-for-production", "door-codes"),
  calendarFetch = fetchFeed,
}: AppOptions) {
  const app = express();
  if (push) enablePushNotifications({ db, box: secretBox, ...push });

  // Render terminates TLS at its proxy; trust it so req.ip / rate limiting use the real client IP.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "blob:", "https:"],
          mediaSrc: ["'self'", "blob:", "https:"],
          connectSrc: ["'self'"],
          // The intro video can be a YouTube or Vimeo link (privacy-enhanced YouTube player).
          frameSrc: ["https://www.youtube-nocookie.com", "https://player.vimeo.com"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use(compression());
  // The tourism-licence logo upload is the only larger JSON body (base64 image, max 512 KB).
  app.use("/api/admin/license-logo", express.json({ limit: "800kb" }));
  app.use("/api/admin/site-images", express.json({ limit: "800kb" }));
  app.use("/api/admin/media", express.json({ limit: "2200kb" }));
  app.use("/api/admin/media/video", express.raw({ type: "video/*", limit: "80mb" }));
  // The previous-records workbook (base64), read in memory and never stored.
  app.use("/api/admin/import", express.json({ limit: "8mb" }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.use(
    "/api",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: apiLimit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "عدد كبير من الطلبات، حاول لاحقًا" },
    }),
  );

  app.use("/api/health", healthRouter(db));
  app.use("/api/public", publicRouter(db, { whatsapp, bookingLimit, secretBox, codeCheckLimit }));
  // Photos uploaded by the owner. Private files (e.g. transfer receipts) are never served here.
  // Files never change under the same name, so the last video is kept in memory for fast, seekable playback.
  let videoCache: { key: string; mime: string; data: Buffer } | null = null;
  app.get("/api/media/:key", async (req, res, next) => {
    try {
      const key = String(req.params.key);
      // The cached copy is used only while the file still exists (it may have been replaced or deleted).
      let file = videoCache?.key === key && (await db.mediaAsset.count({ where: { storageKey: key, isPrivate: false } })) ? videoCache : null;
      if (!file) {
        const m = await db.mediaAsset.findUnique({ where: { storageKey: key }, select: { data: true, mimeType: true, isPrivate: true, kind: true } });
        if (!m || m.isPrivate || !m.data) return void res.status(404).json({ error: "غير موجود" });
        file = { key, mime: m.mimeType, data: Buffer.from(m.data) };
        if (m.kind === "VIDEO") videoCache = file;
      }
      res.set("Content-Type", file.mime);
      // Each upload has a new name, so the file never changes: cache for a long time.
      res.set("Cache-Control", "public, max-age=31536000, immutable");
      res.set("Content-Security-Policy", "default-src 'none'");
      res.set("Accept-Ranges", "bytes");
      // Video players (Safari on iPhone in particular) ask for the file in byte ranges.
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") ?? "");
      if (range && (range[1] || range[2])) {
        const size = file.data.length;
        let start = range[1] ? Number(range[1]) : size - Number(range[2]);
        let end = range[1] && range[2] ? Number(range[2]) : size - 1;
        start = Math.max(0, start);
        end = Math.min(end, size - 1);
        if (start > end || start >= size) {
          res.set("Content-Range", `bytes */${size}`);
          return void res.status(416).end();
        }
        res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
        return void res.send(file.data.subarray(start, end + 1));
      }
      res.send(file.data);
    } catch (err) {
      next(err);
    }
  });
  app.use("/api/guest", guestRouter(db, { secretBox }));
  app.use("/api/calendar", calendarExportRouter(db));

  app.use("/api/auth", requireSameOrigin(allowedOrigins), loadSession(db, secureCookies));
  app.use("/api/auth", authRouter(db, { secureCookies, loginLimit }));

  app.use("/api/admin", requireSameOrigin(allowedOrigins), loadSession(db, secureCookies), (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use("/api/admin", adminRouter(db, { whatsapp, publicBaseUrl, lock, secretBox, waConfig, waSend, push, calendarFetch }));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "المسار غير موجود" });
  });

  // The service worker must always be fresh (it delivers the phone notifications).
  app.get("/sw.js", (_req, res, next) => {
    res.set("Cache-Control", "no-cache");
    res.set("Service-Worker-Allowed", "/");
    next();
  });

  /** Lets the admin panel be added to the phone's home screen as an app (needed for notifications on iPhone). */
  app.get("/admin.webmanifest", async (_req, res) => {
    const icon = await logoVersion(db, SITE_IMAGES.icon.key).catch(() => null);
    const icons = icon
      ? [{ src: `/api/public/site-images/icon?v=${icon}`, sizes: "512x512", purpose: "any" }]
      : [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ];
    res.type("application/manifest+json").set("Cache-Control", "no-cache").send(
      JSON.stringify({
        name: "إدارة استراحة الجود",
        short_name: "إدارة الجود",
        lang: "ar",
        dir: "rtl",
        start_url: "/admin",
        scope: "/",
        display: "standalone",
        background_color: "#0f2620",
        theme_color: "#183B32",
        icons,
      }),
    );
  });

  if (clientDistDir && fs.existsSync(path.join(clientDistDir, "index.html"))) {
    app.use(express.static(clientDistDir, { index: false, maxAge: "1h" }));
    // SPA fallback: React Router handles client-side routes. Link previews (WhatsApp, X, iMessage…) do
    // not run the app, so the page itself carries the owner's uploaded icon in its share tags.
    const indexHtml = fs.readFileSync(path.join(clientDistDir, "index.html"), "utf8");
    let cached: { html: string; at: number } | null = null;
    const page = async () => {
      if (cached && Date.now() - cached.at < 60_000) return cached.html;
      const [icon, logo] = await Promise.all([logoVersion(db, SITE_IMAGES.icon.key), logoVersion(db, SITE_IMAGES.logo.key)]);
      cached = { html: withShareTags(indexHtml, publicBaseUrl, icon ? `/api/public/site-images/icon?v=${icon}` : logo ? `/api/public/site-images/logo?v=${logo}` : null), at: Date.now() };
      return cached.html;
    };
    app.get(/.*/, async (_req, res, next) => {
      try {
        res.set("Content-Type", "text/html; charset=utf-8");
        res.set("Cache-Control", "no-cache");
        res.send(await page());
      } catch (err) {
        next(err);
      }
    });
  }

  const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    // The English site asks for English messages (X-Lang: en); the owner's pages stay Arabic.
    const t = (m: string) => localizeError(req, m);
    if (err instanceof HttpError) {
      const details = Array.isArray(err.details)
        ? err.details.map((d) => (d && typeof d === "object" && "message" in d ? { ...d, message: t(String(d.message)) } : d))
        : err.details;
      res.status(err.status).json({ error: t(err.message), details });
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2025") return void res.status(404).json({ error: t("العنصر غير موجود") });
      if (err.code === "P2002") return void res.status(409).json({ error: t("القيمة مستخدمة مسبقًا") });
      if (err.code === "P2003") return void res.status(409).json({ error: t("العنصر مرتبط ببيانات أخرى") });
    }
    if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: t("صيغة JSON غير صحيحة") });
    if (err?.type === "entity.too.large") return void res.status(413).json({ error: t("حجم الطلب كبير") });
    // Log the message only — request bodies may contain passwords or guest data.
    console.error("[error]", err instanceof Error ? `${err.name}: ${err.message}` : "unknown error");
    res.status(500).json({ error: t("حدث خطأ غير متوقع") });
  };
  app.use(errorHandler);

  return app;
}

/**
 * Adds the share-preview tags (Open Graph) to the page: title, description and the site's icon as
 * an absolute URL, and points the home-screen icon at the uploaded one too.
 */
export function withShareTags(html: string, baseUrl: string, imagePath: string | null) {
  const base = baseUrl.replace(/\/$/, "");
  const image = `${base}${imagePath ?? "/icon-512.png"}`;
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
  const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(title)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
  ].join("\n    ");
  let out = html.replace("</head>", `    ${tags}\n  </head>`);
  if (imagePath) out = out.replace(/<link rel="apple-touch-icon" href="[^"]*" \/>/, `<link rel="apple-touch-icon" href="${esc(imagePath)}" />`);
  return out;
}
