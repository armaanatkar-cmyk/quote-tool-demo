'use client'

import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { Input as InputPrimitive } from '@base-ui/react/input'
import { Avatar as AvatarPrimitive } from '@base-ui/react/avatar'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { ScrollArea as ScrollAreaPrimitive } from '@base-ui/react/scroll-area'
import { Separator as SeparatorPrimitive } from '@base-ui/react/separator'
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip'
import { cva, type VariantProps } from 'class-variance-authority'
import { format, formatDistanceToNow, isToday, isYesterday } from 'date-fns'
import {
  ArchiveIcon,
  ArrowDownUpIcon,
  BotIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  InboxIcon,
  MenuIcon,
  SearchIcon,
  StarIcon,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import * as ResizablePrimitive from 'react-resizable-panels'
import { cn } from '@/ui/utils'

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent text-sm font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-[#1d5278]',
        outline: 'border-[#d5dee6] bg-white text-[#13243a] hover:border-[#143957] hover:bg-[#f4f8fb]',
        ghost: 'text-[#13243a] hover:bg-[#e7eef4] hover:text-[#143957]',
      },
      size: {
        default: 'h-8 gap-1.5 px-2.5',
        sm: 'h-7 gap-1 px-2.5 text-[0.8rem]',
        icon: 'size-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
}

function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

function InputGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        'flex h-8 w-full min-w-0 items-center rounded-lg border border-input bg-background has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50',
        className,
      )}
      {...props}
    />
  )
}

function InputGroupAddon({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex items-center pl-2 text-muted-foreground', className)} {...props} />
}

function InputGroupInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <Input
      data-slot="input-group-control"
      className={cn('flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0', className)}
      {...props}
    />
  )
}

function Avatar({ className, ...props }: AvatarPrimitive.Root.Props) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        'relative flex size-8 shrink-0 rounded-full select-none after:absolute after:inset-0 after:rounded-full after:border after:border-border',
        className,
      )}
      {...props}
    />
  )
}

function AvatarFallback({ className, ...props }: AvatarPrimitive.Fallback.Props) {
  return (
    <AvatarPrimitive.Fallback
      className={cn('flex size-full items-center justify-center rounded-full bg-[#d7e6f2] text-xs font-semibold text-[#143957]', className)}
      {...props}
    />
  )
}

function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium',
        className,
      )}
      {...props}
    />
  )
}

