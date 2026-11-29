import { Link } from 'react-router-dom';
import logoUrl from '../assets/logo.svg';
import { APP_NAME } from '../utils/constants.js';

export function LogoMark({ className = 'size-8' }) {
  return <img src={logoUrl} alt="" className={className} aria-hidden />;
}

export default function Logo({ to = '/', light = false }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2" aria-label={`${APP_NAME} home`}>
      <LogoMark />
      <span className={`text-base font-semibold tracking-tight ${light ? 'text-white' : 'text-slate-900'}`}>{APP_NAME}</span>
    </Link>
  );
}
