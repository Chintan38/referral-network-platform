import {
  Activity,
  BadgeCheck,
  Bell,
  Blocks,
  Handshake,
  Circle,
  Contact,
  Inbox,
  LayoutDashboard,
  Mail,
  Megaphone,
  MessagesSquare,
  MonitorSmartphone,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Smile,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';

/** Icons that module manifests may reference by name. Unknown names fall back to a dot. */
const ICONS: Record<string, LucideIcon> = {
  activity: Activity,
  'badge-check': BadgeCheck,
  bell: Bell,
  blocks: Blocks,
  contact: Contact,
  handshake: Handshake,
  inbox: Inbox,
  'layout-dashboard': LayoutDashboard,
  mail: Mail,
  megaphone: Megaphone,
  'messages-square': MessagesSquare,
  'monitor-smartphone': MonitorSmartphone,
  'scroll-text': ScrollText,
  search: Search,
  settings: Settings,
  shield: Shield,
  'shield-check': ShieldCheck,
  smile: Smile,
  user: User,
  users: Users,
};

export function iconFor(name: string | undefined): LucideIcon {
  return (name && ICONS[name]) || Circle;
}
