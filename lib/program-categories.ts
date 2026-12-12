// 小程序的分类表（2026-09-24 用户点的那件：给小程序加系列/分类）。
//
// 一级、扁平 —— 跟问答那边最后定下来的口径一致：**判据一句话能说清、
// 一个小程序只有一个家**，拿不准的落「其他」。宁可少，不要让人选的时候犹豫。
//
// 为什么单独一个文件：lib/programs.ts 读文件用 node:fs 那一套，
// **客户端组件 import 它的值**会把 fs 一起打进浏览器包。纯数据放这儿，
// 服务端（校验、过滤）和界面（选择器、筛选键）念的都是这一份。
//
// ★ 改名字只动 label；**键别动** —— 小程序里存的是键，改了老的会掉进「其他」。

export interface ProgramCategory {
  key: string
  label: string
}

export const PROGRAM_CATEGORIES: ProgramCategory[] = [
  // ★ 2026-09-25 用户点的：游戏这一类**拆细** —— 站里做的大多是小游戏，
  //   一个「游戏」装不下（休闲/galgame/RPG/抽象 各有各的人找）
  // 随时能点开玩两下的：消消乐、反应力、躲避这类
  { key: 'casual', label: '休闲' },
  // 视觉小说 / 恋爱养成那一类
  { key: 'gal', label: 'galgame' },
  // 有数值、有成长、有战斗的
  { key: 'rpg', label: 'RPG' },
  // 整活、玩梗、荒诞向的（「抽象」在这儿是夸它）
  { key: 'meme', label: '抽象' },
  // 拿来用的：计算器、计时器、课表、查询这类
  { key: 'tool', label: '工具' },
  // 跟功课有关：背单词、公式表、刷题
  { key: 'study', label: '学习' },
  { key: 'other', label: '其他' },
]

/** 没选、或者认不出的，一律归这条（老小程序没有分类字段也走它） */
export const PROGRAM_DEFAULT_CATEGORY = 'other'

export function isProgramCategory(v: unknown): v is string {
  return typeof v === 'string' && PROGRAM_CATEGORIES.some((c) => c.key === v)
}

/**
 * 把任意值收敛成表里的键。
 *
 * 两处要用：显示、以及**筛选**。筛选尤其不能省 —— 老数据里可能有已经不在表里的键
 * （比如 2026-09-25 拆掉的 `game`），不收敛的话那些小程序在每个分类下都筛不出来，
 * 只有「全部」看得见，像是丢了。
 */
export function normalizeProgramCategory(key: string | undefined): string {
  return isProgramCategory(key) ? key : PROGRAM_DEFAULT_CATEGORY
}

export function programCategoryLabel(key: string | undefined): string {
  return PROGRAM_CATEGORIES.find((c) => c.key === normalizeProgramCategory(key))!.label
}
