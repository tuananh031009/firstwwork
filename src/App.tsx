import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { AppShell, type AppNotificationItem } from './components/layout/AppShell.tsx';
import { auth } from './lib/firebase/client.ts';
import { safeFetchJson } from './lib/http.ts';
import { parseAppRoute, type AppRouteMatch } from './lib/routes.ts';
import { AdminDashboardPage } from './pages/AdminDashboardPage.tsx';
import { ApplicationsPage } from './pages/ApplicationsPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { EmployerJobsPage } from './pages/EmployerJobsPage.tsx';
import { HelpCenterPage } from './pages/HelpCenterPage.tsx';
import { HomePage, type HomeJobExplorePreset } from './pages/HomePage.tsx';
import { JobDetailPage } from './pages/JobDetailPage.tsx';
import { JobsExplorePage } from './pages/JobsExplorePage.tsx';
import { NewsPage } from './pages/NewsPage.tsx';
import { ProfilePrivacyPage } from './pages/ProfilePrivacyPage.tsx';
import { VerificationCenterPage } from './pages/VerificationCenterPage.tsx';
import type { Profile, VerificationRequest, VerificationTier } from './types/verification.ts';

function readStoredList(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRouteMatch>(() =>
    typeof window !== 'undefined' ? parseAppRoute(window.location.pathname) : { name: 'home' },
  );
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdminClaim, setIsAdminClaim] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [tier2Req, setTier2Req] = useState<VerificationRequest | null>(null);
  const [tier3Req, setTier3Req] = useState<VerificationRequest | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [explorePreset, setExplorePreset] = useState<{
    workMode: 'ALL' | 'ONLINE' | 'OFFLINE';
    category: string;
    version: number;
  }>({ workMode: 'ALL', category: 'ALL', version: 0 });

  const storagePrefix = user ? `firstwork_${user.uid}` : 'firstwork_guest';
  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);

  useEffect(() => {
    setSavedJobIds(readStoredList(`${storagePrefix}_saved_jobs`));
    setAppliedJobIds(readStoredList(`${storagePrefix}_applied_jobs`));
  }, [storagePrefix]);

  const navigate = useCallback((nextPath: string) => {
    const [rawPathname, hashPart] = nextPath.split('#');
    const cleanTarget = rawPathname.startsWith('/') ? rawPathname : `/${rawPathname}`;
    if (window.location.pathname !== cleanTarget) {
      window.history.pushState({}, '', cleanTarget + (hashPart ? `#${hashPart}` : ''));
    }
    setRoute(parseAppRoute(cleanTarget));
    if (hashPart) {
      window.setTimeout(() => {
        document.getElementById(hashPart)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseAppRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshAccountSummary = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setProfile(null);
      setTier2Req(null);
      setTier3Req(null);
      setIsAdminClaim(false);
      return;
    }

    try {
      const tokenResult = await currentUser.getIdTokenResult();
      setIsAdminClaim(tokenResult.claims.isAdmin === true);

      const res = await safeFetchJson<{
        profile: Profile | null;
        tier2Request: VerificationRequest | null;
        tier3Request: VerificationRequest | null;
      }>('/api/verification/me', {
        headers: { Authorization: `Bearer ${tokenResult.token}` },
      });
      if (res.ok && res.data) {
        setProfile(res.data.profile);
        setTier2Req(res.data.tier2Request);
        setTier3Req(res.data.tier3Request);
      }
    } catch {
      // Non-blocking background account sync
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      void refreshAccountSummary(currentUser);
    });
    return unsubscribe;
  }, [refreshAccountSummary]);

  const handleOpenSignIn = useCallback(() => {
    navigate('/login');
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    navigate('/');
  }, [navigate]);

  const handleExploreWithPreset = useCallback(
    (preset: HomeJobExplorePreset) => {
      if (preset.query !== undefined) {
        setSearchQuery(preset.query);
      }
      setExplorePreset((prev) => ({
        workMode: preset.workMode ?? 'ALL',
        category: preset.category ?? 'ALL',
        version: prev.version + 1,
      }));
      navigate('/jobs');
    },
    [navigate],
  );

  const toggleSaveJob = useCallback(
    (jobId: string) => {
      setSavedJobIds((prev) => {
        const exists = prev.includes(jobId);
        const next = exists ? prev.filter((id) => id !== jobId) : [jobId, ...prev];
        try {
          window.localStorage.setItem(`${storagePrefix}_saved_jobs`, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
    },
    [storagePrefix],
  );

  const markJobApplied = useCallback(
    (jobId: string) => {
      setAppliedJobIds((prev) => {
        if (prev.includes(jobId)) return prev;
        const next = [jobId, ...prev];
        try {
          window.localStorage.setItem(`${storagePrefix}_applied_jobs`, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
    },
    [storagePrefix],
  );

  const removeJobApplied = useCallback(
    (jobId: string) => {
      setAppliedJobIds((prev) => {
        const next = prev.filter((id) => id !== jobId);
        try {
          window.localStorage.setItem(`${storagePrefix}_applied_jobs`, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
    },
    [storagePrefix],
  );

  const currentTier: VerificationTier = profile?.verificationTier ?? 0;
  const isSuspended = Boolean(profile?.isSuspended);
  const displayName = profile?.displayName ?? user?.displayName ?? '';

  const notifications = useMemo<AppNotificationItem[]>(() => {
    if (!user) return [];
    const items: AppNotificationItem[] = [];
    if (isSuspended) {
      items.push({
        id: 'suspended',
        title: 'Tài khoản đang tạm giới hạn',
        description: profile?.suspensionReason ?? 'Liên hệ hỗ trợ hoặc kiểm tra trạng thái xác minh.',
        route: '/settings/verification',
        tone: 'danger',
      });
    }
    if (tier2Req?.status === 'ACTION_REQUIRED') {
      items.push({
        id: 'tier2-action',
        title: 'Hồ sơ Cấp 2 cần bổ sung',
        description: tier2Req.rejectionReason ?? 'Vui lòng cập nhật lại giấy tờ theo ghi chú.',
        route: '/settings/verification/identity',
        tone: 'warning',
      });
    } else if (tier2Req?.status === 'PENDING' && currentTier < 2) {
      items.push({
        id: 'tier2-pending',
        title: 'Hồ sơ Cấp 2 đang chờ kiểm duyệt',
        description: 'Dự kiến hoàn tất trong 12–24 giờ làm việc.',
        route: '/settings/verification/identity',
        tone: 'info',
      });
    }
    if (tier3Req?.status === 'ACTION_REQUIRED') {
      items.push({
        id: 'tier3-action',
        title: 'Hồ sơ Doanh nghiệp Cấp 3 cần bổ sung',
        description: tier3Req.rejectionReason ?? 'Cập nhật lại thông tin hoặc ảnh cơ sở.',
        route: '/settings/verification/business',
        tone: 'warning',
      });
    } else if (tier3Req?.status === 'PENDING' && currentTier < 3) {
      items.push({
        id: 'tier3-pending',
        title: 'Hồ sơ Cấp 3 đang kiểm duyệt',
        description: 'Trong lúc chờ duyệt, bạn vẫn có thể đăng tin rủi ro thấp ở Cấp 2.',
        route: '/settings/verification/business',
        tone: 'info',
      });
    }
    if (currentTier < 2 && !tier2Req) {
      items.push({
        id: 'tier-upgrade-tip',
        title: 'Mở khóa quyền đăng việc công khai',
        description: 'Hoàn tất xác minh Cấp 2 để đăng tối đa 3 tin rủi ro thấp mỗi tháng.',
        route: '/settings/verification',
        tone: 'info',
      });
    }
    return items;
  }, [user, isSuspended, profile?.suspensionReason, tier2Req, tier3Req, currentTier]);

  // Separate Layout for Admin Console (/admin/*)
  if (route.name === 'admin') {
    return (
      <MotionConfig reducedMotion="user">
        <AdminDashboardPage
          subtab={route.subtab}
          user={user}
          authReady={authReady}
          onNavigate={navigate}
          onSignOut={() => void handleSignOut()}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        route={route}
        user={user}
        displayName={displayName}
        currentTier={currentTier}
        isSuspended={isSuspended}
        isAdmin={isAdminClaim}
        savedCount={savedJobIds.length}
        appliedCount={appliedJobIds.length}
        searchQuery={searchQuery}
        notifications={notifications}
        hideMobileBottomBar={route.name === 'job-detail'}
        onSearchSubmit={(q) => {
          setSearchQuery(q);
          navigate('/jobs');
        }}
        onNavigate={navigate}
        onSignOut={() => void handleSignOut()}
      >
        {route.name === 'home' && (
          <HomePage
            user={user}
            onNavigate={navigate}
            onExploreWithPreset={handleExploreWithPreset}
          />
        )}

        {route.name === 'jobs' && (
          <JobsExplorePage
            mode="explore"
            searchQuery={searchQuery}
            presetWorkMode={explorePreset.workMode}
            presetCategory={explorePreset.category}
            presetVersion={explorePreset.version}
            savedJobIds={savedJobIds}
            onToggleSaveJob={toggleSaveJob}
            onOpenJobDetail={(jobId) => navigate(`/jobs/${jobId}`)}
            onSearchQueryChange={setSearchQuery}
            onNavigateExplore={() => navigate('/jobs')}
          />
        )}

        {route.name === 'saved' && (
          <JobsExplorePage
            mode="saved"
            searchQuery={searchQuery}
            savedJobIds={savedJobIds}
            onToggleSaveJob={toggleSaveJob}
            onOpenJobDetail={(jobId) => navigate(`/jobs/${jobId}`)}
            onSearchQueryChange={setSearchQuery}
            onNavigateExplore={() => navigate('/jobs')}
          />
        )}

        {route.name === 'applications' && (
          <ApplicationsPage
            user={user}
            authReady={authReady}
            appliedJobIds={appliedJobIds}
            savedJobIds={savedJobIds}
            onRemoveApplied={removeJobApplied}
            onToggleSaveJob={toggleSaveJob}
            onNavigate={navigate}
          />
        )}

        {route.name === 'job-detail' && (
          <JobDetailPage
            jobId={route.jobId}
            user={user}
            isSaved={savedJobIds.includes(route.jobId)}
            isApplied={appliedJobIds.includes(route.jobId)}
            onToggleSave={toggleSaveJob}
            onMarkApplied={markJobApplied}
            onBackToJobs={() => navigate('/jobs')}
            onSignIn={handleOpenSignIn}
          />
        )}

        {route.name === 'employer-jobs' && (
          <EmployerJobsPage
            mode="list"
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
          />
        )}

        {route.name === 'employer-create' && (
          <EmployerJobsPage
            mode="create"
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
          />
        )}

        {route.name === 'employer-edit' && (
          <EmployerJobsPage
            mode="edit"
            editJobId={route.jobId}
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
          />
        )}

        {route.name === 'verification' && (
          <VerificationCenterPage
            subtab={route.subtab}
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
            onStateChanged={() => void refreshAccountSummary(user)}
          />
        )}

        {route.name === 'profile' && (
          <ProfilePrivacyPage
            mode="profile"
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
            onProfileUpdated={() => void refreshAccountSummary(user)}
          />
        )}

        {route.name === 'privacy' && (
          <ProfilePrivacyPage
            mode="privacy"
            user={user}
            authReady={authReady}
            onNavigate={navigate}
            onSignIn={handleOpenSignIn}
            onProfileUpdated={() => void refreshAccountSummary(user)}
          />
        )}

        {(route.name === 'login' || route.name === 'register') && (
          <AuthPage
            mode={route.name}
            user={user}
            onNavigate={navigate}
            onAuthSuccess={() => void refreshAccountSummary(auth.currentUser)}
          />
        )}

        {route.name === 'news' && <NewsPage onNavigate={navigate} />}

        {route.name === 'help' && <HelpCenterPage onNavigate={navigate} />}
      </AppShell>
    </MotionConfig>
  );
}
