import {
  BookUser,
  CreditCard,
  FileBadge2,
  Fingerprint,
  GraduationCap,
  HandCoins,
  HeartHandshake,
  HeartPulse,
  School,
  Wheat,
} from 'lucide-react';

export const SERVICE_ICONS = {
  fingerprint: Fingerprint,
  'credit-card': CreditCard,
  'book-user': BookUser,
  'file-badge': FileBadge2,
  'graduation-cap': GraduationCap,
  'hand-coins': HandCoins,
  wheat: Wheat,
  'heart-handshake': HeartHandshake,
  school: School,
  'heart-pulse': HeartPulse,
};

/** '#3b82f6' → '59, 130, 246' for use in rgba(var(--accent-rgb), alpha). */
export function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const value = parseInt(full, 16);
  if (Number.isNaN(value)) return '99, 140, 255';
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}
