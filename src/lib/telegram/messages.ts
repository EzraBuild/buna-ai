/**
 * Fixed wording for the messages owners, staff and customers see, in English and Amharic.
 * Anything that states a price, an offer, a code or a deadline is filled in by code from
 * the database, never written by a model.
 */

type Lang = "en" | "am";
type Vars = Record<string, string | number>;

const en = {
  ownerLinked:
    "You're linked as the owner of {cafe}. I'm Buna, your marketing employee.\n\nTell me what you want, in your own words. For example: \"My afternoons are empty. I want more people in between 2 and 5.\"\n\nYou can also send me a photo of your menu.",
  staffLinked:
    "Hi {name}, you're linked as staff at {cafe}. When a customer shows you a code, send it to me here, like K7Q-42. I'll tell you straight away if it's valid.",
  channelLinked: "I'm now an admin of {channel}. I'll post your approved posts there.",
  channelNeedsPost: "I'm an admin of {channel}, but I can't post. Please turn on \"Post messages\" for me in the channel's admin settings.",
  channelLost: "I've lost access to {channel}. Telegram posts will come to you as ready-to-post kits until you make me an admin again.",
  ownerNoted: "Noted: \"{note}\". I'll take it into account.",
  help:
    "Here's what I can do:\n/brief: today's brief\n/goal: your goal and progress\n/plan: the current plan\n/approvals: what's waiting for you\n/level: my autonomy level\n/today 45: today's customer count (optional: sales in birr)\n/pause: pause all posting\n/resume: resume posting\nOr just tell me what you want in your own words.",
  staffHelp: "Send me a customer's code, like K7Q-42, a TikTok code word, or a loyalty card number like L-4821.",
  // Customers
  customerWelcome:
    "Welcome to {cafe}! I can answer questions about the menu, hours and location, take a booking, and show your loyalty card (/card).",
  codeIssued: "Your code: {code}\n{offer} at {cafe}, {when}\nShow this at the counter. It works once, until {until}.",
  codeAlready: "You already have a code for this offer: {code}\nIt works once, until {until}.",
  codeAlreadyUsed: "You've already used your code for this offer. Thanks for coming!",
  offerEnded: "Sorry, this offer has ended. Send me a message to see what's on now.",
  offerNotStarted: "This offer starts {when}. Tap the link again then!",
  offerFull: "Sorry, this offer has been fully claimed. Send me a message to see what's on now.",
  offerPaused: "Sorry, this offer is paused right now. Send me a message to see what's on now.",
  consentAsk: "Would you like {cafe} to send you offers here? You can stop any time with /stop.",
  consentYes: "Yes, send me offers",
  consentNo: "No thanks",
  consentSaved: "Done. You'll get offers from {cafe} here. Send /stop any time to stop them.",
  consentDeclined: "No problem, I won't send you offers.",
  stopped: "You won't get any more offers from {cafe}. Send /start to change your mind.",
  ratingAsk: "Thanks for visiting {cafe}! How was it?",
  ratingThanks: "Thank you! If you have a minute, a Google review helps {cafe} a lot: {link}",
  ratingThanksNoLink: "Thank you for the rating!",
  ratingLowFollowUp: "Sorry it wasn't great. I've told the owner. Tell me what went wrong if you like, and they'll see it.",
  handoff: "I'm not sure about that, so I've passed your message to the owner. They'll reply here.",
  mydata:
    "Here's what {cafe} keeps about you:\nName: {name}\nLanguage: {language}\nBirth month: {birthMonth}\nOffers: {consent}\nVisits: {visits}\nCodes: {codes}\nRedemptions: {redemptions}\nLoyalty stamps: {stamps}\nBookings and RSVPs: {bookings}\nRatings: {ratings}\nMessages: {messages}\n\nThe file below has every record, exactly as stored. Send /delete to delete it all.",
  deleteConfirm: "This deletes your data at {cafe}: your name, loyalty card, codes, bookings, ratings and messages. {cafe} keeps only totals without your name (how many offers were used). It can't be undone. Are you sure?",
  deleteDone: "Done. Your data at {cafe} is deleted.",
  card: "Your {cafe} loyalty card: {number}\nStamps: {stamps} of {goal}\nReward: {reward}\nShow this number at the counter to get a stamp.",
  rewardUnlocked: "You've earned {reward} at {cafe}! Show this message at the counter: reward {number}.",
  bookingSent: "Thanks {name}. I've sent your booking request for {party} on {when} to {cafe}. I'll tell you as soon as they confirm.",
  bookingConfirmed: "Your booking at {cafe} for {party} on {when} is confirmed. See you then!",
  bookingDeclined: "Sorry, {cafe} can't take your booking for {when}. Would another time work?",
  ownerReplyPrefix: "{cafe}: ",
  // Staff
  redeemOk: "✅ Valid. {offer}. Code {code} is now used.",
  redeemOkStamp: "✅ Valid. {offer}. Code {code} is now used. Stamp added ({stamps} of {goal}).",
  redeemUsed: "❌ Already redeemed at {time}. Don't accept it.",
  redeemExpired: "❌ Expired: this offer ended {time}. Don't accept it.",
  redeemNotStarted: "❌ Not valid yet: this offer starts {time}.",
  redeemUnknown: "❌ I don't know the code {code}. Check it and send it again.",
  redeemOutsideWindow: "❌ This offer is valid {window} only.",
  redeemNotStaff: "Only staff the owner has added can redeem codes.",
  stampOk: "✅ Stamp added for card {number}: {stamps} of {goal}.",
  stampReward: "🎉 Card {number} has earned {reward}. Give it to them now.",
  codeWordOk: "✅ Code word accepted for {offer}. Counted as a TikTok customer.",
} as const;