function DropdownMenu({ ...props }: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuTrigger({ ...props }: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

function DropdownMenuContent({
  align = 'start',
  side = 'bottom',
  sideOffset = 4,
  className,
  ...props
}: MenuPrimitive.Popup.Props & Pick<MenuPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset'>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="isolate z-50" align={align} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          className={cn(
            'z-50 min-w-36 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none',
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuItem({ className, ...props }: MenuPrimitive.Item.Props) {
  return (
    <MenuPrimitive.Item
      className={cn(
        'flex cursor-default items-center rounded-md px-2 py-1.5 text-sm outline-none select-none hover:bg-[#e7eef4] hover:text-[#143957] focus:bg-[#e7eef4] focus:text-[#143957] data-disabled:pointer-events-none data-disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

function ScrollArea({ className, children, ...props }: ScrollAreaPrimitive.Root.Props) {
  return (
    <ScrollAreaPrimitive.Root className={cn('relative', className)} {...props}>
      <ScrollAreaPrimitive.Viewport className="size-full rounded-[inherit] outline-none">{children}</ScrollAreaPrimitive.Viewport>
      <ScrollAreaPrimitive.Scrollbar orientation="vertical" className="flex w-2.5 touch-none p-px">
        <ScrollAreaPrimitive.Thumb className="relative flex-1 rounded-full bg-border" />
      </ScrollAreaPrimitive.Scrollbar>
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  )
}

function Separator({ className, orientation = 'horizontal', ...props }: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      orientation={orientation}
      className={cn(
        'shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px',
        className,
      )}
      {...props}
    />
  )
}

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root {...props} />
}

function SheetContent({
  className,
  children,
  side = 'left',
  ...props
}: SheetPrimitive.Popup.Props & { side?: 'left' | 'right' }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/10" />
      <SheetPrimitive.Popup
        data-side={side}
        className={cn(
          'fixed inset-y-0 z-50 flex w-72 flex-col bg-popover text-popover-foreground shadow-lg',
          side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
          className,
        )}
        {...props}
      >
        {children}
      </SheetPrimitive.Popup>
    </SheetPrimitive.Portal>
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return <SheetPrimitive.Title className={cn('text-base font-medium', className)} {...props} />
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return <SheetPrimitive.Description className={cn('sr-only', className)} {...props} />
}

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root className={cn('flex flex-col gap-2', className)} {...props} />
}

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return <TabsPrimitive.List className={cn('inline-flex h-8 items-center rounded-lg bg-[#e7dfd2] p-[3px] text-[#5c6b78]', className)} {...props} />
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        'inquiry-tab inline-flex h-full items-center justify-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-[#5c6b78] outline-none transition-colors hover:text-[#143957] focus-visible:ring-3 focus-visible:ring-ring/50 data-active:bg-white data-active:text-[#143957] data-active:shadow-sm',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel className={cn('flex min-h-0 flex-1 flex-col outline-none', className)} {...props} />
}

function Tooltip({ ...props }: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root {...props} />
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger {...props} />
}

function TooltipContent({
  className,
  side = 'top',
  sideOffset = 4,
  children,
  ...props
}: TooltipPrimitive.Popup.Props & Pick<TooltipPrimitive.Positioner.Props, 'side' | 'sideOffset'>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner side={side} sideOffset={sideOffset} className="isolate z-50">
        <TooltipPrimitive.Popup className={cn('z-50 rounded-md bg-foreground px-2.5 py-1 text-xs text-background', className)} {...props}>
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export type InquirySource = 'gmail' | 'intake' | 'whatsapp'
export type EmailLabel = InquirySource
export type EmailStatus = 'inbox' | 'archive'
export type MailFilterTab = 'all' | 'unread'
export type MailNavType = 'status' | 'label'
export type MailSort = 'newest' | 'oldest'

export type ThreadMessage = {
  id: string
  from: string
  fromEmail: string
  body: string
  date: Date
  isFromMe?: boolean
}

export type ChatTurn = {
  role: 'bot' | 'them'
  text: string
}

export type Email = {
  id: string
  from: string
  fromEmail: string
  subject: string
  preview: string
  body: string
  stage?: string
  chat?: ChatTurn[]
  date: Date
  isRead: boolean
  isStarred: boolean
  labels: EmailLabel[]
  status: EmailStatus
  thread: { messages: ThreadMessage[] }
}

export type InquiryUpdate = {
  id: string
  isRead?: boolean
  isStarred?: boolean
  status?: EmailStatus
}

export const MAIL_STATUS_NAV_ITEMS: { id: EmailStatus; label: string }[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'archive', label: 'Archive' },
]

export const MAIL_LABEL_NAV_ITEMS: { id: EmailLabel; label: string }[] = [
  { id: 'gmail', label: 'Gmail' },
  { id: 'intake', label: 'Intake' },
  { id: 'whatsapp', label: 'WhatsApp' },
]

export const MAIL_LABEL_STYLES: { id: EmailLabel; label: string; color: string; badge: string }[] = [
  { id: 'gmail', label: 'Gmail', color: 'bg-sky-600', badge: 'border-sky-200 bg-sky-50 text-sky-950' },
  { id: 'intake', label: 'Intake', color: 'bg-amber-500', badge: 'border-amber-200 bg-amber-50 text-amber-950' },
  { id: 'whatsapp', label: 'WhatsApp', color: 'bg-emerald-600', badge: 'border-emerald-200 bg-emerald-50 text-emerald-950' },
]

export const getInitialsFromName = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

export const formatMailDate = (date: Date) => {
  const diffMs = Date.now() - date.getTime()
  if (diffMs < 60_000) return 'Just now'
  if (isToday(date)) return formatDistanceToNow(date, { addSuffix: true }).replace(/^about /, '')
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'MMM d')
}

const sourceStyle = (id: EmailLabel) => MAIL_LABEL_STYLES.find((item) => item.id === id)

const SourceMarks = ({ labels, named = false }: { labels: EmailLabel[]; named?: boolean }) => {
  if (!labels.length) return null
  return (
    <span className="flex shrink-0 items-center gap-1">
      {labels.map((label) => {
        const style = sourceStyle(label)
        if (!named) return <span key={label} className={cn('size-1.5 rounded-full', style?.color)} title={style?.label} />
        return (
          <Badge key={label} className={style?.badge}>
            <span className={cn('size-1.5 rounded-full', style?.color)} />
            {style?.label}
          </Badge>
        )
      })}
    </span>
  )
}

const ChatTranscript = ({ turns }: { turns: ChatTurn[] }) => (
  <div className="flex flex-col gap-3 bg-[#fefcf8] px-4 py-5">
    <div className="mb-1 flex items-center gap-2 px-1">
      <span className="flex size-8 items-center justify-center rounded-full bg-[#f2eee7] text-[#8f4700]">
        <BotIcon className="size-4" />
      </span>
      <div>
        <p className="text-sm font-semibold text-[#171717]">DemoShop Quote Request</p>
        <p className="text-xs text-[#6b7280]">Conversation</p>
      </div>
    </div>
    {turns.map((turn, index) => {
      const mine = turn.role === 'them'
      return (
        <div key={`${turn.role}-${index}`} className={cn('flex items-end gap-2', mine ? 'justify-end' : 'justify-start')}>
          {!mine && (
            <span className="mb-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f2eee7] text-[#8f4700]">
              <BotIcon className="size-3.5" />
            </span>
          )}
          <div
            className={cn(
              'max-w-[min(36rem,82%)] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap shadow-sm',
              mine
                ? 'rounded-2xl rounded-tr-none bg-[#8f4700] text-white'
                : 'rounded-2xl rounded-tl-none border border-[#e0deda] bg-[#f2eee7] text-[#171717]',
            )}
          >
            {turn.text}
          </div>
        </div>
      )
    })}
  </div>
)

const ThreadMessageView = ({ message }: { message: ThreadMessage }) => (
  <div className="rounded-lg border border-[#eadfce] bg-[#fbf6ee] p-4 shadow-[0_1px_0_rgba(20,57,87,0.04)]">
    <div className="mb-3 flex items-start gap-3">
      <Avatar className="size-9">
        <AvatarFallback>{getInitialsFromName(message.from)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold">{message.from}</span>
          <span className="text-muted-foreground shrink-0 text-xs">{formatMailDate(message.date)}</span>
        </div>
        <div className="text-muted-foreground truncate text-xs">{message.fromEmail}</div>
      </div>
    </div>
    <div className="text-sm whitespace-pre-wrap text-foreground/80">{message.body}</div>
  </div>
)

const InquiryDetail = ({
  email,
  onToggleStar,
  onToggleArchive,
}: {
  email: Email | null
  onToggleStar: (id: string) => void
  onToggleArchive: (id: string) => void
}) => {
  const [earlierOpen, setEarlierOpen] = useState(false)
  if (!email) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
        <p className="text-foreground text-sm font-medium">No inquiry selected</p>
        <p className="text-xs">Choose a request from the list to read it here.</p>
      </div>
    )
  }
  const earlier = email.thread.messages.slice(0, -1)
  const latest = email.thread.messages[email.thread.messages.length - 1]
  const archived = email.status === 'archive'
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 p-2">
        <Tooltip>
          <TooltipTrigger
            render={<Button variant="ghost" size="icon" title={archived ? 'Move back to inbox' : 'Archive'} />}
            onClick={() => onToggleArchive(email.id)}
          >
            {archived ? <InboxIcon /> : <ArchiveIcon />}
            <span className="sr-only">{archived ? 'Move back to inbox' : 'Archive'}</span>
          </TooltipTrigger>
          <TooltipContent>{archived ? 'Move back to inbox' : 'Archive'}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                title={email.isStarred ? 'Unstar' : 'Star'}
                className={cn('inquiry-star', email.isStarred && 'is-on')}
              />
            }
            onClick={() => onToggleStar(email.id)}
          >
            <StarIcon />
            <span className="sr-only">{email.isStarred ? 'Unstar' : 'Star'}</span>
          </TooltipTrigger>
          <TooltipContent>{email.isStarred ? 'Unstar' : 'Star'}</TooltipContent>
        </Tooltip>
        <SourceMarks labels={email.labels} named />
      </div>
      <Separator />
      <div className="border-border border-b p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <Avatar className="size-10 max-md:hidden">
              <AvatarFallback>{getInitialsFromName(email.from)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">{email.subject}</h2>
              <p className="mt-1 text-sm font-medium">{email.from}</p>
              <p className="text-muted-foreground mt-0.5 text-xs">{email.fromEmail}</p>
              {email.stage ? <p className="mt-1 text-xs text-[#8f4700]">{email.stage}</p> : null}
            </div>
          </div>
          <span className="text-muted-foreground shrink-0 text-xs">{formatMailDate(email.date)}</span>
        </div>
      </div>
      <div className={cn('min-h-0 flex-1 overflow-auto', email.chat?.length ? 'bg-[#fefcf8]' : 'p-4')}>
        {email.chat?.length ? (
          <ChatTranscript turns={email.chat} />
        ) : (
          <div className="flex flex-col gap-4">
            {earlier.length > 0 && (
              <button
                type="button"
                className="flex items-center gap-2 rounded-md px-1 py-1 text-sm font-medium text-[#5c6b78] transition-colors hover:bg-[#e7eef4] hover:text-[#143957]"
                onClick={() => setEarlierOpen((open) => !open)}
              >
                <ChevronDownIcon className={cn('size-4 transition-transform', earlierOpen && 'rotate-180')} />
                {earlier.length} earlier {earlier.length === 1 ? 'message' : 'messages'}
              </button>
            )}
            {earlierOpen && earlier.map((message) => <ThreadMessageView key={message.id} message={message} />)}
            {latest && <ThreadMessageView message={latest} />}
          </div>
        )}
      </div>
    </div>
  )
}

