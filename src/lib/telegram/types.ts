import { z } from "zod";

/** The parts of Telegram's Update object Buna reads. Unknown fields pass through. */

export const tgUser = z.looseObject({
  id: z.number(),
  is_bot: z.boolean().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
});

export const tgChat = z.looseObject({
  id: z.number(),
  type: z.string(),
  title: z.string().optional(),
  username: z.string().optional(),
  first_name: z.string().optional(),
});

export const tgMessage = z.looseObject({
  message_id: z.number(),
  date: z.number(),
  chat: tgChat,
  from: tgUser.optional(),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.array(z.looseObject({ file_id: z.string(), width: z.number(), height: z.number(), file_size: z.number().optional() })).optional(),
  voice: z.looseObject({ file_id: z.string(), duration: z.number(), mime_type: z.string().optional() }).optional(),
  audio: z.looseObject({ file_id: z.string(), duration: z.number(), mime_type: z.string().optional() }).optional(),
  document: z.looseObject({ file_id: z.string(), mime_type: z.string().optional(), file_name: z.string().optional() }).optional(),
});

export const tgCallback = z.looseObject({
  id: z.string(),
  from: tgUser,
  message: tgMessage.optional(),
  data: z.string().optional(),
});

export const tgChatMemberUpdated = z.looseObject({
  chat: tgChat,
  from: tgUser,
  date: z.number(),
  old_chat_member: z.looseObject({ status: z.string() }),
  new_chat_member: z.looseObject({ status: z.string(), can_post_messages: z.boolean().optional(), user: tgUser.optional() }),
});

export const tgUpdate = z.looseObject({
  update_id: z.number(),
  message: tgMessage.optional(),
  edited_message: tgMessage.optional(),
  callback_query: tgCallback.optional(),
  my_chat_member: tgChatMemberUpdated.optional(),
  channel_post: tgMessage.optional(),
});

export type TgUser = z.infer<typeof tgUser>;
export type TgMessage = z.infer<typeof tgMessage>;
export type TgCallback = z.infer<typeof tgCallback>;
export type TgUpdate = z.infer<typeof tgUpdate>;
export type TgChatMemberUpdated = z.infer<typeof tgChatMemberUpdated>;
