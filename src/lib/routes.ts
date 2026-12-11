export type AppRouteMatch =
  | { name: 'home' }
  | { name: 'jobs' }
  | { name: 'job-detail'; jobId: string }
  | { name: 'saved' }
  | { name: 'applications' }
  | { name: 'employer-jobs' }
  | { name: 'employer-create' }
  | { name: 'employer-edit'; jobId: string }
  | { name: 'verification'; subtab: 'overview' | 'phone' | 'identity' | 'business' }
  | { name: 'profile' }
  | { name: 'privacy' }
  | { name: 'login' }
  | { name: 'register' }
  | { name: 'news' }
  | { name: 'help' }
  | { name: 'admin'; subtab: 'verifications' | 'jobs-moderation' | 'users' | 'audit-logs' };

export function parseAppRoute(pathname: string): AppRouteMatch {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (clean === '/') {
    return { name: 'home' };
  }
  if (clean === '/jobs') {
    return { name: 'jobs' };
  }
  if (clean.startsWith('/jobs/')) {
    const jobId = decodeURIComponent(clean.slice('/jobs/'.length)).split('/')[0];
    if (jobId) {
      return { name: 'job-detail', jobId };
    }
    return { name: 'jobs' };
  }
  if (clean === '/saved') {
    return { name: 'saved' };
  }
  if (clean === '/applications') {
    return { name: 'applications' };
  }
  if (clean === '/employer/jobs/create') {
    return { name: 'employer-create' };
  }
  if (clean.startsWith('/employer/jobs/edit/')) {
    const jobId = decodeURIComponent(clean.slice('/employer/jobs/edit/'.length)).split('/')[0];
    if (jobId) {
      return { name: 'employer-edit', jobId };
    }
    return { name: 'employer-jobs' };
  }
  if (clean === '/employer' || clean === '/employer/jobs') {
    return { name: 'employer-jobs' };
  }
  if (clean === '/settings/verification/phone') {
    return { name: 'verification', subtab: 'phone' };
  }
  if (clean === '/settings/verification/identity') {
    return { name: 'verification', subtab: 'identity' };
  }
  if (clean === '/settings/verification/business') {
    return { name: 'verification', subtab: 'business' };
  }
  if (clean === '/settings/verification') {
    return { name: 'verification', subtab: 'overview' };
  }
  if (clean === '/settings/profile') {
    return { name: 'profile' };
  }
  if (clean === '/settings/privacy') {
    return { name: 'privacy' };
  }
  if (clean === '/login') {
    return { name: 'login' };
  }
  if (clean === '/register') {
    return { name: 'register' };
  }
  if (clean === '/news') {
    return { name: 'news' };
  }
  if (clean === '/help') {
    return { name: 'help' };
  }
  if (clean === '/admin/jobs-moderation') {
    return { name: 'admin', subtab: 'jobs-moderation' };
  }
  if (clean === '/admin/users') {
    return { name: 'admin', subtab: 'users' };
  }
  if (clean === '/admin/audit-logs') {
    return { name: 'admin', subtab: 'audit-logs' };
  }
  if (clean === '/admin' || clean === '/admin/verifications') {
    return { name: 'admin', subtab: 'verifications' };
  }

  return { name: 'home' };
}

export function isWorkspaceRoute(match: AppRouteMatch): boolean {
  return (
    match.name === 'employer-jobs' ||
    match.name === 'employer-create' ||
    match.name === 'employer-edit' ||
    match.name === 'applications' ||
    match.name === 'verification' ||
    match.name === 'profile' ||
    match.name === 'privacy' ||
    match.name === 'saved'
  );
}
