'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminNav from './AdminNav';
import { apiGet, captureAuthSession, isCurrentAuthSession } from '../../../utils/api';
import { useAuthUser, useHydrated } from '../../../utils/client-auth';

export default function AdminShell({ children }) {
  const hydrated = useHydrated();
  const user = useAuthUser();
  const accountId = String(user?.id || user?._id || '');
  const blocked = !hydrated ? 'checking' : !accountId ? 'blocked_login' : user.isAdmin === false ? 'blocked_admin' : '';
  // Drop any previous approval synchronously when the account changes.
  return <AdminAccess key={accountId + ':' + blocked} accountId={accountId} blocked={blocked}>{children}</AdminAccess>;
}

function AdminAccess({ accountId, blocked, children }) {
  const router = useRouter();
  const [decision, setDecision] = useState('checking');
  const status = blocked || decision;

  useEffect(() => {
    if (blocked) return;
    let canceled = false;
    const session = captureAuthSession();
    apiGet('/user/me').then(user => {
      if (canceled) return;
      if (!isCurrentAuthSession(session) || String(user?.id || user?._id || '') !== accountId) {
        setDecision('blocked_login');
        return;
      }
      setDecision(user.isAdmin === true ? 'allowed' : 'blocked_admin');
    }).catch(error => {
      if (!canceled) setDecision(error?.status === 403 ? 'blocked_admin' : 'blocked_login');
    });
    return () => { canceled = true; };
  }, [accountId, blocked]);

  useEffect(() => {
    if (status === 'blocked_login' || status === 'blocked_admin') router.replace('/');
  }, [status, router]);

  if (status === 'checking') {
    return <div style={{ padding: 16 }}><div style={{ fontWeight: 800 }}>관리자 페이지 확인 중…</div><div style={{ opacity: 0.75, marginTop: 6 }}>로그인/권한 상태를 확인하고 있어.</div></div>;
  }
  if (status === 'blocked_login') {
    return <div style={{ padding: 16 }}><div style={{ fontWeight: 800 }}>로그인이 필요합니다.</div><div style={{ marginTop: 8 }}><Link href="/" style={{ textDecoration: 'underline' }}>메인으로 이동</Link></div></div>;
  }
  if (status === 'blocked_admin') {
    return <div style={{ padding: 16 }}><div style={{ fontWeight: 800 }}>관리자 권한이 필요합니다.</div><div style={{ opacity: 0.75, marginTop: 6 }}>계정이 관리자로 등록되어 있는지 확인해줘.</div><div style={{ marginTop: 8 }}><Link href="/" style={{ textDecoration: 'underline' }}>메인으로 이동</Link></div></div>;
  }

  return <div className="admin-shell"><aside className="admin-sidebar"><AdminNav /></aside><main className="admin-main">{children}</main></div>;
}