export type MessageKey = keyof typeof en;

const am: Partial<Record<MessageKey, string>> = {
  ownerLinked:
    "የ{cafe} ባለቤት ሆነው ተገናኝተዋል። እኔ ቡና ነኝ፣ የእርስዎ የማርኬቲንግ ሠራተኛ።\n\nምን እንደሚፈልጉ በራስዎ ቃላት ይንገሩኝ። ለምሳሌ፦ \"ከሰዓት በኋላ ካፌው ባዶ ነው። ከ8 እስከ 11 ሰዓት ብዙ ሰው እፈልጋለሁ።\"\n\nየሜኑዎን ፎቶም መላክ ይችላሉ።",
  staffLinked:
    "ሰላም {name}፣ በ{cafe} ሠራተኛ ሆነው ተገናኝተዋል። ደንበኛ ኮድ ሲያሳይዎት እዚህ ይላኩልኝ፣ ለምሳሌ K7Q-42። ትክክል መሆኑን ወዲያውኑ እነግርዎታለሁ።",
  channelLinked: "አሁን የ{channel} አስተዳዳሪ ነኝ። የጸደቁ ልጥፎችዎን እዚያ እለጥፋለሁ።",
  ownerNoted: "ተመዝግቧል፦ \"{note}\"። ግምት ውስጥ አስገባዋለሁ።",
  customerWelcome: "ወደ {cafe} እንኳን ደህና መጡ! ስለ ሜኑ፣ ሰዓት እና አድራሻ መመለስ፣ ቦታ ማስያዝ እና የታማኝነት ካርድዎን (/card) ማሳየት እችላለሁ።",
  codeIssued: "ኮድዎ፦ {code}\n{offer} በ{cafe}፣ {when}\nይህን ቆጣሪው ላይ ያሳዩ። አንድ ጊዜ ብቻ ይሠራል፣ እስከ {until}።",
  codeAlready: "ለዚህ ቅናሽ ኮድ አለዎት፦ {code}\nአንድ ጊዜ ብቻ ይሠራል፣ እስከ {until}።",
  codeAlreadyUsed: "የዚህን ቅናሽ ኮድ ተጠቅመውበታል። ስለመጡ እናመሰግናለን!",
  offerEnded: "ይቅርታ፣ ይህ ቅናሽ አብቅቷል። አሁን ያለውን ለማወቅ መልዕክት ይላኩልኝ።",
  offerFull: "ይቅርታ፣ ይህ ቅናሽ ሙሉ በሙሉ ተወስዷል።",
  consentAsk: "{cafe} ቅናሾችን እዚህ እንዲልክልዎ ይፈልጋሉ? በማንኛውም ጊዜ በ/stop ማቆም ይችላሉ።",
  consentYes: "አዎ፣ ቅናሾችን ላኩልኝ",
  consentNo: "አይ፣ አመሰግናለሁ",
  consentSaved: "ተጠናቋል። ከ{cafe} ቅናሾችን እዚህ ያገኛሉ። ለማቆም /stop ይላኩ።",
  consentDeclined: "ችግር የለም፣ ቅናሾችን አልልክልዎትም።",
  stopped: "ከ{cafe} ተጨማሪ ቅናሾች አይደርሱዎትም። ሀሳብዎን ከቀየሩ /start ይላኩ።",
  ratingAsk: "{cafe}ን ስለጎበኙ እናመሰግናለን! እንዴት ነበር?",
  ratingThanks: "እናመሰግናለን! ጊዜ ካለዎት የGoogle ግምገማ {cafe}ን በጣም ይረዳል፦ {link}",
  ratingThanksNoLink: "ስለ ደረጃው እናመሰግናለን!",
  ratingLowFollowUp: "ጥሩ ባለመሆኑ ይቅርታ። ለባለቤቱ ነግሬያለሁ። ምን እንደተፈጠረ ቢነግሩኝ ያዩታል።",
  handoff: "ስለዚህ እርግጠኛ አይደለሁም፣ ስለዚህ መልዕክትዎን ለባለቤቱ አስተላልፌያለሁ። እዚህ ይመልሱልዎታል።",
  deleteDone: "ተጠናቋል። በ{cafe} ያለዎት መረጃ ተሰርዟል።",
  card: "የ{cafe} የታማኝነት ካርድዎ፦ {number}\nማህተሞች፦ {stamps} ከ{goal}\nሽልማት፦ {reward}\nማህተም ለማግኘት ይህን ቁጥር ቆጣሪው ላይ ያሳዩ።",
  bookingSent: "እናመሰግናለን {name}። ለ{party} ሰው በ{when} ያቀረቡትን የቦታ ጥያቄ ለ{cafe} ልኬያለሁ። እንዳረጋገጡ እነግርዎታለሁ።",
  bookingConfirmed: "በ{cafe} ለ{party} ሰው በ{when} ያስያዙት ቦታ ተረጋግጧል። እንገናኝ!",
  bookingDeclined: "ይቅርታ፣ {cafe} ለ{when} ቦታ መያዝ አይችልም። ሌላ ሰዓት ይመችዎታል?",
};

export function t(lang: Lang | string | null | undefined, key: MessageKey, vars: Vars = {}): string {
  const template = (lang === "am" ? am[key] : undefined) ?? en[key];
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`));
}
