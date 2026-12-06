import { loadMembers } from './communities'
import {
  createContent,
  hideContent,
  listContentView,
  loadContent,
  projectContent,
  updateContent,
} from './content'
import {
  clearPluginStore,
  getPluginValue,
  pluginStoreUsage,
  removePluginValue,
  setPluginValue,
} from './plugin-store'
import { isSiteAdmin, loadUsers } from './users'
import type {
  ContentVisibility,
  Membership,
  Permission,
  PluginInstall,
  PluginManifest,
  Space,
  User,
} from './types'

/**
 * Whitelisted host API for a community plugin. The iframe cannot call any of this
 * directly: the host component forwards one allowlisted method at a time, after checking
 * the iframe's window identity and the plugin's declared permissions. Every data access
 * is resolved from the URL + install, never from values the plugin supplies.
 */

export class PluginCallError extends Error {
  readonly status: number

  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

export interface PluginCallContext {
  space: Space
  viewer: User
  /** Null inside a `kind: 'home'` space (homes have no membership table). */
  membership: Membership | null
  manifest: PluginManifest
  install: PluginInstall
  method: string
  params: Record<string, unknown>
}

function forbidden(message: string): never {
  throw new PluginCallError(message, 403)
}

function requirePermission(context: PluginCallContext, permission: Permission): void {
  if (!context.manifest.permissions.includes(permission)) {
    forbidden(`这个插件没有 ${permission} 权限`)
  }
}

function stringParam(params: Record<string, unknown>, key: string, max: number): string {
  const value = params[key]
  if (typeof value !== 'string' || value === '') throw new PluginCallError('参数不对')
  if ([...value].length > max) throw new PluginCallError('参数太长')
  return value
}

function optionalString(
  params: Record<string, unknown>,
  key: string,
  max: number,
): string | undefined {
  const value = params[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new PluginCallError('参数不对')
  if ([...value].length > max) throw new PluginCallError('参数太长')
  return value
}

function optionalNumber(params: Record<string, unknown>, key: string): number | undefined {
  const value = params[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new PluginCallError('参数不对')
  return value
}

function clampLimit(value: number | undefined): number {
  if (value === undefined) return 30
  return Math.max(1, Math.min(50, Math.floor(value)))
}

function visibilityParam(value: unknown): ContentVisibility {
  if (value === 'author' || value === 'members' || value === 'public') return value
  if (value === undefined) return 'members'
  throw new PluginCallError('可见性参数不对')
}

function errorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : ''
  if (code === 'empty_content') return '内容不能为空'
  if (code === 'content_too_long') return '内容太长'
  if (code === 'empty_title') return '标题不能为空'
  if (code === 'title_too_long') return '标题太长'
  if (code === 'too_many_media') return '图片太多'
  if (code === 'anonymous_not_supported') return '这一份不支持匿名'
  if (code === 'invalid_visibility') return '可见性参数不对'
  if (code === 'forbidden') return '没有权限'
  return '操作失败'
}

function requireSpaceWriter(context: PluginCallContext): void {
  if (context.space.kind === 'home' && context.space.ownerUsername !== context.viewer.username) {
    forbidden('只有家的主人可以写入数据')
  }
  if (context.space.kind === 'explore' && !isSiteAdmin(context.viewer)) {
    forbidden('只有站点管理员可以写入探索页数据')
  }
}

export async function runPluginCall(context: PluginCallContext): Promise<unknown> {
  const { params, manifest } = context

  switch (context.method) {
    case 'space.get':
      return {
        id: context.space.id,
        slug: context.space.slug,
        name: context.space.name,
        intro: context.space.intro,
        kind: context.space.kind,
        theme: context.space.theme,
      }

    case 'me.get':
      return {
        username: context.viewer.username,
        displayName: context.viewer.displayName,
        avatarColor: context.viewer.avatarColor,
        avatarImage: context.viewer.avatarImage ?? null,
        role:
          context.membership?.role ??
          (context.space.kind === 'home' && context.space.ownerUsername === context.viewer.username
            ? 'owner'
            : context.space.kind === 'explore' && isSiteAdmin(context.viewer)
              ? 'admin'
              : 'visitor'),
      }

    case 'config.get':
      return context.install.config

    case 'members.list': {
      requirePermission(context, 'members.read')
      if (context.space.kind === 'home') {
        const users = await loadUsers()
        const owner = users.find((u) => u.username === context.space.ownerUsername)
        return {
          members: owner
            ? [
                {
                  username: owner.username,
                  displayName: owner.displayName,
                  avatarColor: owner.avatarColor,
                  avatarImage: owner.avatarImage ?? null,
                  role: 'owner',
                },
              ]
            : [],
        }
      }
      const members = await loadMembers(context.space.id)
      const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
      return {
        members: members.slice(0, 500).map((member) => {
          const user = users.get(member.username)
          return {
            username: member.username,
            displayName: user?.displayName ?? member.username,
            avatarColor: user?.avatarColor ?? '#64748b',
            avatarImage: user?.avatarImage ?? null,
            role: member.role,
          }
        }),
      }
    }

    case 'store.get': {
      const key = stringParam(params, 'key', 64)
      try {
        return await getPluginValue(context.space.id, manifest.id, key)
      } catch (error) {
        if ((error as Error).message === 'invalid_key') throw new PluginCallError('参数不对')
        throw error
      }
    }

    case 'store.set': {
      requireSpaceWriter(context)
      const key = stringParam(params, 'key', 64)
      const value = params.value
      if (typeof value !== 'string') throw new PluginCallError('参数不对')
      try {
        return await setPluginValue({ spaceId: context.space.id, pluginId: manifest.id, key, value })
      } catch (error) {
        const code = (error as Error).message
        if (code === 'invalid_key') throw new PluginCallError('参数不对')
        if (code === 'store_quota') throw new PluginCallError('存储空间满了', 507)
        if (code === 'value_too_large') throw new PluginCallError('单个值太大', 413)
        throw new PluginCallError('存储失败')
      }
    }

    case 'store.remove': {
      requireSpaceWriter(context)
      const key = stringParam(params, 'key', 64)
      try {
        return await removePluginValue(context.space.id, manifest.id, key)
      } catch (error) {
        if ((error as Error).message === 'invalid_key') throw new PluginCallError('参数不对')
        throw error
      }
    }

    case 'store.clear':
      requireSpaceWriter(context)
      return clearPluginStore(context.space.id, manifest.id)

    case 'store.usage':
      return pluginStoreUsage(context.space.id, manifest.id)

    case 'content.list': {
      requirePermission(context, 'content.read')
      const before = optionalNumber(params, 'before')
      const parentId =
        params.parentId === null
          ? null
          : typeof params.parentId === 'string'
            ? params.parentId
            : undefined
      const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
      const items = await listContentView({
        community: context.space,
        pluginId: manifest.id,
        viewer: context.viewer,
        membership: context.membership,
        users,
        limit: clampLimit(optionalNumber(params, 'limit')),
        ...(before !== undefined ? { before } : {}),
        ...(parentId !== undefined ? { parentId } : {}),
        excludeHidden: true,
      })
      return { items }
    }

    case 'content.create': {
      requirePermission(context, 'content.write')
      requireSpaceWriter(context)
      const body = params.body
      if (typeof body !== 'string') throw new PluginCallError('参数不对')
      const title = optionalString(params, 'title', 120)
      const anonymous = params.anonymous === true
      try {
        const item = await createContent({
          community: context.space,
          plugin: manifest,
          author: context.viewer,
          body,
          media: [],
          anonymous,
          visibility: visibilityParam(params.visibility),
          ...(title !== undefined ? { title } : {}),
        })
        const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
        return await projectContent(item, context.viewer, context.space, context.membership, users)
      } catch (error) {
        throw new PluginCallError(errorMessage(error))
      }
    }

    case 'content.update': {
      requirePermission(context, 'content.write')
      requireSpaceWriter(context)
      const contentId = stringParam(params, 'id', 64)
      const item = (await loadContent(context.space.id, manifest.id)).find(
        (entry) => entry.id === contentId,
      )
      if (!item) throw new PluginCallError('找不到这条内容', 404)
      const body = typeof params.body === 'string' ? params.body : item.body
      const title = optionalString(params, 'title', 120)
      try {
        const updated = await updateContent({
          community: context.space,
          item,
          actor: context.viewer,
          body,
          plugin: manifest,
          ...(title !== undefined ? { title } : {}),
        })
        const users = new Map((await loadUsers()).map((user) => [user.username, user] as const))
        return await projectContent(updated, context.viewer, context.space, context.membership, users)
      } catch (error) {
        throw new PluginCallError(errorMessage(error))
      }
    }

    case 'content.delete': {
      requirePermission(context, 'content.write')
      requireSpaceWriter(context)
      const contentId = stringParam(params, 'id', 64)
      const item = (await loadContent(context.space.id, manifest.id)).find(
        (entry) => entry.id === contentId,
      )
      if (!item) throw new PluginCallError('找不到这条内容', 404)
      try {
        await hideContent({
          community: context.space,
          item,
          actor: context.viewer,
          membership: context.membership,
        })
      } catch (error) {
        throw new PluginCallError(errorMessage(error))
      }
      return { ok: true }
    }

    default:
      throw new PluginCallError('不认识这个接口', 404)
  }
}
