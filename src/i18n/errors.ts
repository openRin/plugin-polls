import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const ERRORS_EN = {
  "polls.invalidPayload": "Invalid poll payload",
  "polls.invalidId": "Invalid poll ID",
  "polls.notFound": "Poll not found",
  "polls.duplicateSlug": "A poll with this slug already exists",
  "polls.invalidOptionCount": "A poll must have between 2 and 8 options",
  "polls.invalidOption": "Selected option does not belong to this poll",
  "polls.singleChoiceOnly": "This poll only allows selecting a single option",
  "polls.closed": "This poll is closed and no longer accepts votes",
  "polls.expired": "This poll has expired and no longer accepts votes",
  "polls.draft": "This poll is not published yet",
  "polls.alreadyVoted": "You have already voted in this poll",
  "polls.invalidExpiresAt": "Expiration time must be a valid date/time",
  "polls.writeUnavailable": "Polls are temporarily read-only; your vote could not be recorded",
} as const;

export type PollsServerErrorKey = keyof typeof ERRORS_EN;

const ERRORS_ZH_CN = {
  "polls.invalidPayload": "投票参数无效",
  "polls.invalidId": "无效的投票 ID",
  "polls.notFound": "未找到该投票",
  "polls.duplicateSlug": "已存在相同 Slug 的投票",
  "polls.invalidOptionCount": "投票选项数量需在 2 到 8 个之间",
  "polls.invalidOption": "所选选项不属于该投票",
  "polls.singleChoiceOnly": "该投票仅允许单选",
  "polls.closed": "该投票已结束，无法继续投票",
  "polls.expired": "该投票已过期，无法继续投票",
  "polls.draft": "该投票尚未发布",
  "polls.alreadyVoted": "你已经参与过该投票",
  "polls.invalidExpiresAt": "截止时间格式无效",
  "polls.writeUnavailable": "投票服务暂时处于只读状态，未能记录本次投票",
} as const;

const ERRORS_ZH_TW = {
  "polls.invalidPayload": "投票參數無效",
  "polls.invalidId": "無效的投票 ID",
  "polls.notFound": "找不到該投票",
  "polls.duplicateSlug": "已存在相同 Slug 的投票",
  "polls.invalidOptionCount": "投票選項數量需在 2 到 8 個之間",
  "polls.invalidOption": "所選選項不屬於該投票",
  "polls.singleChoiceOnly": "該投票僅允許單選",
  "polls.closed": "該投票已結束，無法繼續投票",
  "polls.expired": "該投票已過期，無法繼續投票",
  "polls.draft": "該投票尚未發佈",
  "polls.alreadyVoted": "你已經參與過該投票",
  "polls.invalidExpiresAt": "截止時間格式無效",
  "polls.writeUnavailable": "投票服務暫時處於唯讀狀態，未能記錄本次投票",
} as const;

const ERRORS_JA = {
  "polls.invalidPayload": "投票パラメータが無効です",
  "polls.invalidId": "無効な投票 ID です",
  "polls.notFound": "投票が見つかりません",
  "polls.duplicateSlug": "同じスラッグの投票が既に存在します",
  "polls.invalidOptionCount": "選択肢は 2 個から 8 個の間で指定してください",
  "polls.invalidOption": "選択された項目はこの投票に属していません",
  "polls.singleChoiceOnly": "この投票は単一選択のみ許可されています",
  "polls.closed": "この投票は終了しているため投票できません",
  "polls.expired": "この投票は期限切れのため投票できません",
  "polls.draft": "この投票はまだ公開されていません",
  "polls.alreadyVoted": "この投票には既に投票済みです",
  "polls.invalidExpiresAt": "締切日時の形式が無効です",
  "polls.writeUnavailable": "投票機能は現在読み取り専用のため、投票を記録できませんでした",
} as const;

type _AssertZhCn = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_CN>;
type _AssertZhTw = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_TW>;
type _AssertJa = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_JA>;
export type _PollsErrorParity = [_AssertZhCn, _AssertZhTw, _AssertJa];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<PollsServerErrorKey, true> {}
}

export const POLLS_SERVER_ERRORS: Record<SupportedLocale, Record<PollsServerErrorKey, string>> = {
  en: ERRORS_EN,
  "zh-CN": ERRORS_ZH_CN,
  "zh-TW": ERRORS_ZH_TW,
  ja: ERRORS_JA,
};

let registered = false;

export function registerPollsServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", ERRORS_EN);
  registerServerErrors("zh-CN", ERRORS_ZH_CN);
  registerServerErrors("zh-TW", ERRORS_ZH_TW);
  registerServerErrors("ja", ERRORS_JA);
}
