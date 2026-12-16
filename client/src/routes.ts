export interface NavItem {
  path: string;
  label: string;
  labelEn: string;
}

/** الصفحات العامة للكتالوج */
export const publicPages: NavItem[] = [
  { path: "/", label: "الرئيسية", labelEn: "Home" },
  { path: "/amenities", label: "المرافق والخدمات", labelEn: "Amenities & services" },
  { path: "/gallery", label: "الصور والفيديو", labelEn: "Photos & video" },
  { path: "/booking", label: "الأسعار والحجز", labelEn: "Prices & booking" },
  { path: "/terms", label: "الشروط والتعليمات", labelEn: "Terms & house rules" },
  { path: "/faq", label: "الأسئلة الشائعة", labelEn: "FAQ" },
  { path: "/contact", label: "تواصل معنا", labelEn: "Contact us" },
  { path: "/privacy", label: "سياسة الخصوصية", labelEn: "Privacy policy" },
];
