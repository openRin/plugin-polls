import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadPollsAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).pollsAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).pollsAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).pollsAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).pollsAdmin;
  }
}
