import { registerTranslations } from "@openrin/i18n";

const PUBLIC_EN = {
  nav: {
    polls: "Polls",
  },
  polls: {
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
  },
} as const;

const PUBLIC_ZH_CN = {
  nav: {
    polls: "投票",
  },
  polls: {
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
  },
} as const;

const PUBLIC_ZH_TW = {
  nav: {
    polls: "投票",
  },
  polls: {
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
  },
} as const;

const PUBLIC_JA = {
  nav: {
    polls: "投票",
  },
  polls: {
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
  },
} as const;

let registered = false;

export function registerPollsPublicI18n(): void {
  if (registered) return;
  registered = true;
  registerTranslations("en", PUBLIC_EN);
  registerTranslations("zh-CN", PUBLIC_ZH_CN);
  registerTranslations("zh-TW", PUBLIC_ZH_TW);
  registerTranslations("ja", PUBLIC_JA);
}

export function getPollsCopy(locale: string) {
  switch (locale) {
    case "en":
      return PUBLIC_EN.polls;
    case "zh-TW":
      return PUBLIC_ZH_TW.polls;
    case "ja":
      return PUBLIC_JA.polls;
    default:
      return PUBLIC_ZH_CN.polls;
  }
}

export function getPollsNavLabel(locale: string): string {
  switch (locale) {
    case "en":
      return PUBLIC_EN.nav.polls;
    case "zh-TW":
      return PUBLIC_ZH_TW.nav.polls;
    case "ja":
      return PUBLIC_JA.nav.polls;
    default:
      return PUBLIC_ZH_CN.nav.polls;
  }
}