const InquiryItem = ({ email, isSelected, onClick }: { email: Email; isSelected: boolean; onClick: () => void }) => {
  const count = email.thread.messages.length
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inquiry-row flex w-full items-start gap-3 rounded-lg border border-transparent p-3 text-left text-sm transition-colors',
        isSelected ? 'is-selected border-[#ead7a8] bg-white shadow-[0_8px_20px_rgba(20,57,87,0.06)]' : 'hover:border-[#eadfce] hover:bg-[#fffaf2]',
      )}
    >
      <Avatar className="size-10">
        <AvatarFallback>{getInitialsFromName(email.from)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-sm', email.isRead ? 'text-foreground/80' : 'font-semibold')}>{email.from}</span>
          <span className={cn('inquiry-star size-6 shrink-0', email.isStarred && 'is-on')} title={email.isStarred ? 'Starred' : 'Star'}>
            <StarIcon className="size-3.5" />
          </span>
          <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">{formatMailDate(email.date)}</span>
        </div>
        <p className={cn('flex items-center gap-2 text-xs', email.isRead ? 'text-foreground/75' : 'font-semibold')}>
          <span className="min-w-0 flex-1 truncate">
            {email.subject}
            {count > 1 && <span className="text-muted-foreground ml-1 font-normal">({count})</span>}
          </span>
          <SourceMarks labels={email.labels} named />
        </p>
        <p className="text-muted-foreground line-clamp-1 text-[11px]">{email.preview}</p>
      </div>
    </button>
  )
}

