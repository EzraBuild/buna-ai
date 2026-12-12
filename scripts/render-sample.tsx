import { writeFileSync } from "node:fs";
import { renderPng, renderJpeg, fitErrors } from "../src/lib/content/render";
const brand = { primary: "#6B3E26", secondary: "#F4E9DC", accent: "#D9A441" };
const t0 = Date.now();
const en = await renderPng({ template: "offer", size: "feed", lang: "en", headline: "Slow afternoon? Not today.", subline: "Bring a friend, we'll bring the second macchiato.", itemName: "Macchiato", priceText: "60 birr", badge: "2-for-1 Macchiato", footer: "Get your code in Telegram: @demo_cafe_bot", dateLine: "Wed, Jan 13 · Tir 5, 2019", cafe: "Demo Café", brand });
writeFileSync("C:/Users/user/Desktop/brain3/.eval-output/render-en.png", en);
const am = await renderJpeg({ template: "item", size: "story", lang: "am", headline: "የጾም በያይነቱ", subline: "ዛሬ ረቡዕ ከሰዓት በኋላ ይምጡ!", itemName: "በያይነቱ", priceText: "280 ብር", footer: "ኮድዎን በቴሌግራም ያግኙ", dateLine: "ረቡዕ · ጥር 5 2019", cafe: "Demo Café", brand });
writeFileSync("C:/Users/user/Desktop/brain3/.eval-output/render-am.jpg", am);
console.log("ok", en.length, am.length, Date.now() - t0, "ms", fitErrors({ headline: "x".repeat(40), size: "feed" }));
