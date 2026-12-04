import type { ReactNode, SelectHTMLAttributes } from 'react'

/** `full`: texto completo de lo elegido, debajo y en varias líneas (en pantalla angosta el selector lo corta). */
export default function SelectField({ label, full, children, ...select }: { label: string; full?: string | undefined; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <>
      <label className="field">
        {label}
        <select className="input" {...select}>
          {children}
        </select>
      </label>
      {full && <p className="muted">{full}</p>}
    </>
  )
}
