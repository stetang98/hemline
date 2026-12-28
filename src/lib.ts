import {
  createElement,
  ArrowUpRight,
  ArrowRight,
  Clock3,
  RotateCcw,
  LockKeyhole,
  Check,
  X,
  ExternalLink,
  ChevronRight,
  ReceiptText,
  Copy,
  ShieldCheck,
  BadgeCheck,
  GitBranch,
  SlidersHorizontal,
  CircleHelp,
  RefreshCcw,
  LoaderCircle,
  Github,
  Plus,
  Store,
  Undo2,
  Link2,
  ScanLine,
} from 'lucide'
const icons = {
  ArrowUpRight,
  ArrowRight,
  Clock3,
  RotateCcw,
  LockKeyhole,
  Check,
  X,
  ExternalLink,
  ChevronRight,
  ReceiptText,
  Copy,
  ShieldCheck,
  BadgeCheck,
  GitBranch,
  SlidersHorizontal,
  CircleHelp,
  RefreshCcw,
  LoaderCircle,
  Github,
  Plus,
  Store,
  Undo2,
  Link2,
  ScanLine,
}
export function ic(name: keyof typeof icons, size = 17) {
  const svg = createElement(icons[name])
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('stroke-width', '1.8')
  return svg.outerHTML
}
export function safe(x: unknown) {
  return String(x).replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';')
}
export const short = (s: string, n = 6) => s.slice(0, n) + '…' + s.slice(-n)
export const human = (ts: number) => new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
export const explorer = (type: 'tx' | 'contract' | 'account', key: string) =>
  'https://stellar.expert/explorer/testnet/' + type + '/' + encodeURIComponent(key)
export const ext = (url: string, label: string) =>
  `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer">${safe(label)} ${ic('ArrowUpRight', 15)}</a>`
export const brand = `<span class="stitches" aria-hidden="true"><i></i><i></i><i></i></span>`
export const origin = () => location.origin + location.pathname
export const permalink = (id: string) => origin() + '?order=' + encodeURIComponent(id)
export const repo = 'https://github.com/stetang98/hemline'
