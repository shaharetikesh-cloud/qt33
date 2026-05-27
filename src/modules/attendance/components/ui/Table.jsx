import React from 'react';

export function Table({ children, className = '' }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
      <table className={`w-full text-sm ${className}`}>
        {children}
      </table>
    </div>
  );
}

export function Thead({ children }) {
  return (
    <thead className="border-b border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-800/50">
      {children}
    </thead>
  );
}

export function Th({ children, className = '' }) {
  return (
    <th className={`px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 ${className}`}>
      {children}
    </th>
  );
}

export function Tbody({ children }) {
  return <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{children}</tbody>;
}

export function Td({ children, className = '' }) {
  return (
    <td className={`px-4 py-3 text-slate-700 dark:text-slate-300 ${className}`}>
      {children}
    </td>
  );
}

export function Tr({ children, className = '', ...props }) {
  return (
    <tr className={`transition hover:bg-slate-50/50 dark:hover:bg-slate-800/30 ${className}`} {...props}>
      {children}
    </tr>
  );
}