const InquiryList = ({
  emails,
  selectedEmailId,
  onEmailSelect,
}: {
  emails: Email[]
  selectedEmailId: string | null
  onEmailSelect: (email: Email) => void
}) => {
  if (!emails.length) {
    return (
      <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center">
        <InboxIcon className="size-9 opacity-40" />
        <p className="text-foreground text-sm font-medium">No inquiries</p>
        <p className="text-xs">Nothing in this view yet.</p>
      </div>
    )
  }
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col px-3 pb-3">
        {emails.map((email) => (
          <InquiryItem key={email.id} email={email} isSelected={selectedEmailId === email.id} onClick={() => onEmailSelect(email)} />
        ))}
      </div>
    </ScrollArea>
  )
}

const InquiryNav = ({
  statusNavItems,
  labelNavItems,
  activeStatus,
  activeLabel,
  activeNavType,
  onStatusChange,
  onLabelChange,
  tone = 'ink',
}: {
  statusNavItems: { id: EmailStatus; label: string; count: number }[]
  labelNavItems: { id: EmailLabel; label: string; count: number }[]
  activeStatus: EmailStatus
  activeLabel: EmailLabel | null
  activeNavType: MailNavType
  onStatusChange: (status: EmailStatus) => void
  onLabelChange: (label: EmailLabel) => void
  tone?: 'ink' | 'paper'
}) => {
  const ink = tone === 'ink'
  const itemClass = (active: boolean) =>
    cn(
      'justify-start gap-2.5 px-3',
      ink
        ? active
          ? 'bg-white/15 text-white hover:bg-white/20 hover:text-white'
          : 'text-[#d5e3ee] hover:bg-white/10 hover:text-white'
        : active
          ? 'bg-[#e7eef4] text-[#143957] hover:bg-[#dbe7f0]'
          : 'text-[#24384a] hover:bg-[#e7eef4] hover:text-[#143957]',
    )
  return (
    <div data-tone={tone} className="flex flex-1 flex-col gap-4 overflow-auto p-3">
      <div>
        <p className={cn('px-2 pb-2 text-[11px] font-medium tracking-wide uppercase', ink ? 'text-[#8eabbf]' : 'text-[#5c6b78]')}>Folders</p>
        <nav className="grid gap-1">
          {statusNavItems.map((item) => {
            const active = activeNavType === 'status' && activeStatus === item.id
            return (
              <Button key={item.id} variant="ghost" data-current={active ? 'true' : undefined} className={itemClass(active)} onClick={() => onStatusChange(item.id)}>
                {item.id === 'inbox' ? <InboxIcon className="opacity-80" /> : <ArchiveIcon className="opacity-80" />}
                {item.label}
                {item.count > 0 && (
                  <span className={cn('ml-auto text-xs tabular-nums', ink ? 'text-[#b7c9d6]' : 'text-[#5c6b78]')}>{item.count}</span>
                )}
              </Button>
            )
          })}
        </nav>
      </div>
      <Separator className={ink ? 'bg-white/15' : undefined} />
      <div>
        <p className={cn('px-2 pb-2 text-[11px] font-medium tracking-wide uppercase', ink ? 'text-[#8eabbf]' : 'text-[#5c6b78]')}>Sources</p>
        <nav className="grid gap-1">
          {labelNavItems.map((item) => {
            const active = activeNavType === 'label' && activeLabel === item.id
            const style = sourceStyle(item.id)
            return (
              <Button key={item.id} variant="ghost" data-current={active ? 'true' : undefined} className={itemClass(active)} onClick={() => onLabelChange(item.id)}>
                <span className={cn('size-2 shrink-0 rounded-full', style?.color)} />
                {item.label}
                {item.count > 0 && (
                  <span className={cn('ml-auto text-xs tabular-nums', ink ? 'text-[#b7c9d6]' : 'text-[#5c6b78]')}>{item.count}</span>
                )}
              </Button>
            )
          })}
        </nav>
      </div>
    </div>
  )
}

