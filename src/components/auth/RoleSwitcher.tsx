'use client';

import React from 'react';
import { MobilePortalRole, useActiveRole } from './ActiveRoleContext';
import { useLanguage } from '@/lib/i18n/LanguageContext';

/**
 * Calm UI Pill Segmented Toggle for dual-role users (TEACHER + PARENT).
 * - Hidden completely unless user holds BOTH TEACHER and PARENT roles.
 * - Never exposes Admin roles on mobile PWA.
 * - Zero animate-pulse, zero bright orange buttons; frosted-glass container matching portal header.
 */
export function RoleSwitcher({
  currentPortal,
}: {
  currentPortal?: MobilePortalRole;
}) {
  const { t } = useLanguage();
  const { roles, isDualRole, activeRole, switchRole, isSwitching } = useActiveRole();

  // Show multi-role switcher whenever user holds both TEACHER and PARENT
  const hasBothRoles =
    isDualRole || (roles.includes('TEACHER') && roles.includes('PARENT'));

  if (!hasBothRoles) {
    return null;
  }

  const effectiveRole: MobilePortalRole =
    currentPortal || (activeRole === 'PARENT' ? 'PARENT' : 'TEACHER');

  const tabs: Array<{ role: MobilePortalRole; label: string }> = [
    { role: 'TEACHER', label: t('pwa_shell.role_teacher') },
    { role: 'PARENT', label: t('pwa_shell.role_parent') },
  ];

  return (
    <div
      role="tablist"
      aria-label={t('pwa_shell.switch_role_aria')}
      data-testid="role-switcher"
      className="inline-flex items-center gap-0.5 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 p-0.5 shrink-0"
    >
      {tabs.map((tab) => {
        const isActive = effectiveRole === tab.role;
        return (
          <button
            key={tab.role}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={isSwitching}
            onClick={() => {
              if (!isActive && !isSwitching) {
                void switchRole(tab.role, { syncUrl: true });
              }
            }}
            className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold leading-none whitespace-nowrap shrink-0 transition-all duration-150 inline-flex items-center gap-1 cursor-pointer min-h-[40px] disabled:opacity-60 ${
              isActive
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-white/80 hover:text-white hover:bg-white/10 font-medium'
            }`}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[#86EFAC] shrink-0"
              />
            )}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
