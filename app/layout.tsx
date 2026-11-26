import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = { title: 'HiComu', description: 'say Hi to the Community yourself.' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