const useInquiries = (initialEmails: Email[], onInquiryChange?: (update: InquiryUpdate) => void) => {
  const [emails, setEmails] = useState<Email[]>(initialEmails)
  const emailsRef = useRef(emails)
  emailsRef.current = emails
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null)
  useEffect(() => { setEmails(initialEmails) }, [initialEmails])
  const [searchQuery, setSearchQuery] = useState('')
  const [activeStatus, setActiveStatus] = useState<EmailStatus>('inbox')
  const [activeLabel, setActiveLabel] = useState<EmailLabel | null>(null)
  const [activeNavType, setActiveNavType] = useState<MailNavType>('status')
  const [filterTab, setFilterTab] = useState<MailFilterTab>('all')
  const [sortOrder, setSortOrder] = useState<MailSort>('newest')

  const statusCounts = useMemo(() => {
    const counts: Record<EmailStatus, number> = { inbox: 0, archive: 0 }
    for (const email of emails) counts[email.status] += 1
    return counts
  }, [emails])

  const labelCounts = useMemo(() => {
    const counts: Record<EmailLabel, number> = { gmail: 0, intake: 0, whatsapp: 0 }
    for (const email of emails) {
      if (email.status !== 'inbox') continue
      for (const label of email.labels) counts[label] += 1
    }
    return counts
  }, [emails])

  const filteredEmails = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return emails.filter((email) => {
      if (activeNavType === 'label') {
        if (email.status !== 'inbox' || !activeLabel || !email.labels.includes(activeLabel)) return false
      } else if (email.status !== activeStatus) return false
      if (!query) return true
      return (
        email.subject.toLowerCase().includes(query) ||
        email.from.toLowerCase().includes(query) ||
        email.preview.toLowerCase().includes(query) ||
        email.body.toLowerCase().includes(query) ||
        email.labels.some((label) => (sourceStyle(label)?.label ?? label).toLowerCase().includes(query))
      )
    })
  }, [activeLabel, activeNavType, activeStatus, emails, searchQuery])

  const visibleEmails = useMemo(() => {
    const list = filterTab === 'unread' ? filteredEmails.filter((email) => !email.isRead) : [...filteredEmails]
    list.sort((a, b) => (sortOrder === 'oldest' ? a.date.getTime() - b.date.getTime() : b.date.getTime() - a.date.getTime()))
    return list
  }, [filterTab, filteredEmails, sortOrder])

  const selectedEmail = useMemo(() => {
    if (selectedEmailId) {
      const match = emails.find((email) => email.id === selectedEmailId)
      if (match && visibleEmails.some((email) => email.id === match.id)) return match
    }
    return visibleEmails[0] ?? null
  }, [emails, selectedEmailId, visibleEmails])

  const unreadCount = useMemo(() => filteredEmails.filter((email) => !email.isRead).length, [filteredEmails])

  const handleStatusChange = useCallback((status: EmailStatus) => {
    setActiveNavType('status')
    setActiveStatus(status)
    setActiveLabel(null)
    setSelectedEmailId(null)
  }, [])

  const handleLabelChange = useCallback((label: EmailLabel) => {
    setActiveNavType('label')
    setActiveLabel(label)
    setSelectedEmailId(null)
  }, [])

  const handleEmailSelect = useCallback((email: Email) => {
    setSelectedEmailId(email.id)
    setEmails((current) => current.map((item) => (item.id === email.id ? { ...item, isRead: true } : item)))
    if (!email.isRead) onInquiryChange?.({ id: email.id, isRead: true })
  }, [onInquiryChange])

  const toggleStar = useCallback((id: string) => {
    const item = emailsRef.current.find((email) => email.id === id)
    if (!item) return
    const isStarred = !item.isStarred
    setEmails((current) => current.map((email) => (email.id === id ? { ...email, isStarred } : email)))
    onInquiryChange?.({ id, isStarred })
  }, [onInquiryChange])

  const toggleArchive = useCallback((id: string) => {
    const item = emailsRef.current.find((email) => email.id === id)
    if (!item) return
    const status: EmailStatus = item.status === 'archive' ? 'inbox' : 'archive'
    setEmails((current) => current.map((email) => (email.id === id ? { ...email, status } : email)))
    setSelectedEmailId(null)
    onInquiryChange?.({ id, status })
  }, [onInquiryChange])

  return {
    activeStatus,
    activeLabel,
    activeNavType,
    filterTab,
    searchQuery,
    sortOrder,
    statusCounts,
    labelCounts,
    visibleEmails,
    selectedEmail,
    unreadCount,
    setFilterTab,
    setSearchQuery,
    setSortOrder,
    handleStatusChange,
    handleLabelChange,
    handleEmailSelect,
    toggleStar,
    toggleArchive,
  }
}

