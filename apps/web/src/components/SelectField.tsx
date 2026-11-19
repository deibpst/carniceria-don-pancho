import type { ReactNode, SelectHTMLAttributes } from 'react'

export default function SelectField({ label, children, ...select }: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="field">
      {label}
      <select className="input" {...select}>
        {children}
      </select>
    </label>
  )
}
