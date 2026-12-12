import { z } from "zod";
import { db } from "@/lib/db";
import { runAgent, type FilePart } from "@/lib/ai/run";
import { Prisma } from "@/generated/prisma/client";

/**
 * Reads a menu photo (or pasted menu text) into draft items, and transcribes voice notes.
 * Nothing is saved to the menu until the owner checks the items; unclear fields are flagged.
 */

export const MENU_PROMPT_VERSION = "reader.menu@v2";
export const VOICE_PROMPT_VERSION = "reader.voice@v1";

export const menuItemDraft = z.object({
  name: z.string().describe("Item name in English (transliterate Amharic names, e.g. 'Shiro')"),
  nameAm: z.string().nullable().describe("Item name in Ethiopic script if the menu shows it, else null"),
  category: z.enum(["coffee", "tea", "juice", "soft_drink", "pastry", "breakfast", "lunch", "dinner", "snack", "dessert", "other"]),
  priceBirr: z.number().nonnegative().nullable().describe("Price in birr exactly as printed; null if you can't read it"),
  fastingFriendly: z.boolean().describe("True only if the item has no meat, no dairy, no eggs (Orthodox fasting)"),
  unclear: z.array(z.enum(["name", "price", "category", "fasting"])).describe("Fields you are not sure about"),
});
export type MenuItemDraft = z.infer<typeof menuItemDraft>;

const menuSchema = z.object({
  items: z.array(menuItemDraft),
  notes: z.string().nullable().describe("Anything the owner should check, in one sentence, or null"),
});

const MENU_SYSTEM = `You read café and restaurant menus in Addis Ababa, written in English, Amharic or both.
Extract every item with its price in birr exactly as printed. Never guess a price: if a price is unreadable, set priceBirr to null and add "price" to unclear.
Fasting-friendly (Orthodox "ye tsom") means no meat, no dairy, no eggs: e.g. shiro, misir, atkilt, black coffee, tea, fresh juice are fasting-friendly; macchiato, cappuccino, cake with butter, burger, kitfo are not.
If you are unsure whether an item is fasting-friendly, set it to false and add "fasting" to unclear.`;

export async function readMenu(input: { businessId: string; image?: FilePart; text?: string }) {
  const { output } = await runAgent({
    agent: "reader",
    purpose: "menu_import",
    promptVersion: MENU_PROMPT_VERSION,
    businessId: input.businessId,
    system: MENU_SYSTEM,
    prompt: input.text ? `Menu text:\n${input.text}` : "Read this menu photo.",
    files: input.image ? [input.image] : undefined,
    schema: menuSchema,
    temperature: 0.1,
    cache: true,
    inputs: { hasImage: Boolean(input.image), textLength: input.text?.length ?? 0 },
  });
  // Code-side checks on top of the model's own flags.
  const items = output.items.map((it) => {
    const unclear = new Set(it.unclear);
    if (it.priceBirr === null || !(it.priceBirr > 0) || it.priceBirr > 100_000) unclear.add("price");
    if (!it.name.trim()) unclear.add("name");
    return { ...it, unclear: [...unclear] };
  });
  return { items, notes: output.notes };
}

export async function createMenuImport(businessId: string, source: "photo" | "text", run: () => Promise<{ items: MenuItemDraft[]; notes: string | null }>) {
  const row = await db.menuImport.create({ data: { businessId, source } });
  try {
    const result = await run();
    return db.menuImport.update({
      where: { id: row.id },
      data: { status: "READY", items: result.items as unknown as Prisma.InputJsonValue, error: result.notes },
    });
  } catch (e) {
    await db.menuImport.update({ where: { id: row.id }, data: { status: "FAILED", error: e instanceof Error ? e.message.slice(0, 500) : String(e) } });
    throw e;
  }
}

const voiceSchema = z.object({
  transcript: z.string().describe("What the owner said, in the language they spoke"),
  language: z.enum(["en", "am", "mixed"]),
  englishSummary: z.string().describe("The same message in plain English"),
});

export async function transcribeVoice(input: { businessId: string; audio: FilePart }) {
  const { output } = await runAgent({
    agent: "reader",
    purpose: "voice_note",
    promptVersion: VOICE_PROMPT_VERSION,
    businessId: input.businessId,
    system: "You transcribe short voice notes from a café owner in Addis Ababa. They may speak Amharic, English or a mix. Transcribe faithfully; never add content.",
    prompt: "Transcribe this voice note.",
    files: [input.audio],
    schema: voiceSchema,
    temperature: 0,
    cache: true,
  });
  return output;
}
