import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  Bookmark,
  Briefcase,
  ChevronDown,
  ClipboardList,
  FilePlus2,
  FolderKanban,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  Newspaper,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { isWorkspaceRoute, type AppRouteMatch } from '../../lib/routes.ts';
import type { VerificationTier } from '../../types/verification.ts';
import { VerificationBadge } from '../ui/VerificationBadge.tsx';
import { SiteFooter } from './SiteFooter.tsx';

export interface AppNotificationItem {
  id: string;
  title: string;
  description: string;
  route: string;
  tone: 'info' | 'warning' | 'danger' | 'success';
}

interface AppShellProps {
  route: AppRouteMatch;
  user: User | null;
  displayName: string;
  currentTier: VerificationTier;
  isSuspended: boolean;
  isAdmin: boolean;
  savedCount: number;
  appliedCount: number;
  searchQuery: string;
  notifications: AppNotificationItem[];
  hideMobileBottomBar?: boolean;
  onSearchSubmit: (q: string) => void;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  route,
  user,
  displayName,
  currentTier,
  isSuspended,
  isAdmin,
  savedCount,
  appliedCount,
  searchQuery,
  notifications,
  hideMobileBottomBar = false,
  onSearchSubmit,
  onNavigate,
  onSignOut,
  children,
}: AppShellProps) {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [searchBarOpen, setSearchBarOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    if (searchBarOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchBarOpen]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSearchBarOpen(false);
    setMobileMenuOpen(false);
    onSearchSubmit(localSearch.trim());
  };

  const navigateClean = (path: string) => {
    setMobileMenuOpen(false);
    setSearchBarOpen(false);
    setAccountOpen(false);
    setNotifOpen(false);
    onNavigate(path);
  };

  const showWorkspaceSidebar = isWorkspaceRoute(route);

  const isNavActive = (key: string) => {
    if (key === 'home') return route.name === 'home';
    if (key === 'jobs') return route.name === 'jobs' || route.name === 'job-detail';
    if (key === 'saved') return route.name === 'saved';
    if (key === 'applications') return route.name === 'applications';
    if (key === 'employer') {
      return (
        route.name === 'employer-jobs' ||
        route.name === 'employer-create' ||
        route.name === 'employer-edit'
      );
    }
    if (key === 'employer-jobs') return route.name === 'employer-jobs';
    if (key === 'employer-create')
      return route.name === 'employer-create' || route.name === 'employer-edit';
    if (key === 'verification') return route.name === 'verification';
    if (key === 'profile') return route.name === 'profile';
    if (key === 'privacy') return route.name === 'privacy';
    if (key === 'news') return route.name === 'news';
    if (key === 'help') return route.name === 'help';
    return false;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Header (Sticky on Desktop, clean top bar on Mobile) */}
      <header className="lg:sticky lg:top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigateClean('/');
            }}
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <ShieldCheck className="w-4.5 h-4.5" />
            </span>
            <span>FirstWork</span>
          </a>

          {/* Zone 2: Desktop Primary Nav Links (5 items per Top Bar Contract) */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <HeaderLink
              active={isNavActive('home')}
              label="Trang chủ"
              href="/"
              onClick={() => navigateClean('/')}
            />
            <HeaderLink
              active={isNavActive('jobs')}
              label="Việc làm"
              href="/jobs"
              onClick={() => navigateClean('/jobs')}
            />
            <HeaderLink
              active={isNavActive('employer')}
              label="Đăng việc"
              href="/employer/jobs/create"
              onClick={() => navigateClean('/employer/jobs/create')}
            />
            <HeaderLink
              active={isNavActive('news')}
              label="Tin tức"
              href="/news"
              onClick={() => navigateClean('/news')}
            />
            <HeaderLink
              active={isNavActive('help')}
              label="Trợ giúp"
              href="/help"
              onClick={() => navigateClean('/help')}
            />
          </nav>

          {/* Zone 3: Search + Auth / Account Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchBarOpen((v) => !v)}
              aria-label="Tìm kiếm việc làm"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
                searchBarOpen
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {searchBarOpen ? <X className="w-4.5 h-4.5" /> : <Search className="w-4.5 h-4.5" />}
            </button>

            {user ? (
              <>
                {/* Notifications Popover */}
                <div ref={notifRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((o) => !o);
                      setAccountOpen(false);
                    }}
                    aria-label="Thông báo tài khoản"
                    className="relative min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    <Bell className="w-4.5 h-4.5" />
                    {notifications.length > 0 && (
                      <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 text-[10px] font-bold bg-blue-600 text-white rounded-full flex items-center justify-center tabular-nums">
                        {notifications.length}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-2xl shadow-lg p-3 space-y-2 z-50">
                      <div className="flex items-center justify-between px-1 pb-1.5 border-b border-slate-100">
                        <span className="text-xs font-semibold text-slate-900">
                          Thông báo &amp; Trạng thái
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {notifications.length} mục
                        </span>
                      </div>
                      {notifications.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">
                          Không có thông báo cần xử lý.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-72 overflow-y-auto">
                          {notifications.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => navigateClean(item.route)}
                              className="w-full text-left p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100 space-y-0.5 transition-colors"
                            >
                              <div className="text-xs font-semibold text-slate-900">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-slate-600 leading-relaxed">
                                {item.description}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Account Menu */}
                <div ref={accountRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen((o) => !o);
                      setNotifOpen(false);
                    }}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors min-h-[40px]"
                  >
                    <span className="w-7 h-7 rounded-full bg-blue-50 text-blue-700 font-semibold text-xs flex items-center justify-center shrink-0">
                      {(displayName || user.email || 'F').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden xl:block text-xs font-medium text-slate-800 max-w-[120px] truncate">
                      {displayName || user.email}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  </button>

                  {accountOpen && (
                    <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-lg p-2 space-y-1 z-50">
                      <div className="px-2.5 py-2 border-b border-slate-100 space-y-1.5">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {displayName || 'Người dùng FirstWork'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
                        <VerificationBadge
                          variant={
                            isSuspended
                              ? 'SUSPENDED'
                              : currentTier >= 3
                                ? 'TIER3'
                                : currentTier === 2
                                  ? 'TIER2'
                                  : 'UNVERIFIED'
                          }
                          label={`Cấp ${currentTier}/3`}
                        />
                      </div>

                      <AccountMenuItem
                        icon={<ShieldCheck className="w-4 h-4 text-blue-600" />}
                        label="Trung tâm xác minh"
                        onClick={() => navigateClean('/settings/verification')}
                      />
                      <AccountMenuItem
                        icon={<ClipboardList className="w-4 h-4 text-slate-500" />}
                        label={`Quản lý ứng tuyển (${appliedCount})`}
                        onClick={() => navigateClean('/applications')}
                      />
                      <AccountMenuItem
                        icon={<FolderKanban className="w-4 h-4 text-slate-500" />}
                        label="Quản lý tin tuyển dụng"
                        onClick={() => navigateClean('/employer/jobs')}
                      />
                      <AccountMenuItem
                        icon={<UserIcon className="w-4 h-4 text-slate-500" />}
                        label="Hồ sơ & Hiển thị"
                        onClick={() => navigateClean('/settings/profile')}
                      />
                      <AccountMenuItem
                        icon={<Shield className="w-4 h-4 text-slate-500" />}
                        label="Quyền riêng tư (NĐ 13)"
                        onClick={() => navigateClean('/settings/privacy')}
                      />
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => navigateClean('/admin/verifications')}
                          className="w-full text-left px-2.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50/70 hover:bg-blue-50 rounded-xl flex items-center gap-2"
                        >
                          <ShieldAlert className="w-4 h-4 text-blue-600" />
                          Khu vực Quản trị Admin
                        </button>
                      )}
                      <div className="pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setAccountOpen(false);
                            onSignOut();
                          }}
                          className="w-full text-left px-2.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl flex items-center gap-2"
                        >
                          <LogOut className="w-4 h-4" />
                          Đăng xuất
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateClean('/login')}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap min-h-[40px]"
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => navigateClean('/register')}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors whitespace-nowrap min-h-[40px]"
                >
                  Đăng ký
                </button>
              </div>
            )}

            {/* Mobile Menu Hamburger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Mở menu điều hướng"
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 rounded-xl"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Expandable Quick Search Bar */}
        {searchBarOpen && (
          <div className="border-t border-slate-100 bg-slate-50/90 px-4 sm:px-6 py-3">
            <form
              onSubmit={handleFormSubmit}
              className="max-w-2xl mx-auto flex items-center gap-2"
            >
              <div className="relative flex-1 flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Nhập từ khóa công việc (VD: phục vụ, thiết kế, bán hàng)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl min-h-[42px] whitespace-nowrap"
              >
                Tìm kiếm
              </button>
            </form>
          </div>
        )}

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-3">
            <div className="grid grid-cols-1 gap-1">
              <SidebarLink
                active={isNavActive('home')}
                icon={<Home className="w-4 h-4" />}
                label="Trang chủ"
                onClick={() => navigateClean('/')}
              />
              <SidebarLink
                active={isNavActive('jobs')}
                icon={<Briefcase className="w-4 h-4" />}
                label="Việc làm"
                onClick={() => navigateClean('/jobs')}
              />
              <SidebarLink
                active={isNavActive('employer')}
                icon={<FilePlus2 className="w-4 h-4" />}
                label="Đăng việc"
                onClick={() => navigateClean('/employer/jobs/create')}
              />
              <SidebarLink
                active={isNavActive('applications')}
                icon={<ClipboardList className="w-4 h-4" />}
                label={`Quản lý ứng tuyển (${appliedCount})`}
                onClick={() => navigateClean('/applications')}
              />
              <SidebarLink
                active={isNavActive('news')}
                icon={<Newspaper className="w-4 h-4" />}
                label="Tin tức & An toàn"
                onClick={() => navigateClean('/news')}
              />
              <SidebarLink
                active={isNavActive('help')}
                icon={<HelpCircle className="w-4 h-4" />}
                label="Trợ giúp"
                onClick={() => navigateClean('/help')}
              />
            </div>

            {!user && (
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => navigateClean('/login')}
                  className="py-2.5 text-sm font-semibold text-slate-700 border border-slate-200 rounded-xl min-h-[44px]"
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => navigateClean('/register')}
                  className="py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl min-h-[44px]"
                >
                  Đăng ký
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 py-6 sm:py-8 ${
          hideMobileBottomBar ? 'pb-24 lg:pb-8' : 'pb-6 lg:pb-10'
        }`}
      >
        {showWorkspaceSidebar ? (
          <div className="flex flex-col lg:flex-row gap-6 items-start">
            {/* Desktop Fixed Left Sidebar */}
            <aside className="hidden lg:block w-64 shrink-0 sticky top-24 bg-white border border-slate-200 rounded-2xl p-3 space-y-5">
              <div className="space-y-1">
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Ứng viên
                </div>
                <SidebarLink
                  active={isNavActive('jobs')}
                  icon={<Briefcase className="w-4 h-4" />}
                  label="Khám phá việc làm"
                  onClick={() => navigateClean('/jobs')}
                />
                <SidebarLink
                  active={isNavActive('applications')}
                  icon={<ClipboardList className="w-4 h-4" />}
                  label={`Quản lý ứng tuyển (${appliedCount})`}
                  onClick={() => navigateClean('/applications')}
                />
                <SidebarLink
                  active={isNavActive('saved')}
                  icon={<Bookmark className="w-4 h-4" />}
                  label={`Việc đã lưu (${savedCount})`}
                  onClick={() => navigateClean('/saved')}
                />
              </div>

              <div className="space-y-1 pt-2 border-t border-slate-100">
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Nhà tuyển dụng
                </div>
                <SidebarLink
                  active={isNavActive('employer-jobs')}
                  icon={<FolderKanban className="w-4 h-4" />}
                  label="Quản lý công việc"
                  onClick={() => navigateClean('/employer/jobs')}
                />
                <SidebarLink
                  active={isNavActive('employer-create')}
                  icon={<FilePlus2 className="w-4 h-4" />}
                  label="Đăng việc mới"
                  onClick={() => navigateClean('/employer/jobs/create')}
                />
              </div>

              <div className="space-y-1 pt-2 border-t border-slate-100">
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Tài khoản &amp; Bảo mật
                </div>
                <SidebarLink
                  active={isNavActive('verification')}
                  icon={<ShieldCheck className="w-4 h-4" />}
                  label="Xác minh tài khoản"
                  onClick={() => navigateClean('/settings/verification')}
                />
                <SidebarLink
                  active={isNavActive('profile')}
                  icon={<UserIcon className="w-4 h-4" />}
                  label="Hồ sơ cá nhân"
                  onClick={() => navigateClean('/settings/profile')}
                />
                <SidebarLink
                  active={isNavActive('privacy')}
                  icon={<Shield className="w-4 h-4" />}
                  label="Quyền riêng tư (NĐ 13)"
                  onClick={() => navigateClean('/settings/privacy')}
                />
              </div>

              {isAdmin && (
                <div className="pt-2 border-t border-slate-100">
                  <SidebarLink
                    active={false}
                    icon={<ShieldAlert className="w-4 h-4 text-blue-600" />}
                    label="Bảng quản trị Admin"
                    onClick={() => navigateClean('/admin/verifications')}
                  />
                </div>
              )}
            </aside>

            <div className="flex-1 min-w-0 w-full">{children}</div>
          </div>
        ) : (
          <div className="w-full">{children}</div>
        )}
      </main>

      {/* Shared Site Footer */}
      <div className={hideMobileBottomBar ? 'pb-20 lg:pb-0' : 'pb-16 lg:pb-0'}>
        <SiteFooter onNavigate={navigateClean} />
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (< 1024px) */}
      {!hideMobileBottomBar && (
        <nav
          aria-label="Điều hướng chính trên điện thoại"
          className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 h-14 px-1"
        >
          <div className="grid grid-cols-5 h-full max-w-lg mx-auto">
            <MobileBottomTab
              active={isNavActive('home')}
              icon={<Home className="w-5 h-5" />}
              label="Trang chủ"
              onClick={() => navigateClean('/')}
            />
            <MobileBottomTab
              active={isNavActive('jobs')}
              icon={<Briefcase className="w-5 h-5" />}
              label="Việc làm"
              onClick={() => navigateClean('/jobs')}
            />
            <MobileBottomTab
              active={isNavActive('employer')}
              icon={<Plus className="w-5 h-5" />}
              label="Đăng việc"
              onClick={() => navigateClean('/employer/jobs')}
            />
            <MobileBottomTab
              active={isNavActive('verification')}
              icon={<ShieldCheck className="w-5 h-5" />}
              label="Xác minh"
              onClick={() => navigateClean('/settings/verification')}
            />
            <MobileBottomTab
              active={isNavActive('profile') || isNavActive('applications') || isNavActive('privacy')}
              icon={<UserIcon className="w-5 h-5" />}
              label={user ? 'Hồ sơ' : 'Đăng nhập'}
              onClick={() => navigateClean(user ? '/settings/profile' : '/login')}
            />
          </div>
        </nav>
      )}
    </div>
  );
}

function HeaderLink({
  active,
  label,
  href,
  onClick,
}: {
  active: boolean;
  label: string;
  href: string;
  onClick: () => void;
}) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
      className={`relative py-1 whitespace-nowrap shrink-0 transition-colors hover:text-blue-600 ${
        active ? 'text-blue-600 font-semibold' : ''
      }`}
    >
      {label}
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-blue-600 rounded-full"
        />
      )}
    </a>
  );
}

function AccountMenuItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-xl flex items-center gap-2"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function SidebarLink({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-xl transition-colors text-left min-h-[42px] ${
        active
          ? 'bg-blue-50 text-blue-700 font-semibold'
          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      <span className={active ? 'text-blue-600' : 'text-slate-400'}>{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function MobileBottomTab({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
        active ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-900'
      }`}
    >
      {icon}
      <span className="text-[10px] leading-tight tracking-tight">{label}</span>
    </button>
  );
}
