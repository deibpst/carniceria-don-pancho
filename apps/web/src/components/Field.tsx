import type { InputHTMLAttributes } from 'react'

export default function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      {label}
      <input className="input" required {...input} />
    </label>
  )
}
