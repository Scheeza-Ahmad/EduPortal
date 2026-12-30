import { Flame, Gem, LucideIcon, Star, Target, Trophy } from 'lucide-react';

export type BadgeType = 'perfect_week' | 'top_of_class' | 'streak_7' | 'streak_30' | 'full_marks';

export const BADGE_ORDER: BadgeType[] = ['perfect_week', 'top_of_class', 'streak_7', 'streak_30', 'full_marks'];

export const BADGE_INFO: Record<BadgeType, { icon: LucideIcon; label: string; description: string }> = {
  perfect_week: { icon: Trophy, label: 'Perfect Week', description: '100% attendance in a week' },
  top_of_class: { icon: Star, label: 'Top of Class', description: 'Highest grade in class' },
  streak_7: { icon: Flame, label: '7-Day Streak', description: '7 consecutive submissions' },
  streak_30: { icon: Gem, label: '30-Day Streak', description: '30 consecutive submissions' },
  full_marks: { icon: Target, label: 'Full Marks', description: 'Perfect score on an activity' },
};
