// 博客的分类表（2026-09-24 用户点的：照他给的那张参考图抄，两级）。
//
// 与问答那边**故意不同**：问答一开始也做了两级，但子版之间重合太厉害，当天砍成一级；
// 博客这份是用户点名要照抄的，而且博客里「学术/灌水/生活/站务」四大块分得开，
// 就先按两级做。哪天子版也嫌糊，照问答那样砍掉即可（改这张表 + 界面上少一排键）。
//
// 为什么单独一个文件：lib/blog.ts 读文件用的是 node:fs 那一套，
// **客户端组件 import 它的值**会把 fs 一起打进浏览器包。纯数据的东西放这儿，
// 服务端（校验、过滤）和界面（选择器、筛选键）念的都是这一份。
//
// ★ 改名字只动 label；**键别动** —— 文章存的是键，改了老文章会掉进「未分类」。

export interface BlogTopic {
  key: string
  label: string
}

export interface BlogBoard {
  key: string
  label: string
  topics: BlogTopic[]
}

export const BLOG_BOARDS: BlogBoard[] = [
  {
    key: 'academic',
    label: '学术版',
    topics: [
      { key: 'psy', label: '心理学&哲学&社科' },
      { key: 'math', label: '数学&自然科学' },
      { key: 'lit', label: '文学&艺术' },
      // 2026-09-25 用户点的「给文章加一个小说」—— 放学术版里挨着文学&艺术
      // （想挪到别的版块就是改这一行；键别动，动了他写的小说会掉进「未分类」）
      { key: 'fiction', label: '小说' },
      { key: 'general', label: '综合探讨' },
      { key: 'cs', label: '计算机&工程与工业' },
    ],
  },
  {
    key: 'chat',
    label: '灌水区',
    topics: [
      { key: 'dump', label: '垃圾场' },
      { key: 'reply', label: '评论互动' },
      { key: 'power', label: '发电' },
      { key: 'splash', label: '洒水' },
    ],
  },
  {
    key: 'life',
    label: '生活版',
    topics: [
      { key: 'essay', label: '杂谈&随笔' },
      { key: 'game', label: '游戏&娱乐' },
      { key: 'tools', label: '经验&工具分享' },
      { key: 'story', label: '见闻&趣事' },
    ],
  },
  {
    key: 'meta',
    label: '站务版',
    topics: [
      { key: 'feedback', label: '反馈&申请' },
      { key: 'howto', label: '教程&帮助' },
      { key: 'changelog', label: '更新日志' },
      { key: 'notice', label: '通知&公告' },
    ],
  },
]

/** 没选、或者认不出的，一律归这条（老文章没有分类字段也走它） */
export const BLOG_DEFAULT_CATEGORY = 'essay'

export function isBlogCategory(v: unknown): v is string {
  return typeof v === 'string' && BLOG_BOARDS.some((b) => b.topics.some((t) => t.key === v))
}

export function isBlogBoard(v: unknown): v is string {
  return typeof v === 'string' && BLOG_BOARDS.some((b) => b.key === v)
}

export function blogTopicsOfBoard(boardKey: string): string[] {
  return BLOG_BOARDS.find((b) => b.key === boardKey)?.topics.map((t) => t.key) ?? []
}

/** 这个子版属于哪个版块（界面上要反查着展开） */
export function blogBoardOfTopic(topicKey: string | undefined): string | undefined {
  return BLOG_BOARDS.find((b) => b.topics.some((t) => t.key === topicKey))?.key
}

export function blogCategoryLabel(topicKey: string | undefined): string {
  for (const b of BLOG_BOARDS) {
    const t = b.topics.find((x) => x.key === topicKey)
    if (t) return t.label
  }
  return '未分类'
}

/** 「生活版 · 杂谈&随笔」这种两级写法（详情页用） */
export function blogCategoryPath(topicKey: string | undefined): string {
  for (const b of BLOG_BOARDS) {
    const t = b.topics.find((x) => x.key === topicKey)
    if (t) return `${b.label} · ${t.label}`
  }
  return '未分类'
}
