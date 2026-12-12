import type { Business, Member } from "@/generated/prisma/client";
import type { TgMessage } from "@/lib/telegram/types";
import { sendMessage } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { staffRedeem } from "@/lib/attribution/redeem";
import { hit, LIMITS } from "@/lib/rate-limit";
import { businessNow } from "@/lib/time";

/** Staff send codes, code words and loyalty card numbers. Redemption runs inline: it's one DB transaction. */
export async function handleStaffMessage(business: Business, member: Member, msg: TgMessage, updateKey: string): Promise<void> {
  const chatId = String(msg.chat.id);
  const text = (msg.text ?? "").trim();
  if (!text || text === "/help" || text === "/start") {
    await sendMessage(chatId, t(business.language, "staffHelp"));
    return;
  }
  if (!(await hit(`redeem:${member.id}`, LIMITS.redeem, businessNow(business))).allowed) {
    await sendMessage(chatId, "Too many codes in a few minutes. Wait a little, then send it again.");
    return;
  }
  const reply = await staffRedeem(business, member, text, `tg:${updateKey}`);
  await sendMessage(chatId, reply);
}