const SearchField = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <InputGroup className="relative flex-1 border-[#e4d8c4] bg-white transition-colors hover:border-[#143957] focus-within:border-[#143957]">
    <InputGroupAddon>
      <SearchIcon className="size-4" />
      <span className="sr-only">Search</span>
    </InputGroupAddon>
    <InputGroupInput
      type="search"
      placeholder="Search inquiries"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="[&::-webkit-search-cancel-button]:appearance-none"
    />
  </InputGroup>
)

const SortMenu = ({ sortOrder, onSort }: { sortOrder: MailSort; onSort: (sort: MailSort) => void }) => (
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="outline" size="icon" className="shrink-0" title="Sort" />}>
      <ArrowDownUpIcon />
      <span className="sr-only">Sort</span>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem disabled={sortOrder === 'newest'} onClick={() => onSort('newest')}>
        Newest first
      </DropdownMenuItem>
      <DropdownMenuItem disabled={sortOrder === 'oldest'} onClick={() => onSort('oldest')}>
        Oldest first
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
)

const SIDEBAR_KEY = 'demoshop.inquiriesSidebarCollapsed'

const readSidebarCollapsed = () => {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'true'
  } catch {
    return false
  }
}

const SidebarToggleIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
    <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <path d="M9 4v16" fill="none" stroke="currentColor" strokeWidth="1.7" />
  </svg>
)

