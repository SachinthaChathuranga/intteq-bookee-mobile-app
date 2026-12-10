import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CalendarCheck, Globe, Scissors, Sun } from 'lucide-react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AuthPage } from './pages/AuthPage';
import { BookingPage } from './pages/BookingPage';
import { Directory, Landing } from './pages/Discovery';
import { ProfilePage } from './pages/ProfilePage';
import { DeleteAccountPage, PolicyPage, policyLinks } from './pages/Policies';
import { SalonPage } from './pages/SalonPage';
import { appName } from './config/app';
import { Loading } from './components';
import { useLocale } from './i18n';
import type { Language } from './i18n';
import { useSession } from './session';

function Brand() {
  const { t } = useLocale();
  return <Link className="brand" to="/" aria-label={`${appName} ${t('home')}`}>
    <span className="brand-mark"><Scissors size={21} aria-hidden="true" /></span>
    <span>{appName}<span className="brand-dot">.</span></span>
  </Link>;
}

function Header() {
  const { data: user } = useSession();
  const { language, setLanguage, t } = useLocale();
  return <header className="site-header">
    <div className="container header-inner">
      <Brand />
      <nav className="main-nav" aria-label={t('mainNav')}>
        <NavLink to="/" end>{t('home')}</NavLink>
        <NavLink to="/salons">{t('salons')}</NavLink>
        {user && <NavLink to="/bookings"><CalendarCheck size={16} aria-hidden="true" />{t('bookings')}</NavLink>}
      </nav>
      <div className="header-actions">
        <label className="language">
          <Globe size={17} aria-hidden="true" />
          <select value={language} aria-label={t('language')} onChange={(event) => setLanguage(event.target.value as Language)}>
            <option value="en" lang="en">EN</option><option value="si" lang="si">සිං</option><option value="ta" lang="ta">த</option>
          </select>
        </label>
        {user
          ? <NavLink className="button secondary button-small" to="/profile">{t('profile')}</NavLink>
          : <Link className="button primary button-small" to="/sign-in">{t('signIn')}</Link>}
      </div>
    </div>
  </header>;
}

const themes = { light: 'lightTheme', dark: 'darkTheme', system: 'systemTheme' } as const;
type Theme = keyof typeof themes;

function Footer() {
  const { t } = useLocale();
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('bookee-web-theme');
    return saved === 'dark' || saved === 'system' ? saved : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('bookee-web-theme', theme);
  }, [theme]);
  return <footer className="site-footer">
    <div className="container footer-inner">
      <Brand />
      <nav className="footer-links" aria-label={t('policiesNav')}>
        {policyLinks.map(({ to, label }) => <NavLink key={to} to={to}>{t(label)}</NavLink>)}
      </nav>
      <label className="theme-select"><Sun size={17} aria-hidden="true" />
        <select value={theme} aria-label={t('theme')} onChange={(event) => setTheme(event.target.value as Theme)}>
          {(Object.keys(themes) as Theme[]).map((option) => <option key={option} value={option}>{t(themes[option])}</option>)}
        </select>
      </label>
    </div>
  </footer>;
}

function Protected({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const session = useSession();
  const current = useLocation();
  if (session.isPending) return <div className="container page"><Loading /></div>;
  if (session.isError) return <div className="container page"><p role="alert">{t('failed')}</p>
    <button className="button secondary" type="button" onClick={() => void session.refetch()}>{t('retry')}</button>
  </div>;
  if (!session.data) return <Navigate replace to="/sign-in" state={{ returnTo: current.pathname + current.search }} />;
  return children;
}

function Missing() {
  const { t } = useLocale();
  return <div className="container page"><h1>{t('pageMissing')}</h1><Link className="button primary" to="/">{t('goHome')}</Link></div>;
}

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <div className="site">
    <Header />
    <main>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/salons" element={<Directory />} />
        <Route path="/salons/:id" element={<Protected><SalonPage /></Protected>} />
        <Route path="/sign-in" element={<AuthPage key="signin" mode="signin" />} />
        <Route path="/sign-up" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="/reset-password" element={<AuthPage key="reset" mode="reset" />} />
        <Route path="/bookings" element={<Protected><BookingPage /></Protected>} />
        <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
        <Route path="/privacy" element={<PolicyPage kind="privacy" />} />
        <Route path="/terms" element={<PolicyPage kind="terms" />} />
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="*" element={<Missing />} />
      </Routes>
    </main>
    <Footer />
  </div>;
}
