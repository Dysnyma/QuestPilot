import { NavLink, Outlet, useLocation, Navigate } from 'react-router-dom';
import { cn } from '../lib/utils';

const methods = [
  { path: '/import/learning', label: '学习通' },
  { path: '/import/csv', label: 'CSV' },
  { path: '/import/structured', label: 'AI / JSON / TOML' },
  { path: '/import/manual', label: '手动录入' },
];

export function ImportRedirect({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate replace to={to + search} />;
}

export default function ImportCenter() {
  const { search } = useLocation();
  return (
    <div className="space-y-6">
      <nav
        aria-label="导入方式"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
      >
        {methods.map(({ path, label }) => (
          <NavLink
            key={path}
            to={path + search}
            className={({ isActive }) =>
              cn(
                'rounded-lg px-4 py-2 text-sm font-semibold transition-colors',
                isActive
                  ? 'bg-primary-soft text-primary'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