const EmailApplication01 = ({ mailData, onInquiryChange }: { mailData: Email[]; onInquiryChange?: (update: InquiryUpdate) => void }) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const sidebarRef = ResizablePrimitive.usePanelRef()
  const state = useInquiries(mailData, onInquiryChange)

  const rememberSidebar = (collapsed: boolean) => {
    setSidebarCollapsed((current) => (current === collapsed ? current : collapsed))
    try {
      localStorage.setItem(SIDEBAR_KEY, String(collapsed))
    } catch {}
  }

  const setSidebarOpen = (open: boolean) => {
    rememberSidebar(!open)
    if (open) sidebarRef.current?.expand()
    else sidebarRef.current?.collapse()
  }

  useEffect(() => {
    if (readSidebarCollapsed()) sidebarRef.current?.collapse()
  }, [sidebarRef])
  const statusNavItems = MAIL_STATUS_NAV_ITEMS.map((item) => ({ ...item, count: state.statusCounts[item.id] }))
  const labelNavItems = MAIL_LABEL_NAV_ITEMS.map((item) => ({ ...item, count: state.labelCounts[item.id] }))
  const activeViewLabel =
    state.activeNavType === 'label' && state.activeLabel
      ? (MAIL_LABEL_NAV_ITEMS.find((item) => item.id === state.activeLabel)?.label ?? 'Inquiries')
      : (statusNavItems.find((item) => item.id === state.activeStatus)?.label ?? 'Inquiries')

  const selectEmail = (email: Email) => {
    state.handleEmailSelect(email)
    setMobileView('detail')
  }

  const list = (
    <InquiryList emails={state.visibleEmails} selectedEmailId={state.selectedEmail?.id ?? null} onEmailSelect={selectEmail} />
  )

  return (
    <TooltipPrimitive.Provider delay={300}>
      <section className="flex h-full min-h-0">
        <div className="hidden h-full min-h-0 w-full overflow-hidden bg-white lg:flex">
          <ResizablePrimitive.Group orientation="horizontal" className="h-full w-full">
            <ResizablePrimitive.Panel
              id="inquiry-sidebar"
              panelRef={sidebarRef}
              collapsible
              collapsedSize="0%"
              defaultSize={sidebarCollapsed ? '0%' : '18%'}
              minSize="16%"
              className={cn('inquiry-folders flex min-h-0 flex-col overflow-hidden bg-[#102c44] text-[#e8f0f6]', sidebarCollapsed && 'is-collapsed')}
              onResize={() => rememberSidebar(Boolean(sidebarRef.current?.isCollapsed()))}
            >
              <div className="inquiry-folders-inner flex h-full min-h-0 flex-col" inert={sidebarCollapsed || undefined} aria-hidden={sidebarCollapsed}>
                <div className="flex items-start justify-between gap-2 px-4 py-3">
                  <div>
                    <a href="/" className="mb-4 inline-flex items-center rounded-md px-2 py-1.5 text-sm text-[#f3e6cf] transition-colors hover:bg-white/10 hover:text-white">Menu</a>
                    <p className="text-sm font-semibold text-white">Inquiries</p>
                    <p className="text-xs text-[#8eabbf]">Quote requests and projects</p>
                  </div>
                  <button
                    type="button"
                    className="inquiry-sidebar-toggle mt-0.5 inline-flex size-8 items-center justify-center rounded-md text-[#d5e3ee]"
                    aria-label="Hide folders"
                    aria-expanded={!sidebarCollapsed}
                    title="Hide folders"
                    onClick={() => setSidebarOpen(false)}
                  >
                    <SidebarToggleIcon />
                  </button>
                </div>
                <Separator className="bg-white/15" />
                <InquiryNav
                  tone="ink"
                  statusNavItems={statusNavItems}
                  labelNavItems={labelNavItems}
                  activeStatus={state.activeStatus}
                  activeLabel={state.activeLabel}
                  activeNavType={state.activeNavType}
                  onStatusChange={state.handleStatusChange}
                  onLabelChange={state.handleLabelChange}
                />
              </div>
            </ResizablePrimitive.Panel>
            <ResizablePrimitive.Separator className={cn('inquiry-folders-split relative flex w-px items-center justify-center bg-[#d5dee6] hover:bg-[#143957]', sidebarCollapsed && 'is-collapsed')}>
              <div className="z-10 h-6 w-1 rounded-full bg-[#b7c6d2]" />
            </ResizablePrimitive.Separator>
            <ResizablePrimitive.Panel defaultSize="34%" minSize="24%" className="flex min-h-0 flex-col bg-[#f6f1e8]">
              <Tabs value={state.filterTab} onValueChange={(value) => state.setFilterTab(value as MailFilterTab)} className="min-h-0 flex-1 gap-3">
                <div className="flex items-center gap-3 px-3 pt-3">
                  <button
                    type="button"
                    className={cn('inquiry-sidebar-toggle inquiry-sidebar-reveal inline-flex size-8 items-center justify-center rounded-md text-[#143957]', sidebarCollapsed && 'is-visible')}
                    aria-label="Show folders"
                    aria-expanded={!sidebarCollapsed}
                    aria-hidden={!sidebarCollapsed}
                    tabIndex={sidebarCollapsed ? 0 : -1}
                    title="Show folders"
                    onClick={() => setSidebarOpen(true)}
                  >
                    <SidebarToggleIcon />
                  </button>
                  <h1 className="font-semibold text-[#13243a] text-xl">{activeViewLabel}</h1>
                  <TabsList className="ml-auto">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="unread">Unread{state.unreadCount > 0 ? ` (${state.unreadCount})` : ''}</TabsTrigger>
                  </TabsList>
                </div>
                <Separator />
                <div className="flex items-center gap-2 px-3">
                  <SearchField value={state.searchQuery} onChange={state.setSearchQuery} />
                  <SortMenu sortOrder={state.sortOrder} onSort={state.setSortOrder} />
                </div>
                <TabsContent value="all">{list}</TabsContent>
                <TabsContent value="unread">{list}</TabsContent>
              </Tabs>
            </ResizablePrimitive.Panel>
            <ResizablePrimitive.Separator className="relative flex w-px items-center justify-center bg-[#d5dee6] transition-colors hover:bg-[#143957]">
              <div className="z-10 h-6 w-1 rounded-full bg-[#b7c6d2]" />
            </ResizablePrimitive.Separator>
            <ResizablePrimitive.Panel defaultSize="48%" minSize="32%" className="flex min-h-0 flex-col bg-[#fffdf8]">
              <InquiryDetail
                key={state.selectedEmail?.id ?? 'none'}
                email={state.selectedEmail}
                onToggleStar={state.toggleStar}
                onToggleArchive={state.toggleArchive}
              />
            </ResizablePrimitive.Panel>
          </ResizablePrimitive.Group>
        </div>

        <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#f6f1e8] lg:hidden">
          {mobileView === 'list' ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex items-center gap-2 border-b border-[#eadfce] px-3 py-2">
                <a href="/" className="rounded-md px-2.5 py-1.5 text-sm font-medium text-[#143957] transition-colors hover:bg-[#e7eef4]">Menu</a>
                <button type="button" className="rounded-md p-1.5 text-[#143957] transition-colors hover:bg-[#e7eef4]" onClick={() => setMobileNavOpen(true)} aria-label="Open folders">
                  <MenuIcon className="size-5" />
                </button>
                <h1 className="flex-1 text-lg font-semibold text-[#13243a]">{activeViewLabel}</h1>
                <div className="flex gap-1 rounded-md bg-[#e7dfd2] p-1">
                  <button
                    type="button"
                    data-active={state.filterTab === 'all' ? '' : undefined}
                    className={cn('inquiry-tab rounded-md px-3 py-1 text-sm transition-colors', state.filterTab === 'all' ? 'bg-white text-[#143957] shadow-sm' : 'text-[#5c6b78] hover:text-[#143957]')}
                    onClick={() => state.setFilterTab('all')}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    data-active={state.filterTab === 'unread' ? '' : undefined}
                    className={cn('inquiry-tab rounded-md px-3 py-1 text-sm transition-colors', state.filterTab === 'unread' ? 'bg-white text-[#143957] shadow-sm' : 'text-[#5c6b78] hover:text-[#143957]')}
                    onClick={() => state.setFilterTab('unread')}
                  >
                    Unread{state.unreadCount > 0 ? ` (${state.unreadCount})` : ''}
                  </button>
                </div>
              </div>
              <div className="flex gap-2 p-3">
                <SearchField value={state.searchQuery} onChange={state.setSearchQuery} />
                <SortMenu sortOrder={state.sortOrder} onSort={state.setSortOrder} />
              </div>
              {list}
            </div>
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <div className="px-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setMobileView('list')}>
                  <ChevronLeftIcon />
                  {activeViewLabel}
                </Button>
              </div>
              <InquiryDetail
                key={state.selectedEmail?.id ?? 'none'}
                email={state.selectedEmail}
                onToggleStar={state.toggleStar}
                onToggleArchive={state.toggleArchive}
              />
            </div>
          )}
        </div>

        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent className="border-[#102c44] bg-[#102c44] text-[#e8f0f6]">
            <SheetTitle className="sr-only">Inquiry folders</SheetTitle>
            <SheetDescription>Browse folders and sources.</SheetDescription>
            <div className="border-b border-white/15 px-4 py-3">
              <a href="/" className="mb-4 inline-flex items-center rounded-md px-2 py-1.5 text-sm text-[#f3e6cf] transition-colors hover:bg-white/10 hover:text-white">Menu</a>
              <p className="text-sm font-semibold text-white">Inquiries</p>
              <p className="text-xs text-[#8eabbf]">Quote requests and projects</p>
            </div>
            <InquiryNav
              tone="ink"
              statusNavItems={statusNavItems}
              labelNavItems={labelNavItems}
              activeStatus={state.activeStatus}
              activeLabel={state.activeLabel}
              activeNavType={state.activeNavType}
              onStatusChange={(status) => {
                state.handleStatusChange(status)
                setMobileNavOpen(false)
                setMobileView('list')
              }}
              onLabelChange={(label) => {
                state.handleLabelChange(label)
                setMobileNavOpen(false)
                setMobileView('list')
              }}
            />
          </SheetContent>
        </Sheet>
      </section>
    </TooltipPrimitive.Provider>
  )
}

export default EmailApplication01
