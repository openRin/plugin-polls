import type { SupportedLocale } from "@openrin/contracts/lite";
import { type AssertExactFlatKeys, registerTranslations } from "@openrin/i18n";

const PUBLIC_NAV_EN = {
  nav: {
    polls: "Polls",
  },
} as const;

const PUBLIC_NAV_ZH_CN = {
  nav: {
    polls: "投票",
  },
} as const;

const PUBLIC_NAV_ZH_TW = {
  nav: {
    polls: "投票",
  },
} as const;

const PUBLIC_NAV_JA = {
  nav: {
    polls: "投票",
  },
} as const;

const COPY_EN = {
  title: "Polls",
  subtitle: "Community polls and reader opinions",
  totalVotes: "{count} votes",
  singleChoice: "Single choice",
  multiChoice: "Multiple choice",
  active: "Active",
  closed: "Closed",
  endsAt: "Ends {date}",
  endedAt: "Ended {date}",
  voteButton: "Vote",
  voting: "Submitting...",
  voted: "Voted",
  selectHint: "Please select at least one option.",
  voteError: "Unable to submit your vote. Please try again.",
  alreadyVotedError: "You have already voted in this poll.",
  pollClosedError: "This poll is closed.",
  emptyTitle: "No polls yet",
  emptyDesc: "Published polls will appear here once created.",
  prevPage: "Previous",
  nextPage: "Next",
  pageInfo: "Page {page} / {totalPages}",
  relatedEntry: "Related post",
} as const;

const COPY_ZH_CN = {
  title: "投票",
  subtitle: "读者互动与社区投票归档",
  totalVotes: "{count} 票",
  singleChoice: "单选",
  multiChoice: "多选",
  active: "进行中",
  closed: "已结束",
  endsAt: "截止 {date}",
  endedAt: "已于 {date} 结束",
  voteButton: "投票",
  voting: "提交中...",
  voted: "已投票",
  selectHint: "请至少选择一个选项。",
  voteError: "提交失败，请稍后重试。",
  alreadyVotedError: "你已经参与过该投票。",
  pollClosedError: "该投票已结束。",
  emptyTitle: "暂无投票",
  emptyDesc: "发布新的互动投票后将展示在这里。",
  prevPage: "上一页",
  nextPage: "下一页",
  pageInfo: "第 {page} / {totalPages} 页",
  relatedEntry: "相关文章",
} as const;

const COPY_ZH_TW = {
  title: "投票",
  subtitle: "讀者互動與社群投票封存",
  totalVotes: "{count} 票",
  singleChoice: "單選",
  multiChoice: "多選",
  active: "進行中",
  closed: "已結束",
  endsAt: "截止 {date}",
  endedAt: "已於 {date} 結束",
  voteButton: "投票",
  voting: "送出中...",
  voted: "已投票",
  selectHint: "請至少選擇一個選項。",
  voteError: "送出失敗，請稍後再試。",
  alreadyVotedError: "你已經參與過該投票。",
  pollClosedError: "該投票已結束。",
  emptyTitle: "尚無投票",
  emptyDesc: "發佈新的互動投票後將顯示於此。",
  prevPage: "上一頁",
  nextPage: "下一頁",
  pageInfo: "第 {page} / {totalPages} 頁",
  relatedEntry: "相關文章",
} as const;

const COPY_JA = {
  title: "アンケート投票",
  subtitle: "読者アンケートと投票アーカイブ",
  totalVotes: "{count} 票",
  singleChoice: "単一選択",
  multiChoice: "複数選択",
  active: "受付中",
  closed: "終了",
  endsAt: "締切 {date}",
  endedAt: "{date} 終了",
  voteButton: "投票する",
  voting: "送信中...",
  voted: "投票済み",
  selectHint: "少なくとも 1 つの選択肢を選んでください。",
  voteError: "送信に失敗しました。もう一度お試しください。",
  alreadyVotedError: "この投票には既に投票済みです。",
  pollClosedError: "この投票は終了しています。",
  emptyTitle: "まだ投票がありません",
  emptyDesc: "公開されたアンケート投票がここに表示されます。",
  prevPage: "前へ",
  nextPage: "次へ",
  pageInfo: "{page} / {totalPages} ページ",
  relatedEntry: "関連記事",
} as const;

type _ExactCopyZhCN = AssertExactFlatKeys<typeof COPY_EN, typeof COPY_ZH_CN>;
type _ExactCopyZhTw = AssertExactFlatKeys<typeof COPY_EN, typeof COPY_ZH_TW>;
type _ExactCopyJa = AssertExactFlatKeys<typeof COPY_EN, typeof COPY_JA>;
export type _PollsPublicCopyParity = [_ExactCopyZhCN, _ExactCopyZhTw, _ExactCopyJa];

export type PollsPublicCopy = Record<keyof typeof COPY_EN, string>;

const COPY_BY_LOCALE: Readonly<Record<SupportedLocale, PollsPublicCopy>> = {
  en: COPY_EN,
  "zh-CN": COPY_ZH_CN,
  "zh-TW": COPY_ZH_TW,
  ja: COPY_JA,
};

let registered = false;

export function registerPollsPublicI18n(): void {
  if (registered) return;
  registered = true;
  registerTranslations("en", PUBLIC_NAV_EN);
  registerTranslations("zh-CN", PUBLIC_NAV_ZH_CN);
  registerTranslations("zh-TW", PUBLIC_NAV_ZH_TW);
  registerTranslations("ja", PUBLIC_NAV_JA);
}

export function getPollsCopy(locale: string): PollsPublicCopy {
  if (locale in COPY_BY_LOCALE) {
    return COPY_BY_LOCALE[locale as SupportedLocale];
  }
  return COPY_ZH_CN;
}

export function getPollsNavLabel(locale: string): string {
  switch (locale) {
    case "en":
      return PUBLIC_NAV_EN.nav.polls;
    case "zh-TW":
      return PUBLIC_NAV_ZH_TW.nav.polls;
    case "ja":
      return PUBLIC_NAV_JA.nav.polls;
    default:
      return PUBLIC_NAV_ZH_CN.nav.polls;
  }
}
