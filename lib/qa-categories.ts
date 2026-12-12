// 问答区的分类表（2026-09-24 用户点的那件：帖子多了要能按文件夹看）。
//
// ★ 曾经做过一版「版块 → 子版」两级（照用户给的参考图），**当天就砍成了一级** ——
//   子版那层重合得太厉害，发帖的人会在两个格子之间犹豫：
//     「作业与答案」vs「题目讨论」、 「树洞·心情」vs「树洞·自己」、
//     「暗恋心事」vs「树洞·心情」、「玩点什么」vs「闲聊」……
//   现在的判据是**一句话能说清、一条帖子只有一个家**（见每条的注释），
//   拿不准的一律落「其他」—— 宁少勿多。
//
// 为什么单独一个文件：lib/qa.ts 那边 import 了 node:fs（配图存储），
// **客户端组件 import 它的值**会把 fs 一起打进浏览器包。纯数据的东西放这儿，
// 服务端（校验、过滤）和界面（选择器、筛选键）念的都是这一份，改一处就够。
//
// ★ 改名字只动 label；**键别动** —— 帖子存的是键，改了老帖子会掉进「其他」。

export interface QACategory {
  key: string
  label: string
}

export const QA_CATEGORIES: QACategory[] = [
  // 要某份卷子/作业的答案（站里最多的一类：化学卷、数学周末练、英语四川卷…）
  { key: 'homework', label: '作业答案' },
  // 问「怎么学」：方法、效率、成绩，以及题目该怎么讲
  { key: 'study', label: '学习求助' },
  // 工具/软件/动手做：存图片、剪视频、写代码、找创作灵感 ← 2026-09-25 从「学习求助」里分出来
  { key: 'tech', label: '技术求助' },
  // 关于**某个人**：喜欢、暗恋、吵架、关系
  { key: 'love', label: '情感' },
  // 关于**我自己**：情绪、想说说，不一定要办法
  { key: 'mood', label: '树洞' },
  // 歌、专辑、歌词、术曲 ← 从「吃喝玩乐」里分出来
  { key: 'music', label: '音乐' },
  // 吃的喝的 ← 同上
  { key: 'food', label: '吃喝' },
  // 二选一、冷笑话、整活、抽象 ← 同上
  { key: 'meme', label: '玩梗' },
  // 关于这个站：建议、更新、功能 ← 从「其他」里分出来
  { key: 'meta', label: '站务' },
  // 上面都不像的随便聊 ← 从「其他」里分出来
  { key: 'chat', label: '闲聊' },
  // 兜底：拿不准就选它
  { key: 'other', label: '其他' },
]

/** 没选、或者认不出的，一律归这条（老数据没有分类字段也走它） */
export const QA_DEFAULT_CATEGORY = 'other'

export function isQACategory(v: unknown): v is string {
  return typeof v === 'string' && QA_CATEGORIES.some((c) => c.key === v)
}

/**
 * 把任意值收敛成表里的键。
 *
 * 显示与**筛选**都要用。筛选尤其不能省：老帖子里可能有已经不在表里的键
 * （2026-09-25 这次就把「答案/吃喝玩乐/其他」那几个换掉了），
 * 不收敛的话那些帖子在每个分类下都筛不出来、只有「全部」看得见，像是丢了。
 */
export function normalizeQACategory(key: string | undefined): string {
  return isQACategory(key) ? key : QA_DEFAULT_CATEGORY
}

export function qaCategoryLabel(key: string | undefined): string {
  return QA_CATEGORIES.find((c) => c.key === normalizeQACategory(key))!.label
}
