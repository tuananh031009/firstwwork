import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
} from 'firebase/auth';
import { z } from 'zod';
import { ArrowRight, CheckCircle2, Lock, Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase/client.ts';

interface AuthPageProps {
  mode: 'login' | 'register';
  user: User | null;
  onNavigate: (path: string) => void;
  onAuthSuccess: () => void;
}

const LoginSchema = z.object({
  email: z.string().trim().email('Email không đúng định dạng.'),
  password: z.string().min(6, 'Mật khẩu cần tối thiểu 6 ký tự.'),
});

const RegisterSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(2, 'Họ tên cần tối thiểu 2 ký tự.')
      .max(80, 'Họ tên tối đa 80 ký tự.'),
    email: z.string().trim().email('Email không đúng định dạng.'),
    password: z.string().min(6, 'Mật khẩu cần tối thiểu 6 ký tự.'),
    confirmPassword: z.string().min(6, 'Vui lòng nhập lại mật khẩu.'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp.',
    path: ['confirmPassword'],
  });

function mapFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Email hoặc mật khẩu không chính xác.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'Không tìm thấy tài khoản với email này.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Mật khẩu quá yếu. Vui lòng dùng ít nhất 6 ký tự.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Thao tác quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Bạn đã đóng cửa sổ đăng nhập Google.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Phương thức đăng nhập Email/Mật khẩu chưa được bật trong Firebase Console; bạn có thể dùng Đăng nhập bằng Google.';
  }
  return msg;
}

export function AuthPage({ mode, user, onNavigate, onAuthSuccess }: AuthPageProps) {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'login') {
      const parsed = LoginSchema.safeParse({ email, password });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? 'Thông tin chưa hợp lệ.');
        return;
      }
      setBusy(true);
      try {
        await signInWithEmailAndPassword(auth, parsed.data.email, parsed.data.password);
        onAuthSuccess();
        onNavigate('/');
      } catch (err) {
        setError(mapFirebaseAuthError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const parsed = RegisterSchema.safeParse({ displayName, email, password, confirmPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Thông tin đăng ký chưa hợp lệ.');
      return;
    }
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, parsed.data.email, parsed.data.password);
      await updateProfile(cred.user, { displayName: parsed.data.displayName });
      try {
        await sendEmailVerification(cred.user);
        setNotice(
          'Đăng ký thành công. Email xác thực đã được gửi tới hộp thư của bạn để chuẩn bị nâng cấp Cấp 1.',
        );
      } catch {
        setNotice('Đăng ký tài khoản thành công.');
      }
      onAuthSuccess();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onAuthSuccess();
      onNavigate('/');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    const parsedEmail = z.string().trim().email().safeParse(email);
    if (!parsedEmail.success) {
      setError('Vui lòng nhập email hợp lệ vào ô Email trước khi khôi phục mật khẩu.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, parsedEmail.data);
      setNotice('Đã gửi liên kết đặt lại mật khẩu tới email của bạn.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  if (user) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Bạn đã đăng nhập tài khoản FirstWork</h1>
          <p className="text-sm text-slate-600">
            Tài khoản hiện tại: <span className="font-semibold text-slate-900">{user.email}</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification')}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors min-h-[44px]"
            >
              Trung tâm xác minh
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/jobs')}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors min-h-[44px]"
            >
              Khám phá việc làm
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left Intro Column */}
      <div className="lg:col-span-5 bg-gradient-to-br from-blue-700 to-blue-600 text-white rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
        <div className="space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-semibold bg-white/15 border border-white/20 px-3 py-1 rounded-lg">
            <ShieldCheck className="w-4 h-4" />
            <span>Tài khoản FirstWork</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug">
            {mode === 'login' ? 'Chào mừng bạn trở lại' : 'Tạo tài khoản FirstWork mới'}
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 leading-relaxed">
            Một tài khoản duy nhất để tìm việc làm đã kiểm duyệt, theo dõi ứng tuyển và nâng cấp
            xác minh danh tính 3 cấp độ.
          </p>
        </div>

        <ul className="space-y-2.5 text-xs sm:text-sm text-blue-50">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span>Xác thực Email &amp; SĐT qua OTP ngay sau khi tạo tài khoản</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span>Bảo mật dữ liệu cá nhân và quyền thu hồi theo Nghị định 13</span>
          </li>
        </ul>
      </div>

      {/* Right Auth Form */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setNotice(null);
              onNavigate('/login');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors min-h-[40px] ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setNotice(null);
              onNavigate('/register');
            }}
            className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors min-h-[40px] ${
              mode === 'register'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đăng ký
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700">
            {error}
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800 space-y-2">
            <div>{notice}</div>
            <button
              type="button"
              onClick={() => onNavigate('/settings/verification')}
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              <span>Đi tới Trung tâm xác minh</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogleAuth()}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-xl transition-colors min-h-[44px]"
        >
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
            G
          </span>
          <span>{mode === 'login' ? 'Đăng nhập với Google' : 'Đăng ký nhanh với Google'}</span>
        </button>

        <div className="relative flex items-center justify-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200" />
          </div>
          <span className="relative bg-white px-3 text-xs text-slate-400">
            Hoặc sử dụng Email
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Họ và tên hiển thị</label>
              <div className="relative flex items-center">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Minh Anh"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Địa chỉ Email</label>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">Mật khẩu</label>
              {mode === 'login' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleForgotPassword()}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Quên mật khẩu?
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
              />
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Nhập lại mật khẩu</label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors min-h-[44px]"
          >
            <span>
              {busy
                ? 'Đang xử lý...'
                : mode === 'login'
                  ? 'Đăng nhập bằng Email'
                  : 'Tạo tài khoản'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
