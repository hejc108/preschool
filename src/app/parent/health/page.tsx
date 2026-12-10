'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronLeft, Activity, ShieldCheck, TrendingUp, RefreshCw, Calendar, Scale, Ruler } from 'lucide-react';
import Link from 'next/link';
import { getGrowthStatusDisplay } from '@/lib/utils/healthHelper';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { NotificationBell } from '@/components/pwa/NotificationBell';
import { useLanguage } from '@/lib/i18n/LanguageContext';

interface ChildHealthDetail {
  id: string;
  student_id: string;
  term: string;
  academic_year: string;
  measured_date: string;
  weight_kg: number | null;
  height_cm: number | null;
  bmi: number;
  growth_status: string;
  notes: string;
}

function ParentHealthContent() {
  const { language, t } = useLanguage();
  const searchParams = useSearchParams();
  const studentIdParam = searchParams.get('student_id');

  const [childInfo, setChildInfo] = useState<{
    id: string;
    name: string;
    className: string;
    studentCode: string;
  }>({
    id: '',
    name: '',
    className: '',
    studentCode: '',
  });

  const [records, setRecords] = useState<ChildHealthDetail[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    async function loadStudentAndHealth() {
      try {
        setLoading(true);
        let targetStudentId = studentIdParam || '';
        let studentName = '';
        let studentClassName = '';
        let studentCode = '';

        // Resolve linked children securely through server-side session status endpoint
        const statusRes = await fetch('/api/auth/check-my-status', { cache: 'no-store' });
        if (statusRes.ok) {
          const statusJson = await statusRes.json();
          const linkedList: Array<{
            id: string;
            full_name: string;
            class_name?: string;
            student_code?: string;
          }> = Array.isArray(statusJson.linkedStudents) ? statusJson.linkedStudents : [];

          const matched =
            (targetStudentId
              ? linkedList.find((s) => s.id === targetStudentId)
              : null) || linkedList[0];

          if (matched) {
            targetStudentId = matched.id;
            studentName = matched.full_name || '';
            studentClassName = matched.class_name || '';
            studentCode = matched.student_code || '';
          }
        }

        if (targetStudentId) {
          setChildInfo({
            id: targetStudentId,
            name: studentName,
            className: studentClassName,
            studentCode,
          });

          const healthRes = await fetch(
            `/api/parent/health?student_id=${encodeURIComponent(targetStudentId)}`,
            { cache: 'no-store' }
          );
          if (healthRes.ok) {
            const healthJson = await healthRes.json();
            if (healthJson.success && Array.isArray(healthJson.records)) {
              setRecords(healthJson.records);
            }
          }
        }
      } catch (err) {
        console.error('Error loading parent health detail:', err);
      } finally {
        setLoading(false);
      }
    }

    loadStudentAndHealth();
  }, [studentIdParam]);

  const latest = records.length > 0 ? records[records.length - 1] : null;
  const displayInfo = latest?.growth_status
    ? getGrowthStatusDisplay(latest.growth_status as any, language)
    : null;

  const termsList = [
    { term: 'Q1', label: t('pwa_health.q1_label') },
    { term: 'Q2', label: t('pwa_health.q2_label') },
    { term: 'Q3', label: t('pwa_health.q3_label') },
    { term: 'Q4', label: t('pwa_health.q4_label') },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col max-w-md mx-auto border-x border-slate-200 shadow-2xl font-sans pb-10">
      {/* Top Header */}
      <header className="p-4 bg-sky-600 text-white flex items-center justify-between gap-2 sticky top-0 z-20 shadow-md">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Link
            href="/parent"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="font-bold text-white text-base leading-tight truncate">{t('pwa_health.page_title')}</h1>
            <p className="text-xs text-sky-100 font-medium truncate">
              {childInfo.name || t('common.child')}
              {childInfo.className ? ` • ${t('pwa_health.class_prefix')} ${childInfo.className}` : ''}
              {childInfo.studentCode ? ` (${childInfo.studentCode})` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <NotificationBell portalRole="PARENT" />
          <LanguageSwitcher compact />
        </div>
      </header>

      {/* Main Content */}
      <div className="p-4 space-y-4">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm space-y-3">
            <RefreshCw className="w-6 h-6 animate-spin text-emerald-600 mx-auto" />
            <p className="text-xs text-slate-500 font-medium">{t('pwa_health.loading')}</p>
          </div>
        ) : latest && (latest.weight_kg !== null || latest.height_cm !== null) ? (
          <>
            {/* 1. LATEST WHO GROWTH SUMMARY CARD */}
            <div className={`p-4 rounded-2xl border shadow-sm space-y-3 ${displayInfo?.bgClass || 'bg-emerald-50/50 border-emerald-200'}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5 min-w-0">
                  <Activity className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">
                    {t('pwa_health.latest_term', { term: latest.term, year: latest.academic_year })}
                  </span>
                </span>
                {displayInfo && (
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold border shrink-0 whitespace-nowrap ${displayInfo.bgClass} ${displayInfo.textClass}`}
                  >
                    {displayInfo.text}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-center pt-1">
                <div className="bg-white/90 p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                    📏 {t('pwa_health.height')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 font-mono">
                    {latest.height_cm !== null && latest.height_cm !== undefined ? `${latest.height_cm} cm` : '--'}
                  </span>
                </div>

                <div className="bg-white/90 p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                    ⚖️ {t('pwa_health.weight')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 font-mono">
                    {latest.weight_kg !== null && latest.weight_kg !== undefined ? `${latest.weight_kg} kg` : '--'}
                  </span>
                </div>

                <div className="bg-white/90 p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">
                    {t('pwa_health.bmi')}
                  </span>
                  <span className="text-base font-extrabold text-emerald-700 font-mono">
                    {latest.bmi > 0 ? latest.bmi : '--'}
                  </span>
                </div>
              </div>

              {latest.measured_date && (
                <div className="text-[11px] text-slate-500 flex items-center gap-1 pt-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('pwa_health.measured_on', { date: latest.measured_date })}</span>
                </div>
              )}
            </div>

            {/* 2. QUARTERLY GROWTH PROGRESS TIMELINE */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 gap-2">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 min-w-0">
                  <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{t('pwa_health.quarterly_title')}</span>
                </h3>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">{t('pwa_health.who_standard')}</span>
              </div>

              <div className="space-y-3">
                {termsList.map((tObj) => {
                  const rec = records.find((r) => r.term === tObj.term);
                  const w = rec?.weight_kg;
                  const h = rec?.height_cm;
                  const hasData = w !== null && w !== undefined && h !== null && h !== undefined;

                  return (
                    <div
                      key={tObj.term}
                      className="p-3 border border-slate-200 rounded-xl bg-slate-50/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                            hasData ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-400'
                          }`}
                        >
                          {tObj.term}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 truncate">{tObj.label}</h4>
                          {hasData ? (
                            <span className="text-[11px] text-slate-500 font-mono">
                              {t('pwa_health.measured_date_short', { date: rec?.measured_date || t('pwa_health.start_of_year') })}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">{t('pwa_health.pending_check')}</span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {hasData ? (
                          <div className="text-right font-mono font-bold text-slate-800">
                            <div>
                              📏 {h} cm • ⚖️ {w} kg
                            </div>
                            {rec?.bmi && rec.bmi > 0 ? (
                              <span className="text-[10px] text-emerald-700 font-semibold">
                                BMI: {rec.bmi}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300 font-bold">--</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. CLINICAL MEDICAL REMARKS */}
            {latest.notes && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2">
                <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  {t('pwa_health.clinical_notes')}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-100 italic">
                  &quot;{latest.notes}&quot;
                </p>
              </div>
            )}
          </>
        ) : (
          /* Safe Empty State */
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
              <Activity className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-slate-800 text-sm">
              {t('pwa_health.empty_title')}
            </h3>
            <p className="text-slate-500 text-xs leading-relaxed max-w-xs mx-auto">
              {t('pwa_health.empty_desc')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ParentHealthPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <RefreshCw className="w-6 h-6 animate-spin text-emerald-600" />
        </div>
      }
    >
      <ParentHealthContent />
    </Suspense>
  );
}
