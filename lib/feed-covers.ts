// 博客流卡片的**主题预设封面**（2026-10-28 用户定的）。
//
// 规则：**只看版块**（学术 / 灌水 / 生活 / 站务），不看子版块 ——
// 用户原话「博客封面主要根据板块来就行了，不要根据子版块」。
//
// 换图：直接换 public/feed/covers/ 下的同名文件即可；加版块就改这张表。
// 本文件零依赖（客户端组件也能引），不要 import lib/blog.ts（那边带 node:fs）。
export const BLOG_BOARD_COVERS: Record<string, string> = {
  academic: '/feed/covers/academic.svg',
  chat: '/feed/covers/chat.svg',
  life: '/feed/covers/life.svg',
  meta: '/feed/covers/meta.svg',
}

/** 版块 → 预设封面地址；没有就返回 null（调用方退回海报占位） */
export function blogBoardCover(board: string | undefined): string | null {
  if (!board) return null
  return BLOG_BOARD_COVERS[board] ?? null
}
