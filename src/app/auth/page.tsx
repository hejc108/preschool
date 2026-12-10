import React, { Suspense } from 'react';
import { AuthClient } from './AuthClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen bg-slate-50 flex items-center justify-center p-4"
          role="status"
          aria-label="Loading"
        >
          <div className="w-8 h-8 rounded-full border-3 border-slate-200 border-t-primary-700 animate-spin" />
        </div>
      }
    >
      <AuthClient />
    </Suspense>
  );
}
