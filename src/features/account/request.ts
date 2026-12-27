import { useState } from 'react'
import { useTranslation } from 'react-i18next'

/** A call about accounts. A refusal is kept, translated, to be shown where it was asked. */
export function useRequest() {
  const { t } = useTranslation()
  const [error, setError] = useState('')

  async function request<T>(path: string, body?: object): Promise<T | undefined> {
    setError('')
    const res = await fetch(`/api/${path}`, {
      ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
    const data = await res.json()
    if (res.ok) return data as T
    setError(data.code ? t(`errors.${data.code}` as 'errors.internal', data.params ?? {}) : data.error)
    return undefined
  }

  return { request, error }
}
