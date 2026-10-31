import {
  Activity,
  Bell,
  Blocks,
  Circle,
  LayoutDashboard,
  Mail,
  MonitorSmartphone,
  ScrollText,
  Settings,
  ShieldCheck,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';

/** Icons that module manifests may reference by name. Unknown names fall back to a dot. */
const ICONS: Record<string, LucideIcon> = {
  activity: Activity,
  bell: Bell,
  blocks: Blocks,
  'layout-dashboard': LayoutDashboard,
  mail: Mail,
  'monitor-smartphone': MonitorSmartphone,
  'scroll-text': ScrollText,
  settings: Settings,
  'shield-check': ShieldCheck,
  user: User,
  users: Users,
};

export function iconFor(name: string | undefined): LucideIcon {
  return (name && ICONS[name]) || Circle;
}
